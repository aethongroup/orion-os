# Framing, and how to photograph a window that refuses to be framed

## The fact

IDENT (`sentrix.aethongroup.workers.dev`) answers with a Content-Security-Policy whose
`frame-ancestors` names only its own product host:

    frame-ancestors https://orion-2t5.pages.dev https://*.orion-2t5.pages.dev

So a page served from anywhere else cannot put IDENT inside a frame. A build served from
`http://127.0.0.1:PORT/index.html` loads, opens the window, draws the strip — and the program's
frame is an empty grey box with a broken-page glyph. Nothing in the shell is wrong when that
happens; the program refused the parent.

The shell says the same thing in its own words at the `winAccentApply` comment: the policy lives
on another origin, and the shell cannot read another origin's pixels at all.

## Why it matters for pictures

Every "picture from the real build" of the window top is a picture of a product window with the
program inside it. On a local build the program is missing, so the picture proves the chrome and
nothing about the composition with the program. Three rounds of control-colour work were shot on
the live page for this reason.

## The workaround used, and its disclosure

1. Load the **live** page: `https://orion-2t5.pages.dev/?theme=dark|light`.
2. Open the product window and place it (`w.x`, `w.y`, `w.w`, `w.h`, `place(w)`).
3. Pin the accent, because the program moves its own colour: `w.accent='<r,g,b>'; winAccentSet(w,'<r,g,b>')`.
   Without this, two pictures taken minutes apart are two different colours.
4. Inject **the committed change only** — the CSS block or the JS function that the commit adds,
   copied from the tree — as a `<style id="opt">` in the page.
5. Capture at the target viewport, and say in the handover that the picture is the live page with
   the committed change applied, **not** a page served from the build.

Step 5 is not optional. A picture of an injected change is evidence of the change, not of the
deploy; the served page is verified separately after it lands, with nothing injected.

## The clean alternative, when a preview deployment exists

A preview deployment on `*.orion-2t5.pages.dev` is on the allowed list. Serve the build there,
photograph it with nothing injected, and the disclosure disappears. Until that exists, the
injection route above is the honest one.

## Checking which products can be framed

`tools/check-frame-src.mjs` reads the shell's own frame-src list; the reverse direction (what each
product allows as a parent) is a header on the product's origin and has to be read from that
origin:

    curl -sSI https://<product-host>/ | grep -i content-security-policy

A product that lists only its own host cannot be photographed from a local build; one that lists
`orion-2t5.pages.dev` can.
