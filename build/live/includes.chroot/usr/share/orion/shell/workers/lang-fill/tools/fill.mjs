#!/usr/bin/env node
// Fill the cells of the ORBIT language packs that are still English, one worker call each, through the prover.
//
//   node workers/lang-fill/tools/fill.mjs --path <fill path> [--url <address>] [--keys prog_no_registry]
//        [--allow <file>] [--out <dir>] [--plan] [--max-cells N] [--record workers/lang-fill/deploy.json]
//   node workers/lang-fill/tools/fill.mjs --stale [--pending tools/stale-copy-pending.json] --keys 'icf_*'
//
// Two kinds of debt, and they need two different tests.
//   By default a cell is wholly English: either the pack's value IS the English value, or the pack does not
//   carry the key at all and the interface draws the English sentence anyway. Both are the same debt and both
//   are selected; the run line counts them apart, because an absent key is the debt a newly added string
//   arrives with and an echoed one is the debt an older fill left behind. Until 2026-12-24 the absent case was
//   skipped without a count, so a run asked for the newest keys answered "no wholly-English cell matches" -
//   the one run that had to see them could not. --stale is the other debt: the key has a translation, but it is
//   the sentence that was corrected in English, and tools/stale-copy-pending.json holds the hash of the value
//   that was replaced. A stale cell is one whose pack value still hashes to that recorded value. A row that
//   is still listed but whose pack value has changed is already clear and is skipped - a mode that
//   re-translates a cell nobody asked for is worse than no mode. Same prover, same review rows, same batch;
//   only the question that picks the cells is different.
//
// Two values it will not invent:
//   the fill path  an argument, and only an argument. It is the capability that keeps the worker private,
//                  it is not in this repository, and a guessed one answers 404 by design - which looks
//                  exactly like a broken worker, so the driver refuses instead of trying.
//   the address    --url, or the deployed address recorded by lang-fill-worker.yml in the record file.
//                  Never built from the worker's name: a workers.dev address carries an account subdomain
//                  that no rule in this repo knows.
//
// A refusal is exit 2 with the reason on stderr. Nothing is written into a language pack here: the accepted
// cells land in <out>/batch.json for tools/lang_apply.py, and every cell - accepted or refused, with the
// reason - lands in <out>/review.jsonl marked machine-derived, for a person to read.
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { verdict } from './prover.mjs';
import { resolveRoute, bodyFor, answerFrom, rejectionFrom, spendRow } from './routes.mjs';

const KNOWN = new Set(['--path', '--url', '--keys', '--allow', '--out', '--plan', '--max-cells', '--record', '--help', '--route', '--product', '--budget', '--redo-refused', '--stale', '--pending']);
const argv = process.argv.slice(2);
const unknown = argv.filter((a) => a.startsWith('--') && !KNOWN.has(a.split('=')[0]));
if (unknown.length) {
  console.error(`fill: unknown flag(s): ${unknown.join(', ')}. It knows ${[...KNOWN].join(', ')}.`);
  process.exit(2);
}
const opt = (k, d = '') => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const has = (k) => argv.includes('--' + k);
if (has('help')) {
  console.log('usage: fill.mjs --path <fill path> [--url <address>] [--keys k1,k2|prefix*] [--allow file] [--out dir] [--plan] [--max-cells N] [--record file] [--stale [--pending file]]');
  process.exit(0);
}

const refuse = (why) => { console.error('fill: ' + why); process.exit(2); };

const ROUTE = resolveRoute(opt('route'));
const PRODUCT = opt('product', 'orion-lang-fill');
const BUDGET = Number(opt('budget', '5000')) || 5000;
const RECORD = opt('record', path.join('workers', 'lang-fill', 'deploy.json'));

/* The worker route carries a capability in its path; the datum-tr route carries none. Neither address is
   invented: the worker's comes from --url or from the record the deploy workflow commits, and datum-tr's
   from the route table, which is the address its other callers already use. */
