# orion-lang-fill

One prompt in, the model's answer out, unchanged.

**What this is for, and what it is not.** It exists so one language driver can ask a Workers AI model
to fill a single missing string and get the answer back untouched, with a hard daily cap counted before
the model is called. It is not a general-purpose AI proxy: it takes one prompt shape, it refuses
anything that is not a JSON object with a non-empty prompt, it spends nothing on a GET, and the path
segment is the only thing keeping it private. If you found this deployed and want an AI endpoint for
something else, deploy your own with its own cap - do not widen this one. Deployed by the lane that holds the Cloudflare
deploy credential; called by the language driver with nothing but a URL, so no API token ever sits
in a sandbox or a repository.

## Contract

`POST /<FILL_PATH>` with JSON `{"prompt": "...", "max_tokens": 400, "model": "@cf/..."}` returns:

```json
{ "answer": "<the model's response, byte for byte>",
  "raw": { "...": "the binding's whole reply, untouched" },
  "meta": { "model": "...", "max_tokens": 400, "day": "2026-12-17", "used": 12, "cap": 300 } }
```

`GET /<FILL_PATH>` returns `{ok, day, used, cap, remaining}` and spends nothing, so a driver can look
before it starts.

Refusals: `404` wrong path, `405` wrong method, `400` body not a JSON object / prompt not a non-empty
string, `413` prompt over `MAX_PROMPT_CHARS` (refused, never truncated), `429` daily cap spent,
`502` the binding threw.

## What it deliberately does not do

- It does not trim, normalise, escape, re-wrap or otherwise tidy `answer`. A worker that tidied would
  hide exactly the failures the prover in front of it exists to catch.
- It does not retry and does not fall back to another model. A bad answer is the caller's to see.
- It does not judge acceptability. That is the prover's job.

## The cap

`DAILY_CAP` calls per UTC day, counted in KV *before* the model is called, so a timeout or a crash
still spends a slot and the cap errs towards refusing. Worst case at the limits in `wrangler.toml`:
300 calls x (2,000 chars ~= 560 input tokens) = 0.168M input tokens at 4,119 neurons/M = 692, plus
300 x 400 output tokens = 0.12M at 34,868 neurons/M = 4,184. About **4,876 neurons a day**, under
half of the 10,000 free allocation, so a runaway driver cannot spend a free day's quota.

KV increments are not atomic; a handful of calls can slip past the boundary at the same instant.
The gap between 4,876 and 10,000 is the margin that covers it.

## Deploy

```sh
cd workers/lang-fill
npx wrangler kv namespace create LANG_FILL_CAP     # paste the id into wrangler.toml
npx wrangler deploy --var FILL_PATH:$(node -e "console.log(require('crypto').randomBytes(12).toString('hex'))")
```

The path segment is the only thing keeping the worker private; rotating it is changing the var and
redeploying. It is not a money credential: the cap bounds spend whether or not the path leaks.

## Where the address lives

`workers/lang-fill/deploy.json` - written by `.github/workflows/lang-fill-worker.yml` on a successful
deploy and committed through `tools/ci/commit-record.sh`, the same retrying record path the Pages deploys
use. It carries the worker's address, the version id, the run, and whether the fill path came from the
secret or was minted for that run. It does **not** carry the fill path.

The file exists because the workflow used to print the address into its own log and nothing durable kept
it, so this README kept a placeholder and the missing worker looked like a missing deploy. A person reads
the file; `tools/fill.mjs` reads the same file.

## The routes

`--route` names one of two, and nothing else is a route:

- `datum-tr` (the default) - the account's own translation worker, `POST /translate` with m2m100 at about
  0.33 neurons a call. It needs no credential in a sandbox, it takes `product` from the body so the call is
  attributable, and it answers a batch: `{source, target, strings:[...], model, product}` in,
  `{results:[{out, rejected?}], translated}` out. A cell it refuses comes back as `out:null` with a
  `rejected` reason (`unsupported_language`, `untranslated_fragment`, `wrong_script`), and that reason is
  kept with the cell rather than replaced by a generic one.
- `worker` - the ORBIT lang-fill worker, one prompt per call, llama-3.1-8b at about 2.3 neurons, and it
  needs `--path` (the fill path) plus an address from `--url` or `deploy.json`. This is the route to
  switch to when the account's credential can deploy it.

The route label is written into every review row and every spend row, because a route change that is
invisible is what makes a later number unexplainable.

## An allowance is a cell, not a word

`--allow <file>` takes a JSON array of `{lang, key, token, reason}`, and it is honoured only for the cell it
names: a witness found for "build" in Danish does not excuse "build" in Malay. A bare list of words is
refused at startup, because a global word list is exactly how a pack ends up full of English that reads as
translated. An entry with no `lang`/`key` is an error, not a shorthand.

