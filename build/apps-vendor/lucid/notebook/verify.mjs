/* The citation check: an answer is only an answer if the passages behind it say what it says.
 *
 * A model asked to cite will happily attach a real passage id to a sentence that passage does not
 * support. A check that only asks "does this id exist" passes that lie. So every sentence is checked
 * against the passage it names, on the text: either the sentence quotes the passage and the quote is
 * really in it, or enough of the sentence's own content words appear in that passage for the citation to
 * be doing work. A sentence that fails is dropped, and an answer with nothing left is a refusal.
 *
 * This module has no model in it. It takes what a model returned and decides whether a person may be
 * shown it, which is the one decision that must not depend on the model's goodwill.
 */
import { normalise, contentTokens } from './corpus.mjs';
import { stem } from './retrieve.mjs';

function contentTerms(s) {
  return contentTokens(normalise(s)).map(stem);
}

/* How much of the sentence the passage has to contain for the citation to count as support. Chosen, not
 * measured: a sentence about one thing should have most of its content words in the passage it cites, and
 * a sentence stitched from three passages should not pass on one shared word. */
const SUPPORT = 0.6;

export function verifySentence(sentence, corpus, opts) {
  const support = (opts && opts.support) || SUPPORT;
  const ids = Array.isArray(sentence && sentence.passage_ids) ? sentence.passage_ids : [];
  if (!ids.length) return { ok: false, reason: 'no-citation' };
  const known = ids.map((id) => corpus.passages.find((p) => p.id === id)).filter(Boolean);
  if (!known.length) return { ok: false, reason: 'citation-not-in-corpus', cited: ids };

  const quote = sentence.quote ? normalise(sentence.quote) : '';
  if (quote) {
    const holder = known.find((p) => p.norm.includes(quote));
    if (!holder) return { ok: false, reason: 'quote-not-in-cited-passage', cited: ids };
    return { ok: true, citations: [{ passage: holder, quote: sentence.quote }] };
  }

  const need = contentTerms(sentence.text || '');
  if (!need.length) return { ok: false, reason: 'no-content', cited: ids };
  let best = null;
  for (const p of known) {
    const have = new Set(p.tokens.map(stem));
    const hit = need.filter((t) => have.has(t)).length;
    const ratio = hit / need.length;
    if (!best || ratio > best.ratio) best = { passage: p, ratio, hit };
  }
  if (!best || best.ratio < support) {
    return { ok: false, reason: 'citation-does-not-support', cited: ids, ratio: best ? best.ratio : 0 };
  }
  return { ok: true, citations: [{ passage: best.passage, quote: null, ratio: best.ratio }] };
}

/* What a person is shown, after the check.
 * kept:    sentences that survived, each with the passage behind it
 * dropped: the ones that did not, with the reason, so a report can say why rather than "it refused"
 * refused: true when nothing survived - the honest answer when the files do not support one
 */
export function verifyAnswer(raw, corpus, opts) {
  const sentences = Array.isArray(raw && raw.sentences) ? raw.sentences : [];
  const kept = [];
  const dropped = [];
  for (const s of sentences) {
    const r = verifySentence(s, corpus, opts);
    if (r.ok) kept.push({ text: String(s.text || '').trim(), citations: r.citations });
    else dropped.push({ text: String((s && s.text) || '').trim(), reason: r.reason, cited: r.cited || [], ratio: r.ratio });
  }
  return { kept, dropped, refused: kept.length === 0, checked: sentences.length };
}