let ADDRESS = opt('url') || ROUTE.base || '';
let addressFrom = opt('url') ? '--url' : 'the route table';
let FILL_PATH = '';
if (ROUTE.kind === 'worker') {
  FILL_PATH = opt('path');
  if (!FILL_PATH) refuse('no --path. The worker route needs the fill path: a 12-byte hex segment held as the LANG_FILL_PATH secret. It is never read from a file here and there is no default.');
  if (!/^[0-9a-f]{16,64}$/i.test(FILL_PATH)) refuse(`--path is not a hex fill path (${FILL_PATH.length} characters). Pass the segment alone, not the whole address.`);
  if (!opt('url')) {
    let rec = null;
    try { rec = JSON.parse(fs.readFileSync(RECORD, 'utf8')); } catch { rec = null; }
    if (!rec || !rec.url) {
      refuse(`no address: pass --url, or record one first. ${RECORD} does not exist or carries no "url". It is written by .github/workflows/lang-fill-worker.yml on a successful deploy; the workflow's log is not a place to read it from.`);
    }
    ADDRESS = String(rec.url);
    addressFrom = RECORD;
  }
}
// https, or http on this machine only: the tests drive a stub route on 127.0.0.1, and a rule that had to be
// loosened to test the real path is a rule nobody would test.
const LOOPBACK = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(ADDRESS);
if (!LOOPBACK && !/^https:\/\/[A-Za-z0-9.-]+(:\d+)?(\/|$)/.test(ADDRESS)) refuse(`the address is not an https address: ${ADDRESS}`);
const ENDPOINT = ADDRESS.replace(/\/+$/, '') + ROUTE.endpoint + (ROUTE.kind === 'worker' ? '/' + FILL_PATH : '');

const ROOT = process.cwd();
const OUT = opt('out', path.join('workers', 'lang-fill', 'out'));
const KEYS = opt('keys', 'prog_no_registry').split(',').map((s) => s.trim()).filter(Boolean);
const MAX_CELLS = Number(opt('max-cells', '0')) || 0;

/* An allowance is a cell, not a word. The file is a list of {lang, key, token, reason}; a bare token is
   refused rather than honoured, because a global word list is exactly how "build" and "apps" become
   "translated" in every language that kept them. */
let allow = [];
const allowFile = opt('allow');
if (allowFile) {
  let raw;
  try { raw = JSON.parse(fs.readFileSync(allowFile, 'utf8')); } catch (e) { refuse(`--allow ${allowFile} could not be read: ${e.message}`); }
  const list = Array.isArray(raw) ? raw : raw.tokens || raw.loans || [];
  const unscoped = list.filter((e) => typeof e === 'string' || !e || !e.lang || !e.key || !e.token);
  if (unscoped.length) {
    refuse(`--allow ${allowFile} has ${unscoped.length} entr${unscoped.length === 1 ? 'y' : 'ies'} with no lang and key. An allowance is a cell, not a word: name the pack and the key the evidence was found in.`);
  }
  allow = list.map((e) => ({ lang: e.lang, key: e.key, token: e.token }));
}

/* ---- which cells ----
   Default mode: a cell is wholly English when the pack's value is the English value.
   --stale mode: a cell is stale when its pack value still hashes to the value the pending file recorded as
   replaced. The hash function is the one tools/check-stale-copy.mjs uses - a second arithmetic here would
   make the gate and the driver disagree about what "still pending" means. */
