// Proves the two conditions the worker exists to satisfy, against the real handler with a fake AI binding.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { quotaDecision, checkRequest } from '../src/guard.js';

function fakeKv(initial) {
  const store = new Map(Object.entries(initial || {}));
  return { get: async (k) => (store.has(k) ? store.get(k) : null), put: async (k, v) => { store.set(k, v); }, _store: store };
}
const call = (env, body, path) => worker.fetch(new Request('https://w.dev' + (path || '/fill'), {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
}), env);

test('the daily cap refuses at the boundary, not after it', () => {
  assert.equal(quotaDecision(0, 300).allow, true);
  assert.equal(quotaDecision(299, 300).allow, true);
  assert.equal(quotaDecision(300, 300).allow, false);
  assert.equal(quotaDecision(300, 300).status, 429);
  assert.equal(quotaDecision(301, 300).allow, false);
});

test('the handler answers 429 once the cap is spent, without calling the model', async () => {
  const day = new Date().toISOString().slice(0, 10);
  let called = 0;
  const env = { __TEST_IDENTITY: { repository: 'aethongroup/orion-os', ref: 'refs/heads/main' }, FILL_PATH: 'fill', DAILY_CAP: '300', CAP_KV: fakeKv({ ['cap:' + day]: '300' }),
    AI: { run: async () => { called++; return { response: 'should not happen' }; } } };
  const res = await call(env, { prompt: 'x' });
  assert.equal(res.status, 429);
  assert.equal((await res.json()).error, 'daily_cap_reached');
  assert.equal(called, 0, 'the model must not be called when the cap is spent');
});

test('a counted call increments the day counter', async () => {
  const day = new Date().toISOString().slice(0, 10);
  const kv = fakeKv({ ['cap:' + day]: '4' });
  const env = { __TEST_IDENTITY: { repository: 'aethongroup/orion-os', ref: 'refs/heads/main' }, FILL_PATH: 'fill', DAILY_CAP: '300', CAP_KV: kv, AI: { run: async () => ({ response: 'ok' }) } };
  const res = await call(env, { prompt: 'translate' });
  assert.equal(res.status, 200);
  assert.equal(kv._store.get('cap:' + day), '5');
  assert.equal((await res.json()).meta.used, 5);
});

test('the answer comes back byte-identical: no trim, no normalise, no re-wrap', async () => {
  const raw = '  \u0627\u0644\u0642\u0627\u0626\u0645\u0629 \u063a\u064a\u0631 \u0645\u062a\u0627\u062d\u0629\n\n';
  const env = { __TEST_IDENTITY: { repository: 'aethongroup/orion-os', ref: 'refs/heads/main' }, FILL_PATH: 'fill', DAILY_CAP: '300', CAP_KV: fakeKv(), AI: { run: async () => ({ response: raw }) } };
  const body = await (await call(env, { prompt: 'p' })).json();
  assert.equal(body.answer, raw);
  assert.equal(body.answer.length, raw.length);
});

test('an English answer is passed through too: the worker never hides a failure', async () => {
  const raw = 'The list of installed programs could not be read, so this build shows its own app';
  const env = { __TEST_IDENTITY: { repository: 'aethongroup/orion-os', ref: 'refs/heads/main' }, FILL_PATH: 'fill', DAILY_CAP: '300', CAP_KV: fakeKv(), AI: { run: async () => ({ response: raw }) } };
  const body = await (await call(env, { prompt: 'p' })).json();
  assert.equal(body.answer, raw);
});

test('max_tokens is clamped, so one call cannot buy an unbounded answer', () => {
  const v = checkRequest({ prompt: 'p', max_tokens: 100000 }, {});
  assert.equal(v.maxTokens, 400);
  assert.equal(checkRequest({ prompt: 'p', max_tokens: 0 }, {}).maxTokens, 1);
});

test('a prompt over the length limit is refused rather than truncated', async () => {
  const env = { __TEST_IDENTITY: { repository: 'aethongroup/orion-os', ref: 'refs/heads/main' }, FILL_PATH: 'fill', DAILY_CAP: '300', MAX_PROMPT_CHARS: '10', CAP_KV: fakeKv(), AI: { run: async () => ({ response: 'x' }) } };
  const res = await call(env, { prompt: 'a'.repeat(11) });
  assert.equal(res.status, 413);
  assert.equal((await res.json()).error, 'prompt_too_long');
});

test('the counter can be read without spending anything', async () => {
  const day = new Date().toISOString().slice(0, 10);
  let called = 0;
  const env = { __TEST_IDENTITY: { repository: 'aethongroup/orion-os', ref: 'refs/heads/main' }, FILL_PATH: 'fill', DAILY_CAP: '300', CAP_KV: fakeKv({ ['cap:' + day]: '7' }),
    AI: { run: async () => { called++; return { response: 'x' }; } } };
  const res = await worker.fetch(new Request('https://w.dev/fill', { method: 'GET' }), env);
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.used, 7);
  assert.equal(body.remaining, 293);
  assert.equal(called, 0);
});

test('a call with no token is refused before anything is spent, and a wrong method is 405', async () => {
  let called = 0;
  // No __TEST_IDENTITY, so this is the real verifier: the door must refuse on the absent token and never reach
  // the model. This replaced a case that asserted the old path gate, which is the mechanism that was removed -
  // an unguessable path is not authentication, and the test now asserts the thing that actually protects it.
  const env = { FILL_PATH: 'fill', DAILY_CAP: '300', CAP_KV: fakeKv(), AI: { run: async () => { called++; return { response: 'x' }; } } };
  const refused = await worker.fetch(new Request('https://w.dev/fill', { method: 'POST', body: JSON.stringify({ prompt: 'p' }) }), env);
  assert.equal(refused.status, 401);
  assert.equal((await refused.json()).error, 'no_token');
  assert.equal(called, 0);
  // A bearer that is not a JWT is refused too, and says so by name rather than by a bare 401.
  const junk = await worker.fetch(new Request('https://w.dev/fill', { method: 'POST', headers: { authorization: 'Bearer notajwt' }, body: JSON.stringify({ prompt: 'p' }) }), env);
  assert.equal(junk.status, 401);
  assert.equal((await junk.json()).error, 'not_a_jwt');
  // Three parts that are not JSON is a different refusal with its own name, so a reader can tell "someone sent
  // garbage" from "someone sent a well-formed token we will not honour".
  const three = await worker.fetch(new Request('https://w.dev/fill', { method: 'POST', headers: { authorization: 'Bearer not.a.jwt' }, body: JSON.stringify({ prompt: 'p' }) }), env);
  assert.equal(three.status, 401);
  assert.equal((await three.json()).error, 'jwt_unreadable');
  assert.equal(called, 0);
  const withId = { ...env, __TEST_IDENTITY: { repository: 'aethongroup/orion-os', ref: 'refs/heads/main' } };
  assert.equal((await worker.fetch(new Request('https://w.dev/fill', { method: 'PUT' }), withId)).status, 405);
});
