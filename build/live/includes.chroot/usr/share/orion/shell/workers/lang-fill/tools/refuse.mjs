#!/usr/bin/env node
/* Refuse a fill cell whose value came from the key name, or that reuses another key's answer.
 *
 * WHY THIS EXISTS (2026-12-24). A route fill landed in this tree at 41562dff35 and wrote 533 af and 316 am
 * cells whose value had no relation to the English source: the value was built out of the key. af a_set
 * "Settings" became "a - stel" - the key split on "_", its second part translated on its own. af s3_lim_body,
 * a 613-character paragraph, became "S3 - liggaam". am d_disk1 "ORBIT virtual disk" became "አማርኛ1", the word
 * Amharic and the digit out of the key. The same run put one value, "አግኙን" ("contact us"), into 98 am cells
 * whose English differs. Every string gate in tools/check-tree.mjs passed those cells: the placeholders
 * survived, the brands survived where the English carried one, and a wrong word that reads as a translated
 * word is invisible to a check that only compares shapes. The two packs had to be reverted by hand.
 *
 * So this refuses before the write, and every refusal names the rule it refused for. It is not a judge of
 * language and does not pretend to be one: it catches two mechanical shapes and three cheap ones, and what
 * it lets through is still a person's call.
 *
 * A GREEN RUN IS NOT A VERDICT ON THE FILL. It means these shapes were absent, and nothing more: a wrong word
 * written in the pack's own script has no mechanical signature - am a_store "Store" came back as the word for
 * home, and no rule here can see it - so a person still reads a sample of every fill. Read this file as the
 * floor under that reading, never as the reading. Measured on the run that landed (2026-12-24): af 331 of 585 cells
 * refused and the batch refused whole for overwriting 98% of the pack's translated cells; am 104 of 342
 * refused and the batch refused whole at 100%. Run over the values that run replaced - the pack's own words -
 * af refused 1 of 533 and am 0 of 316, and the one is a real defect ("{v1} items hier: ..." carries the
 * English word "items" in an Afrikaans sentence), not a false alarm.
 *
 *   node workers/lang-fill/tools/refuse.mjs --en lang/en.json --pack lang/af.json --cells out/af.json [--json]
 *   node workers/lang-fill/tools/refuse.mjs --selftest
 *
 * Exit 0 when nothing was refused, 1 when something was, 3 when it read no cells at all (a check that read
 * nothing has not answered).
 */
import fs from 'node:fs';

const DEFAULT_BRANDS = ['ORBIT', 'DATUM', 'CORTEX', 'LUCID', 'PRISM', 'SENTRIX', 'EON', 'FORGE', 'REDLINE'];

/* A key is a name, not a sentence: a_set, s3_lim_body, dir_downloads, lim_r6d. Its parts are what a fill
   reaches for when it translates the key instead of the English, so the parts are what these rules read.
   Digit runs are parts too: d_disk1 produced "አማርኛ1". */
export function segmentsOf(key) {
  const out = [];
  for (const seg of String(key).toLowerCase().split(/[^a-z0-9]+/)) {
    if (!seg) continue;
    out.push(seg);
    for (const d of seg.match(/\d+/g) || []) if (d !== seg) out.push(d);
  }
  return out;
}

