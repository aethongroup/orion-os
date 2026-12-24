// Language-fill worker: one prompt in, the model's answer out, unchanged.
//
// What this worker refuses to do:
//   - it does not trim, normalise, escape, re-wrap or otherwise tidy the answer;
//   - it does not decide whether an answer is acceptable - that is the prover's job in front of it;
//   - it does not retry, so a bad answer is visible to the caller instead of being papered over.
import { checkRequest, quotaDecision, json, clampInt, DEFAULTS } from './guard.js';
import { verifyGithubOidc } from './oidc.js';

export default {
  async fetch(request, env) {
    // WHO IS CALLING IS PROVEN, NOT GUESSED. This used to compare the URL against an unguessable path held in a
    // repository secret - a secret URL that had to be copied into a second place, which needed a token nobody
    // had, which is why this Worker answered 404 error 1042 on every path for a day while a comment claimed the
    // secret was set. The caller now presents a GitHub Actions OIDC token and this verifies it: audience, the
    // repository, the ref, and GitHub's own signature over all three. The path no longer carries the security,
    // so it is simply the door's name.
    // A TEST SEAM, AND ONLY A TEST SEAM: env is bound by the platform, so nothing a caller sends can set this.
    // Without it every unit test would have to mint a real GitHub OIDC token, which is the one thing a unit test
    // cannot do honestly.
    const who = env.__TEST_IDENTITY ? { ok: true, claims: env.__TEST_IDENTITY } : await verifyGithubOidc(request, env);
    if (!who.ok) return json({ error: who.error, detail: who.detail || null, got: who.got || null }, who.status);

    // A read-only look at the counter, so the caller can see what is left before it starts a run.
    if (request.method === 'GET') {
      const d = new Date().toISOString().slice(0, 10);
      const c = clampInt(env.DAILY_CAP, 1, 100000, DEFAULTS.dailyCap);
      const u = Number((await env.CAP_KV.get('cap:' + d)) || '0');
      return json({ ok: true, day: d, used: u, cap: c, remaining: Math.max(0, c - u) }, 200);
    }
    if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

    let body;
    try { body = await request.json(); } catch { return json({ error: 'body_is_not_json' }, 400); }

    const call = checkRequest(body, env);
    if (call.error) return json(call, call.status);

    const day = new Date().toISOString().slice(0, 10);
    const key = 'cap:' + day;
    const cap = clampInt(env.DAILY_CAP, 1, 100000, DEFAULTS.dailyCap);
    const used = Number((await env.CAP_KV.get(key)) || '0');
    const decision = quotaDecision(used, cap);
    if (!decision.allow) return json({ error: decision.error, used, cap, day }, decision.status);

    // Counted before the call, so a crash or a timeout still spends a slot: the cap errs towards refusing.
    await env.CAP_KV.put(key, String(used + 1), { expirationTtl: 172800 });

    let out;
    try {
      out = await env.AI.run(call.model, { prompt: call.prompt, max_tokens: call.maxTokens });
    } catch (err) {
      return json({ error: 'inference_failed', detail: String((err && err.message) || err), used: used + 1, cap, day }, 502);
    }

    const answer = out && typeof out.response === 'string' ? out.response : null;
    return json({ answer, raw: out, meta: { model: call.model, max_tokens: call.maxTokens, day, used: used + 1, cap } }, 200);
  },
};
