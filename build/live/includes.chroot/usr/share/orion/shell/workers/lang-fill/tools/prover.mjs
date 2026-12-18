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

/* Scripts that a Latin letter must never sit inside. Japanese and Korean mix Han, Kana and Hangul inside a
   word as a matter of course, and a Latin acronym inside those scripts is ordinary (PDF, USB, ORBIT), so the
   CJK scripts are deliberately not in this set: the rule below is about a Latin fragment smuggled into a word
   of a script that does not mix with Latin, which is what a model does when it half-translates.
   Found on 2026-12-17: the instruct route answered Belarusian "Рэзервовая графika" - Cyrillic г р а ф then
   Latin i k a - and this file accepted it, because the old check only asked whether the answer was in the
   wrong script altogether, never whether one word carried two. */
const NON_LATIN = /[\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Devanagari}\p{Script=Thai}\p{Script=Armenian}\p{Script=Georgian}]/u;
const LATIN = /\p{Script=Latin}/u;
const WORD = /[^\p{L}\p{M}]+/u;

export function mixedScriptWords(value) {
  const bad = [];
  for (const w of String(value).replace(PLACEHOLDER, ' ').split(WORD)) {
    if (w && LATIN.test(w) && NON_LATIN.test(w)) bad.push(w);
  }
  return bad;
}

/* A whole Latin word left in an answer written in another script. "sesion" inside Pashto is this: the model
   spelled the English word in Latin letters and left it there. Acronyms and units are not this - they are
   upper case or shorter than four letters - and a cell that genuinely keeps a Latin loanword is excused by
   the allowance file, per cell, with the reason written beside it. */
export function latinFragments(value) {
  const words = String(value).replace(PLACEHOLDER, ' ').split(WORD).filter(Boolean);
  const nonLatin = words.filter((w) => NON_LATIN.test(w)).length;
  const latin = words.filter((w) => LATIN.test(w) && !NON_LATIN.test(w)).length;
  if (nonLatin <= latin) return [];
  return [...new Set(words.filter((w) => !NON_LATIN.test(w) && LATIN.test(w) && w.length >= 4 && w === w.toLowerCase()))];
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
  const mixed = mixedScriptWords(a);
  if (mixed.length) return { ok: false, reason: `mixed script inside a word: ${mixed.slice(0, 3).join(', ')}` };
  const frags = latinFragments(a).filter((t) => !scoped(t));
  if (frags.length) return { ok: false, reason: `Latin letters left inside a non-Latin answer: ${frags.slice(0, 5).join(', ')}` };
  const cap = Math.max(80, String(source).length * 4);
  if (a.length > cap) return { ok: false, reason: `the answer is ${a.length} characters, over 4x the source (a preamble or an explanation)` };
  if (LEAD_IN.test(a)) return { ok: false, reason: 'the answer opens with an English lead-in' };
  return { ok: true, reason: '' };
}
