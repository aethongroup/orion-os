#!/usr/bin/env node
/* Write a batch of machine translations into the packs - but only for a script family a person has read.
 *
 * Why this exists. On 2026-12-17 the prover passed 36 machine answers for one key, and a person reading three
 * of them found Arabic rendered as "layout", Japanese as "back-back graphics" and Belarusian as a sentence
 * about Call of Duty. The instruct route then passed 71 more, and four of those were wrong in ways no shape
 * check can see: Greek with a German word inside it, Kurdish in Latin letters in a pack recorded as
 * non-Latin, Pashto with "sesion", Belarusian with a Latin fragment. The prover proves shape, not meaning, and
 * the only reason the wrong ones did not ship is that a person read them.
 *
 * So a batch does not land because it passed. It lands because a person read at least one answer per script
 * family it touches, and this file is where that is enforced rather than remembered: a family with no --read
 * is written as a gap - the cell keeps its English, the gap is listed - and the count does not move for it.
 *
 *   node workers/lang-fill/tools/apply.mjs --batch out/batch.json --review out/review.jsonl \
 *        --read latin="Abdelrhman" --read arabic="Abdelrhman" [--dry-run] [--packs lang] [--provenance tools/provenance]
 *
 * Exit 0 when everything written had a reader, 1 when some cells were held back as gaps (they are listed and
 * the tree is left consistent), 2 when it cannot run.
 */
import fs from 'node:fs';
import path from 'node:path';
import { refuseCells } from './refuse.mjs';

const argv = process.argv.slice(2);
const opt = (k, d = '') => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const all = (k) => argv.reduce((out, a, i) => (a === '--' + k ? [...out, argv[i + 1]] : out), []);
const has = (k) => argv.includes('--' + k);

/* The families a person has to have looked at. A pack's own script field says which one it is meant to be;
   the answer's characters say which one it actually is, and a mismatch is the failure mode that shipped
   Greek with a German word in it. */
export function familyOfText(text) {
  const s = String(text || '');
  const count = (re) => (s.match(re) || []).length;
  const groups = [
    ['hangul', /[\uAC00-\uD7AF\u1100-\u11FF]/g],
    ['kana', /[\u3040-\u30FF]/g],
    ['han', /[\u4E00-\u9FFF]/g],
    ['arabic', /[\u0600-\u06FF\u0750-\u077F]/g],
    ['devanagari', /[\u0900-\u097F]/g],
    ['cyrillic', /[\u0400-\u04FF]/g],
    ['greek', /[\u0370-\u03FF]/g],
    ['hebrew', /[\u0590-\u05FF]/g],
    ['thai', /[\u0E00-\u0E7F]/g],
    ['latin', /[A-Za-z\u00C0-\u024F]/g],
  ];
  let best = 'other', n = 0;
  for (const [name, re] of groups) { const c = count(re); if (c > n) { best = name; n = c; } }
  return best;
}

const FAMILIES = ['latin', 'cyrillic', 'greek', 'arabic', 'hebrew', 'devanagari', 'thai', 'han', 'kana', 'hangul', 'other'];

function readers() {
  const out = {};
  for (const r of all('read')) {
    const m = /^([a-z]+)=(.+)$/.exec(r);
    if (!m) { console.error(`apply: --read "${r}" is not family=who`); process.exit(2); }
    out[m[1].toLowerCase()] = m[2];
  }
  for (const f of Object.keys(out)) {
    if (!FAMILIES.includes(f)) { console.error(`apply: --read names "${f}", which is not one of ${FAMILIES.join(', ')}`); process.exit(2); }
  }
  return out;
}

if (has('selftest')) {
  const bad = [];
  if (familyOfText('バックバックグラフィックス') !== 'kana') bad.push('kana text must classify as kana');
  if (familyOfText('Γραφικά') !== 'greek') bad.push('greek text must classify as greek');
  if (familyOfText('رسوميات') !== 'arabic') bad.push('arabic text must classify as arabic');
  if (familyOfText('Ersatzgrafik') !== 'latin') bad.push('latin text must classify as latin');
  if (familyOfText('Рэзервовая') !== 'cyrillic') bad.push('cyrillic text must classify as cyrillic');
  if (bad.length) { console.error('apply selftest: FAILED - ' + bad.join('; ')); process.exit(1); }
  console.log('apply selftest: ok (5 cases)');
  process.exit(0);
}

const PACKS = opt('packs', 'lang');
const PROV = opt('provenance', path.join('tools', 'provenance'));
const BATCH = opt('batch', path.join('workers', 'lang-fill', 'out', 'batch.json'));
const REVIEW = opt('review', path.join('workers', 'lang-fill', 'out', 'review.jsonl'));
const DRY = has('dry-run');

