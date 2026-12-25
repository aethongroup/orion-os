#!/usr/bin/env node
/* Fill FORGE's four privacy sentences in the packs that fall back to English, one pack at a time, and say
 * per pack what landed.
 *
 * WHY INDEXES AND NOT KEYS. These packs key their strings by the English sentence, and the privacy line is
 * a 400-character sentence. Asking a model to echo a 400-character key back byte for byte invites a typo in
 * the key, which silently creates a string nothing reads. So the prompt numbers the lines and the answer is
 * mapped back by number; the pack key is written from the queue, never from the model's echo.
 *
 * WHAT IT WILL NOT DO. It will not fill Arabic - ar.json already carries these four in Arabic, hand-written,
 * and a machine sentence there would be a wrong string. It will not write a pack part-English: a pack is
 * written only with the cells it actually got, and a pack that got nothing is named and fails the run.
 *
 * THE DOOR. LANG_FILL_PATH is set on this repository and nowhere else, so this runs here, in a dispatched
 * workflow, and never in a sandbox: --door or LANG_FILL_DOOR, never a credential in a file. A 429 stops the
 * run for the day; the cap is counted before the model is called, so retrying a spent cap only burns
 * tomorrow's first calls.
 *
 * IT WRITES NOTHING IT DOES NOT OWN. It fills packs in a checkout of aethon-desktop passed as --langdir, and
 * the workflow turns the result into a patch against that repository. The packs are that lane's to land.
 *
 * Usage:
 *   node build/forge-privacy-fill.mjs --dry-run
 *   node build/forge-privacy-fill.mjs --code af --langdir aethon/forge-desk-src/app/i18n
 *   node build/forge-privacy-fill.mjs --all --langdir aethon/forge-desk-src/app/i18n
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const has = (k) => args.includes('--' + k);
const QUEUE = opt('queue', 'build/forge-privacy-queue.json');
const LANGDIR = opt('langdir', 'aethon/forge-desk-src/app/i18n');
const DOOR = opt('door', process.env.LANG_FILL_DOOR || '');
const MODEL = opt('model', '@cf/meta/llama-3.1-8b-instruct');
const DRY = has('dry-run');
const ALL = has('all');
const CODE = opt('code', '');

if (!DRY && !DOOR) {
  console.error('no door: nothing was sent. Pass --door or set LANG_FILL_DOOR; in the workflow that value comes from the repository secret LANG_FILL_PATH, so an absent one here means the secret was not injected into this step.');
  process.exit(3);
}
if (!DRY && !ALL && !CODE) { console.error('choose a pack with --code, or --all, or --dry-run'); process.exit(3); }

const queue = JSON.parse(readFileSync(QUEUE, 'utf8'));
const codes = ALL ? Object.keys(queue).sort() : (CODE ? [CODE] : Object.keys(queue).sort().slice(0, 1));
if (CODE && !queue[CODE]) { console.error(`pack ${CODE} is not in the queue (nothing owed, or a typo)`); process.exit(3); }

/* One line per cell, numbered. The model answers with numbers; the pack gets the queue's keys. */
function promptFor(code, keys) {
  return [
    `Translate these ${keys.length} English sentences into the language with the ISO code "${code}".`,
    'Reply with a JSON object only, no prose and no code fence, mapping each number as a string to its translation.',
    'Keep the contrast in each sentence: what is NOT sent, and what IS sent. Keep it two clauses, in the same order.',
    'Do not translate the product names DATUM and Forge, and do not translate the URL datumhq.pages.dev.',
    'Keep any placeholder such as {n} exactly as it is.',
    '',
    ...keys.map((k, i) => `${i + 1}. ${k}`),
    '',
    'JSON object now:'
  ].join('\n');
}

function parseAnswer(answer) {
  let t = String(answer || '').trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) t = fence[1].trim();
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b <= a) return {};
  try { const o = JSON.parse(t.slice(a, b + 1)); return o && typeof o === 'object' ? o : {}; } catch { return {}; }
}

const table = [];
let stopped = null;

