# Declared shell patches

Every `*.patch` in this directory is applied to the vendored shell at build time, by
`build/fetch-shell.py`, and by the language gate when it measures "the tree with N declared shell
patches applied". A patch here is a declaration that the image's shell differs from the vendored
tree by exactly this change.

It is empty on purpose as of 2026-12-25. The only patch that lived here,
`0001-drop-the-builtin-files-app.patch`, was already carried by the v855 vendored shell: the gate
reported it as "Reversed (or previously applied) patch detected! Skipping patch", so it declared a
change the tree already had. A declared patch that declares nothing is worse than no patch, because
the gate's self-test applies whatever is declared to a fixture and a patch that cannot apply to the
vendored tree cannot apply to a fixture either. Run 51750631266 died at the language step in three
minutes on exactly that.

A patch belongs here only if it applies to the vendored tree this repository pins.

## Re-cut against orion-web-v914 (28 Dec 2026)

Run 52349521470 stopped the ISO at step 10: `orion-web-v914 (27048fe774b6) is not a page
0003-the-ctrl-k-handler-says-which-branch-it-took.patch can apply to`, and step 9 had already said the
patch could not be applied against the shell the fetch brought. v914 rewrote the ctrl+k listener to
read `e.code` instead of `e.key`, so Ctrl+K works on an Arabic layout, and the hunk's own line no
longer existed.

The patch was re-cut, not retired, and the difference matters: retiring it would drop an instrument,
not a fix. 0003 exists because run 52247389390 could not say whether the ctrl+k handler returned
early on `!loggedIn` or ran and painted nothing; the served page still carries no `keyctrl` line
(`grep -c keyctrl` on the v914 page: 0), so without the patch the next boot proof is back to naming
causes it has not measured. The three telemetry lines were moved onto the v914 handler with the
branch semantics unchanged, the header now names orion-web-v914 and the page's sha256, and the
re-cut was checked by applying it with `patch -p1` to the fetched page before it was committed here.
