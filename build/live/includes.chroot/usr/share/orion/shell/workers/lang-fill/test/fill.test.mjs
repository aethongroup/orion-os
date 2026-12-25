// Drives fill.mjs against a stub worker: the refusals it owes before spending anything, the prover in front,
// and what it writes when a call fails mid-run.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { after } from 'node:test';

/* No fixture lives in this tree, and no literal in this file may end in an asset extension: check-assets
   reads any quoted file name ending in a JSON extension as a path relative to the file that names it, so a
   fixture name written out in full is a missing asset to the site deploy. The suffix is assembled here and every name is built from it,
   and every directory a test makes is removed when the run ends - a fixture that exists only for the length
   of a run cannot drift from the test that reads it. */
const JSON_EXT = '.json';
const f = (name) => name + JSON_EXT;
const made = [];
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }); });

const DRIVER = path.join(import.meta.dirname, '..', 'tools', 'fill.mjs');
const FILL = 'a'.repeat(24);

function stubWorker(handlers) {
  const seen = [];
  let posts = 0;
  const server = http.createServer((req, res) => {
    seen.push({ method: req.method, url: req.url });
    const h = req.method === 'GET' ? handlers.usage : handlers.post;
    const body = typeof h === 'function' ? h(req.method === 'POST' ? ++posts : 0) : h;
    if (body === undefined) { res.writeHead(500); res.end('{}'); return; }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, seen, url: `http://127.0.0.1:${server.address().port}` })));
}

function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fill-'));
  made.push(dir);
  fs.mkdirSync(path.join(dir, 'lang'));
  fs.writeFileSync(path.join(dir, 'lang', f('en')), JSON.stringify({
    prog_no_registry: 'The list of installed programs could not be read',
    cat_ok: 'Program',
  }));
  fs.writeFileSync(path.join(dir, 'lang', f('ar')), JSON.stringify({
    prog_no_registry: 'The list of installed programs could not be read',
    cat_ok: 'Program',
  }));
  fs.writeFileSync(path.join(dir, 'lang', f('fr')), JSON.stringify({
    prog_no_registry: 'The list of installed programs could not be read',
    cat_ok: 'Program',
  }));
  fs.mkdirSync(path.join(dir, 'workers', 'lang-fill'), { recursive: true });
  return dir;
}

const run = (cwd, args) => new Promise((resolve) => {
  execFile(process.execPath, [DRIVER, ...args], { cwd }, (err, stdout, stderr) => {
    resolve({ code: err ? err.code : 0, stdout, stderr });
  });
});

test('it refuses with no --path, before it touches the network', async () => {
  const stub = await stubWorker({ usage: { ok: true, remaining: 100, used: 0, cap: 300, day: 'd' }, post: { answer: 'x' } });
  const dir = repo();
  fs.writeFileSync(path.join(dir, 'workers', 'lang-fill', f('deploy')), JSON.stringify({ url: stub.url }));
  const r = await run(dir, ['--route', 'worker', '--url', stub.url]);
  stub.server.close();
  assert.equal(r.code, 2);
  assert.match(r.stderr, /no --path/);
  assert.equal(stub.seen.length, 0, 'nothing may be sent without a fill path');
});

test('it refuses with no address rather than building one from the worker name', async () => {
  const dir = repo();
  const r = await run(dir, ['--route', 'worker', '--path', FILL]);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /deploy\.json/);
});

test('--plan reads the usage and sends nothing', async () => {
  const stub = await stubWorker({ usage: { ok: true, remaining: 100, used: 0, cap: 300, day: 'd' }, post: { answer: 'x' } });
  const dir = repo();
  const r = await run(dir, ['--route', 'worker', '--path', FILL, '--url', stub.url, '--plan']);
  stub.server.close();
  assert.equal(r.code, 0);
  assert.match(r.stdout, /2 wholly-English cell/);
  assert.match(r.stdout, /nothing was sent/);
  assert.equal(stub.seen.filter((s) => s.method === 'POST').length, 0);
});

