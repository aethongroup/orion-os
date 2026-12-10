# Run log

Cancelled runs are in the list marked cancelled, and a cancellation has two very
different meanings: the run was replaced, or it failed to get started. GitHub has no way
to annotate a run, so the reason goes here, by run id.

## 2026-12-10

- **48478836930** (head 94d2b29, full gate) - **cancelled on purpose at 05:26Z**, eight
  steps in, before the ISO build. It was superseded: run 48479467656 at 1e9de61 contains
  every commit 94d2b29 has, so nothing about the older head could only be answered here.
  Two full runs in parallel bought nothing and the tail run 48479405756 was waiting
  behind this one.
- **48479006754** (head d9dbe6c, push) - cancelled by a newer push, same concurrency
  group. The commit it carried is in every later head.
- **48479025035** (head d9dbe6c, tail dispatch) - cancelled three minutes after it was
  queued, by a push to main. This is the defect that put the stage in the concurrency
  group: a tail run and the release gate no longer share one.
- **48479285599** (head b55f7c9, push) - cancelled by the next push, same group.
- **48479369914** (head aaa384c, push) - cancelled on purpose at 05:25Z to clear the
  queue for the tail dispatch. The commit it carried is in 1e9de61.
