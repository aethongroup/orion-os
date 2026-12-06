/* LUCID — from DATUM. Web 1.0
   Built from scratch. No frameworks, no build step. */
(() => {
'use strict';

/* ---------------- storage ----------------
   Settings are tiny and stay in localStorage. Chats live in IndexedDB, one record per chat.
   Images live in IndexedDB as blobs and are referenced by id, so no base64 ever sits in a saved string. */
const LS = 'lucid.v1';
const DB_NAME = 'lucid-db';
const todayKey = () => new Date().toISOString().slice(0, 10);

const DEFAULT = () => ({
  v: 1,
  lang: 'en', reply: 'auto', theme: 'dark', accent: '#7C5CFF', font: 100, anim: 'ball', ballAnim: 1,
  name: '', plan: 'lite',
  chats: [], folders: [{ id: 'f1', name: 'Work' }, { id: 'f2', name: 'Study' }],
  activeChat: null,
  keys: {}, models: {}, autoRoute: true,
  usage: { day: todayKey(), tokens: 0, msgs: 0 },
  createdAt: Date.now()
});

let db = null;
let legacyChats = [];

function openDB() {
  return new Promise(res => {
    try {
      if (!window.indexedDB) return res(null);
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('chats')) d.createObjectStore('chats', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('blobs')) d.createObjectStore('blobs');
        if (!d.objectStoreNames.contains('drafts')) d.createObjectStore('drafts');
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
    } catch (e) { res(null); }
  });
}
function idb(store, mode, fn) {
  return new Promise(res => {
    if (!db) return res(null);
    try {
      const tx = db.transaction(store, mode);
      const req = fn(tx.objectStore(store));
      tx.oncomplete = () => res(req && 'result' in req ? req.result : true);
      tx.onerror = () => res(null);
      tx.onabort = () => res(null);
    } catch (e) { res(null); }
  });
}
const idbAll = s => idb(s, 'readonly', o => o.getAll());
const idbPut = (s, v, k) => idb(s, 'readwrite', o => (k === undefined ? o.put(v) : o.put(v, k)));
const idbDel = (s, k) => idb(s, 'readwrite', o => o.delete(k));
const idbGet = (s, k) => idb(s, 'readonly', o => o.get(k));
function idbEntries(store) {
  return new Promise(res => {
    if (!db) return res([]);
    try {
      const out = [];
      const tx = db.transaction(store, 'readonly');
      const cur = tx.objectStore(store).openCursor();
      cur.onsuccess = () => { const c = cur.result; if (c) { out.push([c.key, c.value]); c.continue(); } };
      tx.oncomplete = () => res(out);
      tx.onerror = () => res(out);
    } catch (e) { res([]); }
  });
}

/* The settings rewrite in flush() is the step that takes the chats out of localStorage, so the whole
   pre-migration value is kept, verbatim, under its own key. If that copy cannot be written (quota), the
   rewrite is skipped instead of dropping the only copy. */
const BAK = LS + '.premigrate';
let legacyRaw = null, legacyBackedUp = true;
function backupLegacy() {
  if (!legacyRaw) return true;
  try {
    if (!localStorage.getItem(BAK)) localStorage.setItem(BAK, legacyRaw);
    legacyBackedUp = !!localStorage.getItem(BAK);
  } catch (e) { legacyBackedUp = false; console.warn('migration: pre-migration copy not saved yet, keeping the old value untouched', e && e.message); }
  return legacyBackedUp;
}

function loadSettings() {
  let s = {}, raw = null;
  try { raw = localStorage.getItem(LS); if (raw) s = JSON.parse(raw) || {}; } catch (e) { s = {}; }
  if (Array.isArray(s.chats) && s.chats.length) { legacyChats = s.chats; legacyRaw = raw; backupLegacy(); }
  delete s.chats;
  if (!s.design2) { s.accent = '#7C5CFF'; s.design2 = 1; }
  if (!s.ballAnim) { if (!s.anim || s.anim === 'bounce') s.anim = 'ball'; s.ballAnim = 1; }
  const fresh = !Array.isArray(s.folders) || !s.folders.length;
  return Object.assign(DEFAULT(), s, {
    usage: Object.assign({ day: todayKey(), tokens: 0, msgs: 0 }, s.usage || {}),
    folders: s.folders || DEFAULT().folders,
    foldersFresh: fresh ? 1 : 0
  });
}
let S = loadSettings();

const written = new Map();
const fp = c => [c.updatedAt || 0, (c.messages || []).length, c.title || '', c.pinned ? 1 : 0, c.folder || '', (c.draft || '').length].join('|');
let saveTimer = null, draftTimer = null;
const drafts = new Map();

function settingsOnly() { const o = Object.assign({}, S); delete o.chats; return o; }
function chatForStore(c) {
  const out = Object.assign({}, c);
  out.messages = (c.messages || []).map(m => { if (!m.image) return m; const x = Object.assign({}, m); delete x.image; return x; });
  return out;
}
function flush() {
  clearTimeout(saveTimer); saveTimer = null;
  if (!legacyBackedUp) backupLegacy();
  if (legacyBackedUp) { try { localStorage.setItem(LS, JSON.stringify(settingsOnly())); } catch (e) {} }
  if (!db) return;
  const live = new Set(S.chats.map(c => c.id));
  for (const c of S.chats) {
    if (written.get(c.id) === fp(c)) continue;
    written.set(c.id, fp(c));
    idbPut('chats', chatForStore(c));
  }
  for (const id of [...written.keys()]) {
    if (live.has(id)) continue;
    written.delete(id);
    idbDel('chats', id);
    idbDel('drafts', id);
  }
}
function save() { clearTimeout(saveTimer); saveTimer = setTimeout(flush, 400); }
function saveNow() { flush(); }
function saveDraft(id, text) {
  if (!id) return;
  drafts.set(id, text);
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => { if (db) drafts.forEach((v, k) => idbPut('drafts', v, k)); }, 350);
}
function flushDrafts() { if (db) drafts.forEach((v, k) => idbPut('drafts', v, k)); }
window.addEventListener('pagehide', () => { flush(); flushDrafts(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { flush(); flushDrafts(); } });

async function putBlob(dataUrl) {
  try {
    const b = await (await fetch(dataUrl)).blob();
    const id = 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    await idbPut('blobs', b, id);
    return id;
  } catch (e) { return null; }
}
async function resolveImages() {
  for (const c of S.chats) {
    for (const m of (c.messages || [])) {
      if (m.image || !m.imgId) continue;
      const b = await idbGet('blobs', m.imgId);
      if (b instanceof Blob) { try { m.image = URL.createObjectURL(b); } catch (e) {} }
    }
  }
}
async function loadChats() {
  db = await openDB();
  if (db) {
    const rows = await idbAll('chats');
    if (rows && rows.length) { S.chats = rows; for (const c of rows) written.set(c.id, fp(c)); }
    const ds = await idbEntries('drafts');
    for (const [k, v] of ds) { const c = S.chats.find(x => x.id === k); if (c && typeof v === 'string') c.draft = v; }
  }
  if (!S.chats.length && legacyChats.length) { S.chats = legacyChats; legacyChats = []; await adoptInlineImages(S); }
  await resolveImages();
  /* Commit anything not already on disk BEFORE flush() rewrites settings, because that rewrite is what drops
     the legacy chats out of localStorage. A chat seeded as "already written" that was never written is lost. */
  if (db) {
    for (const c of S.chats) {
      if (written.get(c.id) === fp(c)) continue;
      await idbPut('chats', chatForStore(c));
      written.set(c.id, fp(c));
    }
  }
  flush();
}
async function adoptInlineImages(state) {
  let ok = 0, bad = 0;
  for (const c of (state.chats || [])) {
    for (const m of (c.messages || [])) {
      if (!m.image || !/^data:/.test(m.image) || m.imgId) continue;
      try { m.imgId = await putBlob(m.image); if (m.imgId) ok++; else bad++; }
      catch (e) { bad++; console.warn('migration: image kept inline, could not store blob', c.id, m.id, e && e.message); }
    }
  }
  window.__lucidMigration = { images: ok, failed: bad };
  return { ok, bad };
}
async function exportState() {
  const out = settingsOnly();
  out.chats = [];
  for (const c of S.chats) {
    const copy = JSON.parse(JSON.stringify(chatForStore(c)));
    const src = c.messages || [];
    for (let i = 0; i < copy.messages.length; i++) {
      const m = copy.messages[i], s0 = src[i];
      if (!m.imgId) continue;
      if (s0 && s0.image) { m.image = s0.image; continue; }
      const b = await idbGet('blobs', m.imgId);
      if (b) { try { m.image = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); }); } catch (e) {} }
    }
    out.chats.push(copy);
  }
  return out;
}

/* ---------------- i18n ---------------- */
const DICT = {
  ar: {
    newChat: 'محادثة جديدة', searchChats: 'ابحث في المحادثات', typeMsg: 'اكتب رسالتك…',
    welcomeH1: 'أهلاً، أنا Lucid', welcomeP: 'اسألني أي حاجة: كود، كتابة، تحليل، ترجمة. أو ابدأ من واحدة من دول.',
    today: 'النهاردة', earlier: 'أقدم', pinned: 'مثبتة', all: 'الكل',
    emptyChats: 'مفيش محادثات لسه. ابدأ واحدة.', copy: 'نسخ', copied: 'تم النسخ',
    regen: 'إعادة', edit: 'تعديل', stop: 'إيقاف', send: 'إرسال',
    thinking: 'بيفكر…', noKey: 'مفيش مزوّد متصل', offline: 'أوفلاين', tokens: 'توكن',
    you: 'أنت', saved: 'اتحفظ', deleted: 'اتمسحت', rename: 'تغيير الاسم', del: 'حذف',
    pin: 'تثبيت', unpin: 'إلغاء التثبيت', folder: 'مجلد', moveTo: 'حطها في',
    noFolder: 'بدون مجلد', exportChat: 'تصدير المحادثة', micDenied: 'محتاج إذن الميكروفون',
    voiceUnsupported: 'الصوت مش مدعوم في المتصفح ده. جرّب Chrome.',
    listening: 'بتسمع…', speaking: 'بيتكلم…', waitReply: 'بيفكر…'
  },
  en: {
    newChat: 'New chat', searchChats: 'Search chats', typeMsg: 'Message Lucid…',
    welcomeH1: "Hi, I'm Lucid", welcomeP: 'Ask me anything: code, writing, analysis, translation. Or start here.',
    today: 'Today', earlier: 'Earlier', pinned: 'Pinned', all: 'All',
    emptyChats: 'No chats yet. Start one.', copy: 'Copy', copied: 'Copied',
    regen: 'Regenerate', edit: 'Edit', stop: 'Stop', send: 'Send',
    thinking: 'Thinking…', noKey: 'No provider connected', offline: 'Offline', tokens: 'tokens',
    you: 'You', saved: 'Saved', deleted: 'Deleted', rename: 'Rename', del: 'Delete',
    pin: 'Pin', unpin: 'Unpin', folder: 'Folder', moveTo: 'Move to',
    noFolder: 'No folder', exportChat: 'Export chat', micDenied: 'Microphone permission needed',
    voiceUnsupported: 'Voice is not supported in this browser. Try Chrome.',
    listening: 'Listening…', speaking: 'Speaking…', waitReply: 'Thinking…'
  }
};
const t = (k) => (DICT[S.lang] && DICT[S.lang][k]) || (S.lang === 'ar' ? DICT.ar[k] : (DICT.en[k] || DICT.ar[k])) || k;


/* ---------------- DOM translator (Arabic source -> English) ---------------- */
const EN_ENTRIES = Object.entries(window.LUCID_EN || {}).sort((x, y) => y[0].length - x[0].length);
const HAS_AR = /[\u0600-\u06FF]/;
const PMAP = new Map();
if (Array.isArray(window.LUCID_PACK) && window.LUCID_SRC) window.LUCID_SRC.forEach((k, i) => { if (window.LUCID_PACK[i]) PMAP.set(k, window.LUCID_PACK[i]); });
const PENT = [...PMAP.entries()].filter(e => e[0].length >= 5).sort((x, y) => y[0].length - x[0].length);
const PACKED = PMAP.size > 0;
function packText(s) {
  if (s.length > 400) return s;
  const tr = s.trim(); if (!tr) return s;
  const ex = PMAP.get(tr); if (ex) return s.replace(tr, ex);
  for (const [k, v] of PENT) { if (s.includes(k)) s = s.split(k).join(v); }
  return s;
}
/* Bidi isolation: a Latin run (URL, protocol, version, file name, English word) inside a
   right-to-left sentence is reordered by the bidi algorithm unless it is isolated. The protocol
   alternative runs first so the whole token is taken at once: a run that stops at the last letter
   leaves the trailing "://" outside and the screen reads "//:https". Applied where text is painted,
   never to the stored strings. Measured by bidi-guard.mjs --measure. */
