// Pure decisions for the language-fill worker. No I/O, so the tests can drive them directly.
export const DEFAULTS = {
  model: '@cf/meta/llama-3.1-8b-instruct-fp8-fast',
  maxTokens: 400,
  maxPromptChars: 2000,
  dailyCap: 300,
};

export function clampInt(value, lo, hi, dflt) {
  const n = Number(value);
  if (!Number.isFinite(n)) return dflt;
  return Math.min(hi, Math.max(lo, Math.trunc(n)));
}

export function quotaDecision(used, cap) {
  const u = Number(used) || 0;
  const c = Number(cap);
  if (!Number.isFinite(c) || c <= 0) return { allow: false, status: 503, error: 'cap_not_configured' };
  if (u >= c) return { allow: false, status: 429, error: 'daily_cap_reached' };
  return { allow: true };
}

// Returns {error,status} or the normalised call {model,prompt,maxTokens}.
export function checkRequest(body, env) {
  const e = env || {};
  if (!body || typeof body !== 'object') return { error: 'body_must_be_json_object', status: 400 };
  if (typeof body.prompt !== 'string') return { error: 'prompt_must_be_a_string', status: 400 };
  const maxPromptChars = clampInt(e.MAX_PROMPT_CHARS, 1, 100000, DEFAULTS.maxPromptChars);
  if (body.prompt.length === 0) return { error: 'prompt_is_empty', status: 400 };
  if (body.prompt.length > maxPromptChars) {
    return { error: 'prompt_too_long', status: 413, length: body.prompt.length, max: maxPromptChars };
  }
  const maxTokens = clampInt(body.max_tokens, 1, DEFAULTS.maxTokens, DEFAULTS.maxTokens);
  const model = typeof body.model === 'string' && body.model ? body.model : (e.MODEL || DEFAULTS.model);
  return { model, prompt: body.prompt, maxTokens };
}

export function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}
