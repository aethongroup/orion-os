#!/usr/bin/env node
/* Fill one slice of the language queue through the fill door, and say per pack what landed.
 *
 * The door (workers/lang-fill) takes one prompt and returns the model's answer byte for byte, with a
 * hard daily cap counted before the model is called. This script does the part the door refuses to do:
 * it slices the queue, keeps each prompt under the door's character limit, parses the answer, merges it
 * into the pack, and counts per pack. It never retries a 429 - a 429 means the day's cap is spent.
 *
 * THE COUNTS ARE THE POINT. A pack that took zero cells is printed as zero and the process exits
 * non-zero, because a fill that returns 200 and translates nothing is the failure this is here to catch.
 *
 * Arabic is never filled from here. The interface Arabic is hand-written; a machine sentence would be a
 * wrong string, which is worse than an English one. ar.json is refused by name.
 */
import fs from 'node:fs';
import path from 'node:path';

/* A flag with no value (--dry-run) must not swallow the next flag: read a value only when the token
   after it does not itself start with --. Getting this wrong silently changed the slice size. */
const args = new Map();
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (!a.startsWith('--')) continue;
  const k = a.replace(/^--/, '');
  const next = process.argv[i + 1];
  if (next !== undefined && !next.startsWith('--')) { args.set(k, next); i++; } else args.set(k, true);
}
const QUEUE = args.get('queue') || 'build/lang-fill-queue.json';
const LANGDIR = args.get('langdir') || 'build/live/includes.chroot/usr/share/orion/shell/lang';
const SLICE = Number(args.get('slice') ?? 0);
const SIZE = Number(args.get('size') ?? 8);
const DOOR = args.get('door') || process.env.LANG_FILL_DOOR || '';
const MODEL = args.get('model') || '@cf/meta/llama-3.1-8b-instruct';
const DRY = args.has('dry-run');
const PROMPT_MAX = 1800;        /* the door refuses over MAX_PROMPT_CHARS; stay under it */
const CHUNK = Number(args.get('chunk') ?? 18); /* cells per call, sized to max_tokens 400 */

if (!Number.isInteger(SLICE) || SLICE < 0) { console.error('slice must be a non-negative integer'); process.exit(3); }
if (!Number.isInteger(SIZE) || SIZE < 1) { console.error('size must be a positive integer'); process.exit(3); }
if (!DRY && !DOOR) { console.error('no door: set LANG_FILL_DOOR or pass --door'); process.exit(3); }

const queue = JSON.parse(fs.readFileSync(QUEUE, 'utf8'));
const en = JSON.parse(fs.readFileSync(path.join(LANGDIR, 'en.json'), 'utf8'));
const packs = Object.keys(queue).sort();
const slice = packs.slice(SLICE * SIZE, SLICE * SIZE + SIZE);
if (!slice.length) { console.error(`slice ${SLICE} of ${SIZE} is past the queue's ${packs.length} packs`); process.exit(3); }

const table = [];   /* {pack, owed, filled, note} */
let stopped = null; /* a 429 or a transport failure: the rest of the slice is not attempted */

function chunks(keys) {
  const out = []; let cur = [];
  for (const k of keys) {
    const probe = cur.concat([k]);
    const len = probe.map((x) => `${x} = ${en[x] ?? ''}`).join('\n').length;
    if (cur.length && (probe.length > CHUNK || len > PROMPT_MAX)) { out.push(cur); cur = [k]; } else cur = probe;
  }
  if (cur.length) out.push(cur);
  return out;
}