const words = (s) => String(s || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
const norm = (s) => words(s).join(' ');

function placeholders(s) {
  const out = new Set();
  for (const m of String(s || '').matchAll(/\{[^{}]{1,40}\}|<[^<>]{1,40}>/g)) out.add(m[0].trim());
  return out;
}

/* One cell. Each rule returns {rule, why} or null, and each one's blind spot is written down beside it:
   - duplicate: this value already answers a key whose English differs, here or in the pack. Blind to two
     keys that share one answer by accident, so both English values must be known and different before it
     refuses; an English this tree does not hold is not evidence of a different English.
   - key-echo-verbatim: a part of the key appears in the value as a whole word (a digit run: as a substring)
     and not in the English. Blind to a fill that translates the key's parts into the target script - am
     a_mon "System Monitor" -> "የሞን" is the key's "mon" written in Amharic and nothing here can see that.
   - key-echo-first: the value's first word is the key's first part, verbatim, and the English does not start
     that way. This is the rule that catches "a - stel", "T - Welkom", "S3 - liggaam", "U - onder".
   - key-echo-underscore: the value carries an underscore the English does not. Prose has no underscores.
   - brand-lost, placeholder-lost, collapse: the three shapes tools/check-tree.mjs already refuses, checked
     here so a batch never reaches the packs carrying them. */
export function refuseCell({ key, value, en, enAll = {}, pack = {}, brands = DEFAULT_BRANDS, dupIndex = null }) {
  const v = String(value ?? '');
  const e = typeof en === 'string' ? en : '';
  if (!v.trim() || !e.trim()) return null;
  /* enAll is the whole English pack; en is this cell's English. The duplicate rules need the map, and an
     earlier version passed only the string, so both of them silently never fired. */
  const known = (k) => (typeof enAll[k] === 'string' && norm(enAll[k]) ? norm(enAll[k]) : null);
  const nv = norm(v);

  /* A repeat is not automatically a defect: af "Sluit" is the right word for both Lock and Close, and
     am "መተግበሪያዎች" for both Apps and Applications. Measured on the values the bad run replaced, the plain
     rule refused 20 of 533 correct af cells, every one of them a real shared word. What the bad run did is
     different in kind: it gave ONE short value to keys whose English are sentences. So a repeat is refused
     only when the value is much shorter than the English it is meant to translate - under 40% of the median
     length of the differing English in its cluster. */
  /* A repeat is not automatically a defect: af "Sluit" is the right word for both Lock and Close, am
     "መተግበሪያዎች" for Apps and Applications. Measured on the values the bad run replaced, the plain rule
     refused 20 of 533 correct af cells, every one a real shared word. What the bad run did is different in
     kind: it gave ONE short value to keys whose English are sentences. So a repeat is refused only when the
     value answers three or more keys whose English differs, at least three of those English are prose (40
     characters or more), and the value is under 40% of the median of those prose lengths. */
  const proseEcho = (val, others) => {
    const long = others.map((k) => String(enAll[k] ?? '').length).filter((n) => n >= 40).sort((a, b) => a - b);
    if (long.length < 3) return null;
    const median = long[Math.floor(long.length / 2)];
    return String(val).length < median * 0.4 ? { keys: others.length, median } : null;
  };
  if (nv) {
    /* A single-cell call has no index: build one from the pack, so the rule behaves the same in a test as in
       a batch. */
    const index = dupIndex || (() => {
      const m = new Map();
      for (const [k, val] of Object.entries(pack)) {
        if (typeof val !== 'string' || !norm(val)) continue;
        if (!m.has(norm(val))) m.set(norm(val), new Set());
        m.get(norm(val)).add(k);
      }
      return m;
    })();
    const others = [...(index.get(nv) || [])].filter((k) => k !== key && known(k) && known(k) !== norm(e));
    const echo = proseEcho(v, [key, ...others]);
    if (echo) {
      return { rule: 'duplicate', why: `the same value answers ${echo.keys + 1} keys whose English differs, at least three of them prose, and it is under 40% of that prose's median length (${echo.median} characters) - e.g. "${others[0]}" = "${String(enAll[others[0]] ?? '').slice(0, 50)}"` };
    }
  }

  const segs = segmentsOf(key);
  const vw = words(v);
  const ew = words(e);
  const vset = new Set(vw);

  for (const seg of segs) {
    if (/^\d+$/.test(seg)) {
      /* A digit from the key is the key's even when it sits inside a word: am d_disk1 "አማርኛ1" carries the
         "1" and the English "ORBIT virtual disk" has no number at all. A substring test, because a number is
         not a word, and skipped when the English carries the same digits. */
      if (!v.includes(seg) || e.includes(seg)) continue;
      return { rule: 'key-echo-verbatim', why: `the value carries the digit "${seg}" from the key name and the English has no ${seg}` };
    }
    if (seg.length < 2) continue;
    if (!vset.has(seg)) continue;
    if (new Set(ew).has(seg)) continue;
    return { rule: 'key-echo-verbatim', why: `the value contains "${seg}", a part of the key name, and the English does not` };
  }

  if (segs.length && vw.length && vw[0] === segs[0] && ew[0] !== segs[0]) {
    return { rule: 'key-echo-first', why: `the value starts with "${vw[0]}", the first part of the key name, and the English starts with "${ew[0] || ''}"` };
  }

  if (v.includes('_') && !e.includes('_')) {
    return { rule: 'key-echo-underscore', why: 'the value carries an underscore and the English does not, which is a key written into prose' };
  }

  for (const b of brands) if (e.includes(b) && !v.includes(b)) {
    return { rule: 'brand-lost', why: `the English carries the name "${b}" and the value does not` };
  }

  for (const ph of placeholders(e)) if (!v.includes(ph)) {
    return { rule: 'placeholder-lost', why: `the English carries the slot ${ph} and the value does not` };
  }

  if (e.length > 60 && v.length < e.length * 0.25) {
    return { rule: 'collapse', why: `the English is ${e.length} characters and the value is ${v.length}, so the sentence was not translated` };
  }

  return null;
}

/* One cell at a time, and then the batch as a whole: a fill that rewrites most of a pack that already reads
   in its own language is not filling, it is replacing. The run that landed overwrote 496 of af's 507
   translated cells and 314 of am's 314; a share above a tenth is refused whole. */
export function refuseCells({ en = {}, pack = {}, cells = {}, brands = DEFAULT_BRANDS, maxOverwriteShare = 0.1 }) {
  const keys = Object.keys(cells);
  const refused = [];
  /* One index over the pack and the batch together: a value that answers several keys is the same defect
     whether the other key is in this batch or already shipped. */
  const dupIndex = new Map();
  for (const [k, val] of Object.entries(pack)) {
    if (typeof val !== 'string' || !norm(val)) continue;
    if (!dupIndex.has(norm(val))) dupIndex.set(norm(val), new Set());
    dupIndex.get(norm(val)).add(k);
  }
  for (const key of keys) {
    const nv = norm(cells[key]);
    if (!nv) continue;
    if (!dupIndex.has(nv)) dupIndex.set(nv, new Set());
    dupIndex.get(nv).add(key);
  }
  for (const key of keys) {
    const verdict = refuseCell({ key, value: cells[key], en: en[key], enAll: en, pack, brands, dupIndex });
    if (verdict) refused.push({ key, value: cells[key], ...verdict });
  }
  /* The denominator is the pack, not the batch: the question is how much of a pack that already reads in its
     own language this fill would rewrite, and a batch of ten cells against a thousand-cell pack is a small
     change however many of its own ten it replaces. */
  let translated = 0, overwritten = 0;
  for (const [k, was] of Object.entries(pack)) {
    if (typeof was !== 'string' || !was.trim()) continue;
    if (norm(was) === norm(en[k] ?? '')) continue;
    translated += 1;
  }
  for (const key of keys) {
    const was = pack[key];
    if (typeof was !== 'string' || !was.trim()) continue;
    if (norm(was) === norm(en[key] ?? '')) continue;
    if (norm(was) !== norm(cells[key])) overwritten += 1;
  }
  const share = translated ? overwritten / translated : 0;
  return {
    checked: keys.length,
    refused,
    overwrite: { translated, overwritten, share, limit: maxOverwriteShare, overLimit: share > maxOverwriteShare },
  };
}

if (process.argv.includes('--selftest')) {
  const en = {
    a_set: 'Settings', s3_lim_body: 'x'.repeat(200), d_disk1: 'ORBIT virtual disk', a_mon: 'System Monitor',
    a_net: 'Network', a_notes: 'Notes', lim_yes: 'What ORBIT does instead', t_welcome: 'ORBIT terminal. Type help to see commands.',
    upd_manual: 'Update available. ORBIT will not restart on its own; apply it when you are ready.',
    arc_created: 'Created {n} of {p}', dir_music: 'Music', system_monitor: 'System Monitor',
    per_sub: 'Pick a look and what you use ORBIT for. This changes the shelf and the theme right now.',
    sec_note: 'The scan reads the saved state and its browser storage for strings that can act inside a page.',
    net_none: 'No requests from the shell yet. This page records only traffic ORBIT itself makes; it cannot see what other tabs or apps do.',
  };
  const pack = { system_monitor: 'Stelselmonitor', qs_settings: 'Instellings', net_none: 'ያግኙን', stg_close: 'Sluit' };
  const cases = [
    [{ key: 'a_set', value: 'a - stel' }, 'key-echo-first'],
    [{ key: 's3_lim_body', value: 'S3 - liggaam' }, 'key-echo-verbatim'],
    [{ key: 'd_disk1', value: 'አማርኛ1' }, 'key-echo-verbatim'],
    [{ key: 'upd_manual', value: 'Geskryf _ Manuele' }, 'key-echo-underscore'],
    [{ key: 'arc_created', value: 'Geskep' }, 'placeholder-lost'],
    [{ key: 'a_net', value: 'Sluit' }, null],
    [{ key: 'a_mon', value: 'Stelselmonitor' }, null],
    [{ key: 'lim_yes', value: 'Wat ORBIT eerder doen' }, null],
    [{ key: 'dir_music', value: 'Musiek' }, null],
  ];
  let bad = 0;
  for (const [cell, want] of cases) {
    const got = refuseCell({ ...cell, en: en[cell.key], enAll: en, pack });
    const rule = got ? got.rule : null;
    if (rule !== want) { console.error(`refuse selftest: ${cell.key} "${cell.value}" -> ${rule}, wanted ${want}`); bad += 1; }
  }
  const twice = refuseCells({ en, pack, cells: { per_sub: 'ያግኙን', sec_note: 'ያግኙን' } });
  if (twice.refused.length !== 2 || !twice.refused.every((r) => r.rule === 'duplicate')) { console.error(`refuse selftest: one value offered for two keys with different English was refused as ${JSON.stringify(twice.refused.map((r) => r.rule))}, wanted duplicate twice`); bad += 1; }
  /* The batch rule: every cell the pack already carries, rewritten, is a replacement; adding a cell is not. */
  const rewrite = refuseCells({ en, pack, cells: { system_monitor: 'Stelsel', qs_settings: 'Stellings', net_none: 'አግኙን', stg_close: 'Toe' } });
  if (!rewrite.overwrite.overLimit) { console.error(`refuse selftest: a batch that rewrites ${rewrite.overwrite.overwritten} of ${rewrite.overwrite.translated} translated cells was not flagged`); bad += 1; }
  const add = refuseCells({ en, pack, cells: { a_set: 'Instellings' } });
  if (add.overwrite.overLimit) { console.error('refuse selftest: a batch that adds one cell to a pack was refused as a rewrite'); bad += 1; }
  if (bad) process.exit(1);
  console.log(`refuse selftest: ok (${cases.length} cell cases, ${cases.filter((c) => c[1]).length} refused for the rule expected, 2 batch cases)`);
  process.exit(0);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const argv = process.argv.slice(2);
  const opt = (k, d = '') => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
  let en = {}, pack = {}, cells = {}, read = 0, found = 0;
  for (const [p, assign] of [[opt('en'), (d) => { en = d; }], [opt('pack'), (d) => { pack = d; }], [opt('cells'), (d) => { cells = d; }]]) {
    if (!p) continue;
    found += 1;
    try { assign(JSON.parse(fs.readFileSync(p, 'utf8'))); read += 1; } catch (e) {
      console.error(`refuse: cannot read ${p}: ${e.message}`);
    }
  }
  const out = refuseCells({ en, pack, cells });
  if (argv.includes('--json')) console.log(JSON.stringify(out, null, 1));
  else {
    console.log(`refuse: read ${read} of ${found} file(s), ${out.checked} cell(s) offered, ${out.refused.length} refused`);
    for (const r of out.refused.slice(0, 40)) console.log(`  ${r.key}: ${r.rule} - ${r.why}`);
    if (out.refused.length > 40) console.log(`  ... ${out.refused.length - 40} more`);
    console.log(`refuse: the batch would overwrite ${out.overwrite.overwritten} of the pack's ${out.overwrite.translated} translated cell(s) (${Math.round(out.overwrite.share * 100)}%, limit ${Math.round(out.overwrite.limit * 100)}%)${out.overwrite.overLimit ? ' - ABOVE THE LIMIT, refuse the batch' : ''}`);
    if (!out.refused.length && !out.overwrite.overLimit) console.log('refuse: nothing refused - that means these shapes were absent, not that the fill is trustworthy. A person still reads a sample.');
  }
  if (!out.checked) process.exit(3);
  process.exit(out.refused.length || out.overwrite.overLimit ? 1 : 0);
}