const BIDI_PROTO = /[A-Za-z][A-Za-z0-9+.\-]*:\/\/[A-Za-z0-9\-._~:\/?#\[\]@!$&'()*+,;=%]*/g;
const BIDI_LATIN = /[A-Za-z0-9][A-Za-z0-9 .,:;\/#?&=+@%_~'\u2019\-*{}]*[A-Za-z0-9}]|[A-Za-z0-9]/g;
/* A numeric expression stays one unit even when its separator is a dash or a math sign:
   "1\u20132", "10\u201320", "12:30", "2 \u00d7 3", "50%". The Latin alternative stops at
   those characters, so the pair split into two isolates and the neutral separator between them
   took the paragraph direction, which painted "2\u20131". */
const BIDI_NUM = /[vV]?[0-9\u0660-\u0669]+(?: ?[.,:\/\u2013\u2014\u2212+\-\u00d7\u00f7x*\u066b\u066c] ?[0-9\u0660-\u0669]+)*(?:\s?[A-Za-z%\u2030]{1,4}(?![A-Za-z]))?/;
const BIDI_RUN = new RegExp(BIDI_PROTO.source + '|(?:' + BIDI_NUM.source + ')|' + BIDI_LATIN.source, 'g');
const RTL_UI = /^(ar|fa|he|ur|ug|sd|ps|yi)\b/i;
function isRtlUi() { return RTL_UI.test(String(S.lang || 'ar').split('-')[0] + ''); }
function isolateLtr(s) {
  if (!s || !isRtlUi()) return s;
  return String(s).replace(BIDI_RUN, m => '\u2066' + m + '\u2069');
}
/* Same pass over already-built HTML, leaving pre/code alone: those carry their own dir="ltr". */
function isolateHtml(html) {
  if (!html || !isRtlUi()) return html;
  const box = document.createElement('div');
  box.innerHTML = html;
  const walk = node => {
    for (const n of [...node.childNodes]) {
      if (n.nodeType === 3) {
        if (n.parentElement && n.parentElement.closest('pre,code,textarea')) continue;
        const v = isolateLtr(n.nodeValue);
        if (v !== n.nodeValue) n.nodeValue = v;
      } else if (n.nodeType === 1) walk(n);
    }
  };
  walk(box);
  return box.innerHTML;
}

/* A string with no Arabic in it at all is a whole English fallback (an untranslated slot, a file
   name, a product word). Isolating it run by run lets the RTL paragraph order those runs
   right-to-left and a sentence reads backwards; isolating the whole string as one run keeps it in
   reading order, trailing full stop included. Strings that mix Arabic and Latin still go through
   the per-run pass, which is what keeps a URL inside an Arabic sentence from flipping. */
function isolateWhole(s) { const t = String(s); return t.trim() ? '\u2066' + t + '\u2069' : t; }
function trText(s) {
  /* The isolation marks must not be translated into the string they already surround. Without
     this, a second pass over the same node adds another pair, the mutation observer sees a
     change, translates again, and the page allocates until the renderer dies. Idempotence here
     is what makes the observer safe. */
  s = String(s).replace(/[\u2066-\u2069]/g, '');
  if (S.lang === 'ar') return HAS_AR.test(s) ? isolateLtr(s) : isolateWhole(s);
  if (HAS_AR.test(s)) { for (const [k, v] of EN_ENTRIES) { if (s.includes(k)) s = s.split(k).join(v); } }
  const out = PACKED ? packText(s) : s;
  return HAS_AR.test(out) ? isolateLtr(out) : isolateWhole(out);
}
window.trText = trText;
const SKIP_SEL = '.md,.bubble,.voice-transcript,textarea,[data-notr],.chat-list .t,.folder-chip,.preview-bubble';
function trNode(n) {
  if (S.lang === 'ar') return;
  if (n.nodeType === 3) { if ((PACKED || HAS_AR.test(n.nodeValue)) && !(n.parentElement && n.parentElement.closest(SKIP_SEL))) { const v = trText(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v; } return; }
  if (n.nodeType !== 1) return;
  if (n.closest && n.closest(SKIP_SEL)) return;
  for (const a of ['title', 'placeholder', 'aria-label']) { if (n.hasAttribute(a)) { const o = n.getAttribute(a); if (PACKED || HAS_AR.test(o)) { const v2 = trText(o); if (v2 !== o) n.setAttribute(a, v2); } } }
  n.childNodes.forEach(trNode);
}
function startTranslator() {
  trNode(document.body);
  new MutationObserver(ms => { for (const m of ms) { if (m.type === 'childList') m.addedNodes.forEach(trNode); else if (m.type === 'characterData') trNode(m.target); else trNode(m.target); } })
    .observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['title', 'placeholder'] });
}
const askConfirm = (m) => window.confirm(trText(m));


/* ---------------- images ---------------- */
function loadImg(src) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; }); }
async function downscale(src, max, q) {
  const im = await loadImg(src);
  const k = Math.min(1, max / Math.max(im.width, im.height));
  const c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
  c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', q);
}
const fileToUrl = (f) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(f); });
const IMG_INTENT = /^\/(image|img|imagine)\s+(.+)/is;
const IMG_NL = /^(please\s+)?(generate|create|draw|make|paint|design|imagine)\s+(me\s+)?(an?\s+)?(image|picture|photo|logo|illustration|poster|wallpaper|portrait)\b.*|^(ارسم|ارسملي)\s+.+|^(ارسم|ارسملي|اعمل(لي)?|صمم(لي)?|ولّد|ولد)\s*(لي|لى)?\s*(صورة|صوره|لوجو|رسمة|بوستر|خلفية).*/is;
function imageIntent(text) {
  let m = text.match(IMG_INTENT); if (m) return m[2].trim();
  if (IMG_NL.test(text.trim()) && text.length < 400) return text.trim();
  return null;
}
async function generateImage(prompt) {
  const res = await fetch('/api/image', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt }) });
  if (!res.ok) throw new Error('image ' + res.status);
  const j = await res.json();
  if (!j.image) throw new Error('empty image');
  return { url: await downscale('data:image/jpeg;base64,' + j.image, 768, 0.85), prompt: j.prompt };
}


const WEB_NL = /\b(latest|news|today|current|right now|this week|price of|who won|score|weather|release date)\b|أخبار|اخبار|آخر|النهاردة|سعر|الطقس|نتيجة/i;
async function webSearch(q) {
  try {
    const r = await fetch('/api/search?q=' + encodeURIComponent(q));
    if (!r.ok) return [];
    return (await r.json()).results || [];
  } catch (e) { return []; }
}
function webContext(results) {
  if (!results.length) return '';
  return '[LIVE web search results fetched just now. Answer from them and cite as [1], [2]. Do NOT say you cannot browse the web. If they do not answer the question, say so briefly.]\n' + results.map((x, i) => `[${i + 1}] ${x.title} (${x.url}): ${x.snippet}`).join('\n');
}

