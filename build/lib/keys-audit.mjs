#!/usr/bin/env node
/* Every key the shell asks for, and whether English carries it.
 *
 * The gates already refuse a tree where a t('literal') or a registration key is missing from en.json.
 * This prints the same question as a list rather than as a pass, because the ISO build's fetch step
 * repairs missing keys inside the build and the size of that repair is the number that matters: if a
 * key the shell asks for is not in en.json, no pack can ever carry it, and the fetch fills it with
 * English on every build forever.
 *
 *   node tools/keys-audit.mjs [--html index.html] [--lang lang]
 *
 * Prints, in this order:
 *   1. keys asked for by the shell and absent from en.json, one per line, with file:line and the call;
 *   2. how many keys were scanned, split by how they arrive (literal, registration, plural family);
 *   3. en.json keys that at least one pack does not carry, with how many packs lack them - the other
 *      direction, which is the size of the translation job rather than a defect in the shell.
 */
import fs from 'fs';
import path from 'path';

/* A FLAG THIS SCRIPT DOES NOT KNOW IS REFUSED, NOT IGNORED. On 2026-12-16 a workflow asked the deploy audit for
   --selftest; that script implements --self-test, ignored the flag it did not know, and ran the live audit inside the
   step whose whole job was to prove the instrument's own cases. A silent ignore turns a mistyped gate into the thing
   it was supposed to check, and it exits 0 while doing it. */
const KNOWN_FLAGS = new Set(['--html', '--lang', '--write-asked']);
const unknownFlags = process.argv.slice(2).filter((a) => a.startsWith('--') && !KNOWN_FLAGS.has(a.split('=')[0]));
if (unknownFlags.length) {
  console.error(`${process.argv[1].split('/').pop()}: unknown flag(s): ${unknownFlags.join(', ')}. This script knows ${[...KNOWN_FLAGS].join(', ')}.`);
  process.exit(2);
}

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i >= 0 ? process.argv[i + 1] : d; };
const HTML = arg('html', 'index.html');
const LANGDIR = arg('lang', 'lang');
if (!fs.existsSync(HTML) || !fs.existsSync(path.join(LANGDIR, 'en.json'))) {
  console.error(`keys-audit: could not run: missing ${HTML} or ${LANGDIR}/en.json`);
  process.exit(2);
}
const src = fs.readFileSync(HTML, 'utf8');
const en = JSON.parse(fs.readFileSync(path.join(LANGDIR, 'en.json'), 'utf8'));
const lineAt = (pos) => src.slice(0, pos).split('\n').length;

const asked = [];   // {key, line, how, call}

