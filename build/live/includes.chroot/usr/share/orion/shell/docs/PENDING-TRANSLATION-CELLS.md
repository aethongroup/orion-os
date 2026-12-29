# The translation cells that are waiting, and what they are waiting for

## The fact

Two fills were planned behind `workers/lang-fill`: the ORION ISO fill, **3,216 cells**, and the FORGE
privacy fill, **384 cells**. Neither has run, and neither is waiting on that worker any more, because
the worker is gone.

It was removed on 2026-12-29 along with its test workflow. It had never been able to run: the deployed
route answered `404` error `1042` on every path, the committed `wrangler.toml` still carried
`id = REPLACE_WITH_KV_NAMESPACE_ID`, and `LANG_FILL_PATH` was not set on `orion-os`. No fill ever went
through it. Deploying it now would have built a second door to a room the fleet already walks into by
the other one.

## What the cells wait on now

Both fills go through **`datum-tr`**, the route the language lane actually calls: `m2m100` for bulk, and
the instruct route where a glossary earns its price.

What they are waiting for is the **Workers AI allocation** - the account's own daily allowance - not a
door that does not exist. That is a real limit and it moves on its own schedule. A queue blocked on a
limit is honest; a queue blocked on a worker that was never deployed is a story.

## The numbers are kept

3,216 and 384 are real cells that still need translating. Nothing about the removal reduces them, and
nothing here should be read as "done". The only thing that changed is what they are waiting for.

A person who finds these cells untranslated later should find this page, not a task list: the count is
in the repository because that is where it will be looked for.
