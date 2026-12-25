// The two failures must stay two failures: a list that cannot be read is not a list that is empty.
//
// Measured 2026-12-24 on run 51601700920: wrangler printed a banner before its JSON, the parse died on "line 2
// column 1", the workflow read that as "there is no namespace", ran the create path, and reported the wrong
// reason. A check that turns "I could not measure" into "the thing is not there" is the same defect as a gate
// that cannot refuse, so both directions are asserted here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const SCRIPT = path.join(import.meta.dirname, '..', 'tools', 'kv-id.mjs');
const run = (input) => spawnSync(process.execPath, [SCRIPT, 'LANG_FILL_CAP'], { input, encoding: 'utf8' });

const ID = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const LIST = JSON.stringify([
  { id: 'ffff', title: 'SOMETHING_ELSE' },
  { id: ID, title: 'LANG_FILL_CAP' },
]);

test('a banner before the JSON does not become an absence', () => {
  const banner = ' ⛅️ wrangler 3.114.0\n──────────────────\n';
  const r = run(banner + LIST + '\n');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, ID);
});

test('the id comes out of a plain list too', () => {
  const r = run(LIST);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, ID);
});

test('a list that was read and holds no such title is empty, not a failure', () => {
  const r = run(JSON.stringify([{ id: 'ffff', title: 'OTHER' }]));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
});

test('a truncated body says the list could not be read, and does not look empty', () => {
  const r = run('[{"id": "a1b2", "titl');
  assert.equal(r.status, 3);
  assert.match(r.stderr, /could not be read/);
  assert.equal(r.stdout, '');
});

test('output with no array at all says the list could not be read', () => {
  const r = run('error: authentication error\n');
  assert.equal(r.status, 3);
  assert.match(r.stderr, /could not be read/);
  assert.equal(r.stdout, '');
});

test('JSON that is not an array says the list could not be read', () => {
  const r = run('{"ok": true}');
  assert.equal(r.status, 3);
  assert.match(r.stderr, /could not be read/);
});
