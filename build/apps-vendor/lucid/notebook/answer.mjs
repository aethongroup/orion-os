/* Asking the notebook a question, and asking it for study material, with the citations enforced.
 *
 * The model is a text generator. It is told to answer only from the passages it is given and to name the
 * passage behind every sentence - and then its reply is checked, because a model asked to cite will
 * attach a real passage id to a sentence that passage does not support. Everything the person sees has
 * passed verify.mjs; anything that did not is either dropped or the whole answer is refused.
 *
 * Two rules beyond the checker:
 *  - it may only cite passages it was shown. An id from elsewhere in the corpus is not a citation of the
 *    answer's own evidence, it is a guess that happens to resolve.
 *  - a reply that is not the JSON it was asked for is a refusal, never shown as prose. The first version
 *    of any feature like this shows the raw text when parsing fails, and that is the answer with no
 *    source behind it.
 */
import { search, supported } from './retrieve.mjs';
import { verifyAnswer, verifySentence } from './verify.mjs';
import { citeText } from './corpus.mjs';

const SCHEMA = '{"sentences":[{"text":"one sentence","passage_ids":["<id>"],"quote":"the words copied from that passage"}]}';

function passageBlock(rows) {
  return rows.map((r) => `[${r.passage.id}] ${r.passage.text.replace(/\s+/g, ' ').trim()}`).join('\n\n');
}

export function answerMessages(question, rows, lang) {
  const system = [
    'You answer only from the numbered passages below. They are the only thing you know.',
    'Every sentence of your answer must be supported by at least one passage, and must name it in passage_ids.',
    'Put in "quote" the exact words you relied on, copied from that passage. If you cannot copy words that support the sentence, do not write the sentence.',
    'If the passages do not answer the question, reply with {"sentences":[]} and nothing else.',
    'Reply with JSON only, no prose before or after, in this shape: ' + SCHEMA,
    lang === 'ar' ? 'اكتب نص الجُمل بالعربية الفصحى، و«quote» منقولة حرفيًا كما في المقطع.' : 'Write the sentences in English.',
  ].join('\n');
  return [
    { role: 'system', content: system + '\n\nPASSAGES\n\n' + passageBlock(rows) },
    { role: 'user', content: question },
  ];
}

export function studyMessages(task, rows, lang) {
  const shapes = {
    summary: '{"sentences":[{"text":"…","passage_ids":["<id>"],"quote":"…"}]}',
    review: '{"items":[{"text":"one review question with its answer","passage_ids":["<id>"],"quote":"…"}]}',
    questions: '{"items":[{"text":"one question","passage_ids":["<id>"],"quote":"…"}]}',
    notes: '{"sections":[{"heading":"…","points":[{"text":"…","passage_ids":["<id>"],"quote":"…"}]}]}',
  };
  const ask = {
    summary: 'Summarise these passages.',
    review: 'Write a review sheet for these passages: the facts a student must be able to recall, each with the passage behind it.',
    questions: 'Write study questions that these passages answer, each with the passage behind it.',
    notes: 'Extract notes from these passages, organised under headings a teacher would keep, every point with the passage behind it.',
  }[task];
  const system = [
    ask,
    'Use only the numbered passages below. Every item must name the passage it came from in passage_ids and copy the words you relied on into quote.',
    'No item may be written from your own knowledge. If the passages do not support an item, leave it out.',
    'Reply with JSON only, in this shape: ' + shapes[task],
    lang === 'ar' ? 'اكتب بالعربية الفصحى و«quote» منقولة حرفياً.' : 'Write in English.',
  ].join('\n');
  return [
    { role: 'system', content: system + '\n\nPASSAGES\n\n' + passageBlock(rows) },
    { role: 'user', content: ask },
  ];
}

/* The model's reply as JSON, or null. Tolerates a fenced block or a stray sentence around the object,
 * because models do that; does not invent structure that is not there. */
export function parseReply(text) {
  const s = String(text || '').trim();
  if (!s) return null;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(s);
  const candidates = [fenced && fenced[1], s];
  const first = s.indexOf('{'), last = s.lastIndexOf('}');
  if (first >= 0 && last > first) candidates.push(s.slice(first, last + 1));
  for (const c of candidates) {
    if (!c) continue;
    try {
      const v = JSON.parse(c);
      if (v && typeof v === 'object') return v;
    } catch { /* try the next shape */ }
  }
  return null;
}

function shown(rows) {
  return new Set(rows.map((r) => r.passage.id));
}

function onlyShown(list, allowed) {
  return (Array.isArray(list) ? list : []).filter((id) => allowed.has(id));
}