function promptFor(pack, keys) {
  return [
    `Translate into the language with the ISO code "${pack}". Reply with a JSON object only: no prose, no code fence.`,
    'Every key below is a key of the object. Each value is the English text to translate. Keep any {placeholders}, %s, HTML tags and trailing punctuation exactly as they are. Keep the value short - it is a button, label or one-line message.',
    '',
    ...keys.map((k) => `${k} = ${en[k] ?? ''}`),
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
  try { const o = JSON.parse(t.slice(a, b + 1)); return o && typeof o === 'object' ? o : {}; }
  catch { return {}; }
}

for (const pack of slice) {
  const owed = queue[pack] || [];
  const file = path.join(LANGDIR, `${pack}.json`);
  if (pack === 'ar') { table.push({ pack, owed: owed.length, filled: 0, note: 'refused: Arabic is hand-written' }); continue; }
  if (!owed.length) { table.push({ pack, owed: 0, filled: 0, note: 'nothing owed' }); continue; }
  const pack0 = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  let filled = 0, note = '';
  for (const keys of chunks(owed)) {
    if (stopped) { note = `stopped: ${stopped}`; break; }
    const prompt = promptFor(pack, keys);
    if (DRY) { note = `dry run: first call is ${prompt.length} chars for ${keys.length} cell(s)`; break; }
    let res, body;
    try {
      // THE DOOR PROVES WHO IS CALLING. The caller's identity is a GitHub Actions OIDC token minted for this run,
      // verified by the Worker against GitHub's own keys - not a path segment, which is not authentication and
      // needed a copy of itself in a second place to be usable.
      const auth = process.env.LANG_FILL_OIDC || '';
      if (!auth && !DRY) { console.error('no OIDC token: set LANG_FILL_OIDC to the run\'s id token, or the door will refuse with no_token'); process.exit(3); }
      res = await fetch(DOOR, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${auth}` }, body: JSON.stringify({ prompt, max_tokens: 400, model: MODEL }) });
    } catch (e) { stopped = `transport: ${e.message}`; note = `stopped: ${stopped}`; break; }
    if (res.status === 429) { stopped = 'the daily cap is spent (429) - stopped for the day, no retry'; note = `stopped: ${stopped}`; break; }
    if (!res.ok) { stopped = `http ${res.status}`; note = `stopped: ${stopped}`; break; }
    try { body = await res.json(); } catch { note = 'answer was not JSON'; continue; }
    const got = parseAnswer(body.answer);
    for (const k of keys) {
      const v = got[k];
      if (typeof v === 'string' && v.trim()) { pack0[k] = v.trim(); filled++; }
    }
  }
  if (!DRY && filled) {
    const ordered = {}; for (const k of Object.keys(pack0).sort()) ordered[k] = pack0[k];
    fs.writeFileSync(file, JSON.stringify(ordered, null, 2) + '\n', 'utf8');
  }
  table.push({ pack, owed: owed.length, filled, note });
}

/* The table, and the two conditions the parent asked for: every pack in the slice is named, and the
 * job fails when a pack took fewer cells than it owed. */
const w = Math.max(4, ...table.map((r) => r.pack.length));
console.log(`${DRY ? 'DRY RUN - nothing was sent, nothing was written' : 'FILL'}  slice ${SLICE} size ${SIZE}  packs ${slice.length} of ${packs.length}`);
console.log(`${'pack'.padEnd(w)}  owed  filled  note`);
for (const r of table) console.log(`${r.pack.padEnd(w)}  ${String(r.owed).padStart(4)}  ${String(r.filled).padStart(6)}  ${r.note}`);
const owedAll = table.reduce((n, r) => n + r.owed, 0);
const fillAll = table.reduce((n, r) => n + r.filled, 0);
console.log(`TOTAL  owed ${owedAll}  filled ${fillAll}  packs ${table.length}  zero ${table.filter((r) => r.filled === 0 && r.owed > 0).length}`);
const short = table.filter((r) => r.filled < r.owed);
if (DRY) process.exit(0);
if (stopped && /429/.test(stopped)) { console.log(`STOPPED: ${stopped}`); process.exit(3); }
if (short.length) { console.log(`FAIL: ${short.length} pack(s) took fewer cells than they owed: ${short.map((r) => r.pack).join(', ')}`); process.exit(1); }
console.log('OK: every pack in the slice took every cell it owed');
