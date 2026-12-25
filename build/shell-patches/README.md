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