/* 1. t('literal') - the commonest form, and the one a missing key breaks outright. */
for (const m of src.matchAll(/\bt\(\s*(['"])([^'"\\]{1,80})\1\s*\)/g)) {
  asked.push({ key: m[2], line: lineAt(m.index), how: 'literal', call: "t('" + m[2] + "')" });
}

/* 2. keys that arrive as registration data. Each Settings helper takes its key as argument 3 and its
 *    description, where it has one, as the last argument. The first argument is a state id (s_apps,
 *    s_win), not a translation key, and treating it as one is how a naive scan invents findings. */
const HELPERS = ['tg', 'seg', 'rng', 'btn', 'info', 'custom', 'note'];
const splitArgs = (call) => {
  const args = []; let cur = '', d = 0, q = null;
  for (const ch of call) {
    if (q) { cur += ch; if (ch === q) q = null; continue; }
    if (ch === "'" || ch === '"') { q = ch; cur += ch; continue; }
    if ('([{'.includes(ch)) d++;
    if (')]}'.includes(ch)) d--;
    if (ch === ',' && d === 0) { args.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  args.push(cur.trim());
  return args;
};
for (const h of HELPERS) {
  const re = new RegExp(`(^|[^A-Za-z0-9_.$])${h}\\(`, 'g');
  for (const m of src.matchAll(re)) {
    const at = m.index + m[1].length;
    let i = at + h.length + 1, depth = 1, q = null;
    while (i < src.length && depth) {
      const ch = src[i];
      if (q) { if (ch === '\\') i++; else if (ch === q) q = null; }
      else if (ch === "'" || ch === '"') q = ch;
      else if (ch === '(') depth++;
      else if (ch === ')') depth--;
      i++;
    }
    const args = splitArgs(src.slice(at + h.length + 1, i - 1));
    const cand = [];
    if (args.length > 2) cand.push(args[2]);
    if (args.length > 5) cand.push(args[args.length - 1]);
    for (const a of cand) {
      const mm = /^(['"])([A-Za-z0-9_]+)\1$/.exec(a);
      if (!mm) continue;
      asked.push({ key: mm[2], line: lineAt(at), how: 'registration', call: `${h}(... '${mm[2]}' ...)` });
    }
  }
}

/* 2b. tn('literal', {..}) - the interpolating form. The t() pass above needs a closing paren right
 *     after the string, so a key that takes substitutions (tn('m_ms_max', {n: ...})) was invisible to
 *     the audit and therefore never asked for by the packs: seven labels stayed English in 93 languages
 *     while the drawn list said the shell was complete. */
for (const m of src.matchAll(/\btn\(\s*(['"])([^'"\\]{1,80})\1/g)) {
  asked.push({ key: m[2], line: lineAt(m.index), how: 'literal', call: "tn('" + m[2] + "', ...)" });
}

/* 3. plural families: cph(n,'family') and tn('pl_...') read plf_<family>_<category>. The family is not
 *    a key, so it is reported separately rather than counted as a missing key. */
const families = new Set();
for (const m of src.matchAll(/cph\(\s*[^,]+,\s*(['"])([a-z_]+)\1\s*\)/g)) families.add(m[2]);
for (const m of src.matchAll(/['"]plf_([a-z_]+)_(?:zero|one|two|few|many|other)['"]/g)) families.add(m[1]);

/* 3b. keys the shell builds from a name rather than writing whole. Two shapes exist and both were
 *     invisible to a literal scan: the plural categories ('pl_' + key + '_' + category, and its _whole
 *     form), and the provenance marks ('lng_prov_' + mark). A composed key is only drawn when English
 *     actually defines it, so a category a language does not use is not invented as a defect. */
{
  const CATS = ['zero', 'one', 'two', 'few', 'many', 'other'];
  const families = new Set();
  for (const m of src.matchAll(/cph\(\s*[^,]+,\s*(['"])([a-z_]+)\1\s*\)/g)) families.add(m[2]);
  // cnt(n, 'family') is the counter that reads pl_<family>_<category>; its first argument is an
  // expression, so the family is the trailing literal and the expression is ignored.
  for (const m of src.matchAll(/\bcnt\((?:[^,()]|\([^()]*\)){1,120},\s*(['"])([a-z_]+)\1\s*\)/g)) families.add(m[2]);
  for (const m of src.matchAll(/['"]plf_([a-z_]+)_(?:zero|one|two|few|many|other)['"]/g)) families.add(m[1]);
  for (const fam of families) {
    for (const cat of CATS) {
      for (const key of ['pl_' + fam + '_' + cat, 'pl_' + fam + '_' + cat + '_whole']) {
        if (typeof en[key] === 'string' && en[key].trim()) asked.push({ key, line: 0, how: 'composed', call: "'pl_' + '" + fam + "' + '_' + '" + cat + "'" });
      }
    }
  }
  const marks = new Set(['reviewed']);
  for (const m of src.matchAll(/\[\s*'([a-z-]+)'\s*,\s*'([a-z-]+)'\s*\]\.forEach\(function\(mk\)/g)) { marks.add(m[1]); marks.add(m[2]); }
  for (const mk of marks) {
    const key = 'lng_prov_' + mk.replace(/-/g, '_');
    if (typeof en[key] === 'string' && en[key].trim()) asked.push({ key, line: 0, how: 'composed', call: "'lng_prov_' + '" + mk + "'" });
  }
}

const enKeys = new Set(Object.keys(en).filter((k) => typeof en[k] === 'string' && en[k].trim()));

/* 3c. keys the shell builds by concatenating a family prefix with a name. The literal scan cannot see
 *     them because the string in the source is only the prefix ('icf_' + f.key + '_n'), so a whole family
 *     could be absent from every pack while the drawn list called the shell complete: on 2026-12-17 that
 *     was 97 keys and 777 cells, including the ten ap_ labels across 83 packs. The rule is deliberately
 *     blunt and errs towards drawing too much: for every '<prefix>_' the source concatenates, draw every
 *     key English defines under that prefix. A family nobody has written yet draws nothing, so this can
 *     invent no permanent refusal; and a family English carries that the shell builds is exactly the set
 *     no pack can be allowed to miss. Under-reporting is the defect here, not over-reporting. */
{
  const prefixes = new Set();
  for (const m of src.matchAll(/(['"])([a-z][a-z0-9_]*_)\1\s*\+/g)) prefixes.add(m[2]);
  /* Ten of the keys this draws are drawn on purpose even though no single call site builds them from the
     prefix with a plain name: lic_accept, lic_sub, lic_title, icf_foot and the s3_p_ rows that arrive from a
     table rather than from the concatenation the scan saw. Do not tidy them out. An under-drawing list is the
     defect this file exists to stop - a family the shell builds from a name was invisible to the literal scan
     and 97 keys sat missing from every pack while the drawn list called the shell complete. An over-drawing
     list costs one translation and can be seen; a list that cannot see a family cannot be seen at all. */
  for (const pre of [...prefixes].sort()) {
    for (const key of enKeys) {
      if (key.startsWith(pre)) asked.push({ key, line: 0, how: 'composed', call: "'" + pre + "' + ..." });
    }
  }
}

const uniq = new Map();
for (const a of asked) if (!uniq.has(a.key)) uniq.set(a.key, a);

const missing = [...uniq.values()].filter((a) => !enKeys.has(a.key)).sort((x, y) => x.line - y.line);
/* The asked-for set is the list another lane should refuse on: the keys the shell actually asks for, not
   every key English defines. Writing it here means the ISO build can be gated on what the shell uses, and a
   family nobody has written yet cannot make its refusal permanent. */
const writeIdx = process.argv.indexOf('--write-asked');
if (writeIdx >= 0) {
  const out = process.argv[writeIdx + 1] || 'tools/asked-for-keys.json';
  const list = [...uniq.keys()].sort();
  fs.writeFileSync(out, JSON.stringify({ note: 'Every key the shell asks for: t(\'literal\') and tn(\'literal\', {..}) keys, the keys handed to tg, seg, rng, btn, info, custom and note as data, and the keys the shell composes from a name (pl_<family>_<category>, its _whole form, lng_prov_<mark>, and every key English defines under a family prefix the shell concatenates with a name) when English defines them. Written by tools/keys-audit.mjs --write-asked. A lane that fills missing keys should gate on this list rather than on every key en.json defines.', keys: list }, null, 1) + '\n');
  console.log('wrote ' + list.length + ' asked-for keys to ' + out);
}

console.log('== keys the shell asks for that lang/en.json does not carry ==');
if (!missing.length) console.log('none');
for (const a of missing) console.log(`${HTML}:${a.line}\t${a.key}\t${a.how}\t${a.call}`);

const byHow = {};
for (const a of uniq.values()) byHow[a.how] = (byHow[a.how] || 0) + 1;
console.log('');
console.log(`== scanned ==\n${uniq.size} distinct keys asked for (${Object.entries(byHow).map(([k, v]) => `${k} ${v}`).join(', ')}), ${families.size} plural families (${[...families].sort().join(', ')}), ${enKeys.size} keys English defines`);

/* 4. the other direction: English keys a pack does not carry. This is the translation job, not a defect. */
const packs = {};
for (const f of fs.readdirSync(LANGDIR)) {
  if (!f.endsWith('.json') || f === 'index.json' || f === 'en.json') continue;
  try { packs[f.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(LANGDIR, f), 'utf8')); } catch { /* an unreadable pack is the pack check's problem */ }
}
const lack = new Map();
for (const [code, d] of Object.entries(packs)) {
  for (const k of enKeys) if (!(k in d)) lack.set(k, (lack.get(k) || 0) + 1);
}
const worst = [...lack.entries()].sort((a, b) => b[1] - a[1]);
console.log('');
console.log(`== English keys some pack does not carry ==\n${worst.length} keys are absent from at least one of ${Object.keys(packs).length} packs, ${worst.reduce((n, [, c]) => n + c, 0)} cells in all`);
// Two numbers in one log with nothing between them is how the larger one gets taken for the gap a
// waiver covers: the count above is the rectangle (every plural category in every pack), while the
// gate charges a pack only the categories its language defines, and the dated waiver names that
// charge cell by cell. Say so here, where the larger number is printed, not in a note elsewhere.
console.log('  the gate charges fewer cells than that: a pack owes only the plural categories its language defines (build/plural-categories.json), and the dated waiver names that charge one cell at a time - this rectangle count is not the number a waiver is compared with.');
for (const [k, c] of worst.slice(0, 40)) console.log(`${k}\t${c} pack(s)`);
if (worst.length > 40) console.log(`... ${worst.length - 40} more`);

/* A gate, not a report: a key the shell asks for and English does not carry can only ever render as a
   gap, so the exit code says so. */
if (missing.length) {
  console.log('');
  console.log(`FAIL: ${missing.length} key(s) asked for and not defined in English.`);
  process.exit(1);
}