const en = JSON.parse(fs.readFileSync(path.join(ROOT, 'lang', 'en.json'), 'utf8'));
const matches = (key) => KEYS.some((k) => (k.endsWith('*') ? key.startsWith(k.slice(0, -1)) : key === k));
const cells = [];
const STALE = has('stale');
const PENDING = opt('pending', path.join(ROOT, 'tools', 'stale-copy-pending.json'));
const skipped = { clear: 0, missing: 0, unreadable: 0, absent: 0, done: 0 };
const h = (s) => crypto.createHash('sha256').update(String(s), 'utf8').digest('hex').slice(0, 16);
if (STALE) {
  let doc;
  try { doc = JSON.parse(fs.readFileSync(PENDING, 'utf8')); } catch (e) { refuse(`--stale needs ${PENDING} and it could not be read: ${e.message}`); }
  const rows = Array.isArray(doc) ? doc : doc.rows || [];
  if (!rows.length) refuse(`${PENDING} carries no rows - nothing to fill, and a run that fills nothing is not a pass`);
  const packs = new Map();
  for (const r of rows) {
    if (!r || !r.locale || !r.key || !r.old) { skipped.unreadable++; continue; }
    if (!matches(r.key)) continue;
    if (typeof en[r.key] !== 'string') { skipped.missing++; continue; }
    if (!packs.has(r.locale)) {
      let p = null;
      try { p = JSON.parse(fs.readFileSync(path.join(ROOT, 'lang', r.locale + '.json'), 'utf8')); } catch { p = null; }
      packs.set(r.locale, p);
    }
    const pack = packs.get(r.locale);
    if (!pack) { skipped.missing++; continue; }
    const now = pack[r.key];
    if (typeof now !== 'string') { skipped.missing++; continue; }
    // Already correct - or changed by someone else. The row is still listed; the cell is not owed.
    if (h(now) !== String(r.old)) { skipped.clear++; continue; }
    cells.push({ lang: r.locale, key: r.key, source: en[r.key], stale: String(r.old) });
  }
} else {
  for (const file of fs.readdirSync(path.join(ROOT, 'lang')).sort()) {
    if (!file.endsWith('.json') || file === 'en.json' || file === 'index.json') continue;
    const code = file.slice(0, -5);
    const pack = JSON.parse(fs.readFileSync(path.join(ROOT, 'lang', file), 'utf8'));
    for (const key of Object.keys(en)) {
      if (!matches(key)) continue;
      if (typeof pack[key] !== 'string') {
        // The pack does not carry the key, so the interface draws the English sentence: a gap a reader sees,
        // and the same debt as an echoed value. It is selected, and marked so the batch says which kind it was.
        cells.push({ lang: code, key, source: en[key], absent: true });
        skipped.absent++;
        continue;
      }
      if (pack[key].trim() !== en[key].trim()) { skipped.done++; continue; }
      cells.push({ lang: code, key, source: en[key] });
    }
  }
}
if (!cells.length) {
  refuse(STALE
    ? `no stale cell matches ${KEYS.join(', ')} in ${PENDING} - ${skipped.clear} listed row(s) are already clear, ${skipped.missing} name a pack or a key that is not there, ${skipped.unreadable} are unreadable. Nothing to fill, and a run that fills nothing is not a pass`
    : `no cell matches ${KEYS.join(', ')} - ${skipped.done} pack(s) already carry a translation, ${skipped.absent} are absent, ${skipped.missing} name a pack or key that is not there. Nothing to fill, and a run that fills nothing is not a pass`);
}

const nameOf = (code) => { try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) || code; } catch { return code; } };
const promptFor = (cell) => [
  `Translate one interface string of a desktop system from English into ${nameOf(cell.lang)} (language code ${cell.lang}).`,
  'Answer with the translation only: no quotes, no explanation, no English words, no notes.',
  'Keep every placeholder exactly as written, for example {name} or %s.',
  'The string:',
  cell.source,
].join('\n');
/* The route's own published rate is the estimate, because it is the number the booking uses: a second
   arithmetic that disagreed with the spend row would make the two unexplainable against each other. */
const estimate = cells.length * ROUTE.neuronsPerCall;

fs.mkdirSync(OUT, { recursive: true });
const reviewPath = path.join(OUT, 'review.jsonl');
/* Which cells are done. By default any verdict is done: a cell refused once is not retried on every run,
   because the reason (an unsupported language, a fragment the route will not translate) does not change by
   asking again. --redo-refused retries the cells whose latest verdict was a refusal, which is how a cell
   refused for a reason that has since changed - a loanword that now has a witness - gets its second attempt.
   The review keeps both rows: the record is a log, not a state. */
