# A generated file is written by its writer, in the same commit that moved its inputs

Two incidents, one rule.

**2026-12-24, the ship.** `tools/provenance.py` writes `lang/index.json` with a trailing newline the
commit did not carry, so the ship moved a deployed file before grading it, `check-build-id` derived
`5953429b6018` against carriers saying `f3ed43629af4`, and no commit could have matched. Two files
added by the lang-fill lane arrived without their writers' output and every ORBIT ship after them
refused before the tag while the host went on serving the old build. The ship now runs the writers
before the grade and refuses if the tree moves under it.

**2026-12-28, the pin.** Reviewing a patch, `python3 tools/lang_index.py` was run on its own. It
rebuilds the index from what it knows and drops the `provenance` block a person had added, 492 lines
of difference, and the patch being reviewed looked wrong when it was not. `tools/provenance.py
--index` restores it. The warning was already in `tools/ship.sh` and it was still walked into, which
is why this file exists.

So, before touching a generated file:

- Run the writers the repository runs, in the order `tools/ship.sh` runs them: `tools/lang_index.py`,
  `tools/provenance.py --lang-dir lang --index lang/index.json`, `node tools/files-list.mjs`.
- Run them on the tree you are about to commit, not on a copy of it, and commit what they write in
  that same commit. A generated document that outlives its inputs is the recurring defect: the
  census, the feed row, the stamp commit, the language index and the vendored shell have all been it.
- Never hand-edit one, and never read a difference as a defect in someone else's patch until the
  writer has had its say on the final tree. Half a writer's run is worse than none: `lang_index.py`
  alone leaves the file in a state no commit has ever carried.