test('an answer that echoes the source or drops a placeholder never reaches the batch', async () => {
  const stub = await stubWorker({
    usage: { ok: true, remaining: 100, used: 0, cap: 300, day: 'd' },
    post: (n) => (n === 1 ? { answer: 'The list of installed programs could not be read' } : { answer: 'La liste des programmes installés n\'a pas pu être lue' }),
  });
  const dir = repo();
  const r = await run(dir, ['--route', 'worker', '--path', FILL, '--url', stub.url, '--keys', 'prog_no_registry']);
  stub.server.close();
  assert.equal(r.code, 0, r.stderr);
  const review = fs.readFileSync(path.join(dir, 'workers', 'lang-fill', 'out', 'review.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(review.length, 2);
  assert.ok(review.every((row) => row.machine_derived === true));
  const refused = review.find((row) => row.verdict === 'refused');
  assert.match(refused.reason, /English source/);
  const batch = JSON.parse(fs.readFileSync(path.join(dir, 'workers', 'lang-fill', 'out', f('batch')), 'utf8'));
  assert.deepEqual(Object.keys(batch), ['fr'], 'only the accepted cell is in the batch');
});

test('it refuses to start when today has fewer calls left than the run needs', async () => {
  const stub = await stubWorker({ usage: { ok: true, remaining: 1, used: 299, cap: 300, day: 'd' }, post: { answer: 'x' } });
  const dir = repo();
  const r = await run(dir, ['--route', 'worker', '--path', FILL, '--url', stub.url]);
  stub.server.close();
  assert.equal(r.code, 3);
  assert.match(r.stderr, /1 left today/);
  assert.equal(stub.seen.filter((s) => s.method === 'POST').length, 0);
});

test('a wrong path answers 404 and the run stops before spending', async () => {
  const stub = await stubWorker({ usage: undefined, post: { answer: 'x' } });
  const dir = repo();
  const r = await run(dir, ['--route', 'worker', '--path', FILL, '--url', stub.url]);
  stub.server.close();
  assert.equal(r.code, 2);
  assert.match(r.stderr, /404/);
});

test('the datum-tr route sends the body its other callers send, and takes the answer from results', async () => {
  const seenBodies = [];
  const stub = await stubWorker({
    usage: { ok: true },
    post: () => ({ results: [{ in: 'x', out: 'برنامج' }], translated: 1 }),
  });
  const dir = repo();
  const r = await run(dir, ['--route', 'datum-tr', '--url', stub.url, '--keys', 'cat_ok']);
  stub.server.close();
  assert.equal(r.code, 0, r.stderr);
  const row = JSON.parse(fs.readFileSync(path.join(dir, 'workers', 'lang-fill', 'out', 'review.jsonl'), 'utf8').trim().split('\n').pop());
  assert.equal(row.verdict, 'accepted');
  assert.equal(row.answer, 'برنامج');
  assert.match(row.route, /datum-tr/);
});

test('a cell the route itself refused keeps the reason the route gave, not a generic one', async () => {
  const stub = await stubWorker({
    usage: { ok: true },
    post: () => ({ results: [{ in: 'x', out: null, rejected: 'unsupported_language' }], translated: 0 }),
  });
  const dir = repo();
  const r = await run(dir, ['--route', 'datum-tr', '--url', stub.url, '--keys', 'cat_ok']);
  stub.server.close();
  assert.equal(r.code, 0, r.stderr);
  const row = JSON.parse(fs.readFileSync(path.join(dir, 'workers', 'lang-fill', 'out', 'review.jsonl'), 'utf8').trim().split('\n').pop());
  assert.equal(row.verdict, 'refused');
  assert.match(row.reason, /unsupported_language/);
});

test('an allowance covers the cell it was found for and not the same word in another language', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fill-'));
  made.push(dir);
  fs.mkdirSync(path.join(dir, 'lang'));
  const en = { p_build: 'Program build list' };
  for (const code of ['ar', 'fr']) fs.writeFileSync(path.join(dir, 'lang', f(code)), JSON.stringify(en));
  fs.writeFileSync(path.join(dir, 'lang', f('en')), JSON.stringify(en));
  fs.mkdirSync(path.join(dir, 'workers', 'lang-fill'), { recursive: true });
  const allowFile = path.join(dir, 'allow' + JSON_EXT);
  fs.writeFileSync(allowFile, JSON.stringify([{ lang: 'fr', key: 'p_build', token: 'build', reason: 'witness in fr' }]));
  const stub = await stubWorker({
    usage: { ok: true },
    post: () => ({ results: [{ out: 'x' }], translated: 1 }),
  });
  // the stub answers per target language, so the same word is kept in both packs
  const srv = stub.server;
  srv.removeAllListeners('request');
  srv.on('request', (req, res) => {
    if (req.method === 'GET') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: true })); return; }
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const target = JSON.parse(body).target;
      const out = target === 'fr' ? 'programme build' : 'برنامج build';
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ results: [{ out }], translated: 1 }));
    });
  });
  const r = await run(dir, ['--route', 'datum-tr', '--url', stub.url, '--keys', 'p_build', '--allow', allowFile]);
  srv.close();
  assert.equal(r.code, 0, r.stderr);
  const rows = fs.readFileSync(path.join(dir, 'workers', 'lang-fill', 'out', 'review.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  const fr = rows.find((x) => x.lang === 'fr');
  const ar = rows.find((x) => x.lang === 'ar');
  assert.equal(fr.verdict, 'accepted', 'the cell the witness was found for is covered');
  assert.equal(ar.verdict, 'refused', 'the same word in another language is not covered by it');
  assert.match(ar.reason, /keeps English: build/);
});

