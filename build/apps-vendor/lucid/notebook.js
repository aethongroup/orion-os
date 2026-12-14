/* The notebook panel: load a person's own files, ask them questions, and get study material - with the
 * passage behind every line.
 *
 * The grounding lives in notebook/*.mjs and is proved there (28 cases: two real documents and two real
 * PDFs, one of them Arabic drawn in visual order). This file is
 * the page: it reads the files, calls the model, and draws what survived the citation check. It draws
 * nothing the check rejected - the refusal is shown as a refusal, in the person's language, because a
 * confident answer with no source behind it is the failure this feature exists to prevent.
 *
 * The model call is injected (window.__lucidNotebookModel when set, which is how the tests drive it) and
 * otherwise goes to /api/chat, the same route the chat uses.
 */
import { emptyCorpus, addDocument, pageOf } from './notebook/corpus.mjs';
import { ask, study } from './notebook/answer.mjs';
import { pdfToText } from './notebook/pdf.mjs';
import { KEY as STORE_KEY, parse as parseStore, save as saveStore, toDoc } from './notebook/store.mjs';

const T = {
  en: {
    open: 'Notebook', title: 'Notebook', close: 'Close',
    add: 'Add files', empty: 'No files yet. Add a lecture, a chapter or your notes.',
    ask: 'Ask about your files', placeholder: 'Ask something your files can answer…',
    summary: 'Summary', review: 'Review sheet', questions: 'Questions', notes: 'Notes',
    refuse: 'That is not in your files.', unsupported: 'Nothing in your files supports an answer to that.',
    unparseable: 'The answer could not be read, so it is not shown.', unavailable: 'The model did not answer. Try again.',
    from: 'from', page: 'page', dropNote: 'lines dropped: no passage behind them',
    working: 'Reading your files…', thinking: 'Looking through your files…', added: 'Added', chars: 'characters',
    dropOne: '1 line dropped: no passage behind it',
    pdfNoText: 'no text in it: it looks like a scan or a picture',
    pdfUnreadable: 'its text could not be read, so it is not added',
    notPdf: 'not a PDF',
    imageNotRead: 'pictures cannot be read yet, so this one is not added',
    skipped: 'skipped',
    storeFull: 'Your files could not be kept for next time: this browser is out of room for them.',
    storeDropped: 'Not kept for next time, because there is no room for them:',
    remove: 'Remove from the notebook',
    restored: 'Your files were still here.',
  },
  ar: {
    open: 'المفكرة', title: 'المفكرة', close: 'إغلاق',
    add: 'أضف ملفات', empty: 'لا ملفات بعد. أضف محاضرة أو فصلًا أو مذكراتك.',
    ask: 'اسأل عن ملفاتك', placeholder: 'اسأل سؤالًا تستطيع ملفاتك الإجابة عنه…',
    summary: 'ملخّص', review: 'ورقة مراجعة', questions: 'أسئلة', notes: 'مذكرات',
    refuse: 'هذا غير موجود في ملفاتك.', unsupported: 'لا يوجد في ملفاتك ما يسند إجابة عن ذلك.',
    unparseable: 'لم تُقرأ الإجابة، لذلك لا تُعرض.', unavailable: 'لم يجب النموذج. جرّب مرة أخرى.',
    from: 'من', page: 'صفحة', dropNote: 'أسطر أُسقطت: لا مقطع وراءها',
    working: 'أقرأ ملفاتك…', thinking: 'أبحث في ملفاتك…', added: 'أُضيف', chars: 'حرفًا',
    dropOne: 'سطر واحد أُسقط: لا مقطع وراءه',
    pdfNoText: 'لا نصّ فيه: يبدو صورة ممسوحة',
    pdfUnreadable: 'لم يُقرأ نصّه، لذلك لم يُضف',
    notPdf: 'ليس ملف PDF',
    imageNotRead: 'الصور لا تُقرأ بعد، لذلك لم تُضف',
    skipped: 'لم يُضف',
    storeFull: 'ملفاتك لم تُحفظ للمرة القادمة: لا يوجد متسع لها في هذا المتصفح.',
    storeDropped: 'لم تُحفظ للمرة القادمة لعدم وجود متسع:',
    remove: 'إزالة من المفكرة',
    restored: 'ملفاتك كانت لا تزال هنا.',
  },
};

function lang() {
  try { return (JSON.parse(localStorage.getItem('lucid.v1') || '{}').lang || 'en').slice(0, 2) === 'ar' ? 'ar' : 'en'; } catch { return 'en'; }
}
function tr(k) { const l = lang(); return (T[l] && T[l][k]) || T.en[k] || k; }

