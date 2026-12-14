/* The notebook's corpus: the files a person loads, cut into passages that an answer can point at.
 *
 * The defining property of this feature is the citation. An answer without a passage behind it is the
 * failure, so every unit an answer can cite has a stable id and the exact character range it came from.
 * Nothing here talks to a model, reads a network or knows what a browser is: it is the part that decides
 * what a citation CAN refer to, and it is proved in node against real documents.
 */

/* Arabic is the language this has to work in first, and Arabic text arrives with diacritics, tatweel and
 * four spellings of alef. Normalising both the passage and the question the same way is what makes a
 * question about الخَلِيَّة find a passage that says الخلية. */
const AR_DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const AR_TATWEEL = /\u0640/g;

export function normalise(s) {
  let t = String(s == null ? '' : s).normalize('NFKC').toLowerCase();
  t = t.replace(AR_DIACRITICS, '').replace(AR_TATWEEL, '');
  // One spelling per letter: alef with hamza, alef with madda and bare alef are the same letter here;
  // alef maqsura is yeh; teh marbuta is heh. Without this, البحث and البحث with different codepoints
  // are two different words to a search that a reader would call one.
  t = t.replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627').replace(/\u0649/g, '\u064A').replace(/\u0629/g, '\u0647');
  // Punctuation and symbols become spaces, so a hyphen or a full stop cannot glue two words into one
  // token that nothing else matches.
  t = t.replace(/[^\p{L}\p{N}]+/gu, ' ');
  return t.replace(/\s+/g, ' ').trim();
}

/* Words that carry no subject. They are removed before a passage is scored and before a citation is
 * judged to be supported, because a question made of them matches every passage equally - which is how
 * "what is the capital of Peru" scored six hits in a corpus about photosynthesis and passed a floor. */
export const STOPWORDS = new Set(('a an the of in on at to for from by with without and or but if then than that this these those is are was were be been being it its as into over under about more most other some such no not only own same so too very can will just don should now ' +
  'what who whom whose when where why how which do does did has have had ' +
  'من في على إلى عن مع هذا هذه ذلك تلك التي الذي الذين ما لا لم لن هو هي هم كان كانت يكون أن إن أو ثم قد كل بعض غير بين عند حتى').split(' '));

export function contentTokens(norm) {
  return tokens(norm).filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

export function tokens(norm) {
  return norm ? norm.split(' ').filter(Boolean) : [];
}

/* Cut a document into passages an answer can cite.
 *
 * Paragraph boundaries are respected first, because a passage that starts mid-sentence is a passage a
 * person cannot check. A paragraph longer than the target is split on sentence ends; a paragraph much
 * shorter is joined to its neighbour up to the target, so a heading or a one-line list item does not
 * become a "passage" that says nothing on its own.
 *
 * `start` and `end` are character offsets into the ORIGINAL text, not the normalised one, so a citation
 * can be shown to a person as it was written, diacritics and all.
 */
export function chunk(text, opts) {
  const target = (opts && opts.target) || 700;
  const minLen = (opts && opts.min) || 120;
  const src0 = String(text == null ? '' : text);
  /* HTML comments and script blocks are not the person's words, and a document exported from a web page
   * or a wiki carries its own header in one. They are replaced by spaces of the same length rather than
   * removed, so every offset below still points at the original text - and they are replaced before
   * anything is chunked, so a citation can never point at a licence line. The screenshot of the notes view
   * is what caught this: the first citation quoted "Source: https://en.wikipedia.org/wiki/Photosynthesis". */
  const src = src0.replace(/<!--[\s\S]*?-->/g, (m) => ' '.repeat(m.length)).replace(/<script[\s\S]*?<\/script>/gi, (m) => ' '.repeat(m.length));
  const paras = [];
  const re = /[^\n]+(?:\n[^\n]+)*/g;
  let m;
  while ((m = re.exec(src))) {
    const raw = m[0];
    const lead = raw.length - raw.replace(/^\s+/, '').length;
    const body = raw.trim();
    if (!body) continue;
    paras.push({ start: m.index + lead, end: m.index + lead + body.length, text: body });
  }

  const pieces = [];
  for (const p of paras) {
    if (p.text.length <= target * 1.4) { pieces.push(p); continue; }
    // Long paragraph: split on sentence ends, keeping offsets exact.
    const sentenceEnd = /[.!?؟。]+(?=\s|$)/g;
    let from = 0;
    const cuts = [0];
    while ((m = sentenceEnd.exec(p.text))) cuts.push(m.index + m[0].length);
    cuts.push(p.text.length);
    for (let i = 1; i < cuts.length; i++) {
      const a = cuts[i - 1], b = cuts[i];
      if (b - from >= target || i === cuts.length - 1) {
        const seg = p.text.slice(from, b);
        if (seg.trim()) {
          const lead = seg.length - seg.replace(/^\s+/, '').length;
          pieces.push({ start: p.start + from + lead, end: p.start + b, text: seg.trim() });
        }
        from = b;
      }
    }
  }

  const out = [];
  let cur = null;
  for (const piece of pieces) {
    if (!cur) { cur = { ...piece }; continue; }
    const would = piece.end - cur.start;
    if (cur.text.length < minLen || would <= target) {
      cur = { start: cur.start, end: piece.end, text: src.slice(cur.start, piece.end) };
    } else {
      out.push(cur); cur = { ...piece };
    }
  }
  if (cur) out.push(cur);
  /* A passage has to carry prose. A line of dashes, a page number or a table rule is not something an
   * answer can be grounded in, and a citation pointing at one looks like a source without being one. */
  return out.filter((p) => {
    const t = p.text.trim();
    if (!t) return false;
    const letters = (t.match(/\p{L}/gu) || []).length;
    return letters >= 20 && letters / t.length >= 0.4;
  });
}

/* One document in, one corpus entry out. `id` must be stable across a session: it is half of every
 * citation an answer carries, so a passage id that changes between the answer and the check would make
 * a real citation look invented. */
export function addDocument(corpus, doc) {
  const docId = String(doc.id);
  const passages = chunk(doc.text, doc.opts).map((p, i) => {
    const norm = normalise(p.text);
    return { id: docId + '#' + i, docId, index: i, name: doc.name || docId, start: p.start, end: p.end, text: p.text, norm, tokens: tokens(norm) };
  });
  /* `pages` is the document's own page map when it has one - a PDF does - so a citation can say which page
   * the passage is on. A text file has none and says nothing about pages rather than inventing one. */
  const entry = { id: docId, name: doc.name || docId, chars: String(doc.text || '').length };
  if (Array.isArray(doc.pages) && doc.pages.length) entry.pages = doc.pages;
  return { docs: [...corpus.docs, entry], passages: [...corpus.passages, ...passages] };
}

export function emptyCorpus() {
  return { docs: [], passages: [] };
}

export function passageById(corpus, id) {
  return corpus.passages.find((p) => p.id === id) || null;
}

/* Which page of a document a passage is on, when the document has pages. */
export function pageOf(corpus, passage) {
  if (!passage) return null;
  const doc = corpus.docs.find((d) => d.id === passage.docId);
  if (!doc || !doc.pages) return null;
  const hit = doc.pages.find((p) => passage.start >= p.start && passage.start <= p.end);
  return hit ? hit.page : null;
}

/* A citation shown to a person: the document's name, where in it, and the sentence as it was written. */
export function citeText(passage, maxChars) {
  const limit = maxChars || 320;
  const t = passage.text.replace(/\s+/g, ' ').trim();
  return t.length <= limit ? t : t.slice(0, limit - 1).replace(/[ ,.;:،؛]+$/, '') + '…';
}
