# ORION opening screen (web layer)

File: `orion-open.js`, loaded from index.html with `data-mark="/orion-mark.png"`.

## When it hides

The rule (the user's decision, 2026-12-07):

- The mark stays until the app has painted. "Painted" means `#desktop` is shown and the shell's
  own chrome (`#mdock` or `#tbar`) is laid out with real size. A cold launch that takes 3.5 s
  keeps its mark for 3.5 s: the mark is what tells the person the app is coming, and a blank
  fill tells them it is broken.
- The 2.5 s ceiling is measured from that paint, not from this screen's start, so a slow start is
  never cut short by a clock that started before the app existed.
- An absolute backstop of 8 s from this screen's start brings the overlay down if the app has
  still not painted. That is the last resort for a genuinely stuck page, not pacing.
- A floor of 650 ms stops the mark flashing when the app paints in 200 ms.
- Held past 2.5 s the mark's motion freezes at its rest pose and the mark stays. A mark still
  animating at four seconds looks stuck; a settled mark looks patient.

A screen of the app counts as "up" only when it is laid out with real size: the desktop with
its chrome, or the login, installer or shutdown screen. Recognising only the desktop would hold
the mark over a screen that is already there, and then `handOver()` would force the desktop and
skip a login the person is meant to see. `handOver()` now runs only when the app has shown
nothing at all.

The layer is `pointer-events: none` for its whole life and has no tap-to-dismiss. It is decoration
over a live app, not a gate: a person who taps once must see the app react, and an opening screen
that swallows that tap makes the app look broken. `tests/opening-timing.html` carries a real button
and a click counter so this can be checked: while the mark is up, `document.elementFromPoint()` at
the button returns the button, and a click on it counts.

No CSS animation hides the overlay on a fixed clock. There used to be one (`ae-splash-hold
2.70s`), and under this rule it was wrong: it would have hidden the mark at 2.7 s on a launch
that had not painted yet. The keyframes are still defined but nothing applies them.

`tools/check-tree.mjs` fails the ship if the 8 s backstop is missing or unused, if any hide timer
is longer than 8 s, if the floor is gone, if the ceiling is measured from the overlay start
again, if a fixed-clock CSS animation hides the overlay, or if the motion-freeze is removed.
Each was proven by re-creating the fault.

`tests/opening-timing.html?delay=<ms>` exercises the real `orion-open.js` against a fake app
whose chrome appears after `delay`, and records the timings in `window.__t`.

## The limit, stated plainly

If the main thread is blocked, nothing inside the page can be trusted to run on
time: not a timer, not animationend, and - measured in this project's cloud
browser - not a CSS animation either. A screenshot taken 3.4 s in, with the
thread frozen from 2.4 s to 4.2 s and the app deliberately kept down, still
showed the mark at full opacity past the animation's end. Splitting the fade
into opacity-only keyframes (visibility in the same keyframe makes the whole
animation non-compositable) did not change it.

So the ceiling is best effort. A thread blocked for seconds is an app fault
rather than an overlay fault: the app is broken whether or not the mark shows.
No immunity is claimed for the compositor in any particular environment.

## Motion

The mark's own motion runs to 1.15 s and stops there; it never changes opacity.
Three styles, one per open, cycled through localStorage. Tap anywhere skips.

## The mark cannot quietly come up blank, or drift

- `tools/make-open-mark.py` is the only thing that writes the `THUMB` constant. It
  regenerates the embedded 113x190 WebP from `orion-mark.png` and records the
  source's sha256 in `tools/open-mark.hash`. Never hand-edit the base64.
- `node tests/open-mark-embedded-regression.mjs` fails when the mark stops being
  a data URI, when the mark layer's background is not assigned in the statement
  that creates it, or when `orion-mark.png` no longer matches the hash the embed
  was generated from.

Both were exercised: pointing `THUMB` at `/orion-mark.png` fails with "THUMB is
not a webp data URI", and changing the PNG without regenerating fails with
"orion-mark.png changed since the embed was generated".

The mark's background is assigned where the layer is created, from the inline
data URI. The full-resolution PNG is fetched afterwards and replaces it as an
upgrade; if that fetch never finishes, the inline mark is still on screen.