## The driver

```sh
node workers/lang-fill/tools/fill.mjs --path <fill path>            # address read from deploy.json
node workers/lang-fill/tools/fill.mjs --path <fill path> --plan     # what it would send, sends nothing
node workers/lang-fill/tools/fill.mjs --path <fill path> --url https://... --keys 'prog_*' --allow lang/allow.json
```

The driver executes on import - it is a program, not a library - so do not `import()` it to check that it loads:
that runs a fill. Three cells were called that way once, which is why this line exists.

`--redo-refused` retries the cells whose latest verdict was a refusal, for a cell refused for a reason that
has since changed (a loanword that now has a witness). The review keeps both rows: the record is a log.

It refuses rather than guesses: exit 2 when `--path` is missing or is not a hex segment, or when there is
no address in `--url` and none in `deploy.json` (it never builds one from the worker's name, because a
workers.dev address carries an account subdomain no rule here knows). Exit 3 when today has fewer calls
left than the run needs - checked with the GET before a single call is spent. Exit 1 when a call fails
mid-run, keeping everything written so far.

Accepted cells go to `out/batch.json` for `tools/lang_apply.py`; every cell, accepted or refused with the
reason, goes to `out/review.jsonl` marked `machine_derived: true`, and the caller-side spend estimate to
`out/spend.jsonl`. Nothing is written into a language pack by the driver, and `out/` is a run artifact, not
a fixture - it is gitignored.

`batch.json` is rebuilt from the review file at the end of every run rather than from the cells that run
holds, because a run that is killed part-way has already written its accepted cells to the review and a
batch built only from the last process loses them silently.

The prover in `tools/prover.mjs` is the only thing that decides what is acceptable: it refuses an empty
answer, an answer that repeats the English source, one that changes a `{placeholder}`, one that keeps an
English word, one over 4x the source's length, and one that opens with an English lead-in such as
"Here is the translation". It cannot say a translation is good; it can only say this is not one.

## Test

```sh
node --test test/guard.test.mjs
```

```sh
node --test workers/lang-fill/test/guard.test.mjs workers/lang-fill/test/fill.test.mjs
```

Nine tests against the real handler with a fake AI binding and a fake KV, and six against the driver with
a stub worker on loopback. Both conditions the worker exists for are proven able to fail: moving the cap
boundary from `>=` to `>` turns tests 1 and 2 red, and adding a `.trim()` to the answer turns test 4 red.
The driver's own refusals are proven the same way: dropping the remaining-calls check makes the
insufficient-quota test pass a run it should have refused, and replacing the prover's verdict with `ok`
lets an English echo into the batch.

## A batch does not land because it passed

The prover proves shape, not meaning. On 2026-12-17 it passed 36 machine answers for one key, and a person
reading three of them found Arabic rendered as "layout", Japanese as "back-back graphics" and Belarusian as a
sentence about Call of Duty 4. The instruct route then passed 71 more and four of those were wrong in ways no
shape check can see: Greek with a German word inside it, Kurdish in Latin letters in a pack recorded as
non-Latin, Pashto with "sesion", Belarusian with a Latin fragment inside Cyrillic. The only reason the wrong
ones did not ship is that a person read them.

So writing a batch into the packs is `tools/apply.mjs`, and it enforces the reading rather than trusting it:

```sh
node workers/lang-fill/tools/apply.mjs --batch out/batch.json --review out/review.jsonl \
     --read latin="<who read it>" --read arabic="<who read it>" [--dry-run]
```

It classifies each answer's script family (Latin, Cyrillic, Greek, Arabic, Hebrew, Devanagari, Thai, Han, Kana,
Hangul, other) and writes a cell only when a person has been named for that family. A family with no `--read`
is written as a gap: the cell keeps its English, the count does not move, and the held-back cells are listed in
`out/gaps.json` for the commit message. Exit 1 means some cells were held back, which is a state of the tree,
not a crash.

The commit that lands a batch names which families were read and by whom. If a family was written and nobody
read it, it goes in with the gap recorded and the count unchanged, never silently.

A reader's name is not the whole record: the scope of the reading is. `--read latin="<who>"` records who
looked, and the commit says what kind of reading it was - a native speaker, or a reading for script and sense
by someone who can tell that a sentence means what its English says but cannot tell a native ear from a correct
one. On 2026-12-17 the reading of this key was recorded as "Instinct, script and sense, not native" so that
nobody later reads it as a native review.

That batch is also the measurement of what the prover is worth: of 29 answers it accepted 4 and was wrong
about all 4 (a Latin fragment inside a Cyrillic word, a German word inside Greek, Latin letters inside Pashto,
and Kurdish that is not Kurdish), and it refused 25 of which 7 were good. It is not a filter. It is a first
pass, and the reading is the check.
