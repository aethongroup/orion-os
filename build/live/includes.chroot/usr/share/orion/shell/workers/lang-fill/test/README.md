# Running these tests

Run them one file at a time:

    node --test workers/lang-fill/test/fill.test.mjs
    node --test workers/lang-fill/test/guard.test.mjs
    node --test workers/lang-fill/test/prover.test.mjs

The directory form, `node --test workers/lang-fill/test/`, fails - on this branch and on main before it, because
the runner treats the directory as a single test rather than collecting the files. It is left failing on purpose:
a noisy red costs somebody a minute, a silent green costs a release. Do not "fix" it by making the directory form
pass, and do not read its failure as a broken test. The per-file run is the one to trust.

No workflow runs these tests; they are a developer run. If one is ever wired into a gate, wire the three files
individually.
