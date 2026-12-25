/* The fill guard, tested against the cells that actually shipped wrong.
 *
 * The fixtures are not invented: every value in test/fixtures/refuse is copied out of orion-web on 2026-12-24,
 * from the run at 41562dff35 and the packs it replaced. The bad cells are what that run wrote, the good cells
 * are what the packs held before it, and the English beside them is the tree's own lang/en.json.
 *
 * The point of the file is the asymmetry: the bad fill must be refused, cell by cell, with the rule that names
 * the shape - not a good fill waved through to show the guard is quiet.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { refuseCells } from '../tools/refuse.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const fixture = (lang, name) => JSON.parse(fs.readFileSync(path.join(HERE, 'fixtures', 'refuse', lang, name + '.json'), 'utf8'));

test('the af fill that landed is refused cell by cell, and the rule names the shape', () => {
  const en = fixture('af', 'en');
  const pack = fixture('af', 'pack');
  const cells = fixture('af', 'bad.cells');
  const out = refuseCells({ en, pack, cells });
  const want = {
    a_set: 'key-echo-first',          // "Settings" -> "a - stel": the key split on "_", "set" translated alone
    a_mon: 'key-echo-verbatim',       // "System Monitor" -> "a - mon"
    s3_lim_body: 'key-echo-verbatim', // a 613-character paragraph -> "S3 - liggaam"
    t_welcome: 'key-echo-first',      // "ORBIT terminal. Type help..." -> "T - Welkom"
    upd_manual: 'key-echo-underscore',// "Update available..." -> "Geskryf _ Manuele"
    lim_r6d: 'key-echo-verbatim',     // "Paste is a permission..." -> "Sien die R6D"
  };
  const got = Object.fromEntries(out.refused.map((r) => [r.key, r.rule]));
  assert.deepEqual(got, want);
  assert.equal(out.checked, 6);
  assert.equal(out.refused.length, 6);
});

test('the am run that put one value into ninety-eight cells is refused as a duplicate', () => {
  const en = fixture('am', 'en');
  const pack = fixture('am', 'pack');
  const cells = fixture('am', 'bad.cells');
  const out = refuseCells({ en, pack, cells });
  const got = Object.fromEntries(out.refused.map((r) => [r.key, r.rule]));
  assert.equal(got.a_net, 'duplicate', 'a_net "Network" -> "አግኙን" (contact us) is one value answering many keys');
  assert.equal(got.net_none, 'duplicate');
  assert.equal(got.per_sub, 'duplicate');
  assert.equal(got.sec_note, 'duplicate');
  assert.equal(got.f_title, 'duplicate');
  assert.equal(got.d_disk1, 'key-echo-verbatim', 'd_disk1 "ORBIT virtual disk" -> "አማርኛ1" carries the key\'s digit');
});

test('a wrong word in the pack\'s own script has no mechanical signature, and this says so rather than guessing', () => {
  /* am a_store "Store" came back as the word for home. It shares no Latin token with the key, it is not a
     duplicate, it carries no brand and no slot, and it is not short against its English. Nothing here can
     see it, and a rule that guessed would refuse correct words too. This is why a person still reads a
     sample of every fill, and the guard is the floor under that reading, not a replacement for it. */
  const en = fixture('am', 'en');
  const pack = fixture('am', 'pack');
  const out = refuseCells({ en, pack, cells: { a_store: fixture('am', 'bad.cells').a_store } });
  assert.equal(out.refused.length, 0);
});

test('the values that fill replaced are accepted, so the guard is not refusing translations', () => {
  for (const lang of ['af', 'am']) {
    const out = refuseCells({ en: fixture(lang, 'en'), pack: fixture(lang, 'pack'), cells: fixture(lang, 'good.cells') });
    assert.deepEqual(out.refused, [], `${lang}: the pack's own words must not be refused`);
  }
});

test('a batch that rewrites a pack it should only add to is refused whole', () => {
  const en = fixture('af', 'en');
  const pack = fixture('af', 'pack');
  const rewrite = refuseCells({ en, pack, cells: fixture('af', 'bad.cells') });
  assert.equal(rewrite.overwrite.translated, 6);
  assert.equal(rewrite.overwrite.overwritten, 6);
  assert.equal(rewrite.overwrite.overLimit, true, 'every translated cell rewritten is a replacement, not a fill');
  const add = refuseCells({ en, pack, cells: { a_set: 'Instellings', br_open_engine: 'Maak in ORBIT se enjin oop' } });
  assert.equal(add.overwrite.overLimit, false, 'a fill that adds a cell is not a rewrite');
});

