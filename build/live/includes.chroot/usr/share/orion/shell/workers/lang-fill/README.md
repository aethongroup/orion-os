# The language fill driver

Fills the cells of ORBIT's language packs that are still English, one batch at a time, through the prover,
over the account's own translation worker. It is the tool the ISO fill runs.

**There is no door here any more.** This directory also held `src/` - a Worker that took one prompt and
returned the model's answer untouched, gated by GitHub OIDC and capped per day in KV - with its
`wrangler.toml`, its deploy workflow and its own two tests. That door never answered: a 404 error 1042, a
placeholder KV id and no secret. No fill ever ran through it, because the driver's default route has been
`datum-tr` since it was written. The door was removed on 2026-12-28. The routes below are what remains, and
both are the translation worker this fleet already calls.

## Routes

`tools/routes.mjs` is the one place a route is chosen and the only place that knows each route's wire shape.

| `--route` | endpoint | model | about, per call | when |
| --- | --- | --- | --- | --- |
| `datum-tr` (default) | `POST /translate` | m2m100 | 0.33 neurons | bulk cells |
| `instruct` | `POST /translate-instruct` | llama-3.3-70b | 4.8 neurons | the cells where a glossary earns its price |

An unknown route is a stop, not a fallback: a name nobody recognises must not quietly become the expensive
one or the cheap one.

## Running it

```
node workers/lang-fill/tools/fill.mjs --route datum-tr --plan          # which cells, and what it would cost
node workers/lang-fill/tools/fill.mjs --route datum-tr --max-cells 200 # fill a slice
node workers/lang-fill/tools/apply.mjs --in workers/lang-fill/out      # write the accepted cells
```

Every call carries the product so the spend is attributable. A cell refused twice is not retried on every
run; `--redo-refused` asks again. `tools/apply.mjs` writes a script family with no named reader as a gap
rather than a translation, and that rule is not to be bent for a short set.

## What the prover is for

`tools/prover.mjs` judges an answer before it is written: a cell that comes back as its own English source,
or as a sentence in a script the locale does not write, or with a format token missing, is refused rather
than shipped. It is the reason a fill can be run at bulk price: the cheap route is allowed to be wrong, and
the prover is what stops a wrong answer becoming a pack.

## The tests

`test/` holds the driver's cases - `fill`, `prover`, `refuse`, `stale` - and the fixtures under
`test/fixtures/`. `.github/workflows/lang-fill-tests.yml` finds every test file rather than naming them, so
it runs whatever is here.