function citationsFor(sentenceCitations, rows) {
  return sentenceCitations.map((c) => ({
    id: c.passage.id,
    doc: c.passage.name,
    text: c.quote || citeText(c.passage),
    quote: !!c.quote,
  }));
}

/* One question, answered from the files or refused.
 * callModel(messages) -> string. Injected so the whole path is testable without a provider, which is how
 * every claim below was measured while the account's quota was spent. */
export async function ask(corpus, question, callModel, opts) {
  const lang = (opts && opts.lang) || (/[\u0600-\u06FF]/.test(question) ? 'ar' : 'en');
  const rows = search(corpus, question, { k: (opts && opts.k) || 6 });
  const sup = supported(rows, opts);
  if (!sup.ok) {
    return { refused: true, reason: 'not-in-files', detail: sup.reason, retrieved: [], answer: null, dropped: [] };
  }
  const allowed = shown(rows);
  let reply;
  try {
    reply = await callModel(answerMessages(question, rows, lang));
  } catch (e) {
    return { refused: true, reason: 'model-unavailable', detail: String((e && e.message) || e), retrieved: [...allowed], answer: null, dropped: [] };
  }
  const parsed = parseReply(reply);
  if (!parsed) {
    return { refused: true, reason: 'unparseable', retrieved: [...allowed], answer: null, dropped: [] };
  }
  const sentences = (Array.isArray(parsed.sentences) ? parsed.sentences : []).map((s) => ({
    ...s, passage_ids: onlyShown(s.passage_ids, allowed),
  }));
  const v = verifyAnswer({ sentences }, corpus, opts);
  if (v.refused) {
    return { refused: true, reason: 'unsupported', retrieved: [...allowed], answer: null, dropped: v.dropped };
  }
  return {
    refused: false,
    answer: v.kept.map((k) => k.text).join(' '),
    sentences: v.kept.map((k) => ({ text: k.text, citations: citationsFor(k.citations, rows) })),
    citations: v.kept.flatMap((k) => citationsFor(k.citations, rows)),
    dropped: v.dropped,
    retrieved: [...allowed],
  };
}

/* The study material: same rules, different shapes. A notes section with one uncited point loses the
 * point, not the section; a section with nothing left is dropped; nothing left at all is a refusal. */
export async function study(corpus, task, callModel, opts) {
  const lang = (opts && opts.lang) || 'en';
  /* Study material is about the files, not about a search: with no focus the passages are the documents
   * in their own order, because "summarise these files" has no query and guessing keywords for it was a
   * bug - a made-up query of "definitions concepts" matched nothing and the whole task refused. A focus
   * that the person types still goes through the same search a question does. */
  const k = (opts && opts.k) || 8;
  const rows = (opts && opts.focus)
    ? search(corpus, opts.focus, { k })
    : corpus.passages.slice(0, k).map((p) => ({ passage: p, score: 0, hits: [], distinct: [] }));
  if (!rows.length) return { refused: true, reason: 'not-in-files', items: [], dropped: [] };
  const allowed = shown(rows);
  let reply;
  try {
    reply = await callModel(studyMessages(task, rows, lang));
  } catch (e) {
    return { refused: true, reason: 'model-unavailable', detail: String((e && e.message) || e), items: [], dropped: [] };
  }
  const parsed = parseReply(reply);
  if (!parsed) return { refused: true, reason: 'unparseable', items: [], dropped: [] };

  const flat = [];
  if (Array.isArray(parsed.sections)) {
    for (const sec of parsed.sections) {
      for (const pt of Array.isArray(sec.points) ? sec.points : []) {
        flat.push({ ...pt, section: String(sec.heading || '') });
      }
    }
  }
  for (const it of Array.isArray(parsed.items) ? parsed.items : []) flat.push({ ...it, section: null });
  for (const it of Array.isArray(parsed.sentences) ? parsed.sentences : []) flat.push({ ...it, section: null });

  const kept = [], dropped = [];
  for (const it of flat) {
    const ids = onlyShown(it.passage_ids, allowed);
    const r = verifySentence({ ...it, passage_ids: ids }, corpus, opts);
    if (r.ok) kept.push({ text: String(it.text || '').trim(), section: it.section, citations: citationsFor(r.citations, rows) });
    else dropped.push({ text: String(it.text || '').trim(), reason: r.reason });
  }
  if (!kept.length) return { refused: true, reason: 'unsupported', items: [], dropped };

  let items = kept;
  if (task === 'notes') {
    const bySection = new Map();
    for (const k of kept) {
      const key = k.section || '';
      if (!bySection.has(key)) bySection.set(key, []);
      bySection.get(key).push(k);
    }
    items = [...bySection.entries()].map(([heading, points]) => ({ heading, points }));
  }
  return { refused: false, items, dropped };
}