/* ---------------- providers ---------------- */
const PROVIDERS = {
  lucid: {
    name: 'Lucid', free: true, tag: 'مجاني',
    note: 'مزوّد مجاني بدون مفتاح — أضعف من المدفوع لكنه شغال.',
    models: [
      { id: 'openai', label: 'Lucid Core' },
      { id: 'mistral', label: 'Lucid Fast' }
    ]
  },
  gemini: {
    name: 'Google Gemini', tag: 'مفتاح', free: true,
    note: 'مفتاح مجاني من Google AI Studio.',
    models: [{ id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash' }, { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' }]
  },
  groq: {
    name: 'Groq', tag: 'مفتاح', free: true,
    note: 'مفتاح مجاني من console.groq.com — سريع جداً.',
    models: [{ id: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B' }, { id: 'llama-3.1-8b-instant', label: 'Llama 3.1 8B' }]
  },
  openrouter: {
    name: 'OpenRouter', tag: 'مفتاح', free: true,
    note: 'مفاتيح مجانية بموديلات :free.',
    models: [{ id: 'meta-llama/llama-3.3-70b-instruct:free', label: 'Llama 3.3 70B (free)' }, { id: 'deepseek/deepseek-r1:free', label: 'DeepSeek R1 (free)' }]
  },
  openai: {
    name: 'OpenAI', tag: 'مدفوع',
    note: 'مفتاحك من platform.openai.com.',
    models: [{ id: 'gpt-4o-mini', label: 'GPT-4o mini' }, { id: 'gpt-4o', label: 'GPT-4o' }]
  },
  anthropic: {
    name: 'Anthropic Claude', tag: 'مدفوع',
    note: 'مفتاحك من console.anthropic.com.',
    models: [{ id: 'claude-sonnet-4-5', label: 'Claude Sonnet 4.5' }, { id: 'claude-haiku-4-5', label: 'Claude Haiku 4.5' }]
  },
  deepseek: {
    name: 'DeepSeek', tag: 'مدفوع',
    note: 'مفتاحك من platform.deepseek.com.',
    models: [{ id: 'deepseek-chat', label: 'DeepSeek Chat' }, { id: 'deepseek-reasoner', label: 'DeepSeek Reasoner' }]
  },
  xai: {
    name: 'xAI Grok', tag: 'مدفوع',
    note: 'مفتاحك من console.x.ai.',
    models: [{ id: 'grok-2-latest', label: 'Grok 2' }]
  },
  perplexity: {
    name: 'Perplexity', tag: 'مدفوع',
    note: 'مفتاحك من perplexity.ai — بيرد بمصادر.',
    models: [{ id: 'sonar', label: 'Sonar' }]
  }
};

const PLANS = [
  { id: 'lite', name: 'LUCID Lite', price: 0, tokens: 50000, ctx: '8K', models: 'المزوّد المجاني', voice: '—', files: '3 ملفات' },
  { id: 'lucid', name: 'LUCID', price: 9, tokens: 400000, ctx: '32K', models: 'المجاني + Gemini/Groq', voice: 'متاح', files: '10 ملفات' },
  { id: 'pro', name: 'LUCID Pro', price: 19, tokens: 1500000, ctx: '128K', models: 'كل المزوّدين', voice: 'صوت + مكالمات', files: '50 ملف' },
  { id: 'ultra', name: 'LUCID Ultra', price: 39, tokens: 5000000, ctx: '200K', models: 'كل المزوّدين + أولوية', voice: 'مكالمات', files: 'غير محدود' }
];
const planOf = (id) => PLANS.find(p => p.id === id) || PLANS[0];

/* ---------------- helpers ---------------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const el = (tag, cls, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; };
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const nowTime = () => (() => { const lc = S.lang === 'ar' ? 'ar-EG' : S.lang === 'en' ? 'en-GB' : S.lang; try { return new Date().toLocaleTimeString(lc, { hour: '2-digit', minute: '2-digit' }); } catch (e) { return new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); } })();
const estTokens = (s) => Math.max(1, Math.round((s || '').length / 4));

function toast(msg) {
  const box = $('#toasts');
  const n = el('div', 'toast', esc(msg));
  box.appendChild(n);
  setTimeout(() => { n.style.opacity = '0'; n.style.transition = 'opacity .3s'; setTimeout(() => n.remove(), 320); }, 2200);
}

/* ---------------- markdown ---------------- */
function inlineMd(s) {
  return s
    .replace(/`([^`\n]+)`/g, (_, c) => `<code>${c}</code>`)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
    .replace(/(^|\s)(https?:\/\/[^\s<]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>');
}

function mdToHtml(src) {
  const text = String(src || '');
  const parts = [];
  const fence = /```([a-zA-Z0-9+#-]*)\n?([\s\S]*?)```/g;
  let last = 0, m;
  let out = '';
  while ((m = fence.exec(text))) {
    out += mdBlocks(text.slice(last, m.index));
    const lang = (m[1] || 'code').toLowerCase();
    const code = m[2].replace(/\n$/, '');
    const id = 'c' + uid();
    parts.push({ id, code });
    out += `<div class="code-block" data-lang="${esc(lang)}"><div class="code-head"><span>${esc(lang)}</span><button data-copy-code="${id}">${t('copy')}</button></div><pre dir="ltr"><code id="${id}">${esc(code)}</code></pre></div>`;
    last = m.index + m[0].length;
  }
  out += mdBlocks(text.slice(last));
  CODE_CACHE = Object.assign(CODE_CACHE, Object.fromEntries(parts.map(p => [p.id, p.code])));
  return out;
}
let CODE_CACHE = {};

function mdBlocks(s) {
  const lines = esc(s).split('\n');
  let html = '', list = null, para = [];
  const flushPara = () => { if (para.length) { html += `<p>${inlineMd(para.join('<br>'))}</p>`; para = []; } };
  const flushList = () => { if (list) { html += `</${list}>`; list = null; } };
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) { flushPara(); flushList(); continue; }
    let mm;
    if ((mm = line.match(/^(#{1,4})\s+(.*)$/))) { flushPara(); flushList(); const lv = Math.min(3, mm[1].length); html += `<h${lv}>${inlineMd(mm[2])}</h${lv}>`; continue; }
    if ((mm = line.match(/^&gt;\s?(.*)$/))) { flushPara(); flushList(); html += `<blockquote>${inlineMd(mm[1])}</blockquote>`; continue; }
    if ((mm = line.match(/^\s*[-*•]\s+(.*)$/))) { flushPara(); if (list !== 'ul') { flushList(); html += '<ul>'; list = 'ul'; } html += `<li>${inlineMd(mm[1])}</li>`; continue; }
    if ((mm = line.match(/^\s*\d+[.)]\s+(.*)$/))) { flushPara(); if (list !== 'ol') { flushList(); html += '<ol>'; list = 'ol'; } html += `<li>${inlineMd(mm[1])}</li>`; continue; }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { flushPara(); flushList(); html += '<hr>'; continue; }
    flushList(); para.push(line);
  }
  flushPara(); flushList();
  return html;
}

/* ---------------- chats ---------------- */
const activeChat = () => S.chats.find(c => c.id === S.activeChat) || null;

function newChat(folder = null) {
  const c = { id: uid(), title: S.lang === 'ar' ? 'محادثة جديدة' : 'New chat', folder, pinned: false, createdAt: Date.now(), updatedAt: Date.now(), messages: [], draft: '' };
  S.chats.unshift(c);
  S.activeChat = c.id;
  save(); renderAll(); focusInput();
  return c;
}

function setActive(id) {
  const cur = activeChat();
  if (cur) cur.draft = $('#input').value;
  S.activeChat = id; save();
  renderAll();
}

function delChat(id) {
  const i = S.chats.findIndex(c => c.id === id);
  if (i < 0) return;
  S.chats.splice(i, 1);
  if (S.activeChat === id) S.activeChat = S.chats[0] ? S.chats[0].id : null;
  save(); renderAll(); toast(t('deleted'));
}

function titleFrom(text) {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > 46 ? clean.slice(0, 46) + '…' : clean || 'محادثة';
}

/* ---------------- rendering ---------------- */
function renderAll() { renderChats(); renderMain(); renderModelChip(); renderUsage(); }

function planLabel(n) { if (S.lang !== 'ar') return n; return String(n).replace('Lite', 'لايت').replace('Pro', 'برو').replace('Ultra', 'ألترا'); }
function startOfDay(ms) { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); }
function relDay(n) {
  try {
    const s = new Intl.RelativeTimeFormat(S.lang || 'en', { numeric: 'auto' }).format(n, 'day');
    return s.charAt(0).toUpperCase() + s.slice(1);
  } catch (e) { return n === 0 ? trText(t('today')) : 'Yesterday'; }
}
function renderChats() {
  const q = ($('#chatSearch').value || '').trim().toLowerCase();
  const list = $('#chatList'); list.innerHTML = '';
  const folders = $('#folders'); folders.innerHTML = '';
  folders.appendChild(Object.assign(el('button', 'folder-chip' + (filterFolder === null ? ' on' : ''), trText(t('all'))), { onclick: () => { filterFolder = null; renderChats(); } }));
  for (const f of S.folders) {
    folders.appendChild(Object.assign(el('button', 'folder-chip' + (filterFolder === f.id ? ' on' : ''), esc(S.lang === 'ar' ? ({ Work: 'شغل', Study: 'دراسة' }[f.name] || f.name) : f.name)), { onclick: () => { filterFolder = filterFolder === f.id ? null : f.id; renderChats(); } }));
  }

  let chats = S.chats.slice();
  if (filterFolder) chats = chats.filter(c => c.folder === filterFolder);
  if (q) chats = chats.filter(c => (c.title + ' ' + c.messages.map(m => m.content).join(' ')).toLowerCase().includes(q));
  chats.sort((a, b) => (b.pinned - a.pinned) || (b.updatedAt - a.updatedAt));

  if (!chats.length) { list.appendChild(el('div', 'empty-note', t('emptyChats'))); return; }

  const pinned = chats.filter(c => c.pinned);
  const rest = chats.filter(c => !c.pinned);
  if (pinned.length) { list.appendChild(el('div', 'group-label', trText(t('pinned')))); pinned.forEach(c => list.appendChild(chatRow(c))); }
  if (rest.length) {
    const t0 = startOfDay(Date.now());
    const yd = new Date(t0); yd.setDate(yd.getDate() - 1);
    const y0 = yd.getTime();
    const buckets = [[], [], []];
    for (const c of rest) {
      const ts = c.updatedAt || c.createdAt || 0;
      buckets[ts >= t0 ? 0 : ts >= y0 ? 1 : 2].push(c);
    }
    const labels = [relDay(0), relDay(-1), trText(t('earlier'))];
    buckets.forEach((arr, i) => {
      if (!arr.length) return;
      list.appendChild(el('div', 'group-label', labels[i]));
      arr.forEach(c => list.appendChild(chatRow(c)));
    });
  }
}

function chatRow(c) {
  const row = el('div', 'chat-item' + (c.id === S.activeChat ? ' active' : ''));
  row.innerHTML = `<span class="t">${esc(c.title)}</span>${c.pinned ? '<span class="pin">★</span>' : ''}<button class="more" title="خيارات">⋯</button>`;
  row.onclick = (e) => { if (e.target.classList.contains('more')) { openChatMenu(c.id); } else { setActive(c.id); closeSidebar(); } };
  return row;
}

let filterFolder = null;

function renderMain() {
  const c = activeChat();
  $('#chatTitle').textContent = c ? c.title : '';
  if (!c || !c.messages.length) {
    $('#welcome').hidden = false; $('#chatScroll').hidden = true;
    $('#input').value = c ? (c.draft || '') : ''; $('#composer').classList.toggle('has-text', !!$('#input').value.trim());
    autosize(); updateTokenEst();
    renderSuggest();
  } else {
    $('#welcome').hidden = true; $('#chatScroll').hidden = false;
    renderMessages();
    $('#input').value = c.draft || ''; $('#composer').classList.toggle('has-text', !!$('#input').value.trim());
    autosize(); updateTokenEst();
    scrollBottom(true);
  }
}

const SUGGESTIONS = [
  { ar: ['اكتب لي صفحة هبوط كاملة', 'HTML وCSS في ملف واحد، شكل نضيف'], en: ['Build me a landing page', 'Full HTML and CSS in one file'] },
  { ar: ['صلّح الخطأ في الكود', 'ابعت الكود وهقولك المشكلة'], en: ['Debug my code', 'Paste it and I will find the bug'] },
  { ar: ['اشرح لي فكرة معقدة', 'بأبسط شكل ممكن'], en: ['Explain a hard idea', 'In the simplest way possible'] },
  { ar: ['ارسم لي صورة', 'وصف بسيط وأنا أرسمها'], en: ['Make an image', 'Describe it and I will draw it'], fill: '/image ' },
  { ar: ['ترجم وحرّر النص', 'عربي ↔ إنجليزي بلهجة طبيعية'], en: ['Translate and polish', 'Arabic to English, natural tone'] }
];

function renderSuggest() {
  const box = $('#suggest'); box.innerHTML = '';
  for (const s of SUGGESTIONS) {
    const [a, b] = S.lang === 'ar' ? s.ar : s.en;
    const n = el('button', 'sug', `<b>${esc(a)}</b><span>${esc(b)}</span>`);
    n.onclick = () => { $('#input').value = s.fill || a; $('#composer').classList.add('has-text'); autosize(); focusInput(); };
    box.appendChild(n);
  }
  $('#welcomeH1').textContent = S.name ? (S.lang === 'ar' ? `أهلاً ${S.name}` : `Hi ${S.name}`) : t('welcomeH1');
  $('#welcomeP').textContent = t('welcomeP');
  const st = $('#heroState'); st.innerHTML = '';
  st.appendChild(el('span', 'pill', 'Lucid'));
  st.appendChild(el('span', 'pill', navigator.onLine ? 'متصل' : t('offline')));
  st.appendChild(el('span', 'pill', planLabel(planOf(S.plan).name)));
}

function providerLabel() {
  if (S.autoRoute) return 'توجيه تلقائي';
  const p = S.models.provider || 'lucid';
  return PROVIDERS[p] ? PROVIDERS[p].name : 'Lucid Free';
}


/* ---------------- artifacts: preview / download / publish ---------------- */
function extractHtml(content) {
  const m = (content || '').match(/```html\s*\n([\s\S]*?)(```|$)/i);
  if (!m) return null;
  const h = m[1].trim();
  return (/<html|<!doctype|<body/i.test(h) && h.length > 200) ? h : null;
}
function crc32(u8) { let c, crc = -1; if (!crc32.t) { crc32.t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; crc32.t[n] = c; } } for (let i = 0; i < u8.length; i++) crc = crc32.t[(crc ^ u8[i]) & 255] ^ (crc >>> 8); return (crc ^ -1) >>> 0; }
function makeZip(files) {
  const enc = new TextEncoder(); const parts = [], cen = []; let off = 0;
  for (const [name, text] of files) {
    const n = enc.encode(name), d = enc.encode(text), crc = crc32(d);
    const lh = new DataView(new ArrayBuffer(30)); lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint32(14, crc, true); lh.setUint32(18, d.length, true); lh.setUint32(22, d.length, true); lh.setUint16(26, n.length, true);
    parts.push(new Uint8Array(lh.buffer), n, d);
    const ch = new DataView(new ArrayBuffer(46)); ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint32(16, crc, true); ch.setUint32(20, d.length, true); ch.setUint32(24, d.length, true); ch.setUint16(28, n.length, true); ch.setUint32(42, off, true);
    cen.push(new Uint8Array(ch.buffer), n); off += 30 + n.length + d.length;
  }
  const cl = cen.reduce((s, x) => s + x.length, 0);
  const end = new DataView(new ArrayBuffer(22)); end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, cl, true); end.setUint32(16, off, true);
  return new Blob([...parts, ...cen, new Uint8Array(end.buffer)], { type: 'application/zip' });
}
function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
async function publishLink(html) {
  const bytes = new TextEncoder().encode(html);
  const cs = new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw')));
  const buf = new Uint8Array(await cs.arrayBuffer());
  let s = ''; for (let i = 0; i < buf.length; i += 8192) s += String.fromCharCode.apply(null, buf.subarray(i, i + 8192));
  const b64 = btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return location.origin + '/viewer.html#d=' + b64;
}
const ART_CACHE = {};
function artifactNode(m) {
  const html = extractHtml(m.content); if (!html) return null;
  ART_CACHE[m.id] = html;
  const ar = S.lang === 'ar';
  const d = el('div', 'artifact');
  d.innerHTML = `<div class="art-head"><b>${ar ? 'المعاينة' : 'Live preview'}</b><span>${Math.round(html.length / 1024 * 10) / 10} KB</span></div>
   <iframe class="art-frame" sandbox="allow-scripts allow-forms allow-popups allow-modals" loading="lazy"></iframe>
   <div class="art-actions">
     <button data-art="full" data-id="${m.id}">${ar ? 'ملء الشاشة' : 'Full screen'}</button>
     <button data-art="html" data-id="${m.id}">${ar ? 'تحميل HTML' : 'Download HTML'}</button>
     <button data-art="zip" data-id="${m.id}">${ar ? 'تحميل ZIP' : 'Download ZIP'}</button>
     <button class="pri" data-art="link" data-id="${m.id}">${ar ? 'رابط للمشاركة' : 'Get link'}</button>
   </div><div class="art-link" hidden></div>`;
  d.querySelector('iframe').srcdoc = html;
  return d;
}
async function artAction(btn) {
  const id = btn.dataset.id, html = ART_CACHE[id]; if (!html) return;
  const ar = S.lang === 'ar';
  const kind = btn.dataset.art;
  if (kind === 'html') { saveBlob(new Blob([html], { type: 'text/html' }), 'lucid-site.html'); toast(ar ? 'اتحمّل' : 'Downloaded'); }
  else if (kind === 'zip') { saveBlob(makeZip([['index.html', html], ['README.txt', 'Made with Lucid by DATUM. Open index.html in a browser.\n']]), 'lucid-site.zip'); toast(ar ? 'اتحمّل' : 'Downloaded'); }
  else if (kind === 'full') {
    const o = el('div', 'pv-full'); o.innerHTML = '<button class="pv-x" aria-label="Close"></button><iframe sandbox="allow-scripts allow-forms allow-popups allow-modals"></iframe>';
    o.querySelector('iframe').srcdoc = html; o.querySelector('.pv-x').onclick = () => o.remove(); document.body.appendChild(o);
  } else if (kind === 'link') {
    btn.disabled = true;
    try {
      const link = await publishLink(html);
      const box = btn.closest('.artifact').querySelector('.art-link'); box.hidden = false;
      box.innerHTML = `<a href="${link}" target="_blank" rel="noopener">${link.slice(0, 48)}…</a><button data-art="copy" data-link="1">${ar ? 'نسخ' : 'Copy'}</button><button data-art="share" data-link="1">${ar ? 'مشاركة' : 'Share'}</button>`;
      box.dataset.link = link;
      try { await navigator.clipboard.writeText(link); toast(ar ? 'الرابط اتنسخ' : 'Link copied'); } catch (e) {}
    } catch (e) { toast(ar ? 'مقدرتش أعمل الرابط' : 'Could not make the link'); }
    btn.disabled = false;
  } else if (kind === 'copy' || kind === 'share') {
    const link = btn.closest('.art-link').dataset.link;
    if (kind === 'share' && navigator.share) { try { await navigator.share({ title: 'Lucid', url: link }); } catch (e) {} }
    else { try { await navigator.clipboard.writeText(link); toast(ar ? 'اتنسخ' : 'Copied'); } catch (e) { toast(link); } }
  }
}