const done = new Set();
if (fs.existsSync(reviewPath)) {
  const latest = new Map();
  for (const line of fs.readFileSync(reviewPath, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line);
      latest.set(row.lang + '|' + row.key, row.verdict);
    } catch { /* a broken line is not a done cell */ }
  }
  for (const [cell, v] of latest) if (!(has('redo-refused') && v === 'refused')) done.add(cell);
}
let todo = cells.filter((c) => !done.has(c.lang + '|' + c.key));
if (MAX_CELLS > 0) todo = todo.slice(0, MAX_CELLS);

/* ---- what is left today, read before a single call is spent ---- */
let usage = null;
try {
  const res = await fetch(ROUTE.kind === 'worker' ? ENDPOINT : ADDRESS.replace(/\/+$/, '') + ROUTE.health, { method: 'GET' });
  const body = await res.text();
  if (res.status !== 200) {
    refuse(`the route answered ${res.status} to a health read: ${body.slice(0, 200)}. ${ROUTE.kind === 'worker' ? 'A 404 means the address or the fill path is wrong' : 'The translation worker answers GET /health'}; nothing was spent.`);
  }
  usage = JSON.parse(body);
} catch (e) {
  refuse(`the route could not be reached at ${ADDRESS}: ${e.message}`);
}
if (ROUTE.kind === 'worker' && (!usage || typeof usage.remaining !== 'number')) refuse(`the usage read returned no remaining count: ${JSON.stringify(usage).slice(0, 200)}`);

console.log(STALE
  ? `fill: ${cells.length} stale cell(s) from ${PENDING} for ${KEYS.join(', ')}, ${todo.length} still to do, ${skipped.clear} listed row(s) already clear, ${skipped.missing} naming a missing pack or key`
  : `fill: ${cells.length} wholly-English cell(s) for ${KEYS.join(', ')} (${skipped.absent} of them a key the pack does not carry, ${cells.length - skipped.absent} an echoed value), ${todo.length} still to do`);
console.log(`fill: route ${ROUTE.label}; address from ${addressFrom}`);
if (ROUTE.kind === 'worker') console.log(`fill: today ${usage.used}/${usage.cap} used, ${usage.remaining} left`);
console.log(`fill: estimated ${Math.round(estimate)} neurons for ${cells.length} call(s), ${ROUTE.neuronsPerCall} per call at the route's published rate`);
if (has('plan')) {
  console.log('fill: --plan, so nothing was sent');
  process.exit(0);
}
if (ROUTE.kind === 'worker' && usage.remaining < todo.length) {
  console.error(`fill: ${todo.length} call(s) needed and ${usage.remaining} left today. Nothing was sent; run again after 00:00 UTC or raise the cap.`);
  process.exit(3);
}
/* The worker route has its own cap; this route has none, so the day's allocation is protected here. The
   free allocation is 10,000 neurons and it resets at 00:00 UTC, which is why a run started just after
   midnight spends the fresh day rather than the tail of this one. */
if (estimate > BUDGET) {
  console.error(`fill: this run is estimated at ${Math.round(estimate)} neurons and the budget is ${BUDGET}. Nothing was sent; raise it with --budget if that is what you mean to spend.`);
  process.exit(3);
}

