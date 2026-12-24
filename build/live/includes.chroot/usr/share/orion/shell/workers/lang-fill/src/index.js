// Language-fill worker: one prompt in, the model's answer out, unchanged.
//
// What this worker refuses to do:
//   - it does not trim, normalise, escape, re-wrap or otherwise tidy the answer;
//   - it does not decide whether an answer is acceptable - that is the prover's job in front of it;
//   - it does not retry, so a bad answer is visible to the caller instead of being papered over.
import { checkRequest, quotaDecision, json, clampInt, DEFAULTS } from './guard.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = '/' + (env.FILL_PATH || '\u0000none');
    if (url.pathname !== path) return json({ error: 'not_found' }, 404);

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