function streamView(acc) {
  const i = acc.search(/```html/i);
  if (i < 0) return mdToHtml(acc) + '<span class="caret"></span>';
  const pre = acc.slice(0, i), rest = acc.slice(i);
  const closed = /```html[\s\S]*?\n```/i.test(rest);
  if (closed) return mdToHtml(acc) + '<span class="caret"></span>';
  const kb = Math.round(rest.length / 102.4) / 10;
  return mdToHtml(pre) + `<div class="building"><span class="wait anim-${S.anim}"><i></i><i></i><i></i></span> <span>${S.lang === 'ar' ? 'بجهّز الموقع…' : 'Building your site…'} ${kb} KB</span></div>`;
}
function renderMessages() {
  const c = activeChat(); const box = $('#messages');
  box.innerHTML = '';
  if (!c) return;
  for (const m of c.messages) box.appendChild(msgNode(m, c));
}

function msgNode(m, c) {
  const wrap = el('div', 'msg ' + (m.role === 'user' ? 'user' : 'ai'));
  if (m.role === 'user') {
    wrap.innerHTML = `<div class="avatar"></div><div class="bubble" dir="auto">${esc(isolateLtr(m.content)).replace(/\n/g, '<br>')}
      ${m.attachments && m.attachments.length ? `<div class="msg-meta">${m.attachments.map(a => a.thumb ? `<img class="thumb" src="${a.thumb}" alt="">` : `<span class="att-sent">${esc(a.name)}</span>`).join(' ')}</div>` : ''}
      <div class="msg-meta"><span>${esc(m.time || '')}</span><span class="msg-tools"><button class="tool-btn" data-edit="${m.id}">${t('edit')}</button></span></div></div>`;
  } else {
    wrap.innerHTML = `<div class="avatar"><span class="orb orb-sm"></span></div><div class="bubble" dir="auto">
      ${m.image ? `<div class="gen"><img class="gen-img" src="${m.image}" alt=""><a class="dl" download="lucid-image.jpg" href="${m.image}">⤓ Save</a></div>` : ''}<div class="md">${isolateHtml(mdToHtml(m.content))}</div>${m.sources && m.sources.length ? `<div class="sources">${m.sources.map((s, i) => `<a href="${esc(s.url)}" target="_blank" rel="noopener">[${i + 1}] ${esc(s.title.slice(0, 60))}</a>`).join('')}</div>` : ''}
      <div class="msg-meta"><span>${m.provider && m.provider !== 'lucid' ? esc(PROVIDERS[m.provider]?.name || m.provider) + (m.model ? ' · ' + esc(m.model) : '') : 'Lucid'}</span><span>${esc(m.time || '')}</span>
      <span class="msg-tools"><button class="tool-btn" data-copy-msg="${m.id}">${t('copy')}</button><button class="tool-btn" data-regen="${m.id}">${t('regen')}</button></span></div></div>`;
  }
  if (m.role !== 'user') { const an = artifactNode(m); if (an) { const bb = wrap.querySelector('.bubble'); bb.classList.add('has-art'); bb.insertBefore(an, wrap.querySelector('.msg-meta')); } }
  return wrap;
}

function renderModelChip() {
  S.autoRoute = true;
  $('#modelChipTxt').textContent = 'Lucid';
  $('#routeNote').textContent = 'Lucid';
}

function renderUsage() {
  if (S.usage.day !== todayKey()) { S.usage = { day: todayKey(), tokens: 0, msgs: 0 }; save(); }
  const plan = planOf(S.plan);
  const pct = Math.min(100, Math.round((S.usage.tokens / plan.tokens) * 100));
  $('#planName').textContent = planLabel(plan.name);
  $('#usageMini').textContent = pct + '%';
}

/* ---------------- composer ---------------- */
function autosize() {
  const i = $('#input'); i.style.height = 'auto'; i.style.height = Math.min(180, i.scrollHeight) + 'px';
}
function updateTokenEst() {
  const v = $('#input').value;
  $('#tokenEst').textContent = estTokens(v) + ' ' + t('tokens');
}
function focusInput() { setTimeout(() => $('#input').focus({ preventScroll: true }), 60); }
function scrollBottom(force) {
  const box = $('#chatScroll');
  const near = box.scrollHeight - box.scrollTop - box.clientHeight < 140;
  if (force || near) box.scrollTop = box.scrollHeight;
}

/* ---------------- AI ---------------- */
const SYSTEM_PROMPT = (lang) => `You are Lucid, an AI assistant by DATUM.
Style: direct, warm, no lecturing, no filler, no "as an AI" disclaimers. Answer in the user's language (Arabic in Egyptian dialect if they write Arabic).
You are strong at writing code and building complete web pages: when asked, give full runnable files, not fragments.
${voiceOn ? 'This is a live voice call: answer in 1 to 3 short spoken sentences, no markdown, no lists, no code unless asked.\n' : ''}Be honest when you do not know or cannot do something (no live browsing, no image generation, no video).
Refuse only genuinely harmful requests (weapons, malware, sexual content involving minors, targeting real people).${S.reply && S.reply !== 'auto' ? `\nAlways reply in ${(window.LUCID_LANGS.find(l => l[0] === S.reply) || [])[1] || S.reply}, whatever language the user writes in.` : ''}`;

function classify(text) {
  const s = text.toLowerCase();
  if (/(كود|برمج|دالة|خطأ|bug|code|function|html|css|javascript|python|react|api|sql)/.test(s)) return 'code';
  if (/(اشرح|شرح|لماذا|ليه|why|explain|proof|derive|رياض|معادل|math)/.test(s)) return 'reason';
  if (/(ترجم|translate|بالعربي|بالإنجليزي)/.test(s)) return 'translate';
  if (/(اكتب|مقال|رسالة|ايميل|بوست|write|essay|email|post|caption)/.test(s)) return 'write';
  if (/(حلل|تحليل|قارن|analy|compare|summary|لخص)/.test(s)) return 'analyze';
  return 'general';
}

const ROUTE_PREF = {
  code: ['deepseek', 'openai', 'anthropic', 'groq', 'openrouter', 'gemini'],
  reason: ['deepseek', 'anthropic', 'openai', 'gemini', 'groq', 'openrouter'],
  translate: ['gemini', 'groq', 'openai', 'openrouter'],
  write: ['anthropic', 'openai', 'gemini', 'groq'],
  analyze: ['gemini', 'openai', 'anthropic', 'groq'],
  general: ['gemini', 'groq', 'openrouter', 'openai', 'anthropic']
};

function availableChain(prompt) {
  const cat = classify(prompt); S._mode = cat === 'code' ? 'code' : '';
  const keyed = Object.keys(S.keys).filter(k => (S.keys[k] || '').trim().length > 8);
  let chain = [];
  chain.push('lucid');
  for (const p of ROUTE_PREF[cat] || []) if (keyed.includes(p)) chain.push(p);
  for (const p of keyed) if (!chain.includes(p)) chain.push(p);
  return chain.map(p => ({ provider: p, model: (S.models[p] || (PROVIDERS[p] && PROVIDERS[p].models[0].id)) }));
}

function buildMessages(chat, extra) {
  const hist = chat.messages.filter(m => m.role !== 'system' && m.content && !m.error).slice(-14);
  const msgs = [{ role: 'system', content: SYSTEM_PROMPT(S.lang) }];
  for (const m of hist) {
    let content = m.content;
    if (m.attachments && m.attachments.length) {
      content += '\n\n' + m.attachments.map(a => `[ملف: ${a.name}]\n${a.text || ''}`).join('\n\n');
    }
    if (m.webctx) content += '\n\n' + m.webctx;
    msgs.push({ role: m.role === 'assistant' ? 'assistant' : 'user', content });
  }
  if (extra) msgs.push(extra);
  return msgs;
}

async function* sseLines(res) {
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) yield line;
    }
  }
  if (buf.trim()) yield buf.trim();
}

async function* callProvider(provider, model, messages, signal) {
  if (provider === 'lucid') {
    const lastErr = [];
    const attempts = [
      { url: '/api/chat', body: { messages, mode: S._mode } },
      { url: 'https://text.pollinations.ai/openai', body: { model: 'openai', messages, stream: false } },
      { url: 'https://text.pollinations.ai/openai', body: { model: 'mistral', messages, stream: false } }
    ];
    for (const at of attempts) {
      try {
        const res = await fetch(at.url, { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(at.body) });
        if (!res.ok) { lastErr.push(at.url.replace(/^https?:\/\//, '').split('/')[0] + ' ' + res.status); continue; }
        const ct = res.headers.get('content-type') || '';
        if (ct.includes('application/json')) {
          const j = await res.json();
          const txt = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
          if (!txt) { lastErr.push('empty'); continue; }
          yield txt; return;
        }
        let got = false;
        for await (const line of sseLines(res)) {
          if (!line.startsWith('data:')) continue;
          const d = line.slice(5).trim();
          if (d === '[DONE]') break;
          try { const j = JSON.parse(d); let c = j.response != null ? j.response : j.choices?.[0]?.delta?.content; if (c != null && c !== '') { c = String(c); got = true; yield c; } } catch (e) {}
        }
        if (got) return;
        lastErr.push('empty stream');
      } catch (e) { if (e.name === 'AbortError') throw e; lastErr.push(String(e.message || e)); }
    }
    throw new Error(lastErr.join(', '));
  }

  if (provider === 'anthropic') {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': S.keys.anthropic,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({
        model: model || 'claude-sonnet-4-5', max_tokens: 4096, stream: true,
        system: messages.find(m => m.role === 'system')?.content || '',
        messages: messages.filter(m => m.role !== 'system').map(m => ({ role: m.role, content: m.content }))
      })
    });
    if (!res.ok) throw new Error('anthropic ' + res.status);
    for await (const line of sseLines(res)) {
      if (!line.startsWith('data:')) continue;
      const d = line.slice(5).trim();
      try { const j = JSON.parse(d); if (j.type === 'content_block_delta' && j.delta?.text) yield j.delta.text; } catch (e) {}
    }
    return;
  }

  if (provider === 'gemini') {
    const mdl = model || 'gemini-2.0-flash';
    const sys = messages.find(m => m.role === 'system')?.content || '';
    const contents = messages.filter(m => m.role !== 'system').map(m => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }]
    }));
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${mdl}:streamGenerateContent?alt=sse&key=${encodeURIComponent(S.keys.gemini)}`;
    const res = await fetch(url, {
      method: 'POST', signal, headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ contents, systemInstruction: sys ? { parts: [{ text: sys }] } : undefined, generationConfig: { temperature: 0.8 } })
    });
    if (!res.ok) throw new Error('gemini ' + res.status);
    for await (const line of sseLines(res)) {
      if (!line.startsWith('data:')) continue;
      try { const j = JSON.parse(line.slice(5).trim()); const c = j.candidates?.[0]?.content?.parts?.map(p => p.text || '').join(''); if (c) yield c; } catch (e) {}
    }
    return;
  }

  const OA = {
    openai: 'https://api.openai.com/v1/chat/completions',
    deepseek: 'https://api.deepseek.com/chat/completions',
    groq: 'https://api.groq.com/openai/v1/chat/completions',
    openrouter: 'https://openrouter.ai/api/v1/chat/completions',
    xai: 'https://api.x.ai/v1/chat/completions',
    perplexity: 'https://api.perplexity.ai/chat/completions'
  }[provider];
  if (!OA) throw new Error('unknown provider');
  const headers = { 'content-type': 'application/json', authorization: 'Bearer ' + S.keys[provider] };
  if (provider === 'openrouter') { headers['HTTP-Referer'] = location.origin; headers['X-Title'] = 'LUCID'; }
  const res = await fetch(OA, {
    method: 'POST', signal, headers,
    body: JSON.stringify({ model, messages, stream: true, temperature: 0.8 })
  });
  if (!res.ok) throw new Error(provider + ' ' + res.status);
  for await (const line of sseLines(res)) {
    if (!line.startsWith('data:')) continue;
    const d = line.slice(5).trim();
    if (d === '[DONE]') return;
    try { const j = JSON.parse(d); let c = j.choices?.[0]?.delta?.content; if (c != null && c !== '') yield String(c); } catch (e) {}
  }
}

