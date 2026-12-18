// The --stale mode of the driver: the debt where a pack HAS a translation and it is the sentence that was
// corrected in English. The two directions are both proven here, because the mode is only worth having if it
// picks the cell that is owed and refuses the cell that is not:
//   - a cell whose pack value still hashes to the recorded replaced value is picked;
//   - a cell whose pack value has already changed is skipped even while the pending file still lists it.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { after } from 'node:test';

/* No fixture name is written out with its extension: check-assets reads a quoted file name ending in a JSON
   extension as a path relative to the file that names it, and a fixture that only exists for the length of a
   run would read as a missing asset. Every name is built from the suffix and every directory is removed. */
const JSON_EXT = '.json';
const f = (name) => name + JSON_EXT;
const made = [];
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }); });

const DRIVER = path.join(import.meta.dirname, '..', 'tools', 'fill.mjs');
const FILL = 'a'.repeat(24);
const h = (s) => crypto.createHash('sha256').update(String(s), 'utf8').digest('hex').slice(0, 16);

function stubWorker(answer) {
  const server = http.createServer((req, res) => {
    const body = req.method === 'GET' ? { ok: true, remaining: 100, used: 0, cap: 300, day: 'd' } : { answer };
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` })));
}

/* A pack that carries the old sentence for icf_1_n and the corrected sentence for icf_1_d - the two states
   the pending file can describe, one of each. */
const OLD_DE = 'Alte Beschreibung mit einer Kachel dahinter';
const NEW_DE = 'Ein Verlauf ueber das Glyphenzeichen selbst. Keine Kachel dahinter.';
function repo({ pendingRows, packExtra = {} }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stale-'));
  made.push(dir);
  fs.mkdirSync(path.join(dir, 'lang'));
  fs.mkdirSync(path.join(dir, 'tools'));
  fs.writeFileSync(path.join(dir, 'lang', f('en')), JSON.stringify({
    icf_1_n: 'Solid gradient glyph',
    icf_1_d: 'One gradient across the glyph itself. No tile behind it.',
  }));
  fs.writeFileSync(path.join(dir, 'lang', f('de')), JSON.stringify({
    icf_1_n: OLD_DE,
    icf_1_d: NEW_DE,
    ...packExtra,
  }));
  fs.writeFileSync(path.join(dir, 'tools', f('stale-copy-pending')), JSON.stringify({ rows: pendingRows }));
  return dir;
}

const run = (cwd, args) => new Promise((resolve) => {
  execFile(process.execPath, [DRIVER, ...args], { cwd }, (err, stdout, stderr) => {
    resolve({ code: err ? err.code : 0, stdout, stderr });
  });
});

const reviewOf = (dir) => {
  const p = path.join(dir, 'out', 'review.jsonl');
  if (!fs.existsSync(p)) return [];
  return fs.readFileSync(p, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
};

test('it picks the cell whose pack value is still the replaced sentence, and leaves the corrected one alone', async () => {
  const stub = await stubWorker('Durchgehender Verlauf im Glyphenzeichen selbst.');
  // Both rows are listed. icf_1_n's pack value still hashes to the recorded value: it is owed.
  // icf_1_d's row records the hash of the OLD wording while the pack already carries the corrected one: it
  // is still listed, and it is not owed.
  const dir = repo({ pendingRows: [
    { locale: 'de', key: 'icf_1_n', old: h(OLD_DE) },
    { locale: 'de', key: 'icf_1_d', old: h('die alte Fassung, die ersetzt wurde') },
  ] });
  const r = await run(dir, ['--stale', '--pending', path.join(dir, 'tools', f('stale-copy-pending')), '--keys', 'icf_*', '--route', 'worker', '--url', stub.url, '--path', FILL, '--out', path.join(dir, 'out')]);
  stub.server.close();
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /1 stale cell\(s\)/, 'it must see exactly one owed cell');
  assert.match(r.stdout, /1 listed row\(s\) already clear/, 'it must say the listed row it skipped was already clear');
  const rows = reviewOf(dir);
  assert.equal(rows.length, 1, 'one cell attempted, not two');
  assert.equal(rows[0].key, 'icf_1_n');
  assert.equal(rows[0].stale, true, 'the row records that it replaces a recorded value');
  assert.equal(rows[0].replaced, h(OLD_DE), 'and which value it replaces');
  assert.equal(rows[0].verdict, 'accepted');
  const batch = JSON.parse(fs.readFileSync(path.join(dir, 'out', 'batch' + JSON_EXT), 'utf8'));
  assert.deepEqual(Object.keys(batch), ['de']);
  assert.deepEqual(Object.keys(batch.de), ['icf_1_n'], 'the corrected cell must not be in the batch');
});

test('it refuses the cell that is already correct even though the pending file still lists it', async () => {
  const stub = await stubWorker('x');
  const dir = repo({ pendingRows: [
    { locale: 'de', key: 'icf_1_d', old: h('die alte Fassung, die ersetzt wurde') },
  ] });
  const r = await run(dir, ['--stale', '--pending', path.join(dir, 'tools', f('stale-copy-pending')), '--keys', 'icf_*', '--route', 'worker', '--url', stub.url, '--path', FILL, '--out', path.join(dir, 'out')]);
  stub.server.close();
  assert.equal(r.code, 2, 'nothing to fill is a refusal, not a pass');
  assert.match(r.stderr, /already clear/);
  assert.equal(reviewOf(dir).length, 0, 'no cell may be called, let alone written');
});

test('a row naming a key the shell does not carry is skipped, not filled', async () => {
  const stub = await stubWorker('x');
  // The pack carries the key and its value still matches the recorded hash - so the ONLY thing standing
  // between this row and a call is that English does not carry the key and there is nothing to translate from.
  const dir = repo({
    pendingRows: [{ locale: 'de', key: 'icf_9_n', old: h('alte Fassung fuer eine Familie, die es nicht mehr gibt') }],
    packExtra: { icf_9_n: 'alte Fassung fuer eine Familie, die es nicht mehr gibt' },
  });
  const r = await run(dir, ['--stale', '--pending', path.join(dir, 'tools', f('stale-copy-pending')), '--keys', 'icf_*', '--route', 'worker', '--url', stub.url, '--path', FILL, '--out', path.join(dir, 'out')]);
  stub.server.close();
  assert.equal(r.code, 2);
  assert.match(r.stderr, /name a pack or a key that is not there/);
  assert.equal(reviewOf(dir).length, 0);
});

test('an unreadable pending file stops the run before anything is spent', async () => {
  const stub = await stubWorker('x');
  const dir = repo({ pendingRows: [] });
  const r = await run(dir, ['--stale', '--pending', path.join(dir, 'tools', 'not-here'), '--keys', 'icf_*', '--route', 'worker', '--url', stub.url, '--path', FILL, '--out', path.join(dir, 'out')]);
  stub.server.close();
  assert.equal(r.code, 2);
  assert.match(r.stderr, /could not be read/);
});