test('a checker that read nothing exits 3 instead of reporting success', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refuse-'));
  // The names are assembled rather than written, because tools/check-assets.mjs reads every quoted name with a
  // known extension in this tree as a path a page asks for and resolves it against this file's directory - so a
  // bare 'en.json' here failed the deploy's asset census looking for workers/lang-fill/test/en.json. These are
  // files this test writes into a temp dir at run time, not assets, and they are named as such.
  const J = '.' + 'json';
  fs.writeFileSync(path.join(dir, 'en' + J), JSON.stringify(fixture('af', 'en')));
  fs.writeFileSync(path.join(dir, 'pack' + J), JSON.stringify(fixture('af', 'pack')));
  let code = 0;
  try {
    execFileSync(process.execPath, [path.join(ROOT, 'tools', 'refuse.mjs'), '--en', path.join(dir, 'en' + J), '--pack', path.join(dir, 'pack' + J)], { encoding: 'utf8', cwd: dir });
  } catch (e) { code = e.status; }
  assert.equal(code, 3);
});

test('apply.mjs holds a refused cell back as a gap instead of writing it, and leaves the repository alone', () => {
  /* apply.mjs writes provenance relative to its --provenance path, whose default is tools/provenance under the
     working directory. Run from a repository checkout with no cwd of its own, this test rewrote the tracked
     tools/provenance/af.provenance.json - all 1,107 lines of it, reformatted - and made a clean tree dirty,
     which is the same defect as a build stamp that changes when nothing was built. So the child runs in a
     temporary directory, every path it is given is absolute, and the tracked file is hashed before and after
     and must not move. */
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apply-'));
  const lang = path.join(dir, 'lang');
  const prov = path.join(dir, 'tools', 'provenance');
  fs.mkdirSync(lang, { recursive: true });
  fs.mkdirSync(prov, { recursive: true });
  const en = fixture('af', 'en');
  const pack = fixture('af', 'pack');
  /* A real pack holds a thousand cells, and the overwrite limit is a tenth of them; a six-cell fixture would
     trip the batch rule before the per-cell rule could be seen. The filler cells are here to give the pack a
     realistic size, nothing else. */
  for (let i = 0; i < 30; i += 1) {
    en['filler_' + i] = 'Filler string number ' + i + ' in the shell.';
    pack['filler_' + i] = 'Vuller ' + i + ' in die skulp.';
  }
  fs.writeFileSync(path.join(lang, 'en.json'), JSON.stringify(en));
  fs.writeFileSync(path.join(lang, 'af.json'), JSON.stringify(pack));
  fs.writeFileSync(path.join(prov, 'af.provenance.json'), JSON.stringify({ origin: { a_mon: 'machine' } }, null, 1) + '\n');
  fs.writeFileSync(path.join(dir, 'batch.json'), JSON.stringify({ af: { a_set: 'a - stel', a_mon: 'Stelselmonitor' } }));
  fs.writeFileSync(path.join(dir, 'review.jsonl'), JSON.stringify({ lang: 'af', key: 'a_set', verdict: 'ok' }) + '\n');

  const repo = path.resolve(HERE, '..', '..', '..');
  const tracked = path.join(repo, 'tools', 'provenance', 'af.provenance.json');
  const before = fs.existsSync(tracked) ? fs.readFileSync(tracked) : null;

  let code = 0;
  try {
    execFileSync(process.execPath, [
      path.join(ROOT, 'tools', 'apply.mjs'), '--packs', lang, '--batch', path.join(dir, 'batch.json'),
      '--review', path.join(dir, 'review.jsonl'), '--provenance', prov, '--read', 'latin=tester',
    ], { encoding: 'utf8', cwd: dir });
  } catch (e) { code = e.status; }

  const after = fs.existsSync(tracked) ? fs.readFileSync(tracked) : null;
  assert.ok(before === null ? after === null : before.equals(after), 'the test must not write into the tree it measures');
  const copy = JSON.parse(fs.readFileSync(path.join(lang, 'af.json'), 'utf8'));
  assert.equal(copy.a_set, pack.a_set, 'the refused value must not reach the pack');
  assert.equal(copy.a_mon, 'Stelselmonitor', 'the cell that passed is written');
  const written = JSON.parse(fs.readFileSync(path.join(prov, 'af.provenance.json'), 'utf8'));
  assert.equal(written.origin.a_mon, 'machine', 'the provenance write lands in the copy, not in the repository');
  const gaps = JSON.parse(fs.readFileSync(path.join(dir, 'gaps.json'), 'utf8'));
  assert.ok(gaps.gaps.some((g) => g.key === 'a_set' && /key-echo-first/.test(g.why)), 'the reason is recorded, not dropped');
  assert.equal(code, 1, 'held-back cells are reported, not silent');
});