let currentAbort = null;
let generating = false;

async function sendMessage(text, attachments) {
  if (generating) return;
  const c = activeChat() || newChat();
  text = (text || '').trim();
  if (!text && (!attachments || !attachments.length)) return;

  const wantWeb = S.web || /^\/(search|web)\s/i.test(text) || WEB_NL.test(text);
  const userMsg = { id: uid(), role: 'user', content: text, time: nowTime(), ts: Date.now(), attachments: attachments || [] };
  c.messages.push(userMsg);
  if (c.messages.filter(m => m.role === 'user').length === 1) c.title = titleFrom(text || (attachments[0] && attachments[0].name) || 'محادثة');
  c.draft = ''; saveDraft(c.id, ''); c.updatedAt = Date.now();
  $('#input').value = ''; $('#composer').classList.remove('has-text'); attachments = []; renderAttachments();
  autosize(); updateTokenEst(); save(); renderAll();

  const aiMsg = { id: uid(), role: 'assistant', content: '', time: nowTime(), ts: Date.now() };
  c.messages.push(aiMsg);
  renderAll();
  const node = $('#messages').lastElementChild;
  node.querySelector('.md').innerHTML = `<span class="wait anim-${S.anim}"><i></i><i></i><i></i></span>`;
  const mt = node.querySelector('.msg-meta'); if (mt) mt.hidden = true;
  scrollBottom(true);

  generating = true; setSendState(true);
  const md = node.querySelector('.md');
  if (wantWeb && !imageIntent(text)) {
    md.innerHTML = '<span class="wait anim-' + S.anim + '"><i></i><i></i><i></i></span> ' + (S.lang === 'ar' ? 'بدوّر على النت…' : 'Searching the web…');
    const res = await webSearch(text.replace(/^\/(search|web)\s+/i, ''));
    if (res.length) { userMsg.webctx = webContext(res); aiMsg.sources = res; }
  }
  const ip = imageIntent(text);
  if (ip) {
    md.innerHTML = '<span class="wait anim-' + S.anim + '"><i></i><i></i><i></i></span> ' + (S.lang === 'ar' ? 'برسم…' : 'Drawing…');
    try {
      const g = await generateImage(ip);
      aiMsg.image = g.url; aiMsg.imgId = await putBlob(g.url); aiMsg.content = S.lang === 'ar' ? 'اتفضل. لو عايز تعديل قولّي أغيّر إيه.' : 'Here you go. Tell me what to change.';
    } catch (e) {
      aiMsg.error = true; aiMsg.content = S.lang === 'ar' ? 'معلش، رسم الصور مشغول دلوقتي. جرّب تاني بعد شوية.' : 'Sorry, image generation is busy right now. Try again in a moment.';
    }
    aiMsg.provider = 'lucid'; aiMsg.time = nowTime(); currentAbort = null; generating = false; setSendState(false);
    S.usage.msgs += 1; c.updatedAt = Date.now(); saveNow(); renderAll(); renderUsage(); scrollBottom(true);
    return;
  }
  const chain = availableChain(text);
  let acc = '', used = null, err = null;

  for (const step of chain) {
    currentAbort = new AbortController();
    try {
      const messages = buildMessages(c);
      for await (const chunk of callProvider(step.provider, step.model, messages, currentAbort.signal)) {
        if (!acc) { md.innerHTML = ''; }
        acc += chunk;
        md.innerHTML = streamView(acc);
        scrollBottom(false);
      }
      if (acc.trim()) { used = step; break; }
      throw new Error('empty');
    } catch (e) {
      if (e.name === 'AbortError') { err = 'aborted'; break; }
      err = e.message || String(e);
    }
  }
  currentAbort = null; generating = false; setSendState(false);

  if (!acc.trim()) {
    aiMsg.error = true;
    aiMsg.content = S.lang === 'ar'
      ? `معلش، مقدرتش أرد دلوقتي. المزوّد المجاني مشغول أو الشبكة بتقطع. جرّب تبعت تاني بعد ثانيتين.\n\nلو المشكلة متكررة: ضيف مفتاح Gemini أو Groq المجاني من الإعدادات ← متقدم.\n\n(تفاصيل تقنية: ${err || 'غير معروف'})`
      : `Sorry, I could not answer just now. The free provider is busy or the network dropped. Try again in a couple of seconds.\n\nIf it keeps happening, add a free Gemini or Groq key in Settings → Advanced.\n\n(Technical details: ${err || 'unknown'})`;
  } else {
    aiMsg.content = acc.trim();
    aiMsg.provider = used.provider;
    aiMsg.model = used.model;
  }
  aiMsg.time = nowTime();
  S.usage.tokens += estTokens(aiMsg.content) + estTokens(text);
  S.usage.msgs += 1;
  c.updatedAt = Date.now();
  saveNow(); renderAll(); renderUsage();
  scrollBottom(true);
}

function setSendState(on) {
  $('#composer').classList.toggle('gen', on);
  const b = $('#sendBtn');
  b.classList.toggle('stop', on);
  $('#sendIco').innerHTML = on ? '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>' : '<svg class=\"ic\" viewBox=\"0 0 24 24\" width=\"20\" height=\"20\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.9\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M12 19V6m0 0l-6 6m6-6l6 6\"/></svg>';
}

function stopGen() { if (currentAbort) currentAbort.abort(); }

async function regenerate(msgId) {
  const c = activeChat(); if (!c || generating) return;
  const i = c.messages.findIndex(m => m.id === msgId);
  if (i < 0) return;
  const upto = c.messages.slice(0, i);
  const lastUser = [...upto].reverse().find(m => m.role === 'user');
  if (!lastUser) return;
  c.messages = upto.slice(0, upto.lastIndexOf(lastUser));
  save(); renderAll();
  await sendMessage(lastUser.content, lastUser.attachments);
}

/* ---------------- attachments ---------------- */
let pending = [];
function renderAttachments() {
  const box = $('#attachments');
  box.hidden = !pending.length;
  box.innerHTML = '';
  pending.forEach((a, i) => {
    const ext = ((a.name || '').split('.').pop() || 'file').slice(0, 4).toUpperCase();
    const n = el('div', 'att', `${a.thumb ? `<img src="${a.thumb}" alt="">` : `<i class="att-ext">${esc(ext)}</i>`}<span class="att-name">${esc(a.name)}</span><button type="button" class="att-x" data-rm="${i}" aria-label="Remove">\u2715</button>`);
    box.appendChild(n);
  });
  $$('#attachments [data-rm]').forEach(b => b.onclick = () => { pending.splice(+b.dataset.rm, 1); renderAttachments(); });
}

async function readFile(f) {
  const isText = /text|json|javascript|xml|csv|html|css|markdown/.test(f.type) || /\.(txt|md|json|csv|js|ts|html|css|py|java|sql|xml|yml|yaml)$/i.test(f.name);
  if (isText) {
    const txt = await f.text();
    return { name: f.name, text: txt.slice(0, 20000), size: f.size };
  }
  if (f.type.startsWith('image/')) {
    let thumb = '', desc = '';
    try {
      const full = await downscale(await fileToUrl(f), 1024, 0.85);
      thumb = await downscale(full, 320, 0.7);
      const r = await fetch('/api/vision', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image: full }) });
      if (r.ok) desc = (await r.json()).text || '';
    } catch (e) {}
    return { name: f.name, thumb, text: desc ? '[Image the user attached. Automatic description: ' + desc + ']' : '(Image attached but could not be analyzed right now. Tell the user briefly.)', size: f.size, image: true };
  }
  return { name: f.name, text: '(نوع الملف ده مش بيتقرأ في المتصفح. ابعته نص أو CSV.)', size: f.size };
}

/* ---------------- chat menu ---------------- */
function openChatMenu(id) {
  const c = S.chats.find(x => x.id === id); if (!c) return;
  const items = [
    [t('rename'), () => { const v = prompt(t('rename'), c.title); if (v) { c.title = v.slice(0, 80); save(); renderAll(); } }],
    [c.pinned ? t('unpin') : t('pin'), () => { c.pinned = !c.pinned; save(); renderAll(); }],
    [t('exportChat'), () => exportChat(c)],
    [t('del'), () => { if (askConfirm(t('del') + ' "' + c.title + '"؟')) delChat(id); }, true],
  ];
  const sheet = el('div', 'sheet');
  sheet.innerHTML = `<div class="sheet-card"><div class="sheet-head"><h2>${esc(c.title)}</h2><button class="icon-btn" data-x>✕</button></div><div class="model-list"></div>
    <p class="hint">${trText(t('moveTo'))}: ${['<button class="folder-chip" data-f="">' + trText(t('noFolder')) + '</button>'].concat(S.folders.map(f => `<button class="folder-chip${c.folder === f.id ? ' on' : ''}" data-f="${f.id}">${esc(f.name)}</button>`)).join(' ')}</p></div>`;
  const list = sheet.querySelector('.model-list');
  items.forEach(([label, fn, danger]) => {
    const b = el('button', 'model-row', `<span class="m-t"><b style="${danger ? 'color:var(--danger)' : ''}">${esc(label)}</b></span>`);
    b.onclick = () => { fn(); sheet.remove(); };
    list.appendChild(b);
  });
  sheet.querySelector('[data-x]').onclick = () => sheet.remove();
  sheet.onclick = (e) => { if (e.target === sheet) sheet.remove(); };
  sheet.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { c.folder = b.dataset.f || null; save(); renderAll(); sheet.remove(); });
  document.body.appendChild(sheet);
}

