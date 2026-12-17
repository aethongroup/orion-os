// What counts as a translated cell, decided here and nowhere else.
//
// The worker in front of this file returns the model's answer untouched on purpose, so this is the only
// thing between a model's output and a pack. It is a set of refusals, not a judgement of quality: it can
// say "this is not a translation of that string", and it can never say "this one is good".
//
// An English cell is not an empty cell: an answer that repeats the source is refused, because writing it
// into a pack would turn a visible gap into a cell that looks translated and is not.

const PLACEHOLDER = /\{[A-Za-z0-9_]+\}|%[sd]|<[A-Za-z0-9_-]+>/g;

export function placeholders(value) {
  return (String(value).match(PLACEHOLDER) || []).map((s) => s.toLowerCase()).sort();
}

export function englishTokens(value) {
  return [...new Set(
    String(value)
      .replace(PLACEHOLDER, ' ')
      // Letters, not ASCII letters: splitting on [^A-Za-z] cuts Azerbaijani "listəsi" into "list" and "si"
      // and then refuses a correct translation for keeping a word that was never there.
      .split(/[^\p{L}\p{N}]+/u)
      .map((s) => s.toLowerCase())
      .filter((s) => s.length >= 3),
  )];
}

const LEAD_IN = /^\s*(here\s+is|here's|sure[,:]|the\s+translation|translation\s*:|in\s+[a-z]+\s*:)/i;

/* The allowance is per cell, never per token. A list of bare words would let a witness found for "build" in
   Danish excuse the same word in Malay, which is the reasoning that fills a pack with English and calls it
   translated. An entry names lang, key and token, and it excuses that token in that cell only. */
export function allowKey(lang, key, token) {
  return String(lang) + '|' + String(key) + '|' + String(token).toLowerCase();
}

export function verdict(source, answer, opts = {}) {
  const allow = new Set((opts.allow || []).map((e) => (typeof e === 'string' ? e : allowKey(e.lang, e.key, e.token))));
  const scoped = (t) => allow.has(allowKey(opts.lang, opts.key, t)) || allow.has(String(t).toLowerCase());
  if (typeof answer !== 'string') return { ok: false, reason: 'the route returned no answer string' };
  const a = answer.trim();
  if (!a) return { ok: false, reason: 'the answer is empty' };
  if (a.toLowerCase() === String(source).trim().toLowerCase()) {
    return { ok: false, reason: 'the answer is the English source' };
  }
  const want = placeholders(source);
  const got = placeholders(answer);
  if (want.join('\u0000') !== got.join('\u0000')) {
    return { ok: false, reason: `placeholders changed: source has ${JSON.stringify(want)}, answer has ${JSON.stringify(got)}` };
  }
  const kept = englishTokens(answer).filter((t) => englishTokens(source).includes(t) && !scoped(t));
  if (kept.length) return { ok: false, reason: `keeps English: ${kept.join(', ')}` };
  const cap = Math.max(80, String(source).length * 4);
  if (a.length > cap) return { ok: false, reason: `the answer is ${a.length} characters, over 4x the source (a preamble or an explanation)` };
  if (LEAD_IN.test(a)) return { ok: false, reason: 'the answer opens with an English lead-in' };
  return { ok: true, reason: '' };
}