for (const code of codes) {
  const keys = queue[code] || [];
  if (code === 'ar') { table.push({ code, owed: keys.length, got: 0, note: 'refused: the Arabic is hand-written' }); continue; }
  if (!keys.length) { table.push({ code, owed: 0, got: 0, note: 'nothing owed' }); continue; }
  const file = join(LANGDIR, code + '.json');
  if (!existsSync(file)) { table.push({ code, owed: keys.length, got: 0, note: 'no such pack file' }); continue; }

  const raw = readFileSync(file, 'utf8');
  const pack = JSON.parse(raw);
  if (DRY) {
    const p = promptFor(code, keys);
    table.push({ code, owed: keys.length, got: 0, note: `dry run: prompt ${p.length} chars for ${keys.length} cell(s)` });
    continue;
  }
  if (stopped) { table.push({ code, owed: keys.length, got: 0, note: `stopped: ${stopped}` }); continue; }

  let res, body;
  try {
    res = await fetch(DOOR, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: promptFor(code, keys), max_tokens: 400, model: MODEL }) });
  } catch (e) { stopped = `transport: ${e.message}`; table.push({ code, owed: keys.length, got: 0, note: `stopped: ${stopped}` }); continue; }
  if (res.status === 429) { stopped = 'the daily cap is spent (429) - stopped for the day, no retry'; table.push({ code, owed: keys.length, got: 0, note: `stopped: ${stopped}` }); continue; }
  if (!res.ok) { stopped = `http ${res.status}`; table.push({ code, owed: keys.length, got: 0, note: `stopped: ${stopped}` }); continue; }
  try { body = await res.json(); } catch { table.push({ code, owed: keys.length, got: 0, note: 'the answer was not JSON' }); continue; }

  const got = parseAnswer(body.answer);
  let n = 0;
  for (let i = 0; i < keys.length; i++) {
    const v = got[String(i + 1)];
    if (typeof v === 'string' && v.trim()) { pack[keys[i]] = v.trim(); n++; }
  }
  if (n) {
    /* The four keys are machine work and say so, in the pack's own metadata block. `_meta` is metadata: the
     * gates skip `_`-prefixed keys, so this records provenance without inventing an interface key. */
    const meta = pack._meta && typeof pack._meta === 'object' ? pack._meta : (pack._meta = {});
    /* The record names the model and the date and how many cells this fill wrote. It does not repeat the
     * sentences: they are already in the pack, and a 400-character key copied into metadata 96 times is
     * noise in a patch a person has to read. */
    const prev = meta.machine_fill && typeof meta.machine_fill === 'object' ? meta.machine_fill : {};
    meta.machine_fill = { model: MODEL, date: new Date().toISOString().slice(0, 10), cells: (Number(prev.cells) || 0) + n };
    /* THE PACK KEEPS ITS OWN ORDER. Re-sorting the keys rewrote every line of every pack - 40,000 changed
     * lines to carry 384 cells - and a patch nobody can read is a patch nobody checks. JSON.parse keeps the
     * file's order, so writing it back touches only the cells that changed. */
    writeFileSync(file, JSON.stringify(pack, null, 1), 'utf8');
  }
  table.push({ code, owed: keys.length, got: n, note: '' });
}

const w = Math.max(4, ...table.map((r) => r.code.length));
console.log(`${DRY ? 'DRY RUN - nothing sent, nothing written' : 'FILL'}  ${table.length} pack(s)`);
console.log(`${'pack'.padEnd(w)}  owed  got  note`);
for (const r of table) console.log(`${r.code.padEnd(w)}  ${String(r.owed).padStart(4)}  ${String(r.got).padStart(3)}  ${r.note}`);
const owed = table.reduce((n, r) => n + r.owed, 0), got = table.reduce((n, r) => n + r.got, 0);
console.log(`TOTAL  owed ${owed}  got ${got}  packs ${table.length}  zero ${table.filter((r) => r.owed > 0 && r.got === 0).length}`);
if (DRY) process.exit(0);
if (stopped && /429/.test(stopped)) { console.log(`STOPPED: ${stopped}`); process.exit(3); }
const short = table.filter((r) => r.got < r.owed);
if (short.length) { console.log(`FAIL: ${short.length} pack(s) took fewer cells than they owed: ${short.map((r) => r.code).join(', ')}`); process.exit(1); }
console.log('OK: every pack took every cell it owed');