function exportChat(c) {
  const md = `# ${c.title}\n\n` + c.messages.map(m => `**${m.role === 'user' ? 'أنت' : 'Lucid'}** (${m.time || ''})\n\n${m.content}\n`).join('\n---\n\n');
  download(`${c.title.replace(/[^\w\u0600-\u06FF -]/g, '') || 'lucid-chat'}.md`, md, 'text/markdown');
}
function download(name, text, type) {
  const blob = new Blob([text], { type: type || 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.style.display = 'none'; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}

/* ---------------- settings UI ---------------- */
function openSettings(tab) {
  $('#settings').hidden = false;
  if (tab) switchTab(tab);
  syncSettings();
}
function switchTab(name) {
  $$('#settingsTabs .tab').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  $$('.tab-body').forEach(p => p.hidden = p.dataset.panel !== name);
  if (name === 'appearance') renderAnims();
}
function syncSettings() {
  { const sl = $('#setLang'); if (sl && !sl.dataset.full) { sl.dataset.full = 1; sl.innerHTML = window.LUCID_LANGS.map(l => { const v = l[0] === 'en-US' ? 'en' : l[0] === 'ar-EG' ? 'ar' : l[0]; return `<option value="${v}">${l[1]}</option>`; }).join(''); } sl.value = S.lang; }
  $('#setName').value = S.name || '';
  $('#setTheme').value = S.theme;
  $('#setFont').value = S.font;
  $$('#accents button').forEach(b => b.classList.toggle('on', b.dataset.accent === S.accent));
}

const ANIMS_AR = [['ball', 'كورة بتلعب'], ['bounce', 'نقط بتنط'], ['pulse', 'نبض'], ['typing', 'كتابة'], ['orbit', 'مدار'], ['wave', 'موجة'], ['glow', 'توهج']];
const ANIMS_EN = { ball: 'Playful orb', bounce: 'Bouncing dots', pulse: 'Pulse', typing: 'Typing', orbit: 'Orbit', wave: 'Wave', glow: 'Glow' };
const ANIMS = { map(fn) { return ANIMS_AR.map(([k, l]) => fn([k, S.lang === 'ar' ? l : ANIMS_EN[k]])); }, forEach(fn) { ANIMS_AR.forEach(([k, l]) => fn([k, S.lang === 'ar' ? l : ANIMS_EN[k]])); } };
function animHtml(kind) {
  if (kind === 'orbit') return '<span class="wait anim-orbit"><i></i><i></i></span>';
  if (kind === 'typing') return '<span class="wait anim-typing"></span>';
  if (kind === 'wave') return '<span class="wait anim-wave"><i></i><i></i><i></i><i></i><i></i></span>';
  return `<span class="wait anim-${kind}"><i></i><i></i><i></i></span>`;
}
function renderAnims() {
  const g = $('#animGrid'); g.innerHTML = '';
  ANIMS.forEach(([k, label]) => {
    const b = el('button', 'anim-opt' + (S.anim === k ? ' on' : ''), `${animHtml(k)}<span>${label}</span>`);
    b.onclick = () => { S.anim = k; save(); renderAnims(); $('#waitPreview').outerHTML = animHtml(k).replace('class="wait', 'id="waitPreview" class="wait'); };
    g.appendChild(b);
  });
  $('#waitPreview').outerHTML = animHtml(S.anim).replace('class="wait', 'id="waitPreview" class="wait');
}

function renderPlans() {
  const box = $('#planCards'); box.innerHTML = '';
  for (const p of PLANS) {
    const on = p.id === S.plan;
    const pct = Math.min(100, Math.round((S.usage.tokens / p.tokens) * 100));
    const n = el('div', 'plan' + (on ? ' on' : ''));
    n.innerHTML = `<h3>${planLabel(p.name)}</h3>
      <div class="price">${p.price === 0 ? 'مجاني' : '$' + p.price}<small>${p.price === 0 ? '' : ' / شهر'}</small></div>
      <div class="bar"><i style="width:${on ? pct : 0}%"></i></div>
      <ul><li>${(p.tokens / 1000).toLocaleString('en')}K توكن شهرياً</li><li>سياق ${p.ctx}</li><li>${p.models}</li><li>صوت: ${p.voice}</li><li>${p.files}</li></ul>
      <button class="ghost-btn" data-plan="${p.id}">${on ? 'الباقة الحالية' : 'اختار'}</button>`;
    box.appendChild(n);
  }
  $$('#planCards [data-plan]').forEach(b => b.onclick = () => {
    S.plan = b.dataset.plan; save(); renderPlans(); renderUsage();
    toast('اتحولت لـ ' + planLabel(planOf(S.plan).name) + ' (بدون دفع)');
  });
}

/* ---------------- voice ---------------- */
let voiceOn = false, voiceMuted = false, lastVoiceReply = '';
let callStream = null, callCtx = null, callAn = null, callTimer = null, callRec = null, callChunks = [];
let callState = 'idle', heard = false, lastLoud = 0, recStart = 0, noise = 0.01, calib = 0, calibN = 0, loudRun = 0, ttsAudio = null;

const hasArabic = (s) => /[\u0600-\u06FF]/.test(s);
function speechLang(text) {
  if (S.reply && S.reply !== 'auto') return S.reply;
  if (text && hasArabic(text)) return 'ar-EG';
  if (text) return 'en-US';
  return S.lang === 'ar' ? 'ar-EG' : S.lang === 'en' ? 'en-US' : S.lang;
}
function setCall(state, label) {
  callState = state;
  $('#voiceState').textContent = label;
  $('#voice').dataset.state = state;
}
async function startVoice() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) { toast(t('voiceUnsupported')); return; }
  try { callStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
  catch (e) { toast(t('micDenied')); setTimeout(() => { try { const sb = $('#settingsBtn'); if (sb) sb.click(); setTimeout(() => { const d = document.querySelector('[data-tab="device"]'); if (d) d.click(); }, 250); } catch (x) {} }, 900); return; }
  voiceOn = true; voiceMuted = false;
  window.__callLang = (S.reply && S.reply !== 'auto') ? S.reply.slice(0, 2) : (S.lang === 'ar' ? 'ar' : S.lang === 'en' ? 'en' : S.lang.slice(0, 2));
  { const lc = $('#vcLang'); if (lc) lc.textContent = window.__callLang.toUpperCase(); }
  $('#voice').hidden = false; $('#voiceTranscript').textContent = '';
  callCtx = window.__preCtx || new (window.AudioContext || window.webkitAudioContext)(); window.__preCtx = null;
  try { await Promise.race([callCtx.resume(), new Promise(r => setTimeout(r, 1500))]); } catch (e) {}
  audioSelfTest(callCtx);
  if (!voiceOn || !callCtx || !callStream) return;
  callAn = callCtx.createAnalyser(); callAn.fftSize = 1024;
  callCtx.createMediaStreamSource(callStream).connect(callAn);
  const buf = new Uint8Array(callAn.fftSize);
  calib = 0; calibN = 0;
  callTimer = setInterval(() => {
    if (!voiceOn) return;
    callAn.getByteTimeDomainData(buf);
    let s = 0; for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; s += v * v; }
    const rms = Math.sqrt(s / buf.length);
    $('#voiceOrb').style.setProperty('--lvl', Math.min(1, rms * 8).toFixed(2));
    if (callState !== 'listen') return;
    if (calibN < 10) { calib += rms; calibN++; noise = Math.max(0.008, calib / calibN); return; }
    const thr = Math.max(0.03, noise * 3.2);
    const now = Date.now();
    if (rms > thr) { loudRun++; lastLoud = now; if (loudRun >= 3) heard = true; } else loudRun = 0;
    if (heard && now - lastLoud > 1100) finishUtterance();
    else if (!heard && now - recStart > 12000) beginListen();
  }, 50);
  beginListen();
}
function beginListen() {
  if (!voiceOn) return;
  try { if (callRec && callRec.state !== 'inactive') { callRec.onstop = null; callRec.stop(); } } catch (e) {}
  callChunks = []; heard = false; loudRun = 0; recStart = Date.now(); lastLoud = recStart;
  try {
    callRec = new MediaRecorder(callStream);
    callRec.ondataavailable = (e) => { if (e.data && e.data.size) callChunks.push(e.data); };
    callRec.start(250);
  } catch (e) { toast(t('voiceUnsupported')); endVoice(); return; }
  setCall('listen', t('listening'));
}
function finishUtterance() {
  if (callState !== 'listen') return;
  setCall('think', t('waitReply'));
  const rec = callRec;
  rec.onstop = async () => {
    const blob = new Blob(callChunks, { type: rec.mimeType || 'audio/webm' });
    callChunks = [];
    try {
      const b64 = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.readAsDataURL(blob); });
      const lang = window.__callLang || (S.reply && S.reply !== 'auto' ? S.reply.slice(0, 2) : (S.lang === 'ar' ? 'ar' : S.lang === 'en' ? 'en' : S.lang.slice(0, 2)));
      const r = await fetch('/api/stt', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ audio: b64, lang }) });
      const j = r.ok ? await r.json() : {};
      const text = (j.text || '').trim();
      if (!voiceOn) return;
      if (text.length < 2) { beginListen(); return; }
      $('#voiceTranscript').textContent = text;
      await handleVoiceTurn(text);
    } catch (e) { if (voiceOn) beginListen(); }
  };
  try { rec.stop(); } catch (e) { beginListen(); }
}
async function handleVoiceTurn(text) {
  await sendMessage(text);
  if (!voiceOn) return;
  const c = activeChat();
  const last = c && [...c.messages].reverse().find(m => m.role === 'assistant');
  if (!last || !last.content) { beginListen(); return; }
  lastVoiceReply = last.content;
  $('#voiceTranscript').textContent = last.content.replace(/[*#`>_]/g, '').slice(0, 300);
  if (voiceMuted) { beginListen(); return; }
  setCall('speak', t('speaking'));
  await speak(last.content);
  if (voiceOn) beginListen();
}
let ttsEl = null, ttsRun = 0;
function audioSelfTest(ctx) {
  /* short soft two-note chime so the user knows sound works; warns when the browser keeps audio blocked */
  try {
    if (ctx.state !== 'running') { toast(S.lang === 'ar' ? 'الصوت متقفل. دوس على الشاشة وجرب تاني' : 'Sound is blocked. Tap the screen and try again'); window.__audioBlocked = true; return; }
    const g = ctx.createGain(); g.gain.value = 0.0001; g.connect(ctx.destination);
    [[660, 0], [880, 0.14]].forEach(([f, t0]) => { const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f; o.connect(g); o.start(ctx.currentTime + t0); o.stop(ctx.currentTime + t0 + 0.13); });
    g.gain.setValueAtTime(0.0001, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.32);
    window.__audioBlocked = false;
  } catch (e) { window.__audioBlocked = 'err ' + e.message; }
}
function preUnlock() {
  try { if (!window.__preCtx || window.__preCtx.state === 'closed') window.__preCtx = new (window.AudioContext || window.webkitAudioContext)(); window.__preCtx.resume(); } catch (e) {}
}
function unlockAudio() {
  preUnlock();
  try {
    if (!ttsEl) ttsEl = new Audio();
    ttsEl.src = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
    const p = ttsEl.play(); if (p && p.catch) p.catch(() => {});
  } catch (e) {}
}
function splitSpeech(t) {
  const parts = t.replace(/\s+/g, ' ').match(/[^.!?؟،;:\n]+[.!?؟،;:]?/g) || [t];
  const out = []; let cur = '';
  for (const p of parts) { if ((cur + p).length > 160 && cur) { out.push(cur.trim()); cur = p; } else cur += p; }
  if (cur.trim()) out.push(cur.trim());
  return out.flatMap(x => x.length > 190 ? x.match(/.{1,180}(\s|$)/g) : [x]).filter(x => x && x.trim());
}
async function playChunk(txt, lang, run) {
  const r = await fetch('/api/tts?lang=' + encodeURIComponent(lang) + '&text=' + encodeURIComponent(txt));
  if (!r.ok) throw new Error('tts ' + r.status);
  const blob = await r.blob();
  if (!/audio/.test(blob.type) || blob.size < 500) throw new Error('not audio');
  if (run !== ttsRun) return;
  const url = URL.createObjectURL(blob);
  if (!ttsEl) ttsEl = new Audio();
  await new Promise((res, rej) => {
    ttsEl.onended = () => { URL.revokeObjectURL(url); window.__tts && window.__tts.push('end'); res(); };
    ttsEl.onerror = () => rej(new Error('audio error'));
    ttsEl.onplaying = () => { window.__tts && window.__tts.push('play'); };
    ttsEl.muted = false; ttsEl.volume = 1;
    let started = false;
    const wd = setTimeout(() => { if (!started) { try { ttsEl.pause(); } catch (e) {} rej(new Error('audio silent')); } }, 6000);
    ttsEl.addEventListener('playing', () => { started = true; clearTimeout(wd); }, { once: true });
    const done = res; res = () => { clearTimeout(wd); done(); };
    ttsEl.src = url;
    const p = ttsEl.play(); if (p && p.catch) p.catch((e) => { clearTimeout(wd); rej(e); });
  });
}
function pickVoice(lang) {
  const synth = window.speechSynthesis; if (!synth || !synth.getVoices) return null;
  const pre = String(lang || '').slice(0, 2).toLowerCase();
  let best = null, bs = 0;
  for (const v of synth.getVoices()) {
    if (!v.lang || v.lang.slice(0, 2).toLowerCase() !== pre) continue;
    let sc = 1;
    if (v.lang.toLowerCase().replace('_', '-') === String(lang).toLowerCase()) sc += 3;
    if (/neural|natural|online|enhanced|premium|wavenet/i.test(v.name)) sc += 4;
    if (/google/i.test(v.name)) sc += 2;
    if (/compact|espeak/i.test(v.name)) sc -= 2;
    if (sc > bs) { bs = sc; best = v; }
  }
  return best;
}
function speakNative(clean, lang) {
  return new Promise((resolve) => {
    const synth = window.speechSynthesis; if (!synth) return resolve(false);
    const u = new SpeechSynthesisUtterance(clean); u.lang = lang;
    const pv = pickVoice(lang); if (pv) { u.voice = pv; u.lang = pv.lang; } u.rate = 0.97; u.pitch = 1;
    u.onend = () => resolve(true); u.onerror = () => resolve(false);
    synth.cancel(); synth.speak(u); setTimeout(() => resolve(true), 4000 + clean.length * 90);
  });
}
async function speak(text) {
  const clean = text.replace(/```[\s\S]*?```/g, hasArabic(text) ? ' كود. ' : ' code. ').replace(/https?:\/\/\S+/g, '').replace(/[*#`>_\[\]]/g, '').slice(0, 900);
  const lang = speechLang(clean);
  const run = ++ttsRun;
  const chunks = splitSpeech(clean).slice(0, 8);
  if (lang.slice(0, 2) === 'ar' && pickVoice(lang)) {
    for (const c of chunks) { if (run !== ttsRun || !voiceOn) return; await speakNative(c, lang); }
    return;
  }
  try {
    for (const c of chunks) { if (run !== ttsRun || !voiceOn) return; await playChunk(c, lang.slice(0, 2), run); }
    return;
  } catch (e) {
    window.__tts && window.__tts.push('server-fail');
  }
  if (run === ttsRun && voiceOn) {
    const ok = await speakNative(clean, lang);
    if (!ok) toast(S.lang === 'ar' ? 'مش قادر أنطق الرد، اقرأه من النص' : 'Could not speak the reply, read the text');
  }
}
function stopSpeaking() {
  ttsRun++;
  if (window.speechSynthesis) speechSynthesis.cancel();
  if (ttsEl) { try { ttsEl.pause(); } catch (e) {} }
}
function endVoice() {
  voiceOn = false; stopSpeaking(); clearInterval(callTimer);
  try { if (callRec && callRec.state !== 'inactive') { callRec.onstop = null; callRec.stop(); } } catch (e) {}
  if (callStream) callStream.getTracks().forEach(t => t.stop());
  if (callCtx) { try { callCtx.close(); } catch (e) {} }
  callStream = callCtx = callRec = null; callState = 'idle';
  $('#voice').hidden = true;
}

/* ---------------- boot & events ---------------- */
function applyTheme() {
  const th = S.theme === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : S.theme;
  document.documentElement.dataset.theme = th;
  document.documentElement.style.setProperty('--accent', S.accent);
  document.documentElement.style.fontSize = S.font + '%';
  document.documentElement.lang = S.lang;
  document.documentElement.dir = (window.LUCID_RTL || ['ar']).indexOf(S.lang) >= 0 ? 'rtl' : 'ltr';
  document.querySelector('meta[name=theme-color]').setAttribute('content', th === 'light' ? '#F6F7F9' : '#07070c');
  $$('[data-i18n]').forEach(n => { const k = n.dataset.i18n; n.textContent = trText(t(k)); });
  $$('[data-i18n-ph]').forEach(n => { n.placeholder = trText(t(n.dataset.i18nPh)); });
}

function closeSidebar() { $('#sidebar').classList.remove('open'); $('#scrim').classList.remove('on'); }
function openSidebar() { $('#sidebar').classList.add('open'); $('#scrim').classList.add('on'); }

function wire() {
  $('#newChat').onclick = () => { newChat(); closeSidebar(); };
  $('#menuBtn').onclick = openSidebar;
  $('#sideClose').onclick = closeSidebar;
  $('#scrim').onclick = closeSidebar;

  $('#chatSearch').oninput = renderChats;

  const input = $('#input');
  input.addEventListener('input', () => { $('#composer').classList.toggle('has-text', !!input.value.trim()); autosize(); updateTokenEst(); const c = activeChat(); if (c) { c.draft = input.value; saveDraft(c.id, input.value); } });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && window.innerWidth > 700) { e.preventDefault(); submit(); }
  });
  $('#composer').onsubmit = (e) => { e.preventDefault(); submit(); };
  $('#sendBtn').onclick = (e) => { if (generating) { e.preventDefault(); stopGen(); } };

  function submit() {
    const text = input.value.trim();
    if (!text && !pending.length) return;
    sendMessage(text, pending.slice()); pending = []; renderAttachments();
  }

  $('#attachBtn').onclick = () => $('#fileInput').click();
  $('#fileInput').onchange = async (e) => {
    for (const f of [...e.target.files]) pending.push(await readFile(f));
    e.target.value = ''; renderAttachments();
  };
  { const wc = $('#webChip'); const wcLbl = wc.querySelector('span'); if (wcLbl) wcLbl.textContent = S.lang === 'ar' ? 'الويب' : 'Web'; const sync = () => wc.classList.toggle('on', !!S.web); sync(); wc.onclick = () => { S.web = !S.web; save(); sync(); toast(S.web ? 'Web search on' : 'Web search off'); }; }
  $('#micBtn').onclick = () => { unlockAudio(); (voiceOn ? endVoice() : startVoice()); };
  $('#voiceEnd').onclick = endVoice;
  $('#voiceOrb').onclick = () => { if (callState === 'speak') { stopSpeaking(); } };
  { const lc = $('#vcLang'); if (lc) lc.onclick = () => { window.__callLang = window.__callLang === 'ar' ? 'en' : 'ar'; lc.textContent = window.__callLang.toUpperCase(); toast(window.__callLang === 'ar' ? 'بسمعك بالعربي' : 'Listening in English'); }; }
  $('#voiceMute').onclick = () => { voiceMuted = !voiceMuted; stopSpeaking(); toast(voiceMuted ? 'الرد الصوتي مقفول' : 'الرد الصوتي شغال'); };

  $('#themeBtn').onclick = () => { S.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; save(); applyTheme(); };
  $('#settingsBtn').onclick = () => { openSettings('general'); closeSidebar(); };
  $('#closeSettings').onclick = () => { $('#settings').hidden = true; };
  $('#settings').onclick = (e) => { if (e.target.id === 'settings') $('#settings').hidden = true; };
  $('#settingsTabs').onclick = (e) => { if (e.target.dataset.tab) switchTab(e.target.dataset.tab); };

  $('#setLang').onchange = (e) => { S.lang = e.target.value; saveNow(); location.reload(); };
  { const r = $('#setReply'); r.innerHTML = '<option value="auto">' + trText(S.lang === 'ar' ? 'تلقائي (نفس لغة رسالتك)' : 'Auto (same as your message)') + '</option>' + window.LUCID_LANGS.map(l => `<option value="${l[0]}">${l[1]}</option>`).join(''); r.value = S.reply || 'auto'; r.onchange = () => { S.reply = r.value; save(); toast(S.lang === 'ar' ? 'اتحفظ' : 'Saved'); }; }
  $('#setName').oninput = (e) => { S.name = e.target.value.slice(0, 40); save(); };
  $('#setTheme').onchange = (e) => { S.theme = e.target.value; save(); applyTheme(); };
  $('#setFont').oninput = (e) => { S.font = +e.target.value; save(); applyTheme(); };
  $('#accents').onclick = (e) => { const b = e.target.closest('[data-accent]'); if (!b) return; S.accent = b.dataset.accent; save(); applyTheme(); syncSettings(); };

  

  $('#planBtn').onclick = () => { renderPlans(); $('#plans').hidden = false; };
  $('#plans').onclick = (e) => { if (e.target.id === 'plans' || e.target.hasAttribute('data-close-plans')) $('#plans').hidden = true; };

  $('#exportBtn').onclick = () => { const c = activeChat(); if (c) exportChat(c); else toast('مفيش محادثة'); };
  $('#exportAll').onclick = async () => { const data = await exportState(); download('lucid-backup-' + todayKey() + '.json', JSON.stringify(data, null, 2), 'application/json'); };
  $('#importAll').onclick = () => $('#importFile').click();
  $('#importFile').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      if (!j.chats) throw new Error('bad file');
      S = Object.assign(DEFAULT(), j); await adoptInlineImages(S); written.clear(); saveNow(); applyTheme(); renderAll(); toast('اتسترجع');
    } catch (err) { toast('الملف مش نسخة صحيحة'); }
  };
  $('#wipeAll').onclick = async () => { if (askConfirm('هتمسح كل المحادثات والإعدادات من الجهاز. متأكد؟')) { localStorage.removeItem(LS); localStorage.removeItem(BAK); legacyRaw = null; legacyBackedUp = true; if (db) { await idb('chats', 'readwrite', o => o.clear()); await idb('blobs', 'readwrite', o => o.clear()); await idb('drafts', 'readwrite', o => o.clear()); } written.clear(); drafts.clear(); S = DEFAULT(); saveNow(); applyTheme(); renderAll(); toast('اتمسح'); } };

  document.addEventListener('click', (e) => {
    const chd = e.target.closest('.has-art .code-head'); if (chd && !e.target.closest('button')) chd.parentElement.classList.toggle('open');
    const ab = e.target.closest('[data-art]'); if (ab) { artAction(ab); return; }
    const cc = e.target.closest('[data-copy-code]');
    if (cc) { navigator.clipboard.writeText(CODE_CACHE[cc.dataset.copyCode] || '').then(() => { cc.textContent = t('copied'); setTimeout(() => cc.textContent = t('copy'), 1200); }); }
    const cm = e.target.closest('[data-copy-msg]');
    if (cm) { const c = activeChat(); const m = c && c.messages.find(x => x.id === cm.dataset.copyMsg); if (m) navigator.clipboard.writeText(m.content).then(() => toast(t('copied'))); }
    const rg = e.target.closest('[data-regen]');
    if (rg) regenerate(rg.dataset.regen);
    const ed = e.target.closest('[data-edit]');
    if (ed) {
      const c = activeChat(); const m = c && c.messages.find(x => x.id === ed.dataset.edit); if (!m) return;
      $('#input').value = m.content; autosize(); focusInput();
      const i = c.messages.findIndex(x => x.id === m.id);
      c.messages = c.messages.slice(0, i); save(); renderAll();
    }
  });

  $('#chatScroll').addEventListener('scroll', () => {
    const box = $('#chatScroll');
    $('#jumpDown').hidden = box.scrollHeight - box.scrollTop - box.clientHeight < 200;
  });
  $('#jumpDown').onclick = () => scrollBottom(true);

  window.addEventListener('online', () => { $('#netBanner').hidden = true; renderMain(); });
  window.addEventListener('offline', () => { $('#netBanner').hidden = false; });

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}