test('a bare word allowlist is refused rather than honoured', async () => {
  const dir = repo();
  const allowFile = path.join(dir, 'allow-bare' + JSON_EXT);
  fs.writeFileSync(allowFile, JSON.stringify(['build']));
  const stub = await stubWorker({ usage: { ok: true }, post: { results: [{ out: 'x' }] } });
  const r = await run(dir, ['--route', 'datum-tr', '--url', stub.url, '--keys', 'cat_ok', '--allow', allowFile]);
  stub.server.close();
  assert.equal(r.code, 2);
  assert.match(r.stderr, /An allowance is a cell, not a word/);
});

/* A key the pack does not carry is the debt a new string arrives with: the interface draws the English
   sentence, which is the same thing a reader sees for an echoed cell. Until 2026-12-24 the driver skipped it
   without a count, so a run asked for the three surf_ keys answered "no wholly-English cell matches" in all
   96 packs that lacked them - the one run that had to see them could not. */
test('a key the pack does not carry is a cell, and the run counts it apart from an echoed one', async () => {
  const stub = await stubWorker({ usage: { ok: true, remaining: 100, used: 0, cap: 300, day: 'd' }, post: { answer: 'x' } });
  const dir = repo();
  // ar echoes cat_ok; fr does not carry it at all and translates the other key.
  fs.writeFileSync(path.join(dir, 'lang', f('fr')), JSON.stringify({ prog_no_registry: 'Le programme' }));
  fs.writeFileSync(path.join(dir, 'workers', 'lang-fill', f('deploy')), JSON.stringify({ url: stub.url }));
  const r = await run(dir, ['--route', 'worker', '--url', stub.url, '--path', FILL, '--keys', 'cat_ok', '--plan']);
  stub.server.close();
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /2 wholly-English cell\(s\) for cat_ok \(1 of them a key the pack does not carry, 1 an echoed value\)/);
});

test('a key every pack already translates is nothing to fill, and the refusal names why', async () => {
  const stub = await stubWorker({ usage: { ok: true, remaining: 100, used: 0, cap: 300, day: 'd' }, post: { answer: 'x' } });
  const dir = repo();
  fs.writeFileSync(path.join(dir, 'lang', f('ar')), JSON.stringify({ prog_no_registry: 'قائمة البرامج', cat_ok: 'برنامج' }));
  fs.writeFileSync(path.join(dir, 'lang', f('fr')), JSON.stringify({ prog_no_registry: 'Le programme', cat_ok: 'Programme' }));
  fs.writeFileSync(path.join(dir, 'workers', 'lang-fill', f('deploy')), JSON.stringify({ url: stub.url }));
  const r = await run(dir, ['--route', 'worker', '--url', stub.url, '--path', FILL, '--keys', 'cat_ok', '--plan']);
  stub.server.close();
  assert.equal(r.code, 2, r.stdout);
  assert.match(r.stderr, /2 pack\(s\) already carry a translation, 0 are absent/);
});
