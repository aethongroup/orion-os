# A commit follows its own check, and never uses -a

Written 2026-12-28, after this repository's main carried a workflow file with conflict markers in it for about fifteen
seconds.

What happened, in the order it happened, because the order is the lesson. A patch for `.github/workflows/build-iso.yml`
was cut against a branch tip; main had moved, so `git apply --check` refused it. That refusal was correct and was the
one moment the mistake could have been free. Instead of stopping, the next command was `git apply -3`, which wrote
conflict markers into the file. The next command was a YAML parse of the file, which failed on line 2052. And the
command after that was `git commit -aq`, then a push. So the commit was made after a check had already failed, on a file
that check had just read as broken, with `-a` choosing the files so nobody had to look at them. The revert came seconds
later and the file is byte-identical to what main had before, but a commit that says a change landed when it did not is
still in the history.

Two rules, both short:

1. **A commit is made only after its own check passes.** If the check fails, the next command is not a commit - it is a
   report. There is no version of "I will fix it in the next commit" that is worth a main that cannot be parsed.
2. **Never `git commit -a`.** Name the files. `-a` exists so that nobody has to know what changed, and not knowing what
   changed is the condition these rules exist to prevent. A conflict marker, an editor backup, a half-written fixture -
   all of them ride along under `-a` and none of them appear in the message.

The same applies to `git apply -3`: a patch that `--check` refuses is a patch cut against a tree that is not this one.
Force the merge and the conflict markers are yours to resolve, in a workflow file, by hand, at whatever hour this is.
Stop, and say the base has moved.

## The cost, measured

It was not free. orion-os run **52328097019** - event push, head `f4156c47` (the broken commit), workflow
`.github/workflows/build-iso.yml` - completed **failure**, and its job list comes back empty, which is what an
unparseable workflow file produces. Nothing was lost (the ISO is unpublished and that run could not have produced an
artifact), but a forced patch on a shared branch does reach the runners, and the next person should know that
"reverted and verified" describes the file, not the queue.
