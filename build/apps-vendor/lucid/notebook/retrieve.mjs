/* Which passages of the person's own files a question is about.
 *
 * Lexical, not embeddings, on purpose: it costs nothing, runs on the phone, works with no key and no
 * network, and - the part that matters here - its answer can be explained. When it picks a passage it
 * picked it for words the person can see. A vector search that silently retrieves the wrong lecture is
 * the failure this feature exists to avoid, and there is no quota left to spend finding out.
 *
 * Arabic needs two things the English default does not: the same normalisation the corpus used (see
 * corpus.mjs), and a light suffix strip, because الخلية and الخلايا share a root but not a string.
 */
import { normalise, tokens, contentTokens } from './corpus.mjs';

const AR_SUFFIX = /(ات|ون|ين|ان|ها|هم|هن|كم|نا|ي|ه)$/;

/* A term as a search sees it: normalised, and for Arabic, stripped of the plural/possessive suffixes that
 * would otherwise make one word into four. Stems of three characters or fewer are left alone, because
 * stripping "كل" to "ك" would match half the language. */
export function stem(term) {
  if (!term) return term;
  if (!/[\u0600-\u06FF]/.test(term)) return term;
  const s = term.replace(AR_SUFFIX, '');
  return s.length >= 3 ? s : term;
}

export function queryTerms(q) {
  return contentTokens(normalise(q)).map(stem);
}

/* BM25 over passages. k1 and b are the usual 1.2 and 0.75: they are not tuned here, and this comment
 * says so rather than implying a measurement nobody made. */
export function search(corpus, question, opts) {
  const k = (opts && opts.k) || 6;
  const terms = [...new Set(queryTerms(question))];
  const passages = corpus.passages || [];
  if (!terms.length || !passages.length) return [];

  const N = passages.length;
  const df = new Map();
  const toks = passages.map((p) => p.tokens.map(stem));
  for (const t of terms) {
    let n = 0;
    for (const arr of toks) if (arr.includes(t)) n++;
    df.set(t, n);
  }
  const avgdl = toks.reduce((a, b) => a + b.length, 0) / N || 1;
  const k1 = 1.2, b = 0.75;

  const scored = passages.map((p, i) => {
    const arr = toks[i];
    const len = arr.length || 1;
    let score = 0;
    const hits = [];
    const distinct = [];
    for (const t of terms) {
      const f = arr.filter((x) => x === t).length;
      if (!f) continue;
      const n = df.get(t) || 0;
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      score += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * (len / avgdl)));
      hits.push(t);
      /* A term in more than half the passages says nothing about which one is meant. Kept separately so
       * the refusal rule can ask for at least one term that actually distinguishes. */
      if (n <= N / 2) distinct.push(t);
    }
    return { passage: p, score, hits, distinct };
  });

  return scored
    .filter((r) => r.score > 0)
    .sort((a, b2) => b2.score - a.score || a.passage.id.localeCompare(b2.passage.id))
    .slice(0, k);
}

/* Whether the files answer this at all. A question the corpus knows nothing about must produce a refusal,
 * not the least-bad passage dressed up as an answer: an answer built on an irrelevant passage is exactly
 * the citation-shaped lie this feature is meant to make impossible. */
export function supported(results, opts) {
  const floor = (opts && opts.floor) != null ? opts.floor : 1.2;
  const need = (opts && opts.minHits) || 1;
  const best = results && results[0];
  if (!best) return { ok: false, reason: 'no-match' };
  if (best.score < floor) return { ok: false, reason: 'below-floor', best };
  if (best.hits.length < need) return { ok: false, reason: 'too-few-terms', best };
  /* The question has to share at least one word that is not in most passages. Without this, a question
   * built from common words clears any floor by matching everything a little. */
  if ((best.distinct || []).length < 1) return { ok: false, reason: 'no-distinctive-term', best };
  return { ok: true, best };
}