/* ================= v34: Code Canvas + file comparison ================= */
const TX = (en, ar) => (S.lang === 'ar' ? ar : (PMAP.get(en) || en));
const TICO = {
  code: '<svg class="ic" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 8l-4 4 4 4M15 8l4 4-4 4"/></svg>',
  diff: '<svg class="ic" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4v16M17 4v16M4 8h6M14 16h6"/></svg>'
};

function buildTools() {
  const side = $('#sidebar'); if (!side) return;
  let row = $('#toolRow');
  if (!row) {
    row = el('div', 'tool-row'); row.id = 'toolRow';
    row.innerHTML = '<button type="button" class="tool-btn" id="canvasBtn">' + TICO.code + '<span></span></button>' +
      '<button type="button" class="tool-btn" id="diffBtn">' + TICO.diff + '<span></span></button>';
    const dl = side.querySelector('.dl-btn');
    side.insertBefore(row, dl || side.querySelector('.side-foot'));
    $('#canvasBtn').onclick = () => { try { $('#sideClose').click(); } catch (e) {} setTimeout(openCanvas, 60); };
    $('#diffBtn').onclick = () => { try { $('#sideClose').click(); } catch (e) {} setTimeout(openDiff, 60); };
  }
  $('#canvasBtn').querySelector('span').textContent = TX('Code Canvas', 'نافذة الكود');
  $('#diffBtn').querySelector('span').textContent = TX('File comparison', 'مقارنة ملفات');
}