/* ---- one call per cell, the answer judged by the prover, nothing written into a pack ---- */
const batch = {};
let accepted = 0, refusedCount = 0;
for (const cell of todo) {
  let answer = null, routeRejection = '';
  try {
    const payload = bodyFor(ROUTE, cell, { product: PRODUCT, prompt: promptFor(cell) });
    let res = null, body = '';
    // A rate limit is waited out, twice, and then reported as a refusal for that cell rather than as a
    // broken run: the route is shared with other lanes and a 429 is it saying so.
    for (let attempt = 0; attempt < 3; attempt++) {
      res = await fetch(ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
      body = await res.text();
      if (res.status !== 429) break;
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
    }
    if (res.status === 429) {
      answer = null;
    } else if (res.status !== 200) {
      console.error(`fill: the route answered ${res.status} at ${cell.lang}/${cell.key}: ${body.slice(0, 200)}`);
      console.error(`fill: stopping with ${accepted} accepted and ${refusedCount} refused; the review file keeps every cell so far.`);
      process.exit(1);
    } else {
      const j = JSON.parse(body);
      answer = answerFrom(ROUTE, j);
      routeRejection = rejectionFrom(ROUTE, j);
    }
  } catch (e) {
    console.error(`fill: ${cell.lang}/${cell.key} could not be called: ${e.message}`);
    process.exit(1);
  }
  const v = routeRejection
    ? { ok: false, reason: `the route rejected it: ${routeRejection}` }
    : verdict(cell.source, answer, { allow, lang: cell.lang, key: cell.key });
  const row = {
    lang: cell.lang, key: cell.key, source: cell.source,
    answer: answer === null ? null : answer,
    verdict: v.ok ? 'accepted' : 'refused', reason: v.reason,
    machine_derived: true, model: ROUTE.model, route: ROUTE.label, at: new Date().toISOString(),
  };
  // A stale row says which value it replaces, so a person reading the review can see what changed rather
  // than having to hold the pending file open beside it.
  if (cell.stale) { row.stale = true; row.replaced = cell.stale; }
  fs.appendFileSync(reviewPath, JSON.stringify(row) + '\n');
  if (v.ok) { accepted++; (batch[cell.lang] ||= {})[cell.key] = answer; }
  else { refusedCount++; console.log(`fill: refused ${cell.lang}/${cell.key}: ${v.reason}`); }
}
/* The batch is rebuilt from the review file, not from this run's accepted cells. A run that is killed
   part-way has already written its accepted cells to the review, and a batch built only from what the last
   process held loses them silently - which is exactly what happened on the first run of this family: 34
   accepted cells in the review, 17 in the batch. The review is the record; the batch is a view of it. */
const batchFromReview = {};
if (fs.existsSync(reviewPath)) {
  for (const line of fs.readFileSync(reviewPath, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    let row; try { row = JSON.parse(line); } catch { continue; }
    if (row.verdict !== 'accepted') continue;
    if (!KEYS.some((k) => (k.endsWith('*') ? row.key.startsWith(k.slice(0, -1)) : row.key === k))) continue;
    (batchFromReview[row.lang] ||= {})[row.key] = row.answer;
  }
}
fs.writeFileSync(path.join(OUT, 'batch.json'), JSON.stringify(batchFromReview, null, 1) + '\n');
// The spend is booked at the call site, as a caller-side estimate, in the same file the review lives in.
fs.appendFileSync(path.join(OUT, 'spend.jsonl'), JSON.stringify(spendRow(ROUTE, todo.length, { product: PRODUCT })) + '\n');
fs.writeFileSync(path.join(OUT, 'run.json'), JSON.stringify({
  keys: KEYS, route: ROUTE.label, product: PRODUCT,
  mode: STALE ? 'stale' : 'english',
  ...(STALE ? { pending: PENDING, cleared: skipped.clear, missing: skipped.missing }
    : { absent: skipped.absent, echoed: cells.length - skipped.absent, already_translated: skipped.done }),
  batch_cells: Object.values(batchFromReview).reduce((n, o) => n + Object.keys(o).length, 0),
  cells: cells.length, attempted: todo.length, accepted, refused: refusedCount,
  address_from: addressFrom, used_before: usage.used, cap: usage.cap,
  review: reviewPath, batch: path.join(OUT, 'batch.json'), at: new Date().toISOString(),
}, null, 1) + '\n');
console.log(`fill: ${accepted} accepted, ${refusedCount} refused. batch: ${path.join(OUT, 'batch.json')} review: ${reviewPath}`);