let batch, review;
try {
  batch = JSON.parse(fs.readFileSync(BATCH, 'utf8'));
  review = fs.readFileSync(REVIEW, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
} catch (e) {
  console.error(`apply: cannot read the batch or the review: ${e.message}`);
  process.exit(2);
}
const who = readers();
const latest = {};
for (const r of review) latest[r.lang + '|' + r.key] = r;

/* The fill guard runs before the reader: a reader is shown a sample and reads one family's answers, and the
   shapes this refuses are invisible in a sample because every one of them is well-formed text. A cell the
   guard refuses keeps its English and is listed in gaps.json with the rule that refused it, exactly like a
   family nobody read. */
const EN = JSON.parse(fs.readFileSync(path.join(PACKS, 'en.json'), 'utf8'));
const written = [], gaps = [], byFamily = {};
let guardRefused = 0;
for (const [lang, cells] of Object.entries(batch)) {
  let pack = {};
  try { pack = JSON.parse(fs.readFileSync(path.join(PACKS, lang + '.json'), 'utf8')); } catch (e) { pack = {}; }
  const verdict = refuseCells({ en: EN, pack, cells });
  if (verdict.overwrite.overLimit) {
    guardRefused += Object.keys(cells).length;
    gaps.push({ lang, key: '*', family: '-', why: `the fill guard refused the whole pack: the batch would overwrite ${verdict.overwrite.overwritten} of the pack's ${verdict.overwrite.translated} translated cell(s) (${Math.round(verdict.overwrite.share * 100)}%, limit ${Math.round(verdict.overwrite.limit * 100)}%)` });
    console.error(`apply: ${lang} held whole - the batch would overwrite ${verdict.overwrite.overwritten} of ${verdict.overwrite.translated} translated cell(s)`);
    continue;
  }
  const refused = new Map(verdict.refused.map((r) => [r.key, r]));
  guardRefused += refused.size;
  for (const [key, answer] of Object.entries(cells)) {
    const fam = familyOfText(answer);
    (byFamily[fam] ||= []).push(`${lang}/${key}`);
    const ref = refused.get(key);
    if (ref) { gaps.push({ lang, key, family: fam, why: `the fill guard refused it: ${ref.rule} - ${ref.why}` }); continue; }
    if (!who[fam]) { gaps.push({ lang, key, family: fam, why: `no one read a ${fam} answer, so this cell keeps its English` }); continue; }
    const p = path.join(PACKS, lang + '.json');
    if (DRY) { written.push({ lang, key, family: fam }); continue; }
    /* Replace this one value and nothing else. Re-serialising a pack rewrites every line of it, and a pack
       that is re-serialised differently from the way it was written is a diff nobody can read - it happened
       twice today with 1,300 spurious deletions in a 97-file change. */
    const raw = fs.readFileSync(p, 'utf8');
    const re = new RegExp('("' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"\\s*:\\s*)"(?:[^"\\\\]|\\\\.)*"');
    if (!re.test(raw)) {
      gaps.push({ lang, key, family: fam, why: 'the pack does not carry the key in a form this can replace, so nothing was written' });
      continue;
    }
    fs.writeFileSync(p, raw.replace(re, (_m, head) => head + JSON.stringify(answer)));
    written.push({ lang, key, family: fam });
  }
}

/* Provenance: a cell a model wrote is machine; the reader is named beside it in the run record, not invented
   per cell, because the reading is a fact about the batch. */
if (!DRY) {
  for (const w of written) {
    const p = path.join(PROV, w.lang + '.provenance.json');
    if (!fs.existsSync(p)) continue;
    const d = JSON.parse(fs.readFileSync(p, 'utf8'));
    d.origin = d.origin || {};
    d.origin[w.key] = 'machine';
    // sorted keys, one space, no trailing newline: the shape the file already has
    const sorted = { origin: Object.fromEntries(Object.entries(d.origin).sort()), ...(d.reviewed ? { reviewed: d.reviewed } : {}) };
    fs.writeFileSync(p, JSON.stringify(sorted, null, 1));
  }
}

const families = Object.keys(byFamily).sort();
const readFamilies = families.filter((f) => who[f]);
const unreadFamilies = families.filter((f) => !who[f]);
console.log(`apply: ${written.length} cell(s) written across ${new Set(written.map((w) => w.lang)).size} pack(s)`);
if (guardRefused) console.log(`apply: the fill guard refused ${guardRefused} cell(s) before the reader saw them - each one is listed in the gaps file with its rule`);
for (const f of families) console.log(`apply:   ${f}: ${byFamily[f].length} cell(s), read by ${who[f] || 'NOBODY'}`);
if (gaps.length) {
  fs.writeFileSync(opt('gaps', path.join(path.dirname(BATCH), 'gaps.json')), JSON.stringify({ families: unreadFamilies, gaps }, null, 1) + '\n');
  console.error(`apply: ${gaps.length} cell(s) held back as gaps in ${unreadFamilies.join(', ')} - the English stays and the count does not move. Listed in ${path.join(path.dirname(BATCH), 'gaps.json')}`);
  process.exit(1);
}
console.log(`apply: every family written was read (${readFamilies.map((f) => `${f} by ${who[f]}`).join(', ')})`);