/* ---------- Code Canvas ---------- */
const CVLS = 'lucid.canvas.v1';
let cvState = null, cvFile = 'html', cvMode = 'split', cvTimer = null;

function cvBlank(n) {
  return {
    id: 'p' + Date.now().toString(36) + Math.floor(Math.random() * 99),
    name: (S.lang === 'ar' ? 'لوحة ' : 'Canvas ') + (n || 1),
    updated: Date.now(),
    files: {
      html: '<!doctype html>\n<html>\n<head>\n  <meta charset="utf-8">\n  <meta name="viewport" content="width=device-width,initial-scale=1">\n  <title>My page</title>\n</head>\n<body>\n  <h1>Hello from Lucid</h1>\n  <p>Edit the code, then tap Run.</p>\n  <button id="b">Tap me</button>\n</body>\n</html>\n',
      css: 'body{font-family:system-ui,sans-serif;margin:0;padding:24px;background:#ffffff;color:#16161e}\nh1{color:#6b46ff}\nbutton{padding:10px 16px;border-radius:999px;border:1px solid #7c5cff;background:transparent;color:#16161e;font-size:15px}\n',
      js: "document.getElementById('b').addEventListener('click', function () {\n  alert('It works');\n});\n"
    }
  };
}
function cvLoad() {
  if (cvState) return cvState;
  try {
    const o = JSON.parse(localStorage.getItem(CVLS) || 'null');
    if (o && Array.isArray(o.projects) && o.projects.length) { cvState = o; return cvState; }
  } catch (e) {}
  cvState = { active: null, projects: [cvBlank(1)] };
  cvState.active = cvState.projects[0].id;
  return cvState;
}
function cvSave() { try { localStorage.setItem(CVLS, JSON.stringify(cvState)); } catch (e) {} }
function cvCur() { const s = cvLoad(); return s.projects.find(p => p.id === s.active) || s.projects[0]; }
function cvCompose(p) {
  const h = p.files.html || '', c = p.files.css || '', j = p.files.js || '';
  const st = c ? '<style>' + c + '</style>' : '';
  const sc = j ? '<script>' + j + '<\/script>' : '';
  if (/<html[\s>]/i.test(h)) {
    let out = h;
    if (st) out = /<\/head>/i.test(out) ? out.replace(/<\/head>/i, st + '</head>') : out.replace(/<body[^>]*>/i, m => m + st);
    if (sc) out = /<\/body>/i.test(out) ? out.replace(/<\/body>/i, sc + '</body>') : out + sc;
    return out;
  }
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' + st + '</head><body>' + h + sc + '</body></html>';
}
function cvBuild() {
  if ($('#canvas')) return;
  const m = el('div', 'modal'); m.id = 'canvas'; m.hidden = true;
  m.innerHTML = '<div class="modal-card wide cv-card">' +
    '<div class="sheet-head"><h2></h2><div class="cv-modes" id="cvModes">' +
      '<button type="button" class="tab" data-cvmode="code"></button>' +
      '<button type="button" class="tab" data-cvmode="split"></button>' +
      '<button type="button" class="tab" data-cvmode="preview"></button>' +
    '</div><button type="button" class="ghost-btn" id="cvRun"></button>' +
    '<button type="button" class="icon-btn" id="cvClose">✕</button></div>' +
    '<div class="cv-files"><button type="button" class="tab" data-cvfile="html">index.html</button>' +
      '<button type="button" class="tab" data-cvfile="css">style.css</button>' +
      '<button type="button" class="tab" data-cvfile="js">app.js</button>' +
      '<span class="grow" style="flex:1"></span>' +
      '<select id="cvProj" data-notr></select>' +
      '<button type="button" class="icon-btn" id="cvNew" aria-label="+">＋</button>' +
      '<button type="button" class="icon-btn" id="cvDel" aria-label="-">🗑</button></div>' +
    '<div class="cv-body" id="cvBody" data-mode="split">' +
      '<textarea id="cvCode" class="cv-code" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" data-notr></textarea>' +
      '<iframe id="cvFrame" class="cv-frame" sandbox="allow-scripts allow-forms allow-modals allow-popups allow-pointer-lock"></iframe></div>' +
    '<div class="cv-foot"><span id="cvStat"></span><span>Ctrl+Enter</span></div></div>';
  document.body.appendChild(m);
  m.addEventListener('click', e => { if (e.target === m) m.hidden = true; });
  $('#cvClose').onclick = () => { m.hidden = true; };
  m.querySelectorAll('[data-cvmode]').forEach(b => b.onclick = () => cvSetMode(b.dataset.cvmode));
  m.querySelectorAll('[data-cvfile]').forEach(b => b.onclick = () => cvSetFile(b.dataset.cvfile));
  $('#cvRun').onclick = cvRun;
  $('#cvCode').addEventListener('input', () => {
    const p = cvCur(); p.files[cvFile] = $('#cvCode').value; p.updated = Date.now();
    clearTimeout(cvTimer); cvTimer = setTimeout(cvSave, 400); cvStat();
  });
  $('#cvCode').addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); cvRun(); } if (e.key === 'Tab') { e.preventDefault(); const t = e.target, s = t.selectionStart; t.value = t.value.slice(0, s) + '  ' + t.value.slice(t.selectionEnd); t.selectionStart = t.selectionEnd = s + 2; t.dispatchEvent(new Event('input')); } });
  $('#cvProj').onchange = e => { cvLoad().active = e.target.value; cvSync(); cvRun(); };
  $('#cvNew').onclick = () => { const s = cvLoad(); const p = cvBlank(s.projects.length + 1); s.projects.push(p); s.active = p.id; cvSave(); cvSync(); cvRun(); };
  $('#cvDel').onclick = () => { const s = cvLoad(); if (s.projects.length < 2) { s.projects[0] = cvBlank(1); s.active = s.projects[0].id; } else { s.projects = s.projects.filter(p => p.id !== s.active); s.active = s.projects[0].id; } cvSave(); cvSync(); cvRun(); };
}
function cvStat() {
  const p = cvCur(), v = p.files[cvFile] || '';
  const st = $('#cvStat'); if (st) st.textContent = (v ? String(v.split('\n').length) : '');
}
function cvSync() {
  const p = cvCur();
  const sel = $('#cvProj'); if (sel) { sel.innerHTML = cvLoad().projects.map(x => '<option value="' + esc(x.id) + '"' + (x.id === p.id ? ' selected' : '') + '>' + esc(x.name) + '</option>').join(''); }
  const ta = $('#cvCode'); if (ta) ta.value = p.files[cvFile] || '';
  document.querySelectorAll('#canvas [data-cvfile]').forEach(b => b.classList.toggle('active', b.dataset.cvfile === cvFile));
  document.querySelectorAll('#canvas [data-cvmode]').forEach(b => b.classList.toggle('active', b.dataset.cvmode === cvMode));
  const body = $('#cvBody'); if (body) body.dataset.mode = cvMode;
  cvStat();
}
function cvSetFile(f) { cvFile = f; cvSync(); }
function cvSetMode(m) { cvMode = m; cvSync(); if (m !== 'code') cvRun(); }
function cvRun() {
  const p = cvCur(); const f = $('#cvFrame'); if (!f) return;
  f.srcdoc = cvCompose(p);
}
function openCanvas() {
  cvBuild(); cvLoad();
  const h = $('#canvas .sheet-head h2'); if (h) h.textContent = TX('Code Canvas', 'نافذة الكود');
  const run = $('#cvRun'); if (run) run.textContent = TX('Run', 'تشغيل');
  document.querySelectorAll('#canvas [data-cvmode]').forEach(b => b.textContent = TX(b.dataset.cvmode === 'code' ? 'Code' : b.dataset.cvmode === 'split' ? 'Split' : 'Preview', b.dataset.cvmode === 'code' ? 'الكود' : b.dataset.cvmode === 'split' ? 'جنب لجنب' : 'معاينة'));
  $('#canvas').hidden = false;
  cvSync(); cvRun();
}

/* ---------- File comparison ---------- */
function dfBuild() {
  if ($('#diff')) return;
  const m = el('div', 'modal'); m.id = 'diff'; m.hidden = true;
  m.innerHTML = '<div class="modal-card wide">' +
    '<div class="sheet-head"><h2></h2><button type="button" class="ghost-btn" id="dfGo"></button>' +
    '<button type="button" class="icon-btn" id="dfClose">✕</button></div>' +
    '<div class="df-grid"><textarea id="dfA" class="cv-code" spellcheck="false" data-notr placeholder="A"></textarea>' +
    '<textarea id="dfB" class="cv-code" spellcheck="false" data-notr placeholder="B"></textarea></div>' +
    '<div class="df-out" id="dfOut"></div>' +
    '<div class="cv-foot"><span id="dfStat"></span></div></div>';
  document.body.appendChild(m);
  m.addEventListener('click', e => { if (e.target === m) m.hidden = true; });
  $('#dfClose').onclick = () => { m.hidden = true; };
  $('#dfGo').onclick = dfRun;
}
function dfDiff(a, b) {
  const A = a.replace(/\r/g, '').split('\n'), B = b.replace(/\r/g, '').split('\n');
  const n = A.length, m = B.length;
  if (n * m > 1200000) { const o = []; A.forEach(x => o.push(['-', x])); B.forEach(x => o.push(['+', x])); return o; }
  const w = m + 1, dp = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i * w + j] = A[i] === B[j] ? dp[(i + 1) * w + j + 1] + 1 : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
  const out = []; let i = 0, j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) { out.push([' ', A[i]]); i++; j++; }
    else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) { out.push(['-', A[i]]); i++; }
    else { out.push(['+', B[j]]); j++; }
  }
  while (i < n) out.push(['-', A[i++]]);
  while (j < m) out.push(['+', B[j++]]);
  return out;
}
function dfRun() {
  const a = $('#dfA').value, b = $('#dfB').value, box = $('#dfOut');
  if (!a.trim() && !b.trim()) { box.innerHTML = '<div class="df-empty">' + esc(TX('Paste two versions to compare.', 'الصق نسختين للمقارنة.')) + '</div>'; $('#dfStat').textContent = ''; return; }
  const rows = dfDiff(a, b);
  let add = 0, del = 0, html = '';
  for (const [k, line] of rows) {
    if (k === '+') add++; if (k === '-') del++;
    html += '<div class="df-row ' + (k === '+' ? 'add' : k === '-' ? 'del' : 'same') + '"><span class="m">' + (k === ' ' ? '·' : k) + '</span><span>' + (esc(line) || ' ') + '</span></div>';
  }
  box.innerHTML = html;
  $('#dfStat').textContent = TX('Added', 'متضاف') + ': ' + add + '  ·  ' + TX('Removed', 'متشال') + ': ' + del;
}
function openDiff() {
  dfBuild();
  const h = $('#diff .sheet-head h2'); if (h) h.textContent = TX('File comparison', 'مقارنة ملفات');
  const g = $('#dfGo'); if (g) g.textContent = TX('Compare', 'قارن');
  $('#diff').hidden = false;
  dfRun();
}

function initTools() {
  buildTools();
  const sl = $('#setLang');
  if (sl) sl.addEventListener('change', () => setTimeout(buildTools, 80));
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    ['canvas', 'diff'].forEach(id => { const n = document.getElementById(id); if (n && !n.hidden) n.hidden = true; });
  });
}
document.addEventListener('DOMContentLoaded', initTools);

async function init() {
  await loadChats();
  /* Default folder names are words, not names. Seeding them in the interface language at creation
     is what makes a German user's folders born Arbeit and Lernen; painting them at render time
     cannot, because the same element carries folders the user renamed. Only a fresh settings
     object is seeded - a stored name is never rewritten, since a rename to the default word is
     indistinguishable from never having touched it. */
  if (S.foldersFresh && !S.foldersSeeded) {
    S.folders = (S.folders || []).map(f => (f.name === 'Work' || f.name === 'Study')
      ? Object.assign({}, f, { name: PMAP.get(f.name) || f.name }) : f);
    S.foldersSeeded = 1; S.foldersFresh = 0; saveNow();
  }
  applyTheme(); wire(); renderAll(); startTranslator();
  if (!S.chats.length) { /* welcome */ }
  else if (!S.activeChat) S.activeChat = S.chats[0].id;
  renderMain();
  if (!navigator.onLine) $('#netBanner').hidden = false;
}

document.addEventListener('DOMContentLoaded', init);
})();