const TEXTY = /\.(txt|md|markdown|csv|json|html?|js|ts|css|srt|vtt)$/i;
const IS_PDF = /\.pdf$/i;
const IMAGEY = /\.(png|jpe?g|webp|gif|heic|heif|bmp|tiff?)$/i;

/* The real model: the app's own chat route, which already knows how to pick a provider and how to say
 * when none answered. It streams OpenAI-style SSE, so the text is the concatenation of the deltas. */
async function chatModel(messages) {
  const base = (window.__lucidApiBase || '');
  const res = await fetch(base + '/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messages, stream: true }),
  });
  if (!res.ok || !res.body) throw new Error('chat ' + res.status);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '', out = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        const j = JSON.parse(payload);
        const d = j && j.choices && j.choices[0] && (j.choices[0].delta || j.choices[0].message);
        if (d && typeof d.content === 'string') out += d.content;
        else if (j && typeof j.text === 'string') out += j.text;
      } catch { /* a partial frame is not an answer */ }
    }
  }
  return out;
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

export function mountNotebook(opts) {
  const model = (opts && opts.model) || window.__lucidNotebookModel || chatModel;
  let corpus = emptyCorpus();
  /* The person's files, kept across a reload: a term's lectures, not one afternoon's. `sources` is what is
   * stored; the corpus is rebuilt from it, so a restored file's passages get the same ids they had, and a
   * citation written before the reload still resolves after it. */
  let sources = [];

  function rebuild() {
    corpus = emptyCorpus();
    for (const s of sources) corpus = addDocument(corpus, toDoc(s));
  }

  function persist() {
    /* What the other keys in this origin already hold, so the notebook's share is what is actually left
     * rather than a number that assumes the origin is ours. The app keeps its settings in lucid.v1 and
     * three small keys beside it; a notebook that fills the origin would break the app's next write. */
    let otherChars = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k === STORE_KEY) continue;
        otherChars += String(k).length + String(localStorage.getItem(k) || '').length;
      }
    } catch (e) {
      otherChars = 0;
    }
    const r = saveStore(sources, (json) => localStorage.setItem(STORE_KEY, json), { otherChars });
    if (!r.written) {
      /* Nothing was written, so what was there is intact: say the notebook is full and which files are not
       * kept, rather than pretending they are. */
      status(tr('storeFull') + (r.dropped.length ? ' ' + tr('storeDropped') + ' ' + r.dropped.join(', ') : ''));
      return r;
    }
    if (r.dropped.length) status(tr('storeDropped') + ' ' + r.dropped.join(', '));
    return r;
  }

  function remember(entry) {
    sources = sources.filter((s) => s.name !== entry.name);
    sources.push(entry);
    persist();
  }

  try {
    sources = parseStore(typeof localStorage !== 'undefined' ? localStorage.getItem(STORE_KEY) : '');
  } catch (e) {
    sources = [];
  }
  if (sources.length) rebuild();

  const btn = el('button', 'icon-btn nb-open', '');
  btn.type = 'button';
  btn.title = tr('open');
  btn.setAttribute('aria-label', tr('open'));
  btn.innerHTML = '<svg class="ic" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 016.5 3H19v18H6.5A2.5 2.5 0 004 18.5z"/><path d="M8 7h7M8 11h7"/></svg>';
  const composer = document.querySelector('.composer');
  const attach = document.getElementById('attachBtn');
  if (composer && attach && attach.parentNode) attach.parentNode.insertBefore(btn, attach.nextSibling);
  else if (composer) composer.appendChild(btn);

  const panel = el('div', 'nb-panel');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'false');
  panel.hidden = true;
  panel.innerHTML = `
    <div class="nb-head"><b class="nb-title"></b><button class="nb-x" type="button" aria-label=""></button></div>
    <div class="nb-docs"></div>
    <label class="nb-add"><input type="file" multiple accept=".txt,.md,.markdown,.csv,.json,.html,.htm,.srt,.vtt,.pdf,image/*"><span class="nb-addlabel"></span></label>
    <div class="nb-askrow"><input class="nb-q" type="text" autocomplete="off"><button class="nb-ask" type="button"></button></div>
    <div class="nb-tasks"></div>
    <div class="nb-out" aria-live="polite"></div>
    <div class="nb-status"></div>`;
  document.body.appendChild(panel);
  panel.querySelector('.nb-title').textContent = tr('title');
  panel.querySelector('.nb-x').textContent = '×';
  panel.querySelector('.nb-addlabel').textContent = tr('add');
  panel.querySelector('.nb-q').placeholder = tr('placeholder');
  panel.querySelector('.nb-ask').textContent = tr('ask');
  const tasks = panel.querySelector('.nb-tasks');
  for (const [task, key] of [['summary', 'summary'], ['review', 'review'], ['questions', 'questions'], ['notes', 'notes']]) {
    const b = el('button', 'nb-task', tr(key));
    b.type = 'button';
    b.dataset.task = task;
    tasks.appendChild(b);
  }

  const status = (s) => { panel.querySelector('.nb-status').textContent = s || ''; };
  const out = panel.querySelector('.nb-out');
  const docs = panel.querySelector('.nb-docs');

  function drawDocs() {
    docs.innerHTML = '';
    if (!corpus.docs.length) { docs.appendChild(el('div', 'nb-empty', tr('empty'))); return; }
    for (const d of corpus.docs) {
      const row = el('div', 'nb-doc');
      row.appendChild(el('span', 'nb-docname', d.name));
      row.appendChild(el('span', 'nb-docmeta', d.chars + ' ' + tr('chars')));
      /* Removing a file has to be possible, or a store that fills up is a store the person cannot empty. */
      const x = el('button', 'nb-docx', '×');
      x.type = 'button';
      x.title = tr('remove');
      x.setAttribute('aria-label', tr('remove'));
      x.addEventListener('click', () => {
        sources = sources.filter((s) => s.name !== d.name);
        rebuild();
        persist();
        drawDocs();
        status(corpus.passages.length ? corpus.passages.length + ' passages' : '');
      });
      row.appendChild(x);
      docs.appendChild(row);
    }
  }

  function drawCitations(cites) {
    const wrap = el('div', 'nb-cites');
    for (const c of cites) {
      const card = el('div', 'nb-cite');
      /* A lecture PDF is cited by page, because that is how a person checks it: the document name alone
       * leaves them scrolling. A text file has no pages and says nothing rather than inventing one. */
      const passage = corpus.passages.find((p) => p.id === c.id);
      const page = pageOf(corpus, passage);
      const where = tr('from') + ' · ' + c.doc + (page ? ' · ' + tr('page') + ' ' + page : '');
      card.appendChild(el('div', 'nb-citedoc', where));
      card.appendChild(el('div', 'nb-citetext', '“' + c.text + '”'));
      wrap.appendChild(card);
    }
    return wrap;
  }

  function drawAnswer(res) {
    out.innerHTML = '';
    if (res.refused) {
      const why = res.reason === 'not-in-files' ? tr('refuse')
        : res.reason === 'unparseable' ? tr('unparseable')
        : res.reason === 'model-unavailable' ? tr('unavailable')
        : tr('unsupported');
      out.appendChild(el('div', 'nb-refusal', why));
      return;
    }
    for (const s of res.sentences || []) {
      const p = el('div', 'nb-answer');
      p.appendChild(el('div', 'nb-sentence', s.text));
      if (s.citations && s.citations.length) p.appendChild(drawCitations(s.citations));
      out.appendChild(p);
    }
    if (res.dropped && res.dropped.length) out.appendChild(el('div', 'nb-dropped', res.dropped.length === 1 ? tr('dropOne') : res.dropped.length + ' ' + tr('dropNote')));
  }

  function drawStudy(res) {
    out.innerHTML = '';
    if (res.refused) {
      out.appendChild(el('div', 'nb-refusal', res.reason === 'not-in-files' ? tr('refuse') : tr('unsupported')));
      return;
    }
    for (const item of res.items || []) {
      if (item.points) {
        const sec = el('div', 'nb-section');
        sec.appendChild(el('h4', 'nb-heading', item.heading || ''));
        for (const pt of item.points) {
          const row = el('div', 'nb-point');
          row.appendChild(el('div', 'nb-sentence', pt.text));
          row.appendChild(drawCitations(pt.citations));
          sec.appendChild(row);
        }
        out.appendChild(sec);
      } else {
        const row = el('div', 'nb-point');
        row.appendChild(el('div', 'nb-sentence', item.text));
        row.appendChild(drawCitations(item.citations));
        out.appendChild(row);
      }
    }
    if (res.dropped && res.dropped.length) out.appendChild(el('div', 'nb-dropped', res.dropped.length === 1 ? tr('dropOne') : res.dropped.length + ' ' + tr('dropNote')));
  }

  /* A file that cannot be read is said so, by name and with the reason, and is not added. The feature's
   * promise is that every answer has a passage behind it, so a file the notebook cannot read has to be
   * visible as unread - silently dropping it would leave a person asking questions of a book that is not
   * there, and adding its bytes as if they were words would produce citations nobody can check. */
  async function addFiles(files) {
    const list = [...(files || [])];
    if (!list.length) return;
    status(tr('working'));
    const refused = [];
    for (const f of list) {
      if (IS_PDF.test(f.name) || f.type === 'application/pdf') {
        let r = null;
        try {
          r = await pdfToText(new Uint8Array(await f.arrayBuffer()));
        } catch (e) {
          r = { verdict: 'unreadable' };
        }
        if (r.verdict === 'ok') {
          corpus = addDocument(corpus, { id: f.name + ':' + r.text.length, name: f.name, text: r.text, pages: r.pageRanges });
          remember({ name: f.name, text: r.text, pages: r.pageRanges });
        } else {
          refused.push({ name: f.name, why: r.verdict === 'no-text' ? tr('pdfNoText')
            : r.verdict === 'not-pdf' ? tr('notPdf') : tr('pdfUnreadable') });
        }
        continue;
      }
      if (IMAGEY.test(f.name) || /^image\//.test(f.type || '')) {
        refused.push({ name: f.name, why: tr('imageNotRead') });
        continue;
      }
      if (!TEXTY.test(f.name)) {
        refused.push({ name: f.name, why: tr('skipped') });
        continue;
      }
      const text = await f.text();
      corpus = addDocument(corpus, { id: f.name + ':' + text.length, name: f.name, text });
      remember({ name: f.name, text });
    }
    drawDocs();
    drawRefused(refused);
    status(corpus.passages.length ? corpus.passages.length + ' passages' : '');
  }

  const refusedBox = el('div', 'nb-refused');
  docs.parentNode.insertBefore(refusedBox, docs.nextSibling);
  function drawRefused(list) {
    refusedBox.innerHTML = '';
    for (const r of list) {
      const row = el('div', 'nb-refused-row');
      row.appendChild(el('span', 'nb-refused-name', r.name));
      row.appendChild(el('span', 'nb-refused-why', r.why));
      refusedBox.appendChild(row);
    }
  }

  async function askIt(asked) {
    /* The question can be passed in - the tests and a proof ask without typing, and the button asks with
     * what is in the field. Reading only the field meant a programmatic ask returned undefined and drew
     * nothing, which is how the first harness screenshot came back with an empty panel. */
    const q = String(asked != null ? asked : panel.querySelector('.nb-q').value).trim();
    if (!q || !corpus.passages.length) return;
    status(tr('thinking'));
    const res = await ask(corpus, q, model, { lang: lang() });
    status('');
    drawAnswer(res);
    /* The panel is a bottom sheet: an answer drawn below the fold is an answer the person has to hunt for. */
    try { out.scrollIntoView({ block: 'nearest' }); panel.scrollTop = panel.scrollHeight; } catch (e) {}
    return res;
  }

  async function studyIt(task) {
    if (!corpus.passages.length) return;
    status(tr('thinking'));
    const res = await study(corpus, task, model, { lang: lang() });
    status('');
    drawStudy(res);
    try { out.scrollIntoView({ block: 'nearest' }); panel.scrollTop = panel.scrollHeight; } catch (e) {}
    return res;
  }

  btn.addEventListener('click', () => { panel.hidden = !panel.hidden; });
  panel.querySelector('.nb-x').addEventListener('click', () => { panel.hidden = true; });
  panel.querySelector('input[type=file]').addEventListener('change', (e) => addFiles(e.target.files));
  panel.querySelector('.nb-ask').addEventListener('click', askIt);
  panel.querySelector('.nb-q').addEventListener('keydown', (e) => { if (e.key === 'Enter') askIt(); });
  tasks.addEventListener('click', (e) => { const b = e.target.closest('.nb-task'); if (b) studyIt(b.dataset.task); });

  drawDocs();

  /* The hook the tests and a proof use: seed a document, ask, read the DOM. Nothing here clicks anything
   * a person would not - it is the same functions the buttons call. */
  const api = {
    open() { panel.hidden = false; return api; },
    addText(name, text) { corpus = addDocument(corpus, { id: name + ':' + String(text).length, name, text }); remember({ name, text }); drawDocs(); return api; },
    ask: askIt,
    study: studyIt,
    corpus: () => corpus,
    stored: () => sources.map((s) => s.name),
    panel,
  };
  window.__lucidNotebook = api;
  return api;
}

if (typeof window !== 'undefined' && typeof document !== 'undefined' && !window.__lucidNotebookMounted) {
  window.__lucidNotebookMounted = true;
  const go = () => { try { mountNotebook(); } catch (e) { console.warn('[notebook] mount failed', e); } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
}
