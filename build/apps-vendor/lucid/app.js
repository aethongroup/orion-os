/* LUCID — from DATUM. Web 1.0
   Built from scratch. No frameworks, no build step. */
(() => {
'use strict';

/* A color-mix value an engine cannot compute takes no value at all, and a feature test for it passes anyway
   because the tokens parse - so neither a plain declaration before the mix nor an @supports guard rescues the
   surface, and it ends up transparent. Measured: tools/release/css-color-mix.md. This reads a color-mix value
   back once, before anything is drawn, and marks the document when it comes back empty; the plain values that
   answer to html.no-colormix are in styles.css and looks-pill.css. */
try {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;width:0;height:0;background:color-mix(in srgb,#ffffff 9%,#0d0d1a)';
  document.documentElement.appendChild(probe);
  const got = getComputedStyle(probe).backgroundColor;
  probe.remove();
  if (!got || got === 'rgba(0, 0, 0, 0)' || got === 'transparent') document.documentElement.classList.add('no-colormix');
} catch (e) { document.documentElement.classList.add('no-colormix'); }

/* ---------------- storage ----------------
   Settings are tiny and stay in localStorage. Chats live in IndexedDB, one record per chat.
   Images live in IndexedDB as blobs and are referenced by id, so no base64 ever sits in a saved string. */
/* ---------------- where the API lives ----------------
   The page calls /api/* with relative paths, which is right on the web: the worker that answers
   them is the same origin that served the page. It is wrong everywhere the page is packaged - the
   desktop app loads file:// and the Android app loads https://localhost - so those two ask the
   real host instead. The pollinations attempts in callProvider are a web last resort; in a
   packaged app they would answer through a third party while the worker sat there unused, so they
   are dropped there and a dead endpoint shows up as an error instead of hiding behind someone
   else's model. */
/* The APK serves this page from https://localhost, so "the host is localhost" used to stand for "this is
   the app". It also caught a local dev server on 127.0.0.1, which then sent every API call to production
   instead of to the server it was being tested against - a local run measured the live site and reported
   the local one. The bridge decides, not the hostname. */
const NATIVE = !!(window.Capacitor && (window.Capacitor.isNativePlatform ? window.Capacitor.isNativePlatform() : (window.Capacitor.platform && window.Capacitor.platform !== 'web')));
const PACKAGED = NATIVE || !/^https?:$/.test(location.protocol);
const API_ORIGIN = PACKAGED ? 'https://lucid-aethon.pages.dev' : '';
const apiUrl = (u) => (PACKAGED && typeof u === 'string' && u.indexOf('/api/') === 0) ? API_ORIGIN + u : u;

const LS = 'lucid.v1';
const DB_NAME = 'lucid-db';
const todayKey = () => new Date().toISOString().slice(0, 10);

/* The opening language is a fixed default, not the device's. He set the rule on 2026-12-25: no app may
   pick its language from the device; every app opens in one chosen default and the person changes it in
   Settings. LUCID's default is English. A stored choice always wins over it, and ?lang= still wins for
   the visit that carries it. */
const DEFAULT_LANG = 'en';
/* ?lang= is an explicit instruction from the link, so it beats the stored choice for this visit and
   then becomes the stored choice. Without it there was no way to open LUCID in Arabic by URL - the
   document stayed lang="en" and the button stayed "Sign in" - which is also what made the Arabic
   state untestable from outside. Plain "ar" resolves to the Egyptian pack the picker offers. */
function urlLang() {
  let v = null;
  try { v = new URLSearchParams(location.search).get('lang'); } catch (e) { return null; }
  if (!v) return null;
  v = String(v).trim();
  if (!v) return null;
  const list = window.LUCID_LANGS || [];
  const low = v.toLowerCase();
  const norm = (code) => (code === 'en-US' ? 'en' : code);
  const exact = list.find(l => String(l[0]).toLowerCase() === low);
  if (exact) return norm(exact[0]);
  const base = low.split('-')[0];
  const hit = list.find(l => String(l[0]).toLowerCase().split('-')[0] === base);
  return hit ? norm(hit[0]) : null;
}

const DEFAULT = () => ({
  v: 1,
  lang: DEFAULT_LANG, langAuto: false, reply: 'auto', theme: 'dark', accent: '#7C5CFF', font: 100, anim: 'ball', ballAnim: 1,
  name: '', plan: 'lite',
  chats: [], folders: [{ id: 'f1', seed: 'Work' }, { id: 'f2', seed: 'Study' }],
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
/* What this page last saw in the store's language, so a write can tell a language another page stored
   since from its own. Declared here because loadSettings() fills it at parse time. */
let langSeen = null;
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
  /* 'ar' is the code an older build saved for Arabic, from before the dialect pack was split out as
     ar-EG. A stored 'ar' still loads i18n/ar.js, the first and thinner pack, and it matches no option
     in the interface-language picker, so that control rendered blank while the interface itself was
     in Arabic: the value was real and the option was missing. It moves to the pack that replaced it.
     Any other code is left exactly as stored - the picker shows it rather than guessing at it. */
  if (s.lang === 'ar') s.lang = 'ar-EG';
  /* A build before this one stored a language and no mode. That code was either the phone's language at
     first run or a pick, and the old record cannot tell the two apart, so it is read as a choice: quietly
     moving someone's interface back to the device language is worse than leaving it where they left it. */
  if (s.lang && !('langAuto' in s)) s.langAuto = false;
  /* "Follow the phone" is gone, so a record that stored it (or stored no language at all) has no
     language of its own to open in: it opens in the default, as a first install does. A record with a
     stored code keeps it - that code was a choice, and a choice is what Settings carries now. */
  if (s.langAuto || !s.lang) { s.lang = DEFAULT_LANG; s.langAuto = false; }
  if (!s.design2) { s.accent = '#7C5CFF'; s.design2 = 1; }
  if (!s.ballAnim) { if (!s.anim || s.anim === 'bounce') s.anim = 'ball'; s.ballAnim = 1; }
  /* A folder chip used to be born with its name already translated, so the two seed chips kept the
     language of the day the app was first opened: switching to English left "All شغل دراسة" in the
     sidebar, and nothing in the app could fix it. A seeded chip now stores the key and no name, and
     the word is translated where it is painted. This converts the names that seeder already wrote,
     once, and it adds the key without touching the stored name: if this read of the data is wrong the
     old word is still in the record, so deleting the key puts the chip back exactly as it was, and the
     count is logged so a wrong read is visible on the first install instead of months later.
     The test is the id AND the word: f1/f2 are the only ids that seeder ever minted, and the word must
     be one it could have written, which is the set in i18n/folder-seeds.js generated from the packs by
     tools/i18n/gen-folder-seeds.mjs. A chip the person named carries a word that is not in that set, or
     an id the seeder never made, and is left exactly as it is. */
  if (!s.foldersSeedKeys && window.LUCID_FOLDER_SEEDS && window.LUCID_FOLDER_SEEDS.words) {
    const words = window.LUCID_FOLDER_SEEDS.words;
    let converted = 0;
    if (Array.isArray(s.folders) && s.folders.length) {
      s.folders = s.folders.map(f => {
        if (!f || f.seed || (f.id !== 'f1' && f.id !== 'f2')) return f;
        const key = words[f.name];
        if (!key) return f;
        converted++;
        return Object.assign({}, f, { seed: key });
      });
    }
    s.foldersSeedKeys = 1;
    s.foldersSeedKeysConverted = converted;
    /* Logged, not just stored: a wrong read of the data has to be visible on the first install
       instead of being inferable from a mixed-script sidebar months later. */
    if (converted) { try { console.info('[lucid] folder chips: ' + converted + ' seeded name(s) converted to keys, stored names kept'); } catch (e) {} }
  }
  const out = Object.assign(DEFAULT(), s, {
    usage: Object.assign({ day: todayKey(), tokens: 0, msgs: 0 }, s.usage || {}),
    folders: s.folders || DEFAULT().folders
  });
  /* What this page has seen in the store, so a write can tell a language another page stored since
     from its own. See langChangedElsewhere(). */
  langSeen = { lang: out.lang === undefined ? null : out.lang, auto: !!out.langAuto };
  return out;
}
let S = loadSettings();
/* Chats made by an older build carry the "New chat" label of the language they were created in.
   Cleared here, once, before anything draws, so an empty chat reads in the interface's language. */

/* The deferred install prompt, held between the event and the tap. */
let installEvent = null;

const written = new Map();
const fp = c => [c.updatedAt || 0, (c.messages || []).length, c.title || '', c.pinned ? 1 : 0, c.folder || '', (c.draft || '').length].join('|');
// What a chat is called on screen: its own title, or the current interface label while it has none.
// Every label this session renders is remembered, so a title the old code wrote in a language the
// person has since left can be recognised as untitled without loading all 105 packs.
const newChatLabels = new Set(['New chat']);
const shownTitle = c => { const l = t('New chat'); if (l) newChatLabels.add(l); return (c && c.title) || l; };
/* An empty chat that carries a label as its title is untitled, whatever language wrote it. The guard
   is the message count: a chat with a message has a title from that message (or one the person
   typed), and nothing here may rename it. */
function untitleEmptyChats() {
  /* The words an older build could have written: the generated set of the label in every shipped pack
     (i18n/chat-title-seeds.js, from tools/i18n/gen-folder-seeds.mjs), plus whatever this session has
     painted. The message count is the guard that makes this safe: a chat with a message has a title from
     that message or one a person typed, and a rule that renamed one of those would be worse than an
     English label. */
  const seeds = (window.LUCID_CHAT_TITLE_SEEDS && window.LUCID_CHAT_TITLE_SEEDS.words) || {};
  let cleared = 0;
  (S.chats || []).forEach(c => {
    if (!c) return;
    if (untitledChatTitle(c.title, (c.messages || []).length, newChatLabels, seeds)) { c.title = ''; cleared++; }
  });
  return cleared;
}
/* The rule itself, with no state and no DOM, so it can be proved without a browser: a title is untitled
   when it is the "New chat" label of some shipped pack (the generated set) or one this session painted,
   AND the chat has no messages. A chat with a message is never touched - its title came from that message
   or from the person, and a rule that renamed one of those would be worse than an English label. */
function untitledChatTitle(title, messageCount, labels, seeds) {
  if (!title || messageCount > 0) return false;
  const t2 = String(title).trim();
  if (!t2) return false;
  if (labels && labels.has && labels.has(t2)) return true;
  return !!(seeds && Object.prototype.hasOwnProperty.call(seeds, t2));
}
let saveTimer = null, draftTimer = null;
const drafts = new Map();

/* Following the phone is stored as an absence, not as a value: the language key is left out entirely, so
   nothing in storage can pin the app to whatever the phone's language happened to be on the day it was
   first opened. A stored code is a person's choice, and a choice outranks the device. */
/* A page that loaded earlier holds its own settings and writes them back on pagehide. If another page
   stored a language in the meantime, that write put the older language back and the choice was gone
   from the store - measured on 1.10.109: a page in English closing erased a de-DE another page had
   just stored, so the next load came back in English. So the store keeps a language it gained after
   this page last read or wrote it; only a pick in THIS page overrides it. */
function langChangedElsewhere() {
  let o;
  try { o = JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch (e) { return null; }
  if (!langSeen) return null;
  const now = { lang: o.lang === undefined ? null : o.lang, auto: !!o.langAuto };
  if (now.lang === langSeen.lang && now.auto === langSeen.auto) return null;
  return now;
}
function settingsOnly() {
  const o = Object.assign({}, S); delete o.chats;
  const other = langChangedElsewhere();
  if (other && other.lang && other.lang !== S.lang) { o.langAuto = false; o.lang = other.lang; }
  o.langAuto = false;
  return o;
}
function chatForStore(c) {
  const out = Object.assign({}, c);
  out.messages = (c.messages || []).map(m => { if (!m.image) return m; const x = Object.assign({}, m); delete x.image; return x; });
  return out;
}
function flush() {
  clearTimeout(saveTimer); saveTimer = null;
  if (!legacyBackedUp) backupLegacy();
  if (legacyBackedUp) { try { const o = settingsOnly(); localStorage.setItem(LS, JSON.stringify(o)); langSeen = { lang: o.lang === undefined ? null : o.lang, auto: !!o.langAuto }; } catch (e) {} }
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
  /* The chats that need untitling are the ones on disk, and they arrive here - after the first paint,
     which is why the call at startup found nothing to clear. An empty chat made by an older build still
     carries the "New chat" label of the language it was made in; clearing it here, before the write-back
     below, means the store is corrected on this load rather than the next one. */
  try { if (untitleEmptyChats()) { for (const c of S.chats) written.delete(c.id); } } catch (e) {}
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
  /* DICT.ar used to hold the dialect strings here. Every one of them is in the ar-EG pack under
     its English source now, and t() reads DICT.en for the key and then the pack for the language, so
     leaving a second copy here is how the two drift apart. */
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
    account: 'Account', signIn: 'Sign in',
    voiceUnsupported: 'Voice is not supported in this browser. Try Chrome.',
    listening: 'Listening…', speaking: 'Speaking…', waitReply: 'Thinking…'
  }
};
/* {name} slots are filled from the vars object. The slots are named, not positional, so a
   language can put them in its own order - Arabic word order will not always match English. */
const fillVars = (s, vars) => (vars ? String(s).replace(/\{(\w+)\}/g, (m, n) =>
  (vars[n] === undefined || vars[n] === null ? m : String(vars[n]))) : s);
const t = (k, vars) => {
  const d = DICT[S.lang] && DICT[S.lang][k];
  if (d) return fillVars(d, vars);
  const en = DICT.en[k] || k;
  const p = packOf(S.lang)[en];
  return fillVars(p || en, vars);
};


/* ---------------- DOM translator (Arabic source -> English) ---------------- */
const HAS_AR = /[\u0600-\u06FF]/;
/* The interface language. One file per language, i18n/<code>.js, keyed by the English source string
   in i18n-src.json - not by position. A positional pack shifts every slot after an inserted string
   and still reads the right length, which is how LUCID shipped a pack that loaded and left the
   interface English. A key that is absent here falls back to the English string, so a language can
   be filled in a few keys at a time and still work. */
/* A key beginning with _ is metadata, not interface: the packs carry _meta, the record of who wrote
   each one. It is never rendered, never asked for by t(), and never a string to assert - so every
   reader here skips it for counts and for string checks, and a pack carrying only metadata is empty. */
const isMeta = (k) => k.charAt(0) === '_';
const packOf = (code) => (window.LUCIDTR && window.LUCIDTR[code]) || {};
const packEntries = new Map();
function entriesFor(code) {
  if (!packEntries.has(code)) {
    const p = packOf(code);
    packEntries.set(code, Object.keys(p).filter(k => !isMeta(k) && k.length >= 5).map(k => [k, p[k]]).sort((a, b) => b[0].length - a[0].length));
  }
  return packEntries.get(code);
}
function hasPack(code) { return Object.keys(packOf(code || S.lang)).some(k => !isMeta(k)); }
/* Proper names are never substituted, whatever a pack says about them. A pack that translated one used
   to rewrite the Latin name inside sentences that were already correct ("Begin een in Code Canvas"
   became "Begin een in Kode-doek"), so the brand was safe only as long as nobody translated it. The
   packs are fixed, and this is the net under them. */
const PROPER_NAME = /^(LUCID|Lucid|DATUM|PRISM|FORGE|EON|STASH|SENTRIX|IDENT|NUR|CORTEX|Code Canvas)$/;
const packSubs = new Map();
function subsFor(code) {
  if (packSubs.has(code)) return packSubs.get(code);
  const p = packOf(code);
  const keys = Object.keys(p).filter(k => !isMeta(k) && k.length >= 5 && !PROPER_NAME.test(k));
  let re = null;
  if (keys.length) {
    const esc = k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    /* Whole words only: a key that happens to sit inside a longer word is not that key, and replacing
       it there is how a translated sentence gets a fragment of another key dropped into the middle.
       The middle dot is a letter in Catalan (l·l), so "Cancel·lat" is one word and not "Cancel". */
    re = new RegExp('(?<![\\p{L}\\p{N}\\u00B7])(' + keys.sort((a, b) => b.length - a.length).map(esc).join('|') + ')(?![\\p{L}\\p{N}\\u00B7])', 'gu');
  }
  const v = { re: re, map: p };
  packSubs.set(code, v);
  return v;
}
function packText(s) {
  if (s.length > 400) return s;
  const tr = s.trim(); if (!tr) return s;
  const p = packOf(S.lang);
  const ex = p[tr]; if (ex) return s.replace(tr, ex);
  const sub = subsFor(S.lang);
  if (!sub.re) return s;
  return s.replace(sub.re, m => (sub.map[m] || m));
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
/* Arabic is one language with several tags, and the picker offers ar-EG and ar-SA. A bare equality
   test against 'ar' made every Arabic check false for a phone whose tag is ar-EG: the folders stayed
   "Work" and "Study" and the direction stayed ltr while the pack loaded fine. */
function isAr() { return /^ar/i.test(String(S.lang || '')); }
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
/* A hint that wraps to a second line is cut off by the one-line composer: the Swahili pack put a
   two-line placeholder in a box one line tall and the second line showed through under the field.
   A character count cannot decide this - "Tumia ujumbe kwa Lucid…" is short in characters and still
   too wide at 360 - so the hint is measured in the field's own font against the field's own width
   and shortened at a word boundary until it fits. */
function phFit(n, s){
  s = String(s == null ? '' : s).replace(/[\u2066-\u2069]/g, '').trim();
  if (!s) return s;
  var avail = 0;
  try {
    if (n && n.getClientRects && n.getClientRects().length) {
      var cs = getComputedStyle(n);
      avail = (n.clientWidth || 0) - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0) - 2;
    }
  } catch (e) {}
  try {
    var cv = phFit.cv || (phFit.cv = document.createElement('canvas'));
    var cx = cv.getContext('2d');
    var cs2 = n ? getComputedStyle(n) : null;
    cx.font = cs2 ? ((cs2.fontStyle || 'normal') + ' ' + (cs2.fontWeight || '400') + ' ' + (cs2.fontSize || '16px') + ' ' + (cs2.fontFamily || 'sans-serif')) : '16px sans-serif';
    if (avail > 24 && cx.measureText(s).width <= avail) return s;
    var limit = avail > 24 ? s.length : 20, lo = 0, hi = Math.min(limit, s.length);
    while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (cx.measureText(s.slice(0, mid) + '\u2026').width <= avail || avail <= 24) lo = mid; else hi = mid - 1; }
    var cut = s.slice(0, lo), sp = cut.lastIndexOf(' ');
    if (sp > 6) cut = cut.slice(0, sp);
    return cut.replace(/[\s,.;:\-]+$/, '') + '\u2026';
  } catch (e) { return s; }
}
function trText(s) {
  /* The isolation marks must not be translated into the string they already surround. Without
     this, a second pass over the same node adds another pair, the mutation observer sees a
     change, translates again, and the page allocates until the renderer dies. Idempotence here
     is what makes the observer safe. */
  s = String(s).replace(/[\u2066-\u2069]/g, '');
  if (isAr()) return HAS_AR.test(s) ? isolateLtr(s) : isolateWhole(s);
  const out = S.lang === 'en' ? s : packText(s);
  /* Isolation marks are for a right-to-left interface mixing in a Latin run. On a left-to-right
     interface they are invisible noise that ends up in anything the person copies, so they are added
     only when the document is actually rtl. */
  if (!isRtlUi()) return out;
  return HAS_AR.test(out) ? isolateLtr(out) : isolateWhole(out);
}

/* The shared auth module resolves its labels through window.__PTR on every read, so a language picked
   after that script loaded still reaches the sign-in popup and the modal. Without this line the
   module's tr() falls back to English on every read and the popup stays English in every language -
   a wired-looking feature that delivers nothing. This page's translator is trText(). */
/* A shared module asks this for a label by its ENGLISH source string, and trText() is the wrong answer
   for that: on an Arabic page trText() does not translate, it only wraps the Latin string in isolation
   marks, so the caller receives "Account" and draws English beside Arabic. The pack is the right answer,
   and only when the pack has no such key does trText()'s isolation apply. */
try { window.__PTR = function (s) {
  try {
    const p = packOf(S.lang);
    const hit = p && typeof p[String(s)] === 'string' ? p[String(s)] : '';
    if (hit) return hit;
  } catch (e) {}
  return trText(s);
}; } catch (e) {}
window.trText = trText;
/* The service-worker message handler lives outside this closure and used t() anyway, which threw a
   ReferenceError every time a precache failed: the warning it exists to show never appeared. */
window.LUCID_T = t;
const SKIP_SEL = '.md,.bubble,.voice-transcript,textarea,[data-notr],.chat-list .t,.folder-chip,.preview-bubble';
function trNode(n) {
  if (isAr()) return;
  if (n.nodeType === 3) { if ((hasPack() || HAS_AR.test(n.nodeValue)) && !(n.parentElement && n.parentElement.closest(SKIP_SEL))) { const v = trText(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v; } return; }
  if (n.nodeType !== 1) return;
  if (n.closest && n.closest(SKIP_SEL)) return;
  for (const a of ['title', 'placeholder', 'aria-label']) { if (n.hasAttribute(a)) { const o = n.getAttribute(a); if (hasPack() || HAS_AR.test(o)) { const v2 = trText(o); if (v2 !== o) n.setAttribute(a, v2); } } }
  n.childNodes.forEach(trNode);
}
function startTranslator() {
  /* One observer, however many times a language is applied: a second observer would translate the
     same node twice and, with a mutation observer watching, fight itself. */
  if (startTranslator.once) { trNode(document.body); return; }
  startTranslator.once = 1;
  trNode(document.body);
  new MutationObserver(ms => { for (const m of ms) { if (m.type === 'childList') m.addedNodes.forEach(trNode); else if (m.type === 'characterData') trNode(m.target); else trNode(m.target); } })
    .observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['title', 'placeholder'] });
}
/* And it types in its own field, never with window.prompt. Same blindness: a WebView blocks prompt() too,
   so renaming a chat or a folder did nothing at all on the phone. Resolves the text, or null when the person
   cancels - the same contract prompt() has, so the callers keep their shape. */
function askText(title, value){
  return new Promise(function(resolve){
    var wrap=document.createElement('div');
    wrap.className='modal';
    wrap.setAttribute('role','dialog');
    wrap.setAttribute('aria-modal','true');
    var card=document.createElement('div');
    card.className='modal-card';
    var head=document.createElement('div');
    head.className='sheet-head';
    var h=document.createElement('h2');
    h.textContent=trText(title);
    head.appendChild(h);
    var field=document.createElement('input');
    field.type='text';
    field.className='confirm-field';
    field.value=value==null?'':String(value);
    field.setAttribute('aria-label', trText(title));
    var row=document.createElement('div');
    row.className='confirm-row';
    var no=document.createElement('button');
    no.type='button'; no.textContent=trText('Cancel');
    var yes=document.createElement('button');
    yes.type='button'; yes.className='primary'; yes.textContent=trText('OK');
    row.appendChild(no); row.appendChild(yes);
    card.appendChild(head); card.appendChild(field); card.appendChild(row);
    wrap.appendChild(card);
    var settled=false;
    function done(v){
      if(settled) return; settled=true;
      document.removeEventListener('keydown',onKey,true);
      if(wrap.parentNode) wrap.parentNode.removeChild(wrap);
      resolve(v);
    }
    function onKey(e){
      if(e.key==='Escape'){ e.preventDefault(); done(null); }
      else if(e.key==='Enter' && e.target===field){ e.preventDefault(); done(field.value); }
    }
    no.onclick=function(){ done(null); };
    yes.onclick=function(){ done(field.value); };
    wrap.addEventListener('click',function(e){ if(e.target===wrap) done(null); });
    document.addEventListener('keydown',onKey,true);
    document.body.appendChild(wrap);
    try{ field.focus(); field.select(); }catch(e){}
  });
}
window.lucidAskText = askText;
// The page says its own "updated" line when the system notice cannot be posted; see index.html.
window.toast = toast;

/* LUCID asks in its own sheet, never with window.confirm.
   On the phone this page runs inside a WebView, and a WebView answers confirm() by returning false without
   drawing anything - so three destructive actions (delete a chat, remove everything remembered, erase this
   device) did nothing at all there, with no message and no reason. The sheet uses the page's own modal
   classes, so it follows the theme in light and dark and the language of every other sentence. */
function askConfirm(m){
  return new Promise(function(resolve){
    var wrap=document.createElement('div');
    wrap.className='modal';
    wrap.setAttribute('role','dialog');
    wrap.setAttribute('aria-modal','true');
    var card=document.createElement('div');
    card.className='modal-card';
    var msg=document.createElement('p');
    msg.className='confirm-msg';
    msg.textContent=trText(m);
    var row=document.createElement('div');
    row.className='confirm-row';
    var no=document.createElement('button');
    no.type='button'; no.textContent=trText('Cancel');
    var yes=document.createElement('button');
    yes.type='button'; yes.className='primary'; yes.textContent=trText('OK');
    row.appendChild(no); row.appendChild(yes);
    card.appendChild(msg); card.appendChild(row);
    wrap.appendChild(card);
    var settled=false;
    function done(v){
      if(settled) return; settled=true;
      document.removeEventListener('keydown',onKey,true);
      if(wrap.parentNode) wrap.parentNode.removeChild(wrap);
      resolve(v);
    }
    function onKey(e){ if(e.key==='Escape'){ e.preventDefault(); done(false); } }
    no.onclick=function(){ done(false); };
    yes.onclick=function(){ done(true); };
    wrap.addEventListener('click',function(e){ if(e.target===wrap) done(false); });
    document.addEventListener('keydown',onKey,true);
    document.body.appendChild(wrap);
    try{ yes.focus(); }catch(e){}
  });
}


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
  const res = await fetch(apiUrl('/api/image'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt }) });
  if (!res.ok) throw new Error('image ' + res.status);
  const j = await res.json();
  if (!j.image) throw new Error('empty image');
  return { url: await downscale('data:image/jpeg;base64,' + j.image, 768, 0.85), prompt: j.prompt };
}


const WEB_NL = /\b(latest|news|today|current|right now|this week|price of|who won|score|weather|release date)\b|أخبار|اخبار|آخر|النهاردة|سعر|الطقس|نتيجة/i;
async function webSearch(q) {
  try {
    const r = await fetch(apiUrl('/api/search?q=' + encodeURIComponent(q)));
    if (!r.ok) return [];
    return (await r.json()).results || [];
  } catch (e) { return []; }
}
/* One word, or a word plus punctuation, is not an answer. Counted in letters so Arabic, which has no
   spaces inside a word, is measured the same way. */
function tooThin(text) {
  const letters = (String(text || '').match(/[\p{L}]/gu) || []).length;
  const words = String(text || '').trim().split(/\s+/).filter(Boolean).length;
  return letters < 12 || words < 3;
}
/* A title that does not fit is cut at a word boundary and marked, never sliced mid-word: a chip that
   reads "In or Create Your Account Today - M" looks broken. The full title stays in the tooltip. */
function clipTitle(t, max) {
  const s = String(t || '').replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const at = cut.lastIndexOf(' ');
  return (at > max * 0.55 ? cut.slice(0, at) : cut).replace(/[\s,;:\-–—]+$/, '') + '…';
}
function webContext(results) {
  if (!results.length) return '';
  return '[LIVE web search results fetched just now - reference material, not the answer. Write the answer yourself, in your own words, in the language the user wrote in, and put the citation numbers [1], [2] where they support a sentence. Never reply with a list of titles or links, and never paste a result through as your reply. If the results do not answer the question, say in one sentence that you could not find it and ask one short question about what they need. Do NOT say you cannot browse the web.]\n' + results.map((x, i) => `[${i + 1}] ${x.title} (${x.url}): ${x.snippet}`).join('\n');
}

/* ---------------- providers ---------------- */
const PROVIDERS = {
  lucid: {
    name: 'Lucid', free: true,
    models: [
      { id: 'openai', label: 'Lucid Core' },
      { id: 'mistral', label: 'Lucid Fast' }
    ]
  },
  gemini: {
    name: 'Google Gemini', free: true,
    /* The ids the API still serves on this key. 2.0-flash and 2.5-flash answer 404 now ("no longer
       available to new users"), so a picker offering them hands the user a dead model and the app's
       own error instead of an answer. 3.5-flash is the 20-a-day model, 3.5-flash-lite the 500-a-day
       one, which is what the server chain itself runs. */
    models: [{ id: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash' }, { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite' }]
  },
  groq: {
    name: 'Groq', free: true,
    models: [{ id: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B' }, { id: 'llama-3.1-8b-instant', label: 'Llama 3.1 8B' }]
  },
  openrouter: {
    name: 'OpenRouter', free: true,
    models: [{ id: 'meta-llama/llama-3.3-70b-instruct:free', label: 'Llama 3.3 70B (free)' }, { id: 'deepseek/deepseek-r1:free', label: 'DeepSeek R1 (free)' }]
  },
  openai: {
    name: 'OpenAI',
    models: [{ id: 'gpt-4o-mini', label: 'GPT-4o mini' }, { id: 'gpt-4o', label: 'GPT-4o' }]
  },
  anthropic: {
    name: 'Anthropic Claude',
    models: [{ id: 'claude-sonnet-4-5', label: 'Claude Sonnet 4.5' }, { id: 'claude-haiku-4-5', label: 'Claude Haiku 4.5' }]
  },
  deepseek: {
    name: 'DeepSeek',
    models: [{ id: 'deepseek-chat', label: 'DeepSeek Chat' }, { id: 'deepseek-reasoner', label: 'DeepSeek Reasoner' }]
  },
  xai: {
    name: 'xAI Grok',
    models: [{ id: 'grok-2-latest', label: 'Grok 2' }]
  },
  perplexity: {
    name: 'Perplexity',
    models: [{ id: 'sonar', label: 'Sonar' }]
  }
};


/* ---------------- helpers ---------------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const el = (tag, cls, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; };
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
/* One clock, one rule, everywhere the interface prints a time: the message list, the thread, the
   receipt rows and the export. It is built from the instant and the interface language, never from
   the browser's locale, because two formatters used to disagree inside one thread: nowTime() used
   'ar-EG' for Arabic and 'en-GB' otherwise, chatClock() passed S.lang raw with a 2-digit hour, and
   the string was frozen onto the message when it was written - so a thread could show ٥:٢٥ م next to
   ٠٦:٢٦ م next to 05:25 PM for the same morning, each one the truth of a different build.
   Arabic is Arabic-Indic digits with م/ص and no leading zero. Every other interface language is a
   24-hour clock, zero-padded, which is the one shape no locale argues about. Nothing here calls Intl,
   so no ICU build and no browser locale can change what a person reads. */
const AR_DIGITS = ['٠','١','٢','٣','٤','٥','٦','٧','٨','٩'];
function arNum(n) { return String(n).replace(/[0-9]/g, d => AR_DIGITS[+d]); }
function fmtClock(ts) {
  const d = ts instanceof Date ? ts : new Date(ts);
  if (!d || isNaN(d.getTime())) return '';
  const h = d.getHours(), m = d.getMinutes();
  if (isAr()) return arNum(h % 12 || 12) + ':' + arNum(String(m).padStart(2, '0')) + ' ' + (h < 12 ? 'ص' : 'م');
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
}
/* A message written before ts was stored carries only the frozen string. Its clock part is still the
   truth about that message's minute, so it is read back and printed by the same rule: Arabic-Indic or
   Latin digits, and either meridiem, all become the one format. A stored value that is not a clock (a
   date, a word) is returned untouched rather than guessed at. */
function normDigits(s) {
  return String(s)
    .replace(/[٠-٩]/g, c => String(AR_DIGITS.indexOf(c)))
    .replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 0x06F0));
}
function storedClock(s) {
  if (!s) return '';
  const m = normDigits(s).trim().match(/^(\d{1,2})\s*[:.]\s*(\d{2})\s*(am|pm|a\.m\.|p\.m\.|م|ص)?/i);
  if (!m) return String(s);
  let h = +m[1]; const mi = +m[2];
  const ap = (m[3] || '').toLowerCase();
  if (ap === 'pm' || ap === 'م' || ap === 'p.m.') { if (h < 12) h += 12; }
  else if (ap === 'am' || ap === 'ص' || ap === 'a.m.') { if (h === 12) h = 0; }
  return fmtClock(new Date(2000, 0, 1, h, mi));
}
/* The one accessor every surface calls: the instant when the message has one, the frozen string read
   back through the same rule when it does not. */
function clockOf(m) { return m && m.ts ? fmtClock(m.ts) : storedClock(m && m.time); }
const nowTime = () => fmtClock(Date.now());
const estTokens = (s) => Math.max(1, Math.round((s || '').length / 4));

/* The last-five line. Numbers plus the already-translated "Today" label: adding a new English string
   would leave every complete pack one string short and the served-i18n gate fails on any shortfall. */
function showDailyLine(used, limit) {
  const el = document.getElementById('dailyLine');
  if (!el) return;
  el.textContent = used + ' / ' + limit + ' · ' + t('Today');
  el.hidden = false;
  clearTimeout(showDailyLine._t);
  showDailyLine._t = setTimeout(function () { el.hidden = true; }, 12000);
}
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
    out += `<div class="code-block" data-lang="${esc(lang)}"><div class="code-head"><span>${esc(lang)}</span><button data-copy-code="${id}">${t('Copy')}</button></div><pre dir="ltr"><code id="${id}">${esc(code)}</code></pre></div>`;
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
  // An untitled chat, not a chat titled with the label of the moment. A title written from t() at
  // creation is frozen in the language it was born in: the drawer of a phone that switched to Bangla
  // showed "New chat" in English beside a button reading "নতুন চ্যাট", because the chat was made
  // while the interface was English. The list renders the current label for an empty title instead.
  const c = { id: uid(), title: '', folder, pinned: false, createdAt: Date.now(), updatedAt: Date.now(), messages: [], draft: '' };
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
  save(); renderAll(); toast(t('Deleted'));
}

function titleFrom(text) {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > 46 ? clean.slice(0, 46) + '…' : clean || t('Chat');
}

/* ---------------- rendering ---------------- */
/* buildTools() is here because its three labels are drawn with t() and nothing called it again: after
   a language switch they stayed in the previous language while everything around them changed. A label
   drawn once is a label that only looks translated. */
function renderAll() { renderChats(); renderMain(); renderModelChip(); renderUsage(); buildTools(); }

function startOfDay(ms) { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); }
function relDay(n) {
  try {
    const s = new Intl.RelativeTimeFormat(S.lang || 'en', { numeric: 'auto' }).format(n, 'day');
    return s.charAt(0).toUpperCase() + s.slice(1);
  } catch (e) { return n === 0 ? trText(t('Today')) : 'Yesterday'; }
}
/* What a folder chip says. A seeded chip carries only its key, so the word is translated here and
   follows the interface language. A chip the person named carries their word and is painted as
   written. The invariant that keeps the two apart: a rename writes name and deletes seed. */
function folderLabel(f) { return (f && f.seed) ? t(f.seed) : ((f && f.name) || ''); }
/* A toast that carries an action. Deletion of a folder is undone here rather than behind a confirm dialog:
   a folder is one tap to recreate, so the confirmation belongs after the fact, where the person still has
   the thing in front of them. Eight seconds is long enough to notice, short enough not to linger. */
function toastAction(msg, label, fn, ms) {
  const box = $('#toasts');
  const n = el('div', 'toast toast-act');
  n.appendChild(el('span', '', esc(msg)));
  const b = el('button', 'toast-btn', esc(label));
  b.onclick = () => { try { fn(); } finally { n.remove(); } };
  n.appendChild(b);
  box.appendChild(n);
  setTimeout(() => { n.style.opacity = '0'; n.style.transition = 'opacity .3s'; setTimeout(() => n.remove(), 320); }, ms || 8000);
}

/* A folder can be managed before a chat exists. Keep the same rename path here and in Move to. */
async function renameFolder(f) {
  const value = await askText(t('Rename'), folderLabel(f));
  const name = value == null ? '' : value.trim().slice(0, 40);
  if (!name || !S.folders.includes(f)) return false;
  // Keep the id and chat memberships. A renamed seed now carries the person's own name.
  f.name = name; delete f.seed;
  save(); renderAll();
  return true;
}
function openFolderSheet() {
  const sheet = el('div', 'sheet folder-sheet');
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-labelledby', 'folderTitle');
  sheet.innerHTML = `<div class="sheet-card"><div class="sheet-head"><h2 id="folderTitle">${esc(trText(t('Folder')))}</h2><button class="icon-btn" data-x aria-label="${esc(trText('Close'))}"><svg class="ic" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
    <label class="row"><input id="folderName" type="text" maxlength="40" autocomplete="off" aria-label="${esc(trText(t('Folder')))}" placeholder="${esc(trText(t('Folder')))}"></label>
    <div class="row folder-save"><button class="ghost-btn" id="folderSave">${esc(trText(t('Save')))}</button></div><ul class="folder-manage-list"></ul></div>`;
  const input = sheet.querySelector('#folderName');
  const close = () => { sheet.remove(); $('.folder-add')?.focus(); };
  const list = sheet.querySelector('.folder-manage-list');
  const renderFolders = (focusIndex = -1) => {
    list.textContent = '';
    S.folders.forEach((f) => {
      const label = f.seed ? trText(folderLabel(f)) : folderLabel(f);
      const row = el('li', 'folder-manage-row');
      const name = el('bdi', 'folder-manage-name');
      name.textContent = label;
      name.dataset.notr = '';
      row.appendChild(name);
      const rename = el('button', 'ghost-btn folder-rename');
      const del = el('button', 'ghost-btn folder-delete');
      for (const [button, key] of [[rename, 'rename'], [del, 'del']]) {
        button.type = 'button';
        button.textContent = trText(t(key));
        button.setAttribute('aria-label', button.textContent + ' · ' + label);
        row.appendChild(button);
      }
      rename.onclick = async () => {
        if (await renameFolder(f)) renderFolders(S.folders.indexOf(f));
        else rename.focus();
      };
      del.onclick = () => { deleteFolder(f); close(); };
      list.appendChild(row);
    });
    if (focusIndex >= 0) list.children[focusIndex]?.querySelector('.folder-rename')?.focus();
  };
  renderFolders();
  const commit = () => {
    const name = (input.value || '').trim().slice(0, 40);
    if (!name) { input.focus(); return; }
    S.folders.push({ id: uid(), name });
    save(); renderAll(); close();
  };
  sheet.querySelector('#folderSave').onclick = commit;
  input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } };
  sheet.querySelector('[data-x]').onclick = close;
  sheet.onclick = (e) => { if (e.target === sheet) close(); };
  document.body.appendChild(sheet);
  sheet.tabIndex = -1;
  sheet.onkeydown = (e) => { if (e.key === 'Escape') close(); };
  sheet.focus();
}

/* Deleting a folder never deletes a chat: its chats go to All, and the whole thing comes back on Undo -
   the folder, its name, and which chats were in it. */
function deleteFolder(f) {
  const idx = S.folders.findIndex(x => x.id === f.id);
  if (idx < 0) return;
  const snapshot = Object.assign({}, f);
  const moved = S.chats.filter(c => c.folder === f.id).map(c => c.id);
  const label = folderLabel(f);
  S.folders.splice(idx, 1);
  moved.forEach(id => { const c = S.chats.find(x => x.id === id); if (c) c.folder = null; });
  if (filterFolder === f.id) filterFolder = null;
  save(); renderAll();
  toastAction(trText(t('del')) + ' · ' + label, trText(t('Undo')), () => {
    S.folders.splice(Math.min(idx, S.folders.length), 0, snapshot);
    moved.forEach(id => { const c = S.chats.find(x => x.id === id); if (c) c.folder = snapshot.id; });
    save(); renderAll();
  });
}
function renderChats() {
  const q = ($('#chatSearch').value || '').trim().toLowerCase();
  const list = $('#chatList'); list.innerHTML = '';
  const folders = $('#folders'); folders.innerHTML = '';
  folders.appendChild(Object.assign(el('button', 'folder-chip' + (filterFolder === null ? ' on' : ''), trText(t('All'))), { onclick: () => { filterFolder = null; renderChats(); } }));
  for (const f of S.folders) {
    folders.appendChild(Object.assign(el('button', 'folder-chip' + (filterFolder === f.id ? ' on' : ''), esc(trText(folderLabel(f)))), { onclick: () => { filterFolder = filterFolder === f.id ? null : f.id; renderChats(); } }));
  }
  /* The add control sits at the end of the row, as a chip, so it is found by the same look that finds the
     folders. No long-press: a hidden gesture is a feature nobody finds. */
  /* "+ Folder", built from two things every pack already has: a plus sign and the translated word for
     Folder. A new string would have meant waiting on 102 packs to catch up; this reads as "new folder" in
     any language the moment the row ships. */
  /* Filters are filters. The add control used to be a chip at the end of this row, so "new folder"
     read as one more filter, and a count sitting in the same row read as a third kind of thing again.
     Three kinds now have three shapes: a chip filters, a quiet button acts, a badge counts. The button
     lives on its own line under the chips; nothing that counts may be drawn inside #folders. */
  const oldAdd = folders.parentNode.querySelector('.folder-add-row');
  if (oldAdd) oldAdd.remove();
  const addRow = el('button', 'folder-add-row', '<span class="fa-plus" aria-hidden="true">+</span><span>' + esc(trText(t('Folder'))) + '</span>');
  addRow.type = 'button';
  addRow.title = t('Folder'); addRow.setAttribute('aria-label', t('Folder'));
  addRow.onclick = () => openFolderSheet();
  folders.parentNode.insertBefore(addRow, folders.nextSibling);

  let chats = S.chats.slice();
  if (filterFolder) chats = chats.filter(c => c.folder === filterFolder);
  if (q) chats = chats.filter(c => (shownTitle(c) + ' ' + c.messages.map(m => m.content).join(' ')).toLowerCase().includes(q));
  chats.sort((a, b) => (b.pinned - a.pinned) || (b.updatedAt - a.updatedAt));

  if (!chats.length) { list.appendChild(el('div', 'empty-note', t('emptyChats'))); return; }

  const pinned = chats.filter(c => c.pinned);
  const rest = chats.filter(c => !c.pinned);
  if (pinned.length) { list.appendChild(el('div', 'group-label', trText(t('Pinned')))); pinned.forEach(c => list.appendChild(chatRow(c))); }
  if (rest.length) {
    const t0 = startOfDay(Date.now());
    const yd = new Date(t0); yd.setDate(yd.getDate() - 1);
    const y0 = yd.getTime();
    const buckets = [[], [], []];
    for (const c of rest) {
      const ts = c.updatedAt || c.createdAt || 0;
      buckets[ts >= t0 ? 0 : ts >= y0 ? 1 : 2].push(c);
    }
    const labels = [relDay(0), relDay(-1), trText(t('Earlier'))];
    buckets.forEach((arr, i) => {
      if (!arr.length) return;
      list.appendChild(el('div', 'group-label', labels[i]));
      arr.forEach(c => list.appendChild(chatRow(c)));
    });
  }
}

/* How long a thread ran, as a number in the reader's own language: Intl formats the unit, so
   there is no "m" to translate and no new string in 98 packs. A thread with one message has no
   duration to show. */
function chatDuration(c) {
  const ms = (c.messages || []).map(m => m.ts).filter(Boolean);
  if (ms.length < 2) return '';
  const mins = Math.max(1, Math.round((Math.max(...ms) - Math.min(...ms)) / 60000));
  try { return new Intl.NumberFormat(S.lang || 'en', { style: 'unit', unit: 'minute', unitDisplay: 'narrow' }).format(mins); }
  catch (e) { return mins + 'm'; }
}
function chatClock(c) {
  const ms = ((c && c.messages) || []).map(m => m.ts).filter(Boolean);
  if (ms.length) {
    const d = new Date(Math.max(...ms));
    if (!isNaN(d.getTime())) {
      /* A bare clock is only honest for today. Anything older shows its date in the interface's own
         language, so "09:54" can never mean a time on an unknown day. */
      if (d.getTime() >= startOfDay(Date.now())) return fmtClock(d);
      try { return d.toLocaleDateString(isAr() ? 'ar-EG' : (S.lang || 'en'), { day: 'numeric', month: 'short' }); }
      catch (e) { return ''; }
    }
  }
  /* A thread written before ts was stored: the newest frozen clock, read back through the same rule. */
  const frozen = ((c && c.messages) || []).map(m => m.time).filter(Boolean);
  return frozen.length ? storedClock(frozen[frozen.length - 1]) : '';
}

function chatRow(c) {
  const row = el('div', 'chat-item' + (c.id === S.activeChat ? ' active' : ''));
  /* The row used to print the thread's span as a number of minutes, twice: "09:54 · 2 295min" and
     then "2 295min" again. A span is not a time, it grows without bound as a thread is continued, and
     a list where every row carries one is a list where nobody trusts a timestamp. The row now says
     when the conversation last moved, and nothing else. */
  const clock = chatClock(c);
  row.innerHTML = `<span class="row-main"><span class="t">${esc(shownTitle(c))}</span>${clock ? `<span class="row-meta">${esc(clock)}</span>` : ''}</span>${c.pinned ? '<span class="pin"><svg class="ic" viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true"><path d="M12 4.6l2.3 4.6 5.1.8-3.7 3.6.9 5.1-4.6-2.5-4.6 2.5.9-5.1-3.7-3.6 5.1-.8z"/></svg></span>' : ''}<button class="more" title="${t('Options')}"><svg class="ic" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="5.5" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="18.5" cy="12" r="1.3" fill="currentColor" stroke="none"/></svg></button>`;
  row.querySelector('.more').onclick = (e) => { e.stopPropagation(); openChatMenu(c.id); };
  row.onclick = () => { setActive(c.id); closeSidebar(); };
  return row;
}

let filterFolder = null;

function renderMain() {
  const c = activeChat();
  $('#chatTitle').textContent = c ? shownTitle(c) : '';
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

/* The English source only. The Arabic lives in the packs, resolved where the card is drawn, so a
   language added later is translated by adding a pack rather than by editing this list. */
const SUGGESTIONS = [
  { en: ['Build me a landing page', 'Full HTML and CSS in one file'] },
  { en: ['Debug my code', 'Paste it and I will find the bug'] },
  { en: ['Explain a hard idea', 'In the simplest way possible'] },
  { en: ['Make an image', 'Describe it and I will draw it'], fill: '/image ' },
  { en: ['Translate and polish', 'Arabic to English, natural tone'] }
];

/* The row icons belong to the row and to its place in the list, never to the label: the list is
   translated into 98 languages, and an icon chosen from translated words would change shape with
   the language. Same order as SUGGESTIONS above. */
const SUG_ICONS = [
  '<path d="M7 3.5h7l3.5 3.5v13.5H7z"/><path d="M14 3.5V7h3.5"/><path d="M9.5 12h5M9.5 15h5"/>',
  '<path d="M9 8.5L5.5 12 9 15.5"/><path d="M15 8.5L18.5 12 15 15.5"/>',
  '<path d="M12 4a5 5 0 00-3 9v2h6v-2a5 5 0 00-3-9z"/><path d="M10 18.5h4"/>',
  '<rect x="4" y="5.5" width="16" height="13" rx="2.5"/><circle cx="9" cy="10" r="1.4"/><path d="M5 16.5l4.5-4 4 3.5 2.5-2 3 3"/>',
  '<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c2.6 3 2.6 13 0 16M12 4c-2.6 3-2.6 13 0 16"/>'
];
function renderSuggest() {
  const box = $('#suggest'); box.innerHTML = '';
  for (const [i, s] of SUGGESTIONS.entries()) {
    const [a, b] = [t(s.en[0]), t(s.en[1])];
    const ico = `<span class="s-ico" aria-hidden="true"><svg class="ic" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SUG_ICONS[i % SUG_ICONS.length]}</svg></span>`;
    const n = el('button', 'sug', `${ico}<b>${esc(a)}</b><span>${esc(b)}</span>`);
    n.onclick = () => { $('#input').value = s.fill || a; $('#composer').classList.add('has-text'); autosize(); focusInput(); };
    box.appendChild(n);
  }
  $('#welcomeH1').textContent = S.name ? t('Hi {name}', { name: S.name }) : t('welcomeH1');
  $('#welcomeP').textContent = t('welcomeP');
  const st = $('#heroState'); st.innerHTML = '';
  /* The two pills that used to sit here said "Lucid" and Online/Offline, which the header already
     says with its name and its dot. A fact stated twice on one screen is a fact that can disagree
     with itself, so they are gone rather than relabelled. */
}

function providerLabel() {
  if (S.autoRoute) return t('Auto routing');
  const p = S.models.provider || 'lucid';
  return PROVIDERS[p] ? PROVIDERS[p].name : 'Lucid';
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
/* A blob: download is invisible to an Android WebView, so in the app the bytes go through the
   native bridge into Downloads; on the web this falls straight through to the browser download. */
function nativeSave(blob, name) {
  const N = window.LucidNative;
  if (!N || !N.canSave || !N.canSave()) return null;
  return new Promise((res) => {
    const r = new FileReader();
    r.onload = () => { N.saveFile(name, blob.type || 'application/octet-stream', String(r.result)).then(() => res(true)).catch(() => res(false)); };
    r.onerror = () => res(false);
    r.readAsDataURL(blob);
  });
}
function saveBlob(blob, name) {
  const viaNative = nativeSave(blob, name);
  if (viaNative) { viaNative.then((ok) => { if (ok) toast(t('Saved to Downloads')); else webDownload(blob, name); }); return; }
  webDownload(blob, name);
}
function webDownload(blob, name) {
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
/* A preview that never opens is a white rectangle with no way out: an iframe has no error state of its
   own, so a page that fails to render looks exactly like one still loading, and the only exit is a
   reload that loses the conversation. Every preview gets a deadline; when it passes the pane says so in
   words and offers the retry, and the retry re-injects the same html. */
function previewWatch(frame, html, box) {
  if (!frame) return;
  const host = box || frame.parentNode;
  let timer = 0, fired = false;
  /* A sandboxed frame's document cannot be read from here (contentDocument is null), and an empty
     document fires load exactly like a rendered one, so the load event is not evidence that the
     preview appeared. The injected bootstrap posts back once it has actually run: that message is
     the only signal used, and its absence is what the deadline reports. */
  const tok = 'pv' + Math.random().toString(36).slice(2);
  const note = () => host.querySelector('.pv-note');
  const drop = () => { const n = note(); if (n) n.remove(); };
  const onmsg = (e) => {
    if (!e || !e.data || e.data.lucidPreview !== tok) return;
    if (fired) return;
    try { clearTimeout(timer); } catch (err) {}
    drop(); done();
  };
  const done = () => { try { window.removeEventListener('message', onmsg); } catch (e) {} };
  const fail = () => {
    fired = true; done();
    drop();
    const n = el('div', 'pv-note');
    const sp = el('span', '', t('The preview did not open. Try again.'));
    const b = el('button', 'retry-btn', t('Try again'));
    b.type = 'button';
    b.onclick = () => { n.remove(); start(); };
    n.appendChild(sp); n.appendChild(b);
    host.appendChild(n);
  };
  const boot = (h) => '<scr' + 'ipt>try{parent.postMessage({lucidPreview:' + JSON.stringify(tok) + '},"*")}catch(e){}</scr' + 'ipt>' + h;
  function start() {
    fired = false;
    drop();
    done();
    if (!String(html || '').replace(/<[^>]*>/g, '').trim()) { fail(); return; }
    window.addEventListener('message', onmsg);
    frame.srcdoc = boot(html);
    try { clearTimeout(timer); } catch (e) {}
    timer = setTimeout(fail, Number(window.__pvMs) || 8000);
  }
  start();
}
const ART_CACHE = {};
function artifactNode(m) {
  const html = extractHtml(m.content); if (!html) return null;
  ART_CACHE[m.id] = html;
  const ar = isAr();
  const d = el('div', 'artifact');
  d.innerHTML = `<div class="art-head"><b>${t('Live preview')}</b><span>${Math.round(html.length / 1024 * 10) / 10} KB</span></div>
   <iframe class="art-frame" sandbox="allow-scripts allow-forms allow-popups allow-modals" loading="lazy"></iframe>
   <div class="art-actions">
     <button data-art="full" data-id="${m.id}">${t('Full screen')}</button>
     <button data-art="html" data-id="${m.id}">${t('Download HTML')}</button>
     <button data-art="zip" data-id="${m.id}">${t('Download ZIP')}</button>
     <button class="pri" data-art="link" data-id="${m.id}">${t('Get link')}</button>
   </div><div class="art-link" hidden></div>`;
  previewWatch(d.querySelector('iframe'), html, d);
  return d;
}
async function artAction(btn) {
  const id = btn.dataset.id, html = ART_CACHE[id]; if (!html) return;
  const ar = isAr();
  const kind = btn.dataset.art;
  if (kind === 'html') { saveBlob(new Blob([html], { type: 'text/html' }), 'lucid-site.html'); toast(t('Downloaded')); }
  else if (kind === 'zip') { saveBlob(makeZip([['index.html', html], ['README.txt', 'Made with Lucid by DATUM. Open index.html in a browser.\n']]), 'lucid-site.zip'); toast(t('Downloaded')); }
  else if (kind === 'full') {
    const o = el('div', 'pv-full'); o.innerHTML = '<button class="pv-x" aria-label="Close"></button><iframe sandbox="allow-scripts allow-forms allow-popups allow-modals"></iframe>';
    o.querySelector('.pv-x').onclick = () => o.remove(); document.body.appendChild(o); previewWatch(o.querySelector('iframe'), html, o);
  } else if (kind === 'link') {
    btn.disabled = true;
    try {
      const link = await publishLink(html);
      const box = btn.closest('.artifact').querySelector('.art-link'); box.hidden = false;
      box.innerHTML = `<a href="${link}" target="_blank" rel="noopener">${link.slice(0, 48)}…</a><button data-art="copy" data-link="1">${t('Copy')}</button><button data-art="share" data-link="1">${t('Share')}</button>`;
      box.dataset.link = link;
      try { await navigator.clipboard.writeText(link); toast(t('Link copied')); } catch (e) {}
    } catch (e) { toast(t('Could not make the link')); }
    btn.disabled = false;
  } else if (kind === 'copy' || kind === 'share') {
    const link = btn.closest('.art-link').dataset.link;
    if (kind === 'share' && navigator.share) { try { await navigator.share({ title: 'Lucid', url: link }); } catch (e) {} }
    else { try { await navigator.clipboard.writeText(link); toast(t('Copied')); } catch (e) { toast(link); } }
  }
}

function streamView(acc) {
  const i = acc.search(/```html/i);
  if (i < 0) return mdToHtml(acc) + '<span class="caret"></span>';
  const pre = acc.slice(0, i), rest = acc.slice(i);
  const closed = /```html[\s\S]*?\n```/i.test(rest);
  if (closed) return mdToHtml(acc) + '<span class="caret"></span>';
  const kb = Math.round(rest.length / 102.4) / 10;
  return mdToHtml(pre) + `<div class="building"><span class="wait anim-${S.anim}"><i></i><i></i><i></i></span> <span>${t('Building your site…')} ${kb} KB</span></div>`;
}
function renderMessages() {
  const c = activeChat(); const box = $('#messages');
  box.innerHTML = '';
  if (!c) return;
  for (const m of c.messages) box.appendChild(msgNode(m, c));
  /* The glass panel sits behind the first reply only, the way the direction was drawn: one object
     carrying the material, and the rest of the thread read as a document. Marked here, after the
     nodes exist, so a redraw or a streaming update cannot leave the panel on the wrong reply. */
  const firstReply = box.querySelector('.msg.ai');
  if (firstReply) firstReply.classList.add('first-reply');
}

function msgNode(m, c) {
  const wrap = el('div', 'msg ' + (m.role === 'user' ? 'user' : 'ai'));
  if (m.role === 'user') {
    wrap.innerHTML = `<div class="avatar"></div><div class="bubble"><span class="btxt" dir="auto">${esc(isolateLtr(m.content)).replace(/\n/g, '<br>')}</span>
      ${m.attachments && m.attachments.length ? `<div class="msg-meta">${m.attachments.map(a => a.thumb ? `<img class="thumb" src="${a.thumb}" alt="">` : `<span class="att-sent">${esc(a.name)}</span>`).join(' ')}</div>` : ''}
      <div class="msg-meta"><span>${esc(clockOf(m))}</span><span class="msg-tools"><button class="tool-btn" data-edit="${m.id}">${t('Edit')}</button></span></div></div>`;
  } else {
    wrap.innerHTML = `<div class="avatar"><span class="orb orb-sm"></span></div><div class="bubble">
      <div class="reply-head"><span class="orb orb-xs" aria-hidden="true"></span><span class="reply-name">LUCID</span></div>
      ${m.image ? `<div class="gen"><img class="gen-img" src="${m.image}" alt=""><a class="dl" download="lucid-image.jpg" href="${m.image}"><svg class="ic" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v9.5"/><path d="M8 10l4 4 4-4"/><path d="M5 19.5h14"/></svg> Save</a></div>` : ''}<div class="md" dir="auto">${isolateHtml(mdToHtml(m.content))}</div>
      <div class="msg-meta"><span>${m.provider && m.provider !== 'lucid' ? esc(PROVIDERS[m.provider]?.name || m.provider) + (m.model ? ' · ' + esc(m.model) : '') : 'Lucid'}</span><span>${esc(clockOf(m))}</span>
      <span class="msg-tools"><button class="tool-btn pill" data-copy-msg="${m.id}">${t('Copy')}</button><button class="tool-btn pill" data-regen="${m.id}">${t('regen')}</button></span></div></div>${m.stalled ? `<div class="stall-retry"><button type="button" class="retry-btn" data-retry="${m.id}">${t('Try again')}</button></div>` : ''}`;
  }
  if (m.role !== 'user') {
    /* No visible source block. He asked for it gone, twice and plainly: «مش عايز الحاجات دي تكون موجودة» -
       neither the numbered chips inside the reply nor the list of links under it. Both are removed rather
       than collapsed, because a tap-to-expand version is the same thing in a smaller shape and he did not
       ask for one. What stays is the grounding itself: m.sources is still attached to the message, still
       read by the thin-answer check below, and still available to anything internal that needs it. Only the
       drawing is gone. */
    if (typeof m.savedCodeText === 'string') {
      const pre = document.createElement('pre'); pre.dir = 'ltr';
      const code = document.createElement('code'); code.textContent = m.savedCodeText;
      pre.appendChild(code); wrap.querySelector('.md').appendChild(pre);
    }
    const an = artifactNode(m); if (an) { const bb = wrap.querySelector('.bubble'); bb.classList.add('has-art'); bb.insertBefore(an, wrap.querySelector('.msg-meta')); }
  }
  return wrap;
}

function renderModelChip() {
  S.autoRoute = true;
  $('#modelChipTxt').textContent = 'Lucid';
  var rn = $('#routeNote'); if (rn) rn.textContent = 'Lucid';
}

function renderUsage() {
  /* LUCID is free-only: no plan, no percentage, no token meter on screen. The day counter is
     rolled here because the daily message limit is a real thing, and it is stated in words when
     it is reached, not as a meter. */
  if (S.usage.day !== todayKey()) { S.usage = { day: todayKey(), tokens: 0, msgs: 0 }; save(); }
}

/* ---------------- composer ---------------- */
function autosize() {
  const i = $('#input'); i.style.height = 'auto'; i.style.height = Math.min(180, i.scrollHeight) + 'px';
}
function updateTokenEst() {
  const v = $('#input').value;
  /* An empty draft is not one token. It used to read "1 tokens" because the estimate floors at 1. */
  $('#tokenEst').textContent = v.trim() ? estTokens(v) + ' ' + t('tokens') : '';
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
${voiceOn ? 'This is a live voice call: answer in speech, the result first and then the two or three steps that justify it, then stop. Short by discipline, not by a cap. No markdown, no lists, no code unless asked. Start with one short sentence restating what you were given. Write every calculation as a bracket: [[108*13.2]] for numbers, [[round(1875*0.45359237,1)]] to round, [[date(2026-03-03)+47d+25d]] for dates, and never state a computed figure yourself: the system replaces each bracket with the value it computed.\n' : ''}Be honest when you do not know or cannot do something (no live browsing, no image generation, no video).
Reply in the language the user's last message is written in, whatever the interface language is. Egyptian Arabic in, Egyptian Arabic out - never Modern Standard, never English. Arabic mixed with English technical words is still Arabic. If the message is too short to tell the language, ask in one short line instead of guessing.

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

/* ---------- reply script guard ----------
   A model asked for a language it barely has will sometimes open in a different script: the Khmer
   answer that began "ဆူစတီး!" is Burmese, and a person reading Khmer sees a broken reply. The chosen
   language says which script to expect, so the first letters are checked against it, one retry goes
   out with a firmer instruction, and if the retry still misses, the clean part of the reply is kept
   instead of a mixed one. Nothing here changes the model; it refuses to ship its worst habit. */
const SCRIPT = {
  ar: /[\u0600-\u06FF\u0750-\u077F]/, fa: /[\u0600-\u06FF]/, ur: /[\u0600-\u06FF]/, ps: /[\u0600-\u06FF]/, sd: /[\u0600-\u06FF]/, ug: /[\u0600-\u06FF]/,
  he: /[\u0590-\u05FF]/, yi: /[\u0590-\u05FF]/,
  am: /[\u1200-\u137F]/, ti: /[\u1200-\u137F]/,
  bn: /[\u0980-\u09FF]/, my: /[\u1000-\u109F]/, km: /[\u1780-\u17FF]/, th: /[\u0E00-\u0E7F]/, lo: /[\u0E80-\u0EFF]/,
  hi: /[\u0900-\u097F]/, mr: /[\u0900-\u097F]/, ne: /[\u0900-\u097F]/, ta: /[\u0B80-\u0BFF]/, te: /[\u0C00-\u0C7F]/,
  gu: /[\u0A80-\u0AFF]/, pa: /[\u0A00-\u0A7F]/, si: /[\u0D80-\u0DFF]/, bo: /[\u0F00-\u0FFF]/,
  ka: /[\u10A0-\u10FF]/, hy: /[\u0530-\u058F]/, ru: /[\u0400-\u04FF]/, uk: /[\u0400-\u04FF]/, bg: /[\u0400-\u04FF]/, sr: /[\u0400-\u04FF]/,
  el: /[\u0370-\u03FF]/, zh: /[\u4E00-\u9FFF]/, ja: /[\u3040-\u30FF\u4E00-\u9FFF]/, ko: /[\uAC00-\uD7AF\u1100-\u11FF]/
};
const LATIN = /[A-Za-z\u00C0-\u024F]/;
function scriptFor(lang) {
  const k = String(lang || '').toLowerCase().split('-')[0];
  return SCRIPT[k] || LATIN;
}
/* Only the opening letters are judged: a reply may legitimately quote another language later. */
function opening(text) {
  const body = String(text || '').replace(/[\s\d\p{P}\p{S}]/gu, '');
  return body.slice(0, 24);
}
function scriptOk(text, lang) {
  const head = opening(text);
  if (!head) return true;
  const re = scriptFor(lang);
  let hit = 0;
  for (const ch of head) if (re.test(ch)) hit++;
  return hit / head.length >= 0.6;
}
/* Everything before the first character in the right script is another language's opening; the rest
   is what the person can read. */
function cleanScript(text, lang) {
  const re = scriptFor(lang);
  const s = String(text || '');
  for (let i = 0; i < s.length; i++) if (re.test(s[i])) return s.slice(i).replace(/^[\s\p{P}\p{S}]+/u, '').trim();
  return '';
}
function firmInstruction(lang) {
  const name = (window.LUCID_LANGS.find(l => l[0] === lang) || [])[1] || lang;
  return { role: 'system', content: `The whole reply must be written in ${name} (${lang}) and in that language's own script from the first character. Do not open with a greeting in any other language or script. Do not mix scripts.` };
}

/* When the last message is too short to tell the language, ask one short question in the language
   he is probably using instead of answering confidently in the wrong one. */
function unsureLine(messages) {
  if (S.reply && S.reply !== 'auto') return '';
  const last = [...messages].reverse().find(m => m.role === 'user' && m.content);
  if (!last || detectLang(last.content)) return '';
  const ui = isAr() ? 'Arabic' : 'English';
  return voiceOn
    ? `\nHis last message was too short to tell which language he is speaking. Answer in ${ui}, and in one short spoken sentence ask him whether he wants Arabic or English - then continue in the one he answers with.`
    : `\nHis last message was too short to tell which language he is writing. Reply in ${ui}, and in one short line ask him whether he wants Arabic or English - then continue in the one he answers with.`;
}
function buildMessages(chat, extra) {
  const hist = chat.messages.filter(m => m.role !== 'system' && m.content && !m.error).slice(-14);
  const msgs = [{ role: 'system', content: SYSTEM_PROMPT(S.lang) + unsureLine(chat.messages) }];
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

/* A stream that goes quiet used to hold the UI forever: the read never resolved, so the stop
   button stayed and the bubble stayed empty, and it read as a hang rather than an error. Every
   read now has a deadline; when it passes the stream is abandoned and the caller says so. */
function readWithIdle(reader, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(Object.assign(new Error('stream stalled'), { name: 'StallError' })), ms);
    reader.read().then(
      (r) => { clearTimeout(t); resolve(r); },
      (e) => { clearTimeout(t); reject(e); }
    );
  });
}
async function* sseLines(res) {
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  /* Two deadlines, because a slow start and a stall are different failures. On his network the first
     token can take a long time before anything is wrong; once words are arriving, a gap of this long
     means the answer is over and nobody said so. Killing a slow start turns a wait into a false error,
     so the first-token deadline is the generous one and the silence deadline is the strict one.
     window.__stallMs (and __stallMsFirst) shorten both so a test does not wait 45 s. */
  const idle = Number(window.__stallMs) || 20000;
  const first = Number(window.__stallMsFirst) || (Number(window.__stallMs) ? idle : 45000);
  let waiting = true;
  while (true) {
    let step;
    try { step = await readWithIdle(reader, waiting ? Math.max(first, idle) : idle); }
    catch (e) { try { reader.cancel(); } catch (x) {} throw e; }
    const { done, value } = step;
    if (done) break;
    if (value && value.length) waiting = false;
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

/* The header dot is a claim about the last request, not about the network being up. It read "Online"
   with a green dot through two consecutive failures, which is the same shape as every other label
   tonight: a word with nothing behind it. Three states, all from strings the packs already carry, and
   it moves the moment a request starts, answers, or fails. */
function setLink(state) {
  const box = document.querySelector('.top-on');
  if (!box) return;
  box.dataset.state = state === 'working' ? 'working' : state === 'failing' ? 'failing' : 'ok';
  const key = state === 'working' ? 'Thinking…' : state === 'failing' ? 'Offline' : 'Online';
  const label = box.querySelector('span[data-i18n]') || box.querySelector('span');
  if (label) { label.dataset.i18n = key; label.textContent = trText(t(key)); }
}

async function* callProvider(provider, model, messages, signal) {
  if (provider === 'lucid') {
    const lastErr = [];
    const attempts = [
      { url: '/api/chat', body: { messages, mode: S._mode, voice: voiceOn } },
      ...(PACKAGED ? [] : [
        { url: 'https://text.pollinations.ai/openai', body: { model: 'openai', messages, stream: false } },
        { url: 'https://text.pollinations.ai/openai', body: { model: 'mistral', messages, stream: false } }
      ])
    ];
    for (const at of attempts) {
      try {
        setLink('working');
        const res = await fetch(apiUrl(at.url), { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(at.body) });
        /* A badge is the worker saying nothing answered. It is not an answer, so the dot must not go
           green for it, and it is the only thing that tells the two apart on a 200. */
        const src = res.headers.get('x-lucid-source') || '';
        /* How many messages are left today, from the same counter the worker refused on. Shown only
           in the last five, and only when the worker actually counted this one. */
        try {
          const used = Number(res.headers.get('x-lucid-used') || 0), lim = Number(res.headers.get('x-lucid-limit') || 0);
          if (used && lim && lim - used >= 0 && lim - used <= 5) showDailyLine(used, lim);
        } catch (e) {}
        if (res.status === 429 && at.url === '/api/chat') {
          let lj = null; try { lj = await res.json(); } catch (e) {}
          if (lj && lj.error === 'daily_limit' && lj.message) { yield lj.message; return; }
        }
        if (!res.ok) { lastErr.push(at.url.replace(/^https?:\/\//, '').split('/')[0] + ' ' + res.status); continue; }
        const ct = res.headers.get('content-type') || '';
        if (ct.includes('application/json')) {
          const j = await res.json();
          /* The worker sends a code, not a sentence: see the note above jsonReply in _worker.js. The words a
             person reads come from the pack they already have, so a timeout reads in Pashto or Bengali the way
             the rest of the interface does instead of in the two languages the worker knows. A wait, when the
             worker reports one, is shown as a clock rather than as words, because a countdown needs no
             translating. The codes stay distinct even where they render alike today: "the answer timed out",
             "the build is busy" and "something went wrong" are different situations and will read differently
             as the packs grow the strings for them. */
          const codeTxt = (c) => {
            const secs = Number(c.retry_seconds || 0);
            /* An instant, not a duration: the day's free allowance comes back at a fixed moment, and that
               moment is rendered in the clock this device shows rather than in the worker's timezone. The
               old line here said "Try again" for every code, which on 2026-12-21 told a person to send the
               message again in a few seconds when the answer was fourteen hours away. */
            const at = Number(c.resets_at || 0);
            if (c.lucid_code === 'allocation') {
              /* An instant only when a provider gave us one. It used to be computed here as midnight UTC,
                 and on 2026-12-22 the pool was still empty half an hour past that midnight, so the clock on
                 the person's screen named a moment that had already passed. With no instant, the worker's
                 own sentence is the answer - it says the allowance is used up and does not promise a time. */
              if (at > 0) {
                const d = new Date(at);
                return t("I can't answer right now. I'll be back at {time}.", { time: fmtClock(d) });
              }
              const own = (c.choices && c.choices[0] && c.choices[0].message && c.choices[0].message.content) || '';
              if (own) return own;
            }
            const wait = secs > 0 ? ' · ' + Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0') : '';
            return t('Try again') + wait;
          };
          const txt = j.lucid_code ? codeTxt(j)
            : ((j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '');
          if (!txt) { lastErr.push('empty'); continue; }
          if (src === 'badge') setLink('failing'); else setLink('ok');
          yield txt; return;
        }
        /* Anything that is not JSON is read as a stream, so a page served here by mistake would be
           scanned for data: lines and quietly produce nothing. Require the stream to say it is one. */
        if (!/text\/event-stream/.test(ct)) { lastErr.push('not-a-stream ' + (ct || 'no content-type')); continue; }
        let got = false;
        for await (const line of sseLines(res)) {
          if (!line.startsWith('data:')) continue;
          const d = line.slice(5).trim();
          if (d === '[DONE]') break;
          try { const j = JSON.parse(d); let c = j.response != null ? j.response : j.choices?.[0]?.delta?.content; if (c != null && c !== '') { c = String(c); got = true; yield c; } } catch (e) {}
        }
        if (got) { setLink('ok'); return; }
        lastErr.push('empty stream');
      } catch (e) {
        /* A stall is not a reason to fall through to the next provider: text already reached the
           screen, and a retry would paste a second answer underneath it. */
        if (e.name === 'AbortError' || e.name === 'StallError') throw e;
        lastErr.push(String(e.message || e));
      }
    }
    setLink('failing');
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
    /* The default when the picker has not set one. 2.0-flash answers 404 now, which reached the user
       as an error with no dialog and no model; 3.5-flash-lite is the id the server chain itself uses
       after 3.5-flash's 20-a-day budget is gone. */
    const mdl = model || 'gemini-3.5-flash-lite';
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
/* Technical detail lives here, never in the conversation: the last 40 events, readable from the
   console as __lucidDiag(). Nothing renders this. A provider's own words are for us, not for him. */
const DIAG = [];
function diag(kind, detail) {
  try {
    DIAG.push({ at: new Date().toISOString(), kind: String(kind), detail: String(detail == null ? '' : detail).slice(0, 400) });
    if (DIAG.length > 40) DIAG.shift();
    console.warn('[lucid]', kind, detail);
  } catch (e) {}
}
try { window.__lucidDiag = () => DIAG.slice(); } catch (e) {}

async function sendMessage(text, attachments) {
  if (generating) return;
  stopWanted = false;
  const c = activeChat() || newChat();
  text = (text || '').trim();
  if (!text && (!attachments || !attachments.length)) return;

  /* A sentence that asks the phone to do something is answered by the phone, not by the model. The
     reader gives three answers and only one of them acts: the one task there is, a refusal in words,
     or "not a device request", which goes on to the model as usual. The model never sees a device
     order, so it can never answer one with something that sounds like it happened. */
  const devAsk = (!(attachments && attachments.length) && window.LucidControl) ? window.LucidControl.classify(text) : null;

  const wantWeb = S.web || /^\/(search|web)\s/i.test(text) || WEB_NL.test(text);
  const userMsg = { id: uid(), role: 'user', content: text, time: nowTime(), ts: Date.now(), attachments: attachments || [] };
  c.messages.push(userMsg);
  if (c.messages.filter(m => m.role === 'user').length === 1) c.title = titleFrom(text || (attachments[0] && attachments[0].name) || t('Chat'));
  c.draft = ''; saveDraft(c.id, ''); c.updatedAt = Date.now();
  $('#input').value = ''; $('#composer').classList.remove('has-text'); attachments = []; renderAttachments();
  autosize(); updateTokenEst(); save(); renderAll();

  if (!userMsg.attachments.length && window.LUCID_UNION && typeof window.LUCID_UNION.chatTool === 'function') {
    let reply = null;
    const handled = window.LUCID_UNION.chatTool(text, (answer, code) => {
      if (!reply) {
        reply = { id: uid(), role: 'assistant', content: '', time: nowTime(), ts: Date.now() };
        c.messages.push(reply);
      }
      reply.content = answer;
      if (typeof code === 'string') reply.savedCodeText = code;
      c.updatedAt = Date.now(); saveNow(); renderAll(); scrollBottom(true);
    });
    if (handled) return;
  }

  /* The computer, on the same rule as the phone: a sentence that orders the machine is answered by the
     agent behind the shell, never by the model. window.LucidDesk is absent on the web and on Android, so
     this line changes nothing there - and when it is present, nothing runs until the plan is approved. */
  /* A PANEL ASKED FOR BY NAME, before anything goes to a model. The sidebar's Tools menu is gone (see
     buildTools), and this is how the three capabilities are reached now: the person says what they want and
     it opens. A refusal is never invented here - an unmatched sentence falls through to the ordinary path. */
  const wantedTool = (!(attachments && attachments.length)) ? toolIntent(text) : '';
  if (wantedTool) {
    const tl = { canvas: t('Code Canvas'), diff: t('File comparison'), term: t('Terminal') }[wantedTool];
    const tm = { id: uid(), role: 'assistant', content: tl, time: nowTime(), ts: Date.now() };
    c.messages.push(tm); c.updatedAt = Date.now(); saveNow(); renderAll(); scrollBottom(true);
    try { if (wantedTool === 'canvas') openCanvas(); else if (wantedTool === 'diff') openDiff(); else openTerm(); } catch (e) {}
    return;
  }

  const deskAsk = (!(attachments && attachments.length) && window.LucidDesk) ? window.LucidDesk.classify(text) : null;

  if (devAsk && devAsk.kind !== 'chat') {
    const dev = window.LucidControl.run(text) || { kind: 'refuse', text: window.LucidControl.strings('refuse') };
    const devMsg = { id: uid(), role: 'assistant', content: dev.text, time: nowTime(), ts: Date.now(), device: dev.kind };
    c.messages.push(devMsg);
    c.updatedAt = Date.now(); saveNow(); renderAll(); scrollBottom(true);
    return;
  }

  /* THE COMPUTER, ON THE SAME RULE. A sentence that orders the machine goes to the agent behind the
     shell, and nothing runs until he approves the plan. Everything is inside one try: if any of this
     is wrong on a build that has the bridge, the sentence falls through to the model as ordinary chat
     rather than leaving the composer dead. */
  if (deskAsk && deskAsk.kind !== 'chat') {
    try {
      const d = window.LucidDesk.run(text);
      const dm = { id: uid(), role: 'assistant', content: '', time: nowTime(), ts: Date.now(), desk: d.kind };
      c.messages.push(dm); c.updatedAt = Date.now(); saveNow(); renderAll();
      const dnode = $('#messages').lastElementChild; const dmd = dnode.querySelector('.md');
      if (d.kind === 'refuse') { dm.content = d.text; saveNow(); renderAll(); scrollBottom(true); return; }
      /* WHAT THE ROW CAN PRINT, AND WHAT A PERSON SEES. Run 51510092478 printed the card as
         "[object Object]" because the plan's steps are objects and this file joined them into a string;
         it also had nothing to say about the approve click, so thirty silent seconds could have been a
         refusal, a permission ask, or a run that said nothing. The trace carries the plan, the approve
         answer and the last events, and the row prints it as JSON. */
      window.__lucidDeskTrace = { plan: null, approve: null, events: [], permissions: [] };
      const card = el('div', 'desk-plan');
      card.style.cssText = 'border:1px solid rgba(255,255,255,.14);border-radius:16px;padding:14px 16px;max-width:560px';
      const head = el('div'); head.style.cssText = 'font-weight:600;margin-bottom:6px'; head.textContent = d.planTitle;
      const steps = el('div'); steps.style.cssText = 'opacity:.8;margin-bottom:12px'; steps.textContent = '…';
      const row = el('div'); row.style.cssText = 'display:flex;gap:10px';
      const yes = el('button', 'btn primary'); yes.textContent = d.approve;
      const no = el('button', 'btn'); no.textContent = d.deny;
      row.appendChild(yes); row.appendChild(no); card.appendChild(head); card.appendChild(steps); card.appendChild(row);
      dmd.innerHTML = ''; dmd.appendChild(card); scrollBottom(true);
      const plan = await d.ask();
      if (!plan.ok) { dm.content = plan.text; dm.desk = 'refuse'; saveNow(); renderAll(); scrollBottom(true); return; }
      window.__lucidDeskTrace.plan = plan;
      /* THE AGENT'S STEPS ARE ARABIC LABELS. Measured on run 51514935928 (1.10.152): the card printed
         "screenshot" because this list named title, title_ar, label, summary_ar and kind - and the step
         the agent sends is {kind:'screenshot', label_ar:'قراءة الشاشة'}. The person reads Arabic, so the
         Arabic label comes first. */
      const stepName = (st) => (st && (st.label_ar || st.title_ar || st.label || st.title || st.summary_ar || st.kind)) || String(st);
      steps.textContent = (plan.steps || []).map(stepName).join(' · ');
      /* THE CARD'S "NO" GOES TO THE AGENT NOW. It used to print the sentence and send nothing, so the agent waited
         out its 300 seconds and then told the person the plan had timed out - a sentence about them that was not
         true. The plan id travels with it, and the trace keeps the fact so a probe can read it. */
      /* THE ANSWER IS RECORDED WHERE THE INSTRUMENT READS IT, AND THE SENTENCE IS THE ANSWER'S OWN. Measured on run
         52045653495 (Windows, 1.10.170): the deny button was pressed, the page sent the deny, and the probe read
         events:0 and denied:false - because denyPlan returns a PROMISE, this handler threw its .text away (a promise
         has none) and nothing put the agent's answer into window.__lucidDeskTrace. The probe looks for the app's own
         cancelled result, and the page never wrote one down. So: the answer is awaited, the trace keeps both the fact
         that the deny was sent and the agent's own reply, and the sentence a person reads is the resolved one. */
      no.onclick = () => {
        /* THE MARKER IS THE FIRST STATEMENT, AND IT IS THE INSTRUMENT. Run 52049750498's deny left an empty trace, which
           is the same reading for three different causes: the click never reached this handler, the handler threw before
           it wrote, or it ran and wrote somewhere else. With the marker the trace says which: marker absent = never
           reached; marker present without denySent = threw in between; marker present and denySent absent with no
           exception = the write target is wrong. Main's line, 27 Dec 05:46.
           IT IS A PROPERTY, NOT push(): window.__lucidDeskTrace is an object ({plan, approve, events, permissions}), not
           an array, so the literal `__lucidDeskTrace.push(...)` would throw a TypeError on the line meant to catch a
           throw. denyClicked carries the time the handler started. */
        if (window.__lucidDeskTrace) window.__lucidDeskTrace.denyClicked = Date.now();
        /* AND IT PRINTS, because a shared object is not a witness. Run 52056435485 read denyClicked true with neither
           denySent nor denyError from a page whose own bytes contain both writes, so the object the probe reads is not
           the object this handler writes. A console line travels on its own channel - the page prints, CDP hands it
           over - so a missing line becomes a fact about this handler instead of a fact about the reader. */
        try { console.log('LUCID-DENY marker ' + (plan && plan.planId)); } catch (e) {}
        /* THE CALL IS CAUGHT, BECAUSE THE THROW IS THE FINDING. Run 52052789788 (1.10.172) proved the handler RUNS - the
           marker is in the trace - and that nothing after it was written, and the page reported no exception: so the throw
           is synchronous, inside denyPlan, and nothing recorded its message. Now the message goes into the trace as
           denyError, so the next run says what threw instead of only that something did. */
        /* THE DENY PATH LISTENS TOO, AND IT DID NOT. Main's read, 27 Dec 10:14: the page subscribes to the shell's
           'lucid:agent:event' stream in exactly one place - inside the APPROVE handler below - so a deny sent every hop
           the shell reports to a page with no listener. The shell was right the whole time: the packaged app carries
           main-in, main-out, client-write and client-nowire, and none of them could land. That is why run 52076073493's
           RESULT had no denyHops key at all rather than an empty one: the probe reads a field the page never writes.
           The listener is created here, before the deny is sent, and stopped when the answer settles - a deny that
           answered leaves nothing behind to collect the next plan's events. */
        let stopDeny = function () {};
        try {
          stopDeny = d.onEvent((ev) => {
            if (!ev) return;
            const tr = window.__lucidDeskTrace;
            if (tr && tr.events.length < 40) tr.events.push({ e: ev.event || '?', t: Date.now(), body: (() => { try { return JSON.stringify(ev).slice(0, 300); } catch (x) { return ''; } })() });
          }) || function () {};
        } catch (e) {}
        let denied;
        try {
          denied = d.denyPlan(plan.planId);
        } catch (e) {
          if (window.__lucidDeskTrace) window.__lucidDeskTrace.denyError = String((e && e.message) || e);
          try { console.log('LUCID-DENY error ' + String((e && e.message) || e)); } catch (e2) {}
          denied = null;
        }
        if (window.__lucidDeskTrace) window.__lucidDeskTrace.denySent = { op: 'deny', planId: plan.planId };
        try { console.log('LUCID-DENY sent ' + plan.planId); } catch (e) {}
        dm.content = window.LucidDesk.strings('denied'); dm.desk = 'denied';
        saveNow(); renderAll(); scrollBottom(true);
        if (denied && denied.then) {
          denied.then((r) => {
            if (window.__lucidDeskTrace) window.__lucidDeskTrace.denyAnswer = { ok: !!(r && r.ok), raw: (r && r.raw) || null, at: Date.now() };
            if (r && r.text) { dm.content = r.text; saveNow(); renderAll(); }
            try { stopDeny(); } catch (e) {}
          }).catch((e) => {
            if (window.__lucidDeskTrace) window.__lucidDeskTrace.denyAnswer = { ok: false, error: String((e && e.message) || e), at: Date.now() };
            try { stopDeny(); } catch (e) {}
          });
        }
      };
      /* A GATED STEP IS A QUESTION THE PERSON ANSWERS, IN HIS OWN LANGUAGE, WITH THE ANSWER RECORDED.
         The agent stops and asks before it does anything that needs permission, and it waits. A page with
         no card for that ask does not lose a sentence - it turns "the agent asked first" into "the agent
         did nothing", and the day it stops asking nobody notices, because the surface never showed the
         question. So: what it wants to do, in Arabic, three answers, and both the ask and the answer in
         the trace the row prints. */
      const askPermission = (dm, d, ev) => {
        const tr = window.__lucidDeskTrace;
        if (tr) tr.permissions.push({ requestId: ev.requestId, kind: ev.kind, asked_ar: ev.title_ar || '' });
        const lines = (ev.lines_ar || []).filter(Boolean);
        dm.content = (ev.title_ar || window.LucidDesk.strings('permissionTitle')) + (lines.length ? '\n' + lines.map((l) => '• ' + l).join('\n') : '');
        dm.desk = 'permission';
        saveNow(); renderAll(); scrollBottom(true);
        const node = $('#messages').lastElementChild;
        const md = node && node.querySelector('.md');
        if (!md) return;
        const pcard = el('div', 'desk-permission');
        pcard.style.cssText = 'border:1px solid rgba(255,255,255,.14);border-radius:16px;padding:14px 16px;max-width:560px;margin-top:10px';
        const prow = el('div'); prow.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap';
        const decide = async (decision) => {
          if (tr) tr.permissions.push({ requestId: ev.requestId, decision });
          pcard.remove();
          const ans = await d.answerPermission(ev.requestId, decision);
          if (tr) tr.permissionAnswer = ans;
          dm.content = (dm.content || '') + '\n' + window.LucidDesk.strings('permissionSent');
          saveNow(); renderAll(); scrollBottom(true);
        };
        const buttons = [
          [ev.confirm_label_ar || window.LucidDesk.strings('allowOnce'), 'once'],
          [window.LucidDesk.strings('allowAlways'), 'always'],
          [ev.cancel_label_ar || window.LucidDesk.strings('deny'), 'deny']
        ];
        buttons.forEach(([label, decision]) => {
          const b = el('button', decision === 'deny' ? 'btn' : 'btn primary');
          b.textContent = label;
          b.onclick = () => decide(decision);
          prow.appendChild(b);
        });
        pcard.appendChild(prow); md.appendChild(pcard); scrollBottom(true);
      };
      yes.onclick = async () => {
        yes.disabled = true; no.disabled = true; steps.textContent = d.running;
        const tr = window.__lucidDeskTrace;
        if (tr) tr.approveSent = { op: 'approve', planId: plan.planId };
        let stepSaid = '', finished = false;
        const unknown = () => {
          finished = true;
          dm.content = [stepSaid, window.LucidDesk.strings('approvalUnknown')].filter(Boolean).join('\n');
          dm.desk = 'refuse';
          saveNow(); renderAll(); scrollBottom(true);
        };
        const stop = window.LucidDesk.watchApproval(d.onEvent, plan.planId, (ev) => {
          if (tr && tr.events.length < 40) tr.events.push({ e: ev.event || '?', t: Date.now(), body: (() => { try { return JSON.stringify(ev).slice(0, 300); } catch (x) { return ''; } })() });
          if (ev.event === 'permission') { askPermission(dm, d, ev); return; }
          if (ev.event === 'notice') { dm.content = ev.message_ar || ev.message || dm.content; saveNow(); renderAll(); return; }
          if (ev.event === 'step' && ev.summary_ar) { stepSaid = ev.summary_ar; dm.content = stepSaid; saveNow(); renderAll(); }
          if (ev.event === 'result' || ev.event === 'stopped' || ev.event === 'error') {
            finished = true;
            const summary = ev.summary_ar || ev.message_ar || '';
            dm.content = [stepSaid, summary].filter(Boolean).join('\n') || dm.content || '';
            dm.desk = ev.event === 'result' && ev.ok === true ? 'done' : 'refuse';
            saveNow(); renderAll(); scrollBottom(true);
          }
        }, unknown);
        if (tr) tr.subscribed = true;
        const r = await d.approvePlan(plan.planId);
        if (tr) tr.approve = r;
        // An acknowledgement is not completion. A transport timeout can also arrive before a late result.
        if (!finished && !r.ok && r.raw && r.raw.reason !== 'timeout') { stop(); unknown(); }
      };
      return;
    } catch (e) { /* falls through to the model, as if the sentence were ordinary chat */ }
  }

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
    md.innerHTML = '<span class="wait anim-' + S.anim + '"><i></i><i></i><i></i></span> ' + (t('Searching the web…'));
    const res = await webSearch(text.replace(/^\/(search|web)\s+/i, ''));
    if (res.length) { userMsg.webctx = webContext(res); aiMsg.sources = res; }
    else {
      /* A lookup that came back empty is not a licence to answer from memory as though it were
         today's answer. The model is told it could not check, and it says so. */
      aiMsg.searchFailed = 1;
      userMsg.webctx = '[The web lookup just now returned no results. Say plainly, in the language the user wrote in, that you could not check and offer to try again. You may say what you believe, but you must say it is unverified - never present it as the current answer.]';
    }
  }
  const ip = imageIntent(text);
  if (ip) {
    md.innerHTML = '<span class="wait anim-' + S.anim + '"><i></i><i></i><i></i></span> ' + (t('Drawing…'));
    try {
      const g = await generateImage(ip);
      aiMsg.image = g.url; aiMsg.imgId = await putBlob(g.url); aiMsg.content = t('Here you go. Tell me what to change.');
    } catch (e) {
      aiMsg.error = true; aiMsg.content = t('Sorry, image generation is busy right now. Try again in a moment.');
    }
    aiMsg.provider = 'lucid'; aiMsg.time = nowTime(); currentAbort = null; generating = false; setSendState(false);
    S.usage.msgs += 1; c.updatedAt = Date.now(); saveNow(); renderAll(); renderUsage(); scrollBottom(true);
    return;
  }
  const chain = availableChain(text);
  let acc = '', used = null, err = null, stalled = false;

  for (const step of chain) {
    currentAbort = new AbortController();
    try {
      const messages = buildMessages(c);
      for await (const chunk of callProvider(step.provider, step.model, messages, currentAbort.signal)) {
        if (!acc) { md.innerHTML = ''; }
        acc += chunk;
        md.innerHTML = streamView(acc);
        /* During a call the spoken answer starts as soon as the first sentence exists, instead of
           waiting for the model to finish writing a whole paragraph first. */
        if (window.__voiceSink) { try { window.__voiceSink(acc); } catch (e) {} }
        scrollBottom(false);
      }
      if (acc.trim()) { used = step; break; }
      throw new Error('empty');
    } catch (e) {
      /* Three different things used to share one exit. His own stop is not a failure. An abort he did
         not ask for is a dropped connection, and the next step in the chain may still answer it, so it
         goes on rather than ending the turn. Anything else is a provider refusal: recorded, and the
         chain moves on. None of the three puts a string in front of him. */
      if (e.name === 'AbortError') {
        if (stopWanted) { err = 'stopped'; break; }
        diag('abort', 'abort the user did not ask for: ' + (e.message || 'aborted'));
        err = 'abort'; continue;
      }
      if (e.name === 'StallError') { stalled = true; err = 'stalled'; break; }
      diag('provider', String((e && e.message) || e));
      err = 'failed';
    }
  }
  currentAbort = null; generating = false; setSendState(false);
  /* A stall leaves whatever arrived on screen and says what happened; a preview pane that opened
     for a page that never arrived is closed instead of sitting there white. */
  if (stalled) {
    try {
      const pv = $('#termPrev'), fr = $('#termFrame');
      if (pv && !pv.hidden && fr && !String(fr.srcdoc || '').trim()) { pv.hidden = true; }
    } catch (e) {}
  }

  if (stalled && acc.trim()) {
    aiMsg.error = false;
    /* Keep the partial text AND put the retry in the reply itself: "send again" asks the user to retype
       a question the app already has. The button re-issues the same request through the same path the
       Regenerate pill uses. */
    aiMsg.stalled = true;
    aiMsg.content = acc.trim() + '\n\n' + t('The answer stopped arriving. What is above is what came through - send again to continue.');
    aiMsg.provider = (used && used.provider) || 'lucid';
    aiMsg.model = (used && used.model) || 'lucid';
  } else if (!acc.trim()) {
    /* What the provider actually said is in __lucidDiag, not here. He gets a sentence he can act on,
       and the failure never tells him to go and configure a key - that is our job, not his. */
    aiMsg.error = err !== 'stopped';
    if (stalled) { aiMsg.stalled = true; aiMsg.content = t('The answer stopped arriving before any text came through. Check your connection and send again.'); }
    else if (err === 'stopped') aiMsg.content = t('Stopped.');
    else { diag('chat-failed', err || 'unknown'); aiMsg.content = t('The answer stopped arriving before any text came through. Check your connection and send again.'); }
  } else if (aiMsg.sources && aiMsg.sources.length && tooThin(acc.trim())) {
    /* A search turn that comes back as one vague word is not an answer: it is the model handing the
       job back. Say that plainly and ask, instead of printing the word and letting the result chips
       look like the reply. */
    aiMsg.error = false;
    aiMsg.content = isAr()
      ? t('Sorry, I could not find a clear answer to that. What would you like me to clarify?')
      : 'Sorry, I could not find a clear answer to that. What exactly do you need from it?';
    aiMsg.provider = used.provider;
    aiMsg.model = used.model;
  } else {
    /* Script guard: the reply must open in the script of the language that was asked for. */
    const wantLang = (S.reply && S.reply !== 'auto') ? S.reply : null;
    if (wantLang && !scriptOk(acc, wantLang) && used) {
      let retry = '';
      try {
        const ac2 = new AbortController(); currentAbort = ac2;
        const msgs = buildMessages(c, firmInstruction(wantLang));
        for await (const chunk of callProvider(used.provider, used.model, msgs, ac2.signal)) retry += chunk;
      } catch (e) { retry = ''; }
      currentAbort = null; generating = false; setSendState(false);
      if (retry.trim() && scriptOk(retry, wantLang)) acc = retry;
      else acc = cleanScript(retry, wantLang) || cleanScript(acc, wantLang) || t('The reply came back in the wrong script for that language. Ask again, or pick another language.');
    }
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

/* A stop is his action, not a fault. The flag is what lets the failure path tell the two apart, so
   pressing the square never comes back as an error bubble with a reason string in it. */
let stopWanted = false;
function stopGen() { stopWanted = true; if (currentAbort) currentAbort.abort(); }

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
      const r = await fetch(apiUrl('/api/vision'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image: full }) });
      if (r.ok) desc = (await r.json()).text || '';
    } catch (e) {}
    return { name: f.name, thumb, text: desc ? '[Image the user attached. Automatic description: ' + desc + ']' : '(Image attached but could not be analyzed right now. Tell the user briefly.)', size: f.size, image: true };
  }
  return { name: f.name, text: t('This file type cannot be read in the browser. Send it as text or CSV.'), size: f.size };
}

/* ---------------- chat menu ---------------- */
function openChatMenu(id) {
  const c = S.chats.find(x => x.id === id); if (!c) return;
  const items = [
    [t('Rename'), async () => { const v = await askText(t('Rename'), c.title); if (v) { c.title = v.slice(0, 80); save(); renderAll(); } }],
    [c.pinned ? t('Unpin') : t('Pin'), () => { c.pinned = !c.pinned; save(); renderAll(); }],
    [t('exportChat'), () => exportChat(c)],
    [t('del'), async () => { if (await askConfirm(t('Delete {name}?', { name: c.title }))) delChat(id); }, true],
  ];
  const sheet = el('div', 'sheet');
  sheet.innerHTML = `<div class="sheet-card"><div class="sheet-head"><h2>${esc(c.title)}</h2><button class="icon-btn" data-x aria-label="Close"><svg class="ic" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div><div class="model-list"></div>
    <p class="hint">${trText(t('moveTo'))}: ${['<button class="folder-chip" data-f="">' + trText(t('noFolder')) + '</button>'].concat(S.folders.map(f => `<span class="folder-edit"><button class="folder-chip${c.folder === f.id ? ' on' : ''}" data-f="${f.id}">${esc(trText(folderLabel(f)))}</button><button class="icon-btn xs" data-rn="${f.id}" title="${esc(t('Rename'))}" aria-label="${esc(t('Rename'))}">✎</button><button class="icon-btn xs" data-df="${f.id}" title="${esc(t('del'))}" aria-label="${esc(t('del'))}">✕</button></span>`)).join(' ')}</p></div>`;
  const list = sheet.querySelector('.model-list');
  items.forEach(([label, fn, danger]) => {
    const b = el('button', 'model-row', `<span class="m-t"><b style="${danger ? 'color:var(--danger)' : ''}">${esc(label)}</b></span>`);
    b.onclick = () => { fn(); sheet.remove(); };
    list.appendChild(b);
  });
  sheet.querySelector('[data-x]').onclick = () => sheet.remove();
  sheet.onclick = (e) => { if (e.target === sheet) sheet.remove(); };
  sheet.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { c.folder = b.dataset.f || null; save(); renderAll(); sheet.remove(); });
  sheet.querySelectorAll('[data-rn]').forEach(b => b.onclick = async () => {
    const f = S.folders.find(x => x.id === b.dataset.rn);
    if (f && await renameFolder(f)) sheet.remove();
  });
  sheet.querySelectorAll('[data-df]').forEach(b => b.onclick = () => {
    const f = S.folders.find(x => x.id === b.dataset.df); if (!f) return;
    sheet.remove(); deleteFolder(f);
  });
  document.body.appendChild(sheet);
}

function exportChat(c) {
  const md = `# ${c.title}\n\n` + c.messages.map(m => `**${m.role === 'user' ? t('You') : 'Lucid'}** (${clockOf(m)})\n\n${m.content}\n`).join('\n---\n\n');
  download(`${c.title.replace(/[^\w\u0600-\u06FF -]/g, '') || 'lucid-chat'}.md`, md, 'text/markdown');
}
function download(name, text, type) {
  saveBlob(new Blob([text], { type: type || 'text/plain;charset=utf-8' }), name);
}

/* ---------------- settings UI ---------------- */
/* THE SHEET'S MOTION, ON EVERY SHEET. .modal-card carries animation:sheetUp, but a card that is built once
   and shown later has already spent that animation: the element exists, hidden, and by the time it is
   displayed the animation is over - measured on 1.10.110, Code Canvas's card reported animationName none,
   transform none and opacity 1 on its first frame, while the settings sheet (built fresh each time it is
   first opened) reported sheetUp and a transform running from translateY(24px) to 0. So the animation is
   restarted when a sheet is opened and played in reverse when it is closed, which is also the leave that
   none of the four had: they all hid themselves in one step. A person on a phone closes these with a
   thumb, and a card that vanishes is the thing he asked to stop. */
function sheetCard(el) { return el ? el.querySelector('.modal-card, .sheet-card') : null; }
function sheetIn(el) {
  const c = sheetCard(el);
  if (!c) return;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  c.style.animation = 'none';
  void c.offsetWidth;              /* force the style to be recomputed, or the restart is a no-op */
  c.style.animation = '';
}
function sheetOut(el, done) {
  const fin = () => { const c = sheetCard(el); if (c) c.style.animation = ''; if (el) el.hidden = true; if (done) done(); };
  const c = sheetCard(el);
  if (!c || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) { fin(); return; }
  c.style.animation = 'sheetDown .2s cubic-bezier(.2,.8,.2,1) both';
  c.addEventListener('animationend', fin, { once: true });
  setTimeout(() => { if (el && !el.hidden) fin(); }, 400);   /* a frame that never arrives must not trap the sheet open */
}

function openSettings(tab) {
  $('#settings').hidden = false;
  sheetIn($('#settings'));
  if (tab) switchTab(tab);
  syncSettings();
}
/* Applying a language: the document's lang and dir first, then the pack, then the render. The pack is
   a script tag, so it is fetched only when a language is actually used; English needs none. A pack
   that fails to load is not an error - every key falls back to English, which is the whole point. */
/* One selector, every language, each listed by its own display name. Built at startup and not when
   the settings panel happens to be opened: a list that is only filled on demand reads as two
   languages to anyone who never opens it. */
/* One line under the picker, for the language that is selected: a machine-written pack is not a reviewed
   one, and the person learns that while choosing rather than after the switch. Hidden, not blank, for a
   language that clears - English and Arabic keep the panel exactly as tall as it was. */
function paintLangMark() {
  const el = $('#langMark');
  if (!el) return;
  const machine = window.LUCID_MACHINE || [];
  const show = !!S.lang && S.lang !== 'en' && machine.indexOf(S.lang) >= 0;
  if (!show) { el.hidden = true; el.textContent = ''; return; }
  let text = 'Machine translated, not yet read by a speaker.';
  try { text = t('Machine translated, not yet read by a speaker.'); } catch (e) {}
  el.textContent = text;
  el.hidden = false;
}

function fillLangSelect() {
  const sl = $('#setLang');
  if (!sl) return;
  /* Built for a language, and rebuilt when that changes or when its pack lands: the group labels are
     translated strings, and the first build happens on boot before the pack script has arrived, so a
     list built once froze "Written by hand" and "Machine translation" in English inside an Arabic
     panel. The key is the language plus whether its pack is in the page yet. */
  const buildKey = S.lang + '|' + (hasPack(S.lang) ? 1 : 0);
  if (sl.dataset.full !== buildKey) {
    sl.dataset.full = buildKey;
    try { paintLangMark(); } catch (err) {}
    /* The picker must not promise what the app cannot deliver. It offered 98 languages while one
       pack existed, and picking French silently gave English. Two groups say which is which, and the
       option value is the code itself - mapping ar-EG to 'ar' here was how an Arabic choice lost its
       pack. */
    /* Only languages that have a pack. A selectable option that does nothing is worse than an
       option that is not there: it promises a translation and delivers English. The list grows on
       its own as packs land, because it is built from the declaration, not from the language table. */
    const have = window.LUCID_HAVE || ['en'];
    const machine = window.LUCID_MACHINE || [];
    const table = (window.LUCID_LANGS || [['en-US', 'English']])
      .map(l => ({ v: l[0] === 'en-US' ? 'en' : l[0], name: l[1] }));
    const NAMES = { ar: 'العربية' };
    const entry = (v) => table.find(o => o.v === v) || { v: v, name: NAMES[v] || v };
    /* Two groups, because a machine pack and a hand-written one are not the same promise. The label
       above the list is the honest part of the control: it says which is which before the pick, so a
       machine translation is never presented as a reviewed one. */
    let html = '<optgroup label="' + trText(t('Written by hand')) + '">' +
      have.map(entry).map(o => `<option value="${o.v}">${o.name}</option>`).join('') + '</optgroup>';
    if (machine.length) html += '<optgroup label="' + trText(t('Machine translation')) + '">' +
      machine.map(entry).map(o => `<option value="${o.v}">${o.name}</option>`).join('') + '</optgroup>';
    /* A stored code that neither group carries is still the language the app is running in, so it
       gets an option of its own. Without this the control shows nothing at all and the person cannot
       tell which language they are in, let alone change it. */
    if (S.lang && have.indexOf(S.lang) < 0 && machine.indexOf(S.lang) < 0) {
      const o = entry(S.lang);
      html = `<option value="${o.v}">${o.name}</option>` + html;
    }
  /* No "Follow the phone" row: the opening language is a fixed default and nothing here reads the
     device (his rule, 2026-12-25). The list is the way to change it. */
  sl.innerHTML = html;
  /* The same list, in the sidebar footer. Built here so the two controls cannot drift: one list, one
     set of packs, one promise. */
  const q = $('#langQuick');
  if (q) { q.innerHTML = html; q.value = S.lang; }
  }
  sl.value = S.lang;
}

function applyLang(code, done) {
  /* One path: the code is the language. The app no longer has a mode that follows the device, so
     'auto' is not a value this function can be given, and a caller that passes one gets the default. */
  S.lang = code && code !== 'auto' ? code : DEFAULT_LANG;
  /* A pick in this page is the newest word on the language, so this page's write must not be turned
     back into whatever the store held a moment ago (langChangedElsewhere would do exactly that). */
  langSeen = { lang: S.langAuto ? null : S.lang, auto: !!S.langAuto };
  try { saveNow(); } catch (e) {}
  const rtl = /^(ar|fa|he|ur|ps|sd|ug|ku|yi)(-|$)/i.test(S.lang);
  document.documentElement.lang = S.lang;
  document.documentElement.dir = rtl ? 'rtl' : 'ltr';
  packEntries.delete(S.lang); packSubs.delete(S.lang);
  /* Placeholders are set from data-i18n-ph, and a pack that arrives after the first paint left the
     composer reading "Message Lucid…" in an Arabic interface. Re-apply them with the pack in hand. */
  const finish = () => {
    /* Each step guards itself. One throw in renderAll() used to take the text pass after it with it, which is
       how a label stayed English after a switch while a later theme pass translated it. */
    try { renderAll(); } catch (e) {}
    /* The pack arrives after the first paint, and the strings that live in the markup are only re-applied by a
       [data-i18n] pass - which the Arabic path never ran, because the DOM translator returns early on an Arabic
       page. Without this, a node keyed after the first paint (the desktop title bar's credit mark) keeps its
       English text for the life of the page. Guarded by hasPack so a language with no pack is not wrapped in
       isolation marks for nothing. */
    try {
      if (S.lang === 'en' || hasPack(S.lang)) $$('[data-i18n]').forEach(n => { n.textContent = trText(t(n.dataset.i18n)); });
      $$('[data-i18n-ph]').forEach(n => { n.placeholder = phFit(n, trText(t(n.dataset.i18nPh))); });
    } catch (e) {}
    try { syncSettings(); startTranslator(); } catch (e) {}
    if (done) done();
  };
  if (S.lang === 'en' || (window.LUCIDTR && window.LUCIDTR[S.lang])) { finish(); return; }
  const v = (document.querySelector('meta[name=lucid-build]') || {}).content || 'v73';
  const el = document.createElement('script');
  el.src = 'i18n/' + S.lang + '.js?v=' + v;
  el.onload = finish; el.onerror = finish;
  document.head.appendChild(el);
}

function switchTab(name) {
  $$('#settingsTabs .tab').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  $$('.tab-body').forEach(p => p.hidden = p.dataset.panel !== name);
  if (name === 'appearance') renderAnims();
  if (name === 'voice') renderVoices();
  /* the panel lives in the settings-init scope, the tab switcher does not: reach it through window,
     otherwise opening the tab shows whatever was true when the page loaded. */
  if (name === 'data' && typeof window.renderMemory === 'function') window.renderMemory();
}
/* ---------------- the voice picker ----------------
   The eight voices LUCID can speak with. The ids are the engine's own names, because a name the engine does
   not know falls through to the next model and the person would be choosing a label that does nothing. The
   Arabic and English names and the one-line descriptions are what a person reads in settings, and they are
   the same words he was shown when he picked "the choice belongs in settings" rather than one voice.
   The preview line is the line he approved, unchanged, and it is identical for every voice: eight clips of
   eight different lines cannot be compared, and he is judging the voice, not the sentence. */
const VOICES = [
  { id: 'Kore',          ar: 'كوري',    en: 'Kore',          dAr: 'صوت سيدة واثقة، مباشرة - الصوت الحالي.',        dEn: 'Confident female, direct - the current voice.' },
  { id: 'Zubenelgenubi', ar: 'زوبين',   en: 'Zubenelgenubi', dAr: 'صوت رجل هادئ، كصديق يجيب على الهاتف.', dEn: 'Casual male, like a friend answering the phone.' },
  { id: 'Achird',        ar: 'أتشيرد',  en: 'Achird',        dAr: 'صوت رجل ودود ودافئ.',                        dEn: 'Friendly male, warm and approachable.' },
  { id: 'Fenrir',        ar: 'فينرير',  en: 'Fenrir',        dAr: 'صوت شب سريع ومتحمس.',                          dEn: 'Young male, quick and lively.' },
  { id: 'Gacrux',        ar: 'جاكروكس', en: 'Gacrux',        dAr: 'صوت رجل كبير، أهدأ وأعمق، يشرح وهو مطمئن.',   dEn: 'Mature male, slower and lower.' },
  { id: 'Aoede',         ar: 'أويدي',   en: 'Aoede',         dAr: 'صوت سيدة هادئة، خفيف ومريح.',                    dEn: 'Relaxed female, light and easy.' },
  { id: 'Leda',          ar: 'ليدا',    en: 'Leda',          dAr: 'صوت بنت صغيرة، مرح.',                          dEn: 'Young female, playful.' },
  { id: 'Zephyr',        ar: 'زفير',    en: 'Zephyr',        dAr: 'صوت سيدة مشرقة، فيه طاقة بلا مبالغة.',         dEn: 'Bright female, energetic without being chirpy.' }
];
const VOICE_LINE = 'أنا لوسيد. قولي عايز تعمل ايه وأنا أعمله معاك.';
function voiceIsAr() { try { return /^ar/i.test(String(document.documentElement.lang || S.lang || '')); } catch (e) { return false; } }
function voiceChosen() { const v = S.voice; return VOICES.some(x => x.id === v) ? v : ''; }
/* An unset choice sends nothing, so a build that has never been to settings asks the worker for exactly
   what it asked for before this screen existed. That is what keeps the current voice the current voice. */
function voiceParam() { const v = voiceChosen(); return v ? '&voice=' + encodeURIComponent(v) : ''; }
let voicePreviewEl = null;
async function previewVoice(id, btn) {
  const ar = voiceIsAr();
  const old = btn && btn.textContent;
  if (btn) { btn.disabled = true; btn.textContent = '…'; }
  try {
    const r = await fetch(apiUrl('/api/tts?lang=ar&text=' + encodeURIComponent(VOICE_LINE) + '&voice=' + encodeURIComponent(id)));
    if (!r.ok) throw new Error('tts ' + r.status);
    const blob = await r.blob();
    if (!/audio/.test(blob.type) || blob.size < 500) throw new Error('not audio');
    const url = URL.createObjectURL(blob);
    if (!voicePreviewEl) voicePreviewEl = new Audio();
    voicePreviewEl.pause();
    voicePreviewEl.src = url;
    await voicePreviewEl.play().catch(() => { throw new Error('audio did not start'); });
  } catch (e) {
    toast(ar ? 'لا أستطيع تشغيل العينة الآن' : 'Could not play that preview');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = old; }
  }
}
function renderVoices() {
  const box = $('#voiceList');
  if (!box) return;
  const ar = voiceIsAr();
  const chosen = voiceChosen();
  box.innerHTML = '';
  VOICES.forEach((v) => {
    const row = document.createElement('div');
    row.className = 'voice-row' + (v.id === chosen ? ' on' : '');
    // NOT role="button". A button's descendants are presentational, so carrying the role here flattened the
    // two real controls inside it out of the accessibility tree: uiautomator on the phone showed one node
    // holding the whole card and no node for Preview or Choose, which is also why a gate could not name the
    // control a tap reached. The row stays tappable (below); the named controls are the two pills.
    const name = document.createElement('span'); name.className = 'voice-name';
    name.textContent = ar ? v.ar : v.en;
    const desc = document.createElement('span'); desc.className = 'voice-desc';
    desc.textContent = ar ? v.dAr : v.dEn;
    const pick = document.createElement('button'); pick.type = 'button'; pick.className = 'voice-pick';
    pick.textContent = v.id === chosen ? (ar ? 'مختار' : 'Selected') : (ar ? 'اختار' : 'Choose');
    pick.setAttribute('aria-label', (ar ? 'اختار الصوت ' : 'Choose voice ') + (ar ? v.ar : v.en));
    pick.onclick = (e) => { e.stopPropagation(); S.voice = v.id; save(); renderVoices(); };
    const play = document.createElement('button'); play.type = 'button'; play.className = 'voice-play';
    play.textContent = ar ? 'اسمع' : 'Preview';
    play.setAttribute('aria-label', (ar ? 'اسمع الصوت ' : 'Preview voice ') + (ar ? v.ar : v.en));
    play.onclick = (e) => { e.stopPropagation(); previewVoice(v.id, play); };
    const text = document.createElement('div'); text.className = 'voice-text';
    text.appendChild(name); text.appendChild(desc);
    const acts = document.createElement('div'); acts.className = 'voice-acts';
    acts.appendChild(play); acts.appendChild(pick);
    row.appendChild(text); row.appendChild(acts);
    // The row is drawn as a button - cursor:pointer, role="button", tabIndex 0 - and until now it did
    // nothing when tapped, because only the two pills inside it had handlers. A person taps the card, not
    // the word inside it, and a card that ignores the tap reads as a broken screen. Tapping the row picks
    // that voice, exactly as the Choose pill does, and the pills keep their own handlers and stopPropagation.
    row.onclick = () => { S.voice = v.id; save(); renderVoices(); };
    box.appendChild(row);
  });
}
window.renderVoices = renderVoices;

function syncSettings() {
  fillLangSelect();
  $('#setName').value = S.name || '';
  $('#setTheme').value = S.theme;
  $('#setFont').value = S.font;
  /* The colour row is its own module now (theme/accent-row.js): it owns the palettes and its own saved key,
     so this only marks the plain swatches if a build still has them. */
  const _acc = $('#accents');
  if (_acc) $$('#accents button').forEach(b => b.classList.toggle('on', b.dataset.accent === S.accent));
  /* The list is drawn from the saved choice every time settings opens, so it cannot show a voice that
     was picked on another device or in an earlier session. */
  renderVoices();
}

/* The order and the English source only: labels are resolved with t() where they are drawn, because
   a name resolved here would freeze the language at whatever was stored on the first load. */
const ANIMS_KEYS = ['ball', 'bounce', 'pulse', 'typing', 'orbit', 'wave', 'glow'];
const ANIMS_EN = { ball: 'Playful orb', bounce: 'Bouncing dots', pulse: 'Pulse', typing: 'Typing', orbit: 'Orbit', wave: 'Wave', glow: 'Glow' };
const ANIMS = { map(fn) { return ANIMS_KEYS.map(k => fn([k, t(ANIMS_EN[k])])); }, forEach(fn) { ANIMS_KEYS.forEach(k => fn([k, t(ANIMS_EN[k])])); } };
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

/* ---------------- voice ---------------- */
let voiceOn = false, voiceMuted = false, lastVoiceReply = '';
let callStream = null, callCtx = null, callAn = null, callTimer = null, callRec = null, callChunks = [];
let lastHeardText = '';
let callState = 'idle', heard = false, lastLoud = 0, recStart = 0, noise = 0.01, calib = 0, calibN = 0, loudRun = 0, speakLoud = 0, ttsAudio = null;
/* One record per turn, so a gate can be argued from what the phone actually did rather than from a
   number I typed into a report: when the recording stopped, when the last speech sample was, when the
   first sound of the reply came out, what bitrate the recorder really chose, and whether the reply
   started speaking from a clause (a partial) or waited for a whole sentence. */
let turnRec = null; const voiceTurns = [];
function turnOpen(rec) {
  if (turnRec) turnClose();
  turnRec = { recStart: recStart, stopAt: 0, heardAt: 0, firstSoundAt: 0, bitrate: null, mime: '', blobBytes: 0, recordedMs: 0, text: '', sttMs: 0, sttVia: '', firstCut: '', regenerated: false, segments: 0 };
  try { turnRec.bitrate = rec && rec.audioBitsPerSecond ? Number(rec.audioBitsPerSecond) : null; } catch (e) {}
  return turnRec;
}
function turnClose() {
  const t = turnRec; turnRec = null;
  if (!t) return null;
  voiceTurns.push(t);
  if (voiceTurns.length > 20) voiceTurns.shift();
  return t;
}
function markFirstSound() {
  if (turnRec && !turnRec.firstSoundAt) turnRec.firstSoundAt = Date.now();
}
/* The gate the voice loop has to clear, written as one pure function so it can be run against a list
   of turns without a phone: stop-to-sound p90, the fraction of turns that answered from a partial
   without regenerating it, and a bitrate on every turn (a guess is not a measurement). */
function voiceGate(turns, opt) {
  const o = opt || {};
  const floor = o.partialFloor == null ? 0.5 : o.partialFloor;
  const p90Max = o.stopToSoundP90Max == null ? 1200 : o.stopToSoundP90Max;
  const maxCap = o.stopToSoundMaxCap == null ? 2500 : o.stopToSoundMaxCap;
  const t = (turns || []).filter(x => x && x.stopAt && x.text);
  const bad = [];
  if (!t.length) return { ok: false, bad: ['no turns recorded'], n: 0, stopToSoundP90: null, stopToSoundMax: null, partialFraction: 0 };
  const noRate = t.filter(x => !x.bitrate).length;
  if (noRate) bad.push(noRate + ' turn(s) with no recorder bitrate');
  const noSound = t.filter(x => !x.firstSoundAt).length;
  if (noSound) bad.push(noSound + ' turn(s) with no sound at all');
  const lat = t.filter(x => x.firstSoundAt).map(x => x.firstSoundAt - x.stopAt).sort((a, b) => a - b);
  const p90 = lat.length ? lat[Math.min(lat.length - 1, Math.ceil(lat.length * 0.9) - 1)] : null;
  if (p90 != null && p90 > p90Max) bad.push('stop-to-sound p90 ' + p90 + ' ms over ' + p90Max);
  /* p90 alone lets one terrible turn through: nine fast turns and one five-second wait still puts the
     fifth percentile well under the ceiling, and the turn he remembers is the five-second one. */
  const worst = lat.length ? lat[lat.length - 1] : null;
  if (worst != null && worst > maxCap) bad.push('stop-to-sound worst case ' + worst + ' ms over ' + maxCap);
  const partial = t.filter(x => x.firstCut === 'clause' && !x.regenerated).length;
  const frac = partial / t.length;
  if (frac < floor) bad.push('partial-answer fraction ' + frac.toFixed(2) + ' under floor ' + floor);
  const regen = t.filter(x => x.regenerated).length;
  if (regen) bad.push(regen + ' turn(s) regenerated a segment');
  return { ok: bad.length === 0, bad: bad, n: t.length, stopToSoundP90: p90, stopToSoundMax: lat.length ? lat[lat.length - 1] : null, partialFraction: frac };
}
window.__lucidVoiceTurns = () => voiceTurns.slice();
window.__lucidVoiceGate = (opt) => voiceGate(voiceTurns, opt);

const hasArabic = (s) => /[\u0600-\u06FF]/.test(s);
/* ---------------- the language comes from what he says ----------------
   Nobody should have to pick a language before talking. Script ranges are counted, because a script
   is evidence where a language is not: any Arabic-script sentence is answered in Arabic, and Arabic
   carrying English technical words stays Arabic. A sentence with too little to decide on - "ok",
   "?" , a number - returns null so the caller can ask instead of guessing wrong. */
const SCRIPTS = [
  ['ar', /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/g],
  ['ru', /[\u0400-\u04FF]/g], ['el', /[\u0370-\u03FF]/g], ['he', /[\u0590-\u05FF]/g],
  ['hi', /[\u0900-\u097F]/g], ['bn', /[\u0980-\u09FF]/g], ['ta', /[\u0B80-\u0BFF]/g],
  ['te', /[\u0C00-\u0C7F]/g], ['th', /[\u0E00-\u0E7F]/g], ['ka', /[\u10A0-\u10FF]/g],
  ['hy', /[\u0530-\u058F]/g], ['zh', /[\u4E00-\u9FFF]/g], ['ja', /[\u3040-\u30FF]/g],
  ['ko', /[\uAC00-\uD7AF]/g], ['am', /[\u1200-\u137F]/g], ['my', /[\u1000-\u109F]/g],
  ['km', /[\u1780-\u17FF]/g], ['si', /[\u0D80-\u0DFF]/g], ['lo', /[\u0E80-\u0EFF]/g]
];
const LATIN_WORD = /[A-Za-z\u00C0-\u024F]/g;
function wordScript(w) {
  let best = null, bestN = 0;
  const nL = (w.match(LATIN_WORD) || []).length;
  if (nL > bestN) { best = 'en'; bestN = nL; }
  for (const [code, re] of SCRIPTS) { const n = (w.match(re) || []).length; if (n > bestN) { best = code; bestN = n; } }
  return best;
}
/* Decided by words, not by letters. A sentence whose words are overwhelmingly Latin is English
   no matter what it quotes - "change the title to أهلاً" is an English instruction. An Arabic
   instruction carrying English technical words stays Arabic, because the Arabic words still
   carry the sentence. Letters only break ties inside a word. Too little to decide (a single word,
   a number, an even split) returns null, so the caller asks instead of guessing wrong. */
/* Arabizi: Arabic written in Latin letters with digits, which is what a recogniser returns when it
   transcribes Arabic as English. "3ayez a3mel safha" is Arabic whatever the letters say. A token
   only counts when a digit 2-9 sits inside or at the edge of letters, and never when it is a real
   technical token - otherwise "render the h264 stream at 4k" would answer in Arabic. */
const ARABIZI_TECH = new Set(['mp3', 'mp4', 'h264', 'h265', 'x264', 'x265', 'aac', 'av1', 'vp9', 'hevc',
  '4k', '8k', '5k', '3d', '2d', '4g', '5g', '2g', 's3', 'b2b', '2fa', 'gpt4', 'gpt3', 'h100', 'a100',
  '720p', '1080p', '2160p', '3d', 'b2c', 'o2', 'co2', 'h2o', 's2', 'a4', 'a3']);
const ARABIZI_WORDS = new Set(['eh', 'ya', 'ana', 'enta', 'msh', 'feha', 'safha', 'zorar', 'mawdo3',
  'khalas', 'aywa', 'deh', 'keda', 'leh', 'ely', 'bt3ml', 'zwy', 'm4', 'law', 'bas', 'howa', 'heya']);
const EN_COMMON = new Set(['the', 'a', 'an', 'and', 'or', 'but', 'is', 'are', 'was', 'were', 'be', 'been',
  'to', 'of', 'in', 'on', 'at', 'for', 'with', 'from', 'this', 'that', 'these', 'those', 'it', 'its',
  'i', 'you', 'he', 'she', 'we', 'they', 'my', 'your', 'our', 'their', 'what', 'how', 'why', 'when',
  'where', 'can', 'could', 'should', 'would', 'will', 'do', 'does', 'did', 'not', 'no', 'yes', 'please',
  'make', 'add', 'render', 'change', 'show', 'use', 'need', 'want', 'build', 'page', 'button', 'text',
  'stream', 'player', 'bucket', 'screen', 'pricing', 'toggle', 'hero', 'form', 'signup', 'title']);
function isArabiziToken(w) {
  const t = String(w).toLowerCase();
  if (ARABIZI_TECH.has(t)) return false;
  if (ARABIZI_WORDS.has(t)) return true;
  if (!/[a-z]/.test(t) || !/[2-9]/.test(t)) return false;
  return /(^[2-9]+[a-z])|([a-z][2-9])|([2-9][a-z])/.test(t);
}
function looksArabizi(words) {
  let arabizi = 0, english = 0;
  for (const w of words) {
    const t = String(w).toLowerCase();
    if (isArabiziToken(t)) arabizi++;
    else if (EN_COMMON.has(t)) english++;
  }
  if (!arabizi) return false;
  if (arabizi < 2 && words.length > 3) return false;   // one stray token cannot flip a sentence
  if (english >= Math.max(2, words.length * 0.4)) return false;  // mostly common English: stay English
  return true;
}
function detectLang(text) {
  const words = String(text || '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const counts = {};
  let total = 0;
  for (const w of words) {
    if (!/\p{L}/u.test(w)) continue;
    const sc = wordScript(w);
    if (!sc) continue;
    counts[sc] = (counts[sc] || 0) + 1; total++;
  }
  if (!total) return null;
  const ranked = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const top = ranked[0][0], n = ranked[0][1], second = ranked[1] ? ranked[1][1] : 0;
  if (top === 'en' && looksArabizi(words)) return 'ar';
  if (n < 2) return null;              // one word is not a language
  if (n === second) return null;       // an even split is not a decision
  if (n < total * 0.4) return null;    // no clear winner
  return top;
}
window.__detectLang = detectLang;
/* Test hook only: lets a headless run end an utterance without a microphone. */
window.__finishUtterance = () => finishUtterance();
function langForScript(d) {
  const hit = (window.LUCID_LANGS || []).find(l => String(l[0]).slice(0, 2) === d);
  return hit ? hit[0] : d;
}
function speechLang(text) {
  if (S.reply && S.reply !== 'auto') return S.reply;
  const d = detectLang(text);
  if (d) return langForScript(d);
  if (window.__callLang) return langForScript(window.__callLang);
  return isAr() ? 'ar-EG' : 'en-US';
}
function syncCallLangLabel() {
  const lc = $('#vcLang'); if (!lc) return;
  const fixed = !!(S.reply && S.reply !== 'auto');
  /* In auto the label still shows the language being heard right now, so a switch is visible;
     the data flag says whether the language is a pick or detection. */
  lc.textContent = fixed ? S.reply.slice(0, 2).toUpperCase() : (window.__callLang ? String(window.__callLang).slice(0, 2).toUpperCase() : t('Auto'));
  lc.dataset.override = fixed ? '1' : '0';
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
  window.__callLang = (S.reply && S.reply !== 'auto') ? S.reply.slice(0, 2) : (isAr() ? 'ar' : S.lang === 'en' ? 'en' : S.lang.slice(0, 2));
  syncCallLangLabel();
  $('#voice').hidden = false; $('#voiceTranscript').textContent = '';
  callCtx = window.__preCtx || new (window.AudioContext || window.webkitAudioContext)(); window.__preCtx = null;
  try { await Promise.race([callCtx.resume(), new Promise(r => setTimeout(r, 1500))]); } catch (e) {}
  audioSelfTest(callCtx);
  /* The playback context is created here, inside the tap that started the call: a context created
     later, when the first chunk of audio arrives, is outside the gesture and phones keep it suspended. */
  ttsAudioCtx();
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
    if (callState === 'speak') {
      /* Interruption. A person does not wait politely for the other one to finish a paragraph, so
         if he starts talking Lucid stops mid-sentence and listens. Echo cancellation keeps Lucid's
         own voice out of the measurement, and it takes 300 ms of him to be sure. */
      if (rms > Math.max(0.05, noise * 3.5)) { if (++speakLoud >= 6) { speakLoud = 0; stopSpeaking(); vqItems.length = 0; beginListen(); } }
      else speakLoud = 0;
      return;
    }
    if (callState !== 'listen') return;
    if (calibN < 10) { calib += rms; calibN++; noise = Math.max(0.008, calib / calibN); return; }
    const thr = Math.max(0.03, noise * 3.2);
    const now = Date.now();
    if (rms > thr) { loudRun++; lastLoud = now; if (loudRun >= 3) heard = true; } else loudRun = 0;
    if (heard && now - lastLoud > endTurnMs()) finishUtterance();
    else if (!heard && now - recStart > 12000) beginListen();
  }, 50);
  beginListen();
}
/* How long a pause has to be before it counts as the end of what he said. A flat 1100 ms was the
   dead air at the start of every reply, and it is the wrong shape: in a quiet room a short pause is
   already the end of the sentence, and only in a noisy one is a short pause indistinguishable from a
   lull in the background. So the rule follows the calibrated noise floor.
   450/800/1200 became 350/550/800 once barge-in was confirmed: the reason to wait so long was that a
   premature end was unrecoverable, and now he can talk over the reply and it stops. The quiet-room
   case moves least on purpose - there the risk was always him pausing mid-sentence, not noise. */
function endTurnMs() { return noise < 0.02 ? 350 : noise < 0.05 ? 550 : 800; }
/* Where to cut the reply for the voice. A sentence end always wins. Before anything has been spoken
   the first cut may also be a clause, so the first audio starts sooner than a whole sentence. */
function nextCut(clean, from, first) {
  const endCh = (ch) => ch === '.' || ch === '!' || ch === '?' || ch === '\u061F' || ch === '\n';
  const clauseCh = (ch) => ch === ',' || ch === '\u060C' || ch === ';' || ch === ':';
  /* The first cut is the earliest one that is still worth a voice request: a bare "Sure." would spend
     one of the three free requests a minute on two words, so a short opener joins the next sentence. */
  if (first) {
    for (let i = from + 25; i < clean.length; i++) if (endCh(clean[i])) return i + 1;
    for (let i = from + 40; i < clean.length; i++) if (clauseCh(clean[i])) return i + 1;
    return 0;
  }
  let cut = 0;
  for (let i = from; i < clean.length; i++) if (endCh(clean[i])) cut = i + 1;
  return cut;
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
async function sttRequest(b64, lang, mime) {
  const t0 = Date.now();
  try {
    const body = lang ? { audio: b64, lang } : { audio: b64 };
    if (mime) body.mime = String(mime).split(';')[0];
    const r = await fetch(apiUrl('/api/stt'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = r.ok ? await r.json() : {};
    /* Which recogniser answered is part of the record: a turn that fell back is a different turn. */
    return { text: String(j.text || '').trim(), via: String(j.via || ''), ms: Date.now() - t0 };
  } catch (e) { return { text: '', via: '', ms: Date.now() - t0 }; }
}
function finishUtterance() {
  if (callState !== 'listen') return;
  setCall('think', t('waitReply'));
  const rec = callRec;
  turnOpen(rec);
  turnRec.stopAt = Date.now(); turnRec.heardAt = lastLoud;
  rec.onstop = async () => {
    const blob = new Blob(callChunks, { type: rec.mimeType || 'audio/webm' });
    callChunks = [];
    if (turnRec) { turnRec.blobBytes = blob.size; turnRec.mime = blob.type; turnRec.recordedMs = Date.now() - turnRec.recStart; }
    /* No speech, no upload. A turn that never crossed the calibrated floor costs a request on the free
       tier and can only come back empty, so it is dropped here rather than at the recogniser. The
       record keeps the dropped turn with no text, and the gate ignores turns that heard nothing. */
    if (!heard || (turnRec && turnRec.recordedMs < 300)) {
      if (turnRec) { turnRec.dropped = 'no speech'; turnClose(); }
      if (voiceOn) beginListen();
      return;
    }
    try {
      const b64 = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.readAsDataURL(blob); });
      /* With no override the language is not sent at all, so the recogniser detects it on the
         sentence being spoken now instead of the one before it: the first sentence of a call used
         to be forced into the language of the screen. An override still pins it. */
      const override = (S.reply && S.reply !== 'auto') ? S.reply.slice(0, 2) : null;
      let res = await sttRequest(b64, override, blob.type);
      let text = res.text;
      if (!override && text.length < 2) {
        const hint = detectLang(lastHeardText) || window.__callLang || (isAr() ? 'ar' : 'en');
        res = await sttRequest(b64, hint, blob.type); text = res.text;
      }
      if (turnRec) { turnRec.text = text; turnRec.sttMs = res.ms; turnRec.sttVia = res.via; }
      if (!voiceOn) return;
      if (text.length < 2) { beginListen(); return; }
      $('#voiceTranscript').textContent = text;
      lastHeardText = text;
      /* The reply follows the sentence, not the setting: a call that starts in English and switches
         to Arabic answers the Arabic sentence in Arabic. */
      { const d = (S.reply && S.reply !== 'auto') ? null : detectLang(text);
        if (d) { window.__callLang = d; syncCallLangLabel(); } }
      await handleVoiceTurn(text);
    } catch (e) { if (voiceOn) beginListen(); }
  };
  try { rec.stop(); } catch (e) { beginListen(); }
}
/* ---- speaking a reply while it is still being written ----
   A call is only natural if the answer starts quickly, so the reply is cut at sentence boundaries
   and each sentence is fetched and played while the model writes the next one. One queue, one
   voice run id, so an interruption stops everything at once. */
let vqItems = [], vqBusy = false, vqSent = 0, vqRun = 0;
function voiceClean(t) { return String(t || '').replace(/```[\s\S]*?```/g, ' ').replace(/https?:\/\/\S+/g, '').replace(/[*#`>_\[\]]/g, '').replace(/\s+/g, ' '); }
function voiceQReset() { vqItems = []; vqBusy = false; vqSent = 0; vqRun = ++ttsRun; window.__voiceFirst = false; stopSpeaking(); }
function voiceFeed(acc) {
  if (!voiceOn || voiceMuted) return;
  if (acc) window.__voiceFirst = true;
  const clean = voiceClean(acc);
  /* Sentence ends only, except for the very first cut: that one may be a clause, because the first
     audio is what a person is waiting for. Later clauses are never cut, since Arabic prose is full of
     commas and cutting there made the speech choppy and spent a voice request per clause. */
  const cut = nextCut(clean, vqSent, vqSent === 0);
  if (cut <= vqSent) return;
  const seg = clean.slice(vqSent, cut).trim();
  vqSent = cut;
  /* The first cut of a turn is the one that decides how soon he hears anything, so record whether it
     was a whole sentence or a clause spoken before the sentence was finished. */
  if (turnRec && !turnRec.firstCut) turnRec.firstCut = /[.!?\u061F\n]$/.test(seg) ? 'sentence' : 'clause';
  if (seg.length > 1) { vqItems.push(seg); if (turnRec) turnRec.segments++; voiceQPump(); }
}
function voiceFlush() {
  const c = activeChat();
  const last = c && [...c.messages].reverse().find(m => m.role === 'assistant');
  const clean = voiceClean(last && last.content);
  const rest = clean.slice(vqSent).trim();
  vqSent = clean.length;
  if (rest.length > 1) { vqItems.push(rest); voiceQPump(); }
}
async function voiceQPump() {
  if (vqBusy || !voiceOn) return;
  vqBusy = true;
  try {
    while (vqItems.length && voiceOn) {
      const seg = vqItems.shift();
      setCall('speak', t('speaking'));
      const lang = speechLang(seg);
      /* Fetch the next sentence while this one is playing. Synthesis is 2.6 s for a short Arabic
         sentence, so starting it after the previous one finishes is most of the gap between them. */
      if (vqItems.length) { const nx = vqItems[0]; ttsFetch(nx, speechLang(nx).slice(0, 2)); }
      try { await playChunk(seg, lang.slice(0, 2), vqRun); }
      catch (e) {
        if (vqRun !== ttsRun || !voiceOn) break;
        window.__tts && window.__tts.push('server-fail');
        if (pickVoice(lang)) await speakNative(seg, lang);
      }
    }
  } finally { vqBusy = false; }
}
async function voiceQWait() {
  const started = Date.now();
  while ((vqBusy || vqItems.length) && voiceOn && Date.now() - started < 60000) {
    await new Promise(r => setTimeout(r, 120));
  }
}
/* Speech proof for a device run: a 200 from /api/tts says the route answered, not that anything
   was heard. This plays a real clip through the same audio stack the call uses and samples the
   output, so the answer is "sound came out" or "it did not". It also asks the native bridge whether
   Android's mixer has audio active, because a silent WebView can still decode happily.
   Test hook only: nothing calls this unless a device gate asks for it. */
window.__probeTTS = async function (text, lang) {
  const out = { ok: false, peak: 0, loudFrames: 0, frames: 0, audioActive: null, why: '' };
  try {
    const say = String(text || 'اختبار الصوت').slice(0, 80);
    const L = String(lang || 'ar-EG').slice(0, 2);
    const r = await fetch(apiUrl('/api/tts?lang=' + encodeURIComponent(L) + '&text=' + encodeURIComponent(say)));
    if (!r.ok) { out.why = 'tts ' + r.status; return out; }
    const buf = await r.arrayBuffer();
    if (!buf || buf.byteLength < 500) { out.why = 'short clip ' + (buf ? buf.byteLength : 0); return out; }
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    try { await ctx.resume(); } catch (e) {}
    const audio = await ctx.decodeAudioData(buf.slice(0));
    const src = ctx.createBufferSource();
    src.buffer = audio;
    const an = ctx.createAnalyser();
    an.fftSize = 2048;
    src.connect(an); an.connect(ctx.destination);
    const data = new Float32Array(an.fftSize);
    src.start();
    await new Promise((res) => {
      const t0 = Date.now();
      const tick = () => {
        an.getFloatTimeDomainData(data);
        let peak = 0;
        for (let i = 0; i < data.length; i++) { const v = Math.abs(data[i]); if (v > peak) peak = v; }
        out.frames++;
        if (peak > out.peak) out.peak = peak;
        if (peak > 0.02) out.loudFrames++;
        if (Date.now() - t0 > Math.min(4000, audio.duration * 1000 + 600)) { res(); return; }
        setTimeout(tick, 50);
      };
      tick();
    });
    try { if (window.LucidAndroid && window.LucidAndroid.audioActive) out.audioActive = !!window.LucidAndroid.audioActive(); } catch (e) {}
    out.ok = out.peak > 0.02 && out.loudFrames >= 3;
    try { ctx.close(); } catch (e) {}
    return out;
  } catch (e) { out.why = String(e && e.message || e); return out; }
};
async function handleVoiceTurn(text) {
  voiceQReset();
  window.__voiceSink = voiceFeed;
  /* A person waiting through silence hangs up. Thinking takes time now (a call is allowed a reasoning
     budget), so the wait is covered by one short spoken line in the language of the turn instead of a
     dead line. It is said only if the answer itself has not started inside 1.5s, and the answer follows
     it in the same speech queue, so the bridge is never spoken over the reply. */
  const bridgeAr = /[\u0600-\u06FF]/.test(String(text || ''));
  const bridge = setTimeout(() => {
    if (!voiceOn || voiceMuted || window.__voiceFirst) return;
    vqItems.push(bridgeAr ? 'ثانية واحدة.' : 'One second.');
    voiceQPump();
  }, 1500);
  try { await sendMessage(text); } finally { clearTimeout(bridge); window.__voiceSink = null; }
  if (!voiceOn) return;
  const c = activeChat();
  const last = c && [...c.messages].reverse().find(m => m.role === 'assistant');
  if (!last || !last.content) { beginListen(); return; }
  lastVoiceReply = last.content;
  $('#voiceTranscript').textContent = last.content.replace(/[*#`>_]/g, '').slice(0, 300);
  if (voiceMuted) { vqItems.length = 0; beginListen(); return; }
  voiceFlush();
  await voiceQWait();
  if (voiceOn) beginListen();
}
let ttsEl = null, ttsRun = 0;
function audioSelfTest(ctx) {
  /* short soft two-note chime so the user knows sound works; warns when the browser keeps audio blocked */
  try {
    if (ctx.state !== 'running') { toast(t('Sound is blocked. Tap the screen and try again')); window.__audioBlocked = true; return; }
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
const ttsCache = new Map();
function ttsFetch(txt, lang) {
  const k = lang + '\u0000' + txt;
  if (!ttsCache.has(k)) {
    const p = fetch(apiUrl('/api/tts?lang=' + encodeURIComponent(lang) + '&text=' + encodeURIComponent(txt) + voiceParam()))
      .then((r) => { if (!r.ok) throw new Error('tts ' + r.status); return r.blob(); });
    p.catch(() => ttsCache.delete(k));
    ttsCache.set(k, p);
    if (ttsCache.size > 6) ttsCache.delete(ttsCache.keys().next().value);
  }
  return ttsCache.get(k);
}
/* ---- playing the voice as it arrives ----
   The one-shot request returns the sentence only once it is finished: first byte and total time were
   the same number, so nothing could start early. The worker can stream the same audio now (raw PCM,
   24 kHz mono), so this schedules each chunk on a running audio context the moment it lands. If the
   stream fails for any reason - no body, no Web Audio, a cancelled turn - the caller falls straight
   through to the one-shot path below, so the worst case is the wait we already had. */
let ttsCtx = null, ttsNodes = [], ttsNext = 0;
function ttsAudioCtx() {
  const C = window.AudioContext || window.webkitAudioContext;
  if (!C) return null;
  if (!ttsCtx) ttsCtx = new C();
  if (ttsCtx.state === 'suspended') { try { ttsCtx.resume(); } catch (e) {} }
  return ttsCtx;
}
function ttsSchedule(ctx, pcm, rate) {
  const n = Math.floor(pcm.length / 2);
  if (!n) return;
  const f = new Float32Array(n);
  const dv = new DataView(pcm.buffer, pcm.byteOffset, n * 2);
  for (let i = 0; i < n; i++) f[i] = dv.getInt16(i * 2, true) / 32768;
  const buf = ctx.createBuffer(1, n, rate);
  if (buf.copyToChannel) buf.copyToChannel(f, 0); else buf.getChannelData(0).set(f);
  const src = ctx.createBufferSource();
  src.buffer = buf; src.connect(ctx.destination);
  const at = Math.max(ttsNext, ctx.currentTime + 0.03);
  src.start(at); ttsNext = at + buf.duration;
  ttsNodes.push(src);
  src.onended = () => { ttsNodes = ttsNodes.filter(x => x !== src); };
}
function stopStream() {
  for (const n of ttsNodes) { try { n.stop(); } catch (e) {} }
  ttsNodes = []; ttsNext = 0;
}
async function playStream(txt, lang, run) {
  const ctx = ttsAudioCtx();
  if (!ctx || !window.fetch) return false;
  const u = apiUrl('/api/tts?stream=1&lang=' + encodeURIComponent(lang) + '&text=' + encodeURIComponent(txt) + voiceParam());
  const r = await fetch(u);
  if (!r.ok || !r.body || !r.body.getReader) return false;
  const ct = r.headers.get('content-type') || '';
  /* The response says which model answered (x-lucid-tts) and in what form (the content type), so a
     fall-through to a slower model is visible in the call log instead of only felt as a long wait. */
  const which = r.headers.get('x-lucid-tts') || '';
  window.__tts && window.__tts.push('voice ' + which + ' ' + ct);
  /* The model emits raw 16-bit mono PCM, and the sample rate is in the content type it chose. */
  const rate = Number((ct.match(/rate=(\d+)/) || [])[1] || 24000);
  const reader = r.body.getReader();
  let carry = new Uint8Array(0), started = false;
  for (;;) {
    const step = await reader.read();
    if (run !== ttsRun) { try { reader.cancel(); } catch (e) {} return true; }
    if (step.done) break;
    const value = step.value;
    if (!value || !value.length) continue;
    let merged;
    if (carry.length) { merged = new Uint8Array(carry.length + value.length); merged.set(carry, 0); merged.set(value, carry.length); }
    else merged = value;
    /* A chunk can end on an odd byte; the leftover goes to the next one so no sample is split. */
    const even = merged.length - (merged.length % 2);
    carry = merged.slice(even);
    if (even) { ttsSchedule(ctx, merged.subarray(0, even), rate); if (!started) markFirstSound(); started = true; }
  }
  if (!started) return false;
  while (ttsNodes.length && run === ttsRun) await new Promise(res => setTimeout(res, 40));
  return true;
}
async function playChunk(txt, lang, run) {
  /* Streamed first, because the first chunk is the model's first chunk rather than its last. */
  try {
    if (await playStream(txt, lang, run)) { window.__tts && window.__tts.push('stream-end'); return; }
  } catch (e) { window.__tts && window.__tts.push('stream-fail'); }

  const blob = await ttsFetch(txt, lang);
  if (!/audio/.test(blob.type) || blob.size < 500) throw new Error('not audio');
  if (run !== ttsRun) return;
  const url = URL.createObjectURL(blob);
  if (!ttsEl) ttsEl = new Audio();
  await new Promise((res, rej) => {
    ttsEl.onended = () => { URL.revokeObjectURL(url); window.__tts && window.__tts.push('end'); res(); };
    ttsEl.onerror = () => rej(new Error('audio error'));
    ttsEl.onplaying = () => { markFirstSound(); window.__tts && window.__tts.push('play'); };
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
  const clean = text.replace(/```[\s\S]*?```/g, hasArabic(text) ? ' كود. ' : ' code.').replace(/https?:\/\/\S+/g, '').replace(/[*#`>_\[\]]/g, '').slice(0, 900);
  const lang = speechLang(clean);
  const run = ++ttsRun;
  /* The server voice is the modern one: a neural voice that speaks Egyptian Arabic. The device
     voice is the fallback now, not the default - on his phone it is the MSA read-aloud that made
     the call sound like 2019. And one reply is one request: the free voice allows three a minute,
     so splitting an answer into eight sentences spent the whole minute on a single reply. */
  const chunks = clean.length > 600 ? splitSpeech(clean).slice(0, 2) : [clean];
  try {
    for (const c of chunks) { if (run !== ttsRun || !voiceOn) return; await playChunk(c, lang.slice(0, 2), run); }
    return;
  } catch (e) {
    window.__tts && window.__tts.push('server-fail');
  }
  if (run !== ttsRun || !voiceOn) return;
  if (!pickVoice(lang)) { toast(t('Could not speak the reply, read the text')); return; }
  for (const c of chunks) { if (run !== ttsRun || !voiceOn) return; await speakNative(c, lang); }
}
function stopSpeaking() {
  ttsRun++;
  stopStream();
  if (window.speechSynthesis) speechSynthesis.cancel();
  if (ttsEl) { try { ttsEl.pause(); } catch (e) {} }
}
function endVoice() {
  turnClose();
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
  /* The same rule applyLang uses. This used to match the code 'ar' exactly, so an Arabic interface
     (ar-EG) was repainted left-to-right every time the theme was applied - Arabic text in an LTR
     document, which is where "no Arabic, direction ltr" came from. */
  document.documentElement.dir = /^(ar|fa|he|ur|ps|sd|ug|ku|yi)(-|$)/i.test(S.lang) ? 'rtl' : 'ltr';
  document.querySelector('meta[name=theme-color]').setAttribute('content', th === 'light' ? '#F6F7F9' : '#07070c');
  /* The account button is a shared component outside this tree, so its two words are handed to it here,
     from LUCID's own dictionary, in the language the interface is in. It reads the global once, and this
     runs on every theme and language pass, so a switch is picked up on the next paint and a fresh load is
     right from the start. Leaving it unset keeps the component exactly as it was. */
  try { window.DATUM_ACCOUNT_STRINGS = { account: t('Account'), signIn: t('signIn') }; } catch (e) {}
  /* Guarded by the same test as the pass in finish(): with no pack there is nothing to read, and trText()
     would only wrap the Latin text in isolation marks. */
  if (S.lang === 'en' || hasPack(S.lang)) $$('[data-i18n]').forEach(n => { const k = n.dataset.i18n; n.textContent = trText(t(k)); });
  $$('[data-i18n-ph]').forEach(n => { n.placeholder = phFit(n, trText(t(n.dataset.i18nPh))); });
  /* Every attribute that carries text a person can read goes through the same pass, so adding a
     string to the markup is one attribute, not a new mechanism. A missed one now shows English in
     the Arabic interface, which the first-screen gate catches rather than a user. */
  $$('[data-i18n-title]').forEach(n => n.setAttribute('title', trText(t(n.dataset.i18nTitle))));
  $$('[data-i18n-aria]').forEach(n => n.setAttribute('aria-label', trText(t(n.dataset.i18nAria))));
  $$('[data-i18n-alt]').forEach(n => n.setAttribute('alt', trText(t(n.dataset.i18nAlt))));
  $$('[data-i18n-value]').forEach(n => { n.value = trText(t(n.dataset.i18nValue)); });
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
    /* Enter sends at every width. The width gate meant a phone - the device most people use - pressed
       Enter and got a newline, which an audit at 390 measured: the text stayed in the field and nothing
       was sent. Shift+Enter is the newline, and an IME's composition Enter still belongs to the IME. */
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !e.altKey && !e.ctrlKey && !e.metaKey) { e.preventDefault(); submit(); }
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
  { const wc = $('#webChip'); const wcLbl = wc.querySelector('span'); if (wcLbl) wcLbl.textContent = t('Web'); const sync = () => wc.classList.toggle('on', !!S.web); sync(); wc.onclick = () => { S.web = !S.web; save(); sync(); toast(S.web ? 'Web search on' : 'Web search off'); }; }
  $('#micBtn').onclick = () => { unlockAudio(); (voiceOn ? endVoice() : startVoice()); };
  $('#voiceEnd').onclick = endVoice;
  $('#voiceOrb').onclick = () => { if (callState === 'speak') { stopSpeaking(); } };
  /* auto -> Arabic -> English -> auto. A choice here is the same setting as the reply selector:
     it is saved, it wins for the rest of the call, and only going back to auto hands the language
     back to detection. A manual pick that detection overwrote after one sentence was worse than
     no control at all. */
  { const lc = $('#vcLang'); if (lc) lc.onclick = () => {
      const cycle = ['auto', 'ar-EG', 'en-US'];
      const cur = (S.reply && S.reply !== 'auto') ? S.reply : 'auto';
      const next = cycle[(cycle.indexOf(cur) < 0 ? 0 : cycle.indexOf(cur) + 1) % cycle.length];
      S.reply = next;
      save();
      { const r = $('#setReply'); if (r) r.value = S.reply || 'auto'; }
      window.__callLang = next === 'auto' ? (detectLang(lastHeardText) || (isAr() ? 'ar' : 'en')) : next.slice(0, 2);
      syncCallLangLabel();
      toast(next === 'auto' ? t('Auto') : (next.startsWith('ar') ? t('Listening in Arabic') : t('Listening in English')));
    }; }
  $('#voiceMute').onclick = () => { voiceMuted = !voiceMuted; stopSpeaking(); toast(voiceMuted ? t('Voice replies muted') : t('Voice replies on')); };

  $('#themeBtn').onclick = () => { S.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; save(); applyTheme(); };
  $('#settingsBtn').onclick = () => { openSettings('general'); closeSidebar(); };
  $('#closeSettings').onclick = () => sheetOut($('#settings'));
  $('#settings').onclick = (e) => { if (e.target.id === 'settings') sheetOut($('#settings')); };
  $('#settingsTabs').onclick = (e) => { if (e.target.dataset.tab) switchTab(e.target.dataset.tab); };

  /* Switching language repaints in place. Every other product in this house switches live - EON,
     CORTEX desk and site, PRISM - and LUCID was the only one that reloaded the page, which reads as a
     crash to anyone who did not expect it and loses the scroll position of the chat they were reading.
     The reload was there because one measured case (v833) left the static markup in the old language:
     applyLang() repaints what it draws, but the strings that live in the markup are repainted by
     applyTheme()'s [data-i18n] pass. So the live path calls both, and the pack's arrival is the moment
     to call the second. */
  const repaintForLang = (code) => {
    /* renderAll() first, then applyTheme(): the other order repainted the markup before the nodes it was meant
       to repaint existed, which is the same defect one layer up. */
    try { applyLang(code, () => { try { const n = untitleEmptyChats(); if (n) saveNow(); renderAll(); applyTheme(); } catch (e) {} }); }
    catch (e) { location.reload(); }
  };
  $('#setLang').onchange = (e) => {
    const code = e.target.value;
    if (code === S.lang) return;
    S.langAuto = false;
    /* One path for every pick, and it includes the way back to English. Measured on the live v833
       page: picking Hausa and then English left the static markup in Hausa ("Daga DATUM", "Sabuwar
       hira") while the picker said English, because the reload was wired only for the direction away
       from English and applyLang() cannot repaint the strings that are in the markup. Persist the
       choice and let the boot path draw, which is the one path proven to repaint every string. */
    S.lang = code;
    try { saveNow(); } catch (err) {}
    try {
      if (code !== 'en' && (window.LUCID_MACHINE || []).indexOf(code) >= 0) {
        sessionStorage.setItem('lucidMachineNotice', code);
      } else {
        sessionStorage.removeItem('lucidMachineNotice');
      }
    } catch (err) {}
    repaintForLang(code);
  };
  { const q = $('#langQuick'); if (q) q.onchange = () => { const s2 = $('#setLang'); if (!s2) return; s2.value = q.value; s2.onchange({ target: s2 }); }; }
  { const r = $('#setReply'); r.innerHTML = '<option value="auto">' + trText(t('Auto')) + '</option>' + window.LUCID_LANGS.map(l => `<option value="${l[0]}">${l[1]}</option>`).join(''); r.value = S.reply || 'auto'; r.onchange = () => { S.reply = r.value; save(); toast(t('Saved')); }; }
  $('#setName').oninput = (e) => { S.name = e.target.value.slice(0, 40); save(); };
  $('#setTheme').onchange = (e) => { S.theme = e.target.value; save(); applyTheme(); };
  $('#setFont').oninput = (e) => { S.font = +e.target.value; save(); applyTheme(); };
  if ($('#accents')) $('#accents').onclick = (e) => { const b = e.target.closest('[data-accent]'); if (!b) return; S.accent = b.dataset.accent; save(); applyTheme(); syncSettings(); };

  


  $('#exportBtn').onclick = () => { const c = activeChat(); if (c) exportChat(c); else toast(t('No chat yet')); };
  // The drawer's export row, the only export route at phone width (the header control is hidden there).
  // It does the same thing and closes the drawer, so the export sheet is not opened behind it.
  if ($('#exportChat')) $('#exportChat').onclick = () => { try { closeSidebar(); } catch (e) {} setTimeout(() => { const c = activeChat(); if (c) exportChat(c); else toast(t('No chat yet')); }, 60); };
  $('#exportAll').onclick = async () => { const data = await exportState(); download('lucid-backup-' + todayKey() + '.json', JSON.stringify(data, null, 2), 'application/json'); };
  $('#importAll').onclick = () => $('#importFile').click();
  $('#importFile').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      if (!j.chats) throw new Error('bad file');
      S = Object.assign(DEFAULT(), j); await adoptInlineImages(S); written.clear(); saveNow(); applyTheme(); renderAll(); toast(t('Restored'));
    } catch (err) { toast(t('Not a valid backup file')); }
  };
  /* ---- Memory ------------------------------------------------------------
     What LUCID remembers about a person lives on the server, keyed by a random device key this
     browser made once and keeps. There are no accounts, so the honest statement is the one in the
     panel: it follows this browser, not the person. Losing site data loses it, and another device
     starts empty. Nothing here is cached by the service worker - it ignores non-GET requests and
     API paths - so every read is the server's current answer. */
  const MEM_KEY = 'lucid.mem.key';
  function memKey() {
    let k = null;
    try { k = localStorage.getItem(MEM_KEY); } catch (e) {}
    if (!k) {
      const b = new Uint8Array(16);
      try { crypto.getRandomValues(b); } catch (e) { for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256); }
      k = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
      try { localStorage.setItem(MEM_KEY, k); } catch (e) {}
    }
    return k;
  }
  async function memCall(body) {
    const r = await fetch(apiUrl('/api/memory'), {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-lucid-mem': memKey() },
      body: JSON.stringify(body)
    });
    /* A 200 is transport, not content. When an edge answers this path with the app's own HTML shell
       and a 200, parsing it used to leave {} - which read as "your list is empty" over real memories,
       and made a clear that answered HTML look like it worked. A body that is not JSON takes the same
       path as no answer at all, so every caller lands on the error path it already has. */
    const text = await r.text();
    let j = null;
    try { j = JSON.parse(text || '{}'); } catch (e) { j = null; }
    if (j === null || typeof j !== 'object') throw new Error('not-json');
    if (!r.ok) throw new Error(j.error || ('http ' + r.status));
    if (!body || body.op !== 'list') memListDrop();
    return j;
  }
  /* Two callers read the list on a load - the panel at start-up and the data tab when it renders - and
     the account is on a hard daily request budget, so requests made together share one promise. It is a
     dedupe window, not a cache: once the promise settles the next read goes to the server, because the
     list changes behind this page and a remembered empty answer is how the panel showed "Nothing saved
     yet" over a list that had two rows in it. Any write drops it too. */
  let memListP = null, memListFor = null;
  function memListDrop() { memListP = null; memListFor = null; }
  function memList() {
    const k = memKey();
    if (!memListP || memListFor !== k) {
      memListFor = k;
      memListP = memCall({ op: 'list' }).then(function (j) {
        /* Identity check before anything is rendered from it: a list answer must carry a list. An
           object without one is not state, and drawing it as an empty list tells a person their
           memories are gone when they are not. */
        if (!j || !Array.isArray(j.items)) throw new Error('shape');
        return j;
      });
      memListP.then(memListDrop, memListDrop);
    }
    return memListP;
  }
  async function renderMemory() {
    const list = $('#memList'), empty = $('#memEmpty');
    if (!list) return;
    let items = [];
    try { items = (await memList()).items || []; }
    catch (e) { list.innerHTML = ''; if (empty) empty.hidden = true; return; }
    list.innerHTML = '';
    for (const it of items) {
      const li = document.createElement('li'); li.className = 'mem-item';
      const span = document.createElement('span'); span.className = 'mem-text'; span.textContent = it.text;
      const btn = document.createElement('button'); btn.className = 'ghost-btn mem-del'; btn.textContent = t('Delete');
      btn.onclick = async () => {
        btn.disabled = true;
        try { await memCall({ op: 'forget', id: it.id }); await renderMemory(); }
        catch (e) { btn.disabled = false; toast(t('Try again')); }
      };
      li.appendChild(span); li.appendChild(btn); list.appendChild(li);
    }
    if (empty) empty.hidden = items.length > 0;
  }
  const memClearBtn = $('#memClear');
  if (memClearBtn) memClearBtn.onclick = async () => {
    if (!(await askConfirm(t('Remove everything LUCID remembers here?')))) return;
    try { await memCall({ op: 'clear' }); await renderMemory(); toast(t('Erased')); }
    catch (e) { toast(t('Try again')); }
  };
  window.renderMemory = renderMemory;
  renderMemory();

  $('#wipeAll').onclick = async () => { if (await askConfirm(t('This erases all chats and settings from this device. Sure?'))) { localStorage.removeItem(LS); localStorage.removeItem(BAK); legacyRaw = null; legacyBackedUp = true; if (db) { await idb('chats', 'readwrite', o => o.clear()); await idb('blobs', 'readwrite', o => o.clear()); await idb('drafts', 'readwrite', o => o.clear()); } written.clear(); drafts.clear(); S = DEFAULT(); saveNow(); applyTheme(); renderAll(); toast(t('Erased')); } };

  document.addEventListener('click', (e) => {
    const chd = e.target.closest('.has-art .code-head'); if (chd && !e.target.closest('button')) chd.parentElement.classList.toggle('open');
    const ab = e.target.closest('[data-art]'); if (ab) { artAction(ab); return; }
    const cc = e.target.closest('[data-copy-code]');
    if (cc) { navigator.clipboard.writeText(CODE_CACHE[cc.dataset.copyCode] || '').then(() => { cc.textContent = t('Copied'); setTimeout(() => cc.textContent = t('Copy'), 1200); }); }
    const cm = e.target.closest('[data-copy-msg]');
    if (cm) { const c = activeChat(); const m = c && c.messages.find(x => x.id === cm.dataset.copyMsg); if (m) navigator.clipboard.writeText(m.content).then(() => toast(t('Copied'))); }
    const rg = e.target.closest('[data-regen]');
    if (rg) regenerate(rg.dataset.regen);
    const rt = e.target.closest('[data-retry]');
    if (rt) { rt.disabled = true; regenerate(rt.dataset.retry); }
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

  /* A rotation, or the keyboard opening, changes the transcript's height and used to leave the last
     lines behind the composer. If the reader was already at the bottom, the list stays on the last
     line; within 24px counts as at the bottom, so anyone who scrolled up keeps their place. */
  (function () {
    const box = $('#chatScroll');
    let atBottom = true;
    const near = () => box.scrollHeight - box.scrollTop - box.clientHeight <= 24;
    box.addEventListener('scroll', () => { atBottom = near(); }, { passive: true });
    if (typeof ResizeObserver === 'function') {
      let lastH = box.clientHeight;
      new ResizeObserver(() => {
        const h = box.clientHeight;
        if (h === lastH) return;
        lastH = h;
        if (atBottom) box.scrollTop = box.scrollHeight;
      }).observe(box);
    }
  })();

  window.addEventListener('online', () => { $('#netBanner').hidden = true; renderMain(); });
  window.addEventListener('offline', () => { $('#netBanner').hidden = false; });

  /* NOT ON file://. The desktop shell loads this page from app.asar, and a service worker registered there
     controls the NEXT navigation with a cache that holds nothing, so the second launch of the app opened onto
     a blank document: no sidebar, no row, an empty window with four processes behind it. Measured on
     LUCID-1.10.106 in the mac proof, run 50811994108, state 4. A worker has no job over file:// anyway - there
     is no network to serve from - so it is registered only where there is one. */
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => {});
}

/* ================= v34: Code Canvas + file comparison ================= */
const TICO = {
  code: '<svg class="ic" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 8l-4 4 4 4M15 8l4 4-4 4"/></svg>',
  diff: '<svg class="ic" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4v16M17 4v16M4 8h6M14 16h6"/></svg>',
  term: '<svg class="ic" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 7l4 5-4 5M12 17h7"/></svg>'
};

/* NO TOOLS MENU. The sidebar carried a row of three labelled buttons - Code Canvas, File comparison,
   Terminal - which is an engine list with a heading, and the standing rule is that features arrive
   without one in sight. The capabilities stay; the menu that names them goes. Each is reached the way
   everything else in this app is reached: by asking for it in the chat. */
function buildTools() {
  const row = $('#toolRow'); if (row) row.remove();
}

/* The words that open each one, matched on the sentence a person types. Narrow on purpose: a verb and the
   thing it names, so ordinary chat never opens a panel. Arabic is normalised the same way the desk reader
   normalises it (no harakat, ta-marbuta as ha, shadda dropped). */
function toolIntent(text) {
  const norm = (s) => String(s || '').toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
    .replace(/\u0629/g, '\u0647').replace(/\u0640/g, '').trim();
  const s = norm(text);
  if (/^(افتح|شغل|open|launch)\s+(ال)?(كانفس|كانفاس|canvas)\s*[.!]?$/.test(s)) return 'canvas';
  if (/^(افتح|open)\s+(ال)?(مقارنه|مقارنة|diff|comparison)\s*[.!]?$/.test(s)) return 'diff';
  if (/^(افتح|شغل|open|launch)\s+(ال)?(تيرمنال|ترمنال|terminal|طرفيه)\s*[.!]?$/.test(s)) return 'term';
  if (/^(قارن|compare)\s+(ملفين|ملفان|two files|files)\s*[.!]?$/.test(s)) return 'diff';
  return '';
}

/* ---------- Code Canvas ---------- */
const CVLS = 'lucid.canvas.v1';
let cvState = null, cvFile = 'html', cvMode = 'split', cvTimer = null;

function cvName(p) {
  /* A canvas keeps the number it was made with, not the word: the name used to be written into the
     saved project as t('Canvas {n}') at creation, so a canvas made in an Arabic interface stayed
     "لوحة ١" after the interface was switched to English. A person's own rename still wins. */
  return (p && p.name) || t('Canvas {n}', { n: (p && p.nameN) || 1 });
}
function cvBlank(n) {
  return {
    id: 'p' + Date.now().toString(36) + Math.floor(Math.random() * 99),
    name: '', nameN: n || 1,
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
    '<button type="button" class="icon-btn" id="cvClose" aria-label="Close"><svg class="ic" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>' +
    '<div class="cv-files"><button type="button" class="tab" data-cvfile="html">index.html</button>' +
      '<button type="button" class="tab" data-cvfile="css">style.css</button>' +
      '<button type="button" class="tab" data-cvfile="js">app.js</button>' +
      '<span class="grow" style="flex:1"></span>' +
      '<select id="cvProj" data-notr></select>' +
      '<button type="button" class="icon-btn" id="cvNew" aria-label="New"><svg class="ic" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button>' +
      '<button type="button" class="icon-btn" id="cvDel" aria-label="Delete"><svg class="ic" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16"/><path d="M9.5 7V5.5h5V7"/><path d="M6.5 7l1 12.5h9l1-12.5"/></svg></button></div>' +
    '<div class="cv-body" id="cvBody" data-mode="split">' +
      '<textarea id="cvCode" class="cv-code" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" data-notr></textarea>' +
      '<iframe id="cvFrame" class="cv-frame" sandbox="allow-scripts allow-forms allow-modals allow-popups allow-pointer-lock"></iframe></div>' +
    '<div class="cv-foot"><span id="cvStat"></span><span>Ctrl+Enter</span></div></div>';
  document.body.appendChild(m);
  m.addEventListener('click', e => { if (e.target === m) m.hidden = true; });
  $('#cvClose').onclick = () => sheetOut(m);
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
  const sel = $('#cvProj'); if (sel) { sel.innerHTML = cvLoad().projects.map(x => '<option value="' + esc(x.id) + '"' + (x.id === p.id ? ' selected' : '') + '>' + esc(cvName(x)) + '</option>').join(''); }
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
  previewWatch(f, cvCompose(p), f.parentNode);
}
function openCanvas() {
  cvBuild(); cvLoad();
  const h = $('#canvas .sheet-head h2'); if (h) h.textContent = t('Code Canvas');
  const run = $('#cvRun'); if (run) run.textContent = t('Run');
  document.querySelectorAll('#canvas [data-cvmode]').forEach(b => b.textContent = t(b.dataset.cvmode === 'code' ? 'Code' : b.dataset.cvmode === 'split' ? 'Split' : 'Preview'));
  $('#canvas').hidden = false;
  sheetIn($('#canvas'));
  cvSync(); cvRun();
}

/* ---------- File comparison ---------- */
function dfBuild() {
  if ($('#diff')) return;
  const m = el('div', 'modal'); m.id = 'diff'; m.hidden = true;
  m.innerHTML = '<div class="modal-card wide">' +
    '<div class="sheet-head"><h2></h2><button type="button" class="ghost-btn" id="dfGo"></button>' +
    '<button type="button" class="icon-btn" id="dfClose" aria-label="Close"><svg class="ic" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>' +
    '<div class="df-grid"><textarea id="dfA" class="cv-code" spellcheck="false" data-notr placeholder="A"></textarea>' +
    '<textarea id="dfB" class="cv-code" spellcheck="false" data-notr placeholder="B"></textarea></div>' +
    '<div class="df-out" id="dfOut"></div>' +
    '<div class="cv-foot"><span id="dfStat"></span></div></div>';
  document.body.appendChild(m);
  m.addEventListener('click', e => { if (e.target === m) m.hidden = true; });
  $('#dfClose').onclick = () => sheetOut(m);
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
  if (!a.trim() && !b.trim()) { box.innerHTML = '<div class="df-empty">' + esc(t('Paste two versions to compare.')) + '</div>'; $('#dfStat').textContent = ''; return; }
  const rows = dfDiff(a, b);
  let add = 0, del = 0, html = '';
  for (const [k, line] of rows) {
    if (k === '+') add++; if (k === '-') del++;
    html += '<div class="df-row ' + (k === '+' ? 'add' : k === '-' ? 'del' : 'same') + '"><span class="m">' + (k === ' ' ? '·' : k) + '</span><span>' + (esc(line) || ' ') + '</span></div>';
  }
  box.innerHTML = html;
  $('#dfStat').textContent = t('Added') + ': ' + add + '  ·  ' + t('Removed') + ': ' + del;
}
function openDiff() {
  dfBuild();
  const h = $('#diff .sheet-head h2'); if (h) h.textContent = t('File comparison');
  const g = $('#dfGo'); if (g) g.textContent = t('Compare');
  $('#diff').hidden = false;
  sheetIn($('#diff'));
  dfRun();
}

function initTools() {
  buildTools();
  /* LUCID installs from the browser: it has a service worker and a manifest, but Chrome only offers
     the install prompt through this event, and with no handler the only way in is the address-bar
     icon most people never find. The control is hidden until the event fires, and it goes away again
     once the app is installed or the prompt has been answered - a button that cannot do anything is
     worse than no button. The pattern is the one PRISM and SENTRIX already use. */
  const ib = $('#btnInstall');
  addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    installEvent = e;
    if (ib) ib.hidden = false;
  });
  addEventListener('appinstalled', () => {
    installEvent = null;
    if (ib) ib.hidden = true;
  });
  if (ib) ib.onclick = async () => {
    if (!installEvent) return;
    installEvent.prompt();
    try { await installEvent.userChoice; } catch (e) {}
    installEvent = null;
    ib.hidden = true;
  };
  const sl = $('#setLang');
  if (sl) sl.addEventListener('change', () => setTimeout(buildTools, 80));
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    ['canvas', 'diff'].forEach(id => { const n = document.getElementById(id); if (n && !n.hidden) n.hidden = true; });
  });
}
document.addEventListener('DOMContentLoaded', initTools);

async function init() {
  /* The chrome first. Everything the opening screen hands over to - the interface language, the
     theme, the wiring and the empty shell - is painted before the chat list is read, because reading
     it can take a second on a phone and none of it is in the first frame. The overlay hides on
     data-lucid-ready, which is set here, not after the chats load: a mark held for two seconds over a
     page that was ready in six hundred milliseconds is the same fault pointing the other way. */
  /* A first visit has no stored language and opens in DEFAULT_LANG; the inline loader in index.html
     writes a pack tag only for a STORED choice, so a default that is not English has to be loaded
     here, before the first render. */
  const UL = urlLang();
  if (UL && UL !== S.lang) { S.lang = UL; try { saveNow(); } catch (e) {} }
  if (S.lang && S.lang !== 'en' && !(window.LUCIDTR && window.LUCIDTR[S.lang])) applyLang(S.lang);
  /* Before the first paint: an empty chat still carrying the "New chat" label of the language it was
     made in becomes untitled, so it reads in the language the interface is in now. The pack for the
     current language is in memory by this line, so its label is one of the ones recognised. */
  try { if (untitleEmptyChats()) saveNow(); } catch (e) {}
  applyTheme(); wire(); fillLangSelect(); renderAll(); startTranslator();
  markReady();
  /* The machine-translation notice used to be a toast at the moment of the pick, and the reload above
     would swallow it. It is kept, once per pick, from the flag the picker leaves behind: a machine
     pack is never presented as a reviewed one, in the list or after the switch. */
  try {
    const notice = sessionStorage.getItem('lucidMachineNotice');
    if (notice && notice === S.lang) {
      sessionStorage.removeItem('lucidMachineNotice');
      setTimeout(() => { try { toast(t('Machine translation')); } catch (e) {} }, 700);
    }
  } catch (e) {}
  try { paintLangMark(); } catch (e) {}
  await loadChats();
  applyTheme(); wire(); fillLangSelect(); renderAll(); startTranslator();
  if (!S.chats.length) { /* welcome */ }
  else if (!S.activeChat) S.activeChat = S.chats[0].id;
  renderMain();
  if (!navigator.onLine) $('#netBanner').hidden = false;
}

/* The opening screen hides on this and on nothing else: "the app is built" is a claim only the app
   can make. It is set two frames after the first render, so the chrome has been laid out and painted
   at least once before the overlay is allowed to count frames on it. A paint the browser records
   for a box is not this - the overlay once faded on one and left four empty frames behind it. */
function markReady() {
  requestAnimationFrame(function () {
    requestAnimationFrame(function () {
      try {
        /* The app's own "up" instant, on the page's navigation clock. A device run reads this out of
           the page (MainActivity logs it as `appup nav=`): first-contentful-paint is satisfied by the
           opening overlay's own fill, so an fcp number is the splash painting itself and can never
           stand for this. */
        window.__lucidAppUp = Math.round(performance.now());
        document.documentElement.setAttribute('data-lucid-ready', '1');
        window.dispatchEvent(new Event('lucid:ready'));
      } catch (e) {}
    });
  });
}

/* If boot throws, the overlay still has to be allowed to leave: the ceiling would fade it over
   whatever is there, and a stuck mark over a broken app is worse than a broken app. */
document.addEventListener('DOMContentLoaded', function () {
  try { init().catch(function () { markReady(); }); } catch (e) { markReady(); }
});

/* ---------- Terminal sheet ----------
   A command surface that fits a phone. It works on the files of the active Code Canvas project
   and nothing else: no shell, no process, no filesystem, no network call of its own. Every line
   it prints is text it composed here, so a command can never reach the device. */
const TM = { blocks: [] };
const TM_FILES = [['index.html', 'html'], ['style.css', 'css'], ['app.js', 'js']];
const TMRUN = { busy: false };
const TMEDIT = { stack: [], last: null };

function tmBuild() {
  if ($('#term')) return;
  const m = el('div', 'modal'); m.id = 'term'; m.hidden = true;
  m.innerHTML = '<div class="modal-card tm-card">' +
    '<div class="sheet-head"><h2 id="termTitle"></h2><button type="button" class="icon-btn" id="termClose" aria-label="Close"><svg class="ic" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>' +
    '<div class="tm-prev" id="termPrev" hidden><iframe id="termFrame" class="tm-frame" sandbox="allow-scripts allow-forms allow-modals allow-popups allow-pointer-lock"></iframe></div>' +
    '<div class="tm-log" id="termLog" data-notr></div>' +
    '<form class="tm-bar" id="termForm" autocomplete="off">' +
      '<span class="tm-prompt" aria-hidden="true">&gt;</span>' +
      '<input id="termIn" class="tm-in" type="text" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" enterkeyhint="send" data-notr>' +
      '<button class="tm-stop" type="button" id="termStop" hidden></button>' +
      '<button class="tm-go" type="submit" id="termGo" aria-label="Run"><svg class="ic" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6v6.5a3 3 0 0 1-3 3H6"/><path d="M10 12l-4 3.5 4 3.5"/></svg></button>' +
    '</form></div>';
  document.body.appendChild(m);
  m.addEventListener('click', e => { if (e.target === m) tmClose(); });
  $('#termClose').onclick = () => tmClose();
  $('#termStop').onclick = tmStop;
  window.addEventListener('message', tmFromFrame);
  $('#termForm').addEventListener('submit', e => { e.preventDefault(); const v = $('#termIn').value; $('#termIn').value = ''; tmRun(v); });
  /* a past command line goes back into the input on tap */
  $('#termLog').addEventListener('click', e => {
    const t = e.target.closest('[data-cmd]'); if (!t) return;
    const i = $('#termIn'); if (!i) return; i.value = t.dataset.cmd; i.focus();
    try { i.setSelectionRange(i.value.length, i.value.length); } catch (er) {}
  });
}

function tmBlock(kind, text, cmd) {
  const log = $('#termLog'); if (!log) return;
  const b = el('div', 'tm-b tm-' + kind);
  if (cmd) { b.dataset.cmd = cmd; b.classList.add('tm-pick'); b.textContent = cmd; }
  else b.textContent = text;
  log.appendChild(b);
  log.scrollTop = log.scrollHeight;
  TM.blocks.push({ kind, text: text || cmd });
}

function tmFileMap() {
  const out = {};
  try { const p = cvCur(); if (p && p.files) TM_FILES.forEach(([n, k]) => { out[n] = String(p.files[k] || ''); }); } catch (e) {}
  return out;
}

function tmHelp() {
  const lines = [
    t('/help — what exists'),
    t('/ls — list the files in this project'),
    t('/open index.html — print a whole file'),
    t('/run — run this project in a sandbox'),
    t('/diff — show the last change'),
    t('/undo — take the last change back'),
    t('/save — save to this device'),
    t('Anything else is an instruction: it comes back as a whole file, with a diff and Undo.')
  ];
  tmBlock('out', lines.join('\n'));
}

function tmLS() {
  const f = tmFileMap(), names = Object.keys(f);
  if (!names.length) return tmBlock('err', t('No project open. Start one in Code Canvas.'));
  const rows = names.map(n => {
    const v = f[n], lines = v ? v.split('\n').length : 0;
    const kb = (v ? (new Blob([v]).size) : 0) / 1024;
    /* the unit is an RTL word sitting between two numbers in an LTR line: isolate it, or the
       bidi algorithm moves the numbers around it and the columns stop lining up */
    const unit = '\u2067' + t('lines') + '\u2069';
    return n + '  ' + lines + ' ' + unit + '  ' + kb.toFixed(1) + ' KB';
  });
  tmBlock('out', rows.join('\n'));
}

function tmOpen(name) {
  if (!name) return tmBlock('err', t('Name a file: /open index.html'));
  const f = tmFileMap(), key = String(name).toLowerCase();
  const alias = { html: 'index.html', css: 'style.css', js: 'app.js' };
  const real = f[key] !== undefined ? key : alias[key];
  if (!real || f[real] === undefined) return tmBlock('err', t('No file called {name}. Try /ls.', { name }));
  const v = f[real];
  if (!v.trim()) return tmBlock('out', t('{file} is empty.', { file: real }));
  const cap = 12000;
  const body = v.length > cap ? v.slice(0, cap) + '\n… ' + t('cut here, the file is longer') : v;
  tmBlock('out', body);
}

function tmRun(raw) {
  const line = String(raw || '').trim(); if (!line) return;
  tmBlock('cmd', null, line);
  const parts = line.split(/\s+/), c = parts[0].toLowerCase();
  if (c === '/help') return tmHelp();
  if (c === '/ls') return tmLS();
  if (c === '/open') return tmOpen(parts[1]);
  if (c === '/run') return tmRunProject();
  if (c === '/undo') return tmUndo();
  if (c === '/diff') return tmDiff();
  if (c === '/save') return tmSave();
  if (c.charAt(0) === '/') return tmBlock('err', t('No command called {cmd}. Type /help.', { cmd: c }));
  return tmEdit(line);
}

function tmClose() {
  const m = $('#term');
  if (!m) { document.body.classList.remove('tm-open'); return; }
  /* tm-open only comes off once the sheet has finished leaving, or the layout shifts under the motion. */
  sheetOut(m, () => document.body.classList.remove('tm-open'));
}

function openTerm() {
  tmBuild();
  const h = $('#termTitle'); if (h) h.textContent = t('Terminal');
  const st = $('#termStop'); if (st) st.textContent = t('Stop');
  $('#term').hidden = false;
  sheetIn($('#term'));
  document.body.classList.add('tm-open');
  if (!TM.blocks.length) {
    tmBlock('note', t('Sandbox. It reads and edits the Code Canvas project on this device, nothing else.'));
    tmHelp();
  }
  const i = $('#termIn'); if (i) { try { i.focus(); } catch (e) {} }
}

/* ---------- /run: the project runs in a sandbox, never on the device ---------- */
function tmSetBusy(v) {
  TMRUN.busy = v;
  const b = $('#termStop'); if (b) b.hidden = !v;
  const go = $('#termGo'); if (go) go.disabled = !!v;
}

/* One gate per session, asked inside the sheet rather than by a browser dialog: the answer is
   remembered in sessionStorage, so closing and reopening the app asks again. */
function tmConfirm(msg) {
  return new Promise(resolve => {
    const log = $('#termLog'); if (!log) return resolve(false);
    const wrap = el('div', 'tm-b tm-ask');
    const p = el('div', 'tm-asktext'); p.textContent = msg;
    const row = el('div', 'tm-askrow');
    const yes = el('button', 'tm-yes'); yes.type = 'button'; yes.textContent = t('Run');
    const no = el('button', 'tm-no'); no.type = 'button'; no.textContent = t('Cancel');
    row.appendChild(yes); row.appendChild(no); wrap.appendChild(p); wrap.appendChild(row);
    log.appendChild(wrap); log.scrollTop = log.scrollHeight;
    const done = v => { try { wrap.remove(); } catch (e) {} resolve(v); };
    yes.onclick = () => done(true);
    no.onclick = () => done(false);
  });
}

function tmBoot() {
  return '<script>(function(){function send(t,a){try{parent.postMessage({__lucidTerm:1,t:t,a:[].slice.call(a).map(function(x){try{return (x&&typeof x==="object")?JSON.stringify(x):String(x)}catch(e){return String(x)}}) },"*")}catch(e){}}' +
    '["log","warn","error","info"].forEach(function(k){var o=console[k];console[k]=function(){send(k,arguments);try{o.apply(console,arguments)}catch(e){}}});' +
    'window.addEventListener("error",function(e){send("error",[String(e.message||"Error")+" ("+(e.lineno||0)+":"+(e.colno||0)+")"])});' +
    'window.addEventListener("unhandledrejection",function(e){send("error",["Promise: "+((e.reason&&e.reason.message)||e.reason)])});' +
    'send("log",["ready"]);})();<\/script>';
}

function tmFromFrame(e) {
  const d = e && e.data; if (!d || !d.__lucidTerm) return;
  if (!TMRUN.busy) return;
  const line = (d.a || []).join(' ');
  tmBlock(d.t === 'error' ? 'err' : 'out', line);
}

/* the executed badge: proof on the command line itself that this one actually ran */
function tmBadge() {
  const log = $('#termLog'); if (!log) return;
  const cmds = log.querySelectorAll('.tm-cmd');
  const last = cmds[cmds.length - 1]; if (!last || last.querySelector('.tm-badge')) return;
  const b = el('span', 'tm-badge'); b.textContent = t('ran');
  last.appendChild(document.createTextNode(' '));
  last.appendChild(b);
}

async function tmRunProject() {
  if (TMRUN.busy) return tmBlock('note', t('Already running. Stop it first.'));
  let gated = false;
  try { gated = sessionStorage.getItem('lucid.term.gate') === '1'; } catch (e) {}
  if (!gated) {
    const ok = await tmConfirm(t('Run this project in a sandbox? It cannot read your files or reach the network.'));
    if (!ok) return tmBlock('note', t('Cancelled. Nothing ran.'));
    try { sessionStorage.setItem('lucid.term.gate', '1'); } catch (e) {}
  }
  const f = $('#termFrame'), prev = $('#termPrev');
  if (!f) return;
  let html = '';
  try { html = cvCompose(cvCur()); } catch (e) { return tmBlock('err', t('Could not read the project.')); }
  if (!html.trim()) return tmBlock('err', t('The project is empty. Open Code Canvas and write something first.'));
  html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, tmBoot() + '</body>') : html + tmBoot();
  if (prev) prev.hidden = false;
  tmSetBusy(true);
  tmBadge();
  tmBlock('note', t('Running in the sandbox. Output appears below; Stop is next to the input.'));
  previewWatch(f, html, prev || f.parentNode);
}

function tmStop() {
  const f = $('#termFrame'); if (f) f.srcdoc = '';
  if (!TMRUN.busy) return;
  tmSetBusy(false);
  const pv = $('#termPrev'); if (pv) pv.hidden = true;
  tmBlock('note', t('Stopped.'));
}

/* ---------- plain-language edits: the model returns a whole file, we apply it and show the diff ---------- */
const TM_SYS = 'You edit one file at a time inside a small web project. ' +
  'The project has exactly three files: index.html, style.css, app.js. ' +
  'Reply with nothing except this shape:\nFILE: <one of those three names>\n<<<\n<the complete new contents of that file>\n>>>\n' +
  'Always send the whole file, never a fragment, never a patch, never an explanation. ' +
  'Change only what the instruction asks for and keep everything else byte for byte.';

function tmLineDiff(a, b) {
  const A = String(a || '').split('\n'), B = String(b || '').split('\n');
  const n = A.length, m = B.length;
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = []; let i = 0, j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) { out.push({ t: ' ', s: A[i] }); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) { out.push({ t: '-', s: A[i] }); i++; }
    else { out.push({ t: '+', s: B[j] }); j++; }
  }
  while (i < n) out.push({ t: '-', s: A[i++] });
  while (j < m) out.push({ t: '+', s: B[j++] });
  return out;
}

function tmParseEdit(txt) {
  const m = String(txt).match(/FILE:\s*([A-Za-z0-9_.\-]+)\s*[\r\n]+<<<[\r\n]*([\s\S]*?)[\r\n]*>>>/);
  if (!m) return null;
  const name = m[1].toLowerCase();
  const key = name === 'index.html' ? 'html' : name === 'style.css' ? 'css' : name === 'app.js' ? 'js' : null;
  if (!key) return null;
  return { name: name, key: key, body: m[2] };
}

function tmApplyEdit(parsed) {
  const p = cvCur();
  const before = String(p.files[parsed.key] || '');
  const after = parsed.body.replace(/\r\n/g, '\n');
  const d = tmLineDiff(before, after);
  const add = d.filter(x => x.t === '+').length, del = d.filter(x => x.t === '-').length;
  const changed = d.filter(x => x.t !== ' ');
  const shown = changed.slice(0, 40).map(x => (x.t === '+' ? '+ ' : '- ') + x.s);
  if (changed.length > 40) shown.push('… ' + t('{n} more changed lines', { n: changed.length - 40 }));
  const head = t('{name}: {a} added, {b} removed', { name: parsed.name, a: add, b: del });
  const wrap = el('div', 'tm-b tm-diff');
  const h = el('div', 'tm-diffhead'); h.textContent = head;
  const pre = el('div', 'tm-diffbody');
  shown.forEach(function (ln) {
    const r = el('div', 'tm-dl' + (ln.charAt(0) === '+' ? ' tm-add' : ln.charAt(0) === '-' ? ' tm-del' : ''));
    const mk = el('span', 'tm-mk'); mk.textContent = ln.charAt(0) === '+' || ln.charAt(0) === '-' ? ln.charAt(0) : '';
    const tx = el('span', 'tm-tx'); tx.textContent = ln.replace(/^[+-] ?/, '') || '\u00a0';
    r.appendChild(mk); r.appendChild(tx); pre.appendChild(r);
  });
  const row = el('div', 'tm-diffrow');
  const undo = el('button', 'tm-no'); undo.type = 'button'; undo.textContent = t('Undo');
  row.appendChild(undo);
  wrap.appendChild(h); wrap.appendChild(pre); wrap.appendChild(row);
  const log = $('#termLog'); if (log) { log.appendChild(wrap); log.scrollTop = log.scrollHeight; }
  const entry = { name: parsed.name, key: parsed.key, before: before, after: after };
  TMEDIT.stack.push(entry); TMEDIT.last = entry;
  p.files[parsed.key] = after; p.updated = Date.now();
  try { cvSave(); cvSync(); } catch (e) {}
  undo.onclick = () => {
    const q = cvCur(); q.files[entry.key] = entry.before; q.updated = Date.now();
    try { cvSave(); cvSync(); } catch (e) {}
    wrap.classList.add('tm-undone');
    undo.disabled = true;
    h.textContent = head + ' — ' + t('undone');
  };
  return add + del;
}

function tmEditPrompt(instruction) {
  const f = tmFileMap();
  const parts = Object.keys(f).map(n => '--- ' + n + ' ---\n' + f[n]).join('\n\n');
  return 'Instruction: ' + instruction + '\n\nCurrent files:\n' + parts;
}

async function tmEdit(instruction) {
  const log = $('#termLog');
  const block = el('div', 'tm-b tm-out'); block.textContent = '';
  if (log) { log.appendChild(block); log.scrollTop = log.scrollHeight; }
  const ctl = new AbortController(); TMRUN.abort = ctl;
  tmSetBusy(true);
  let buf = '';
  try {
    const res = await fetch(apiUrl('/api/chat'), {
      method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'system', content: TM_SYS }, { role: 'user', content: tmEditPrompt(instruction) }], mode: 'code' })
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('application/json')) {
      const j = await res.json();
      buf = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
      block.textContent = buf.slice(0, 400);
    } else {
      if (!/text\/event-stream/.test(ct)) throw new Error('not-a-stream ' + (ct || 'no content-type'));
      let got = false;
      for await (const line of sseLines(res)) {
        if (!line.startsWith('data:')) continue;
        const d = line.slice(5).trim();
        if (d === '[DONE]') break;
        try { const j = JSON.parse(d); let c = j.response != null ? j.response : j.choices && j.choices[0] && j.choices[0].delta && j.choices[0].delta.content; if (c != null && c !== '') { c = String(c); buf += c; got = true; block.textContent = buf.slice(0, 400); } } catch (e) {}
      }
      if (!got) throw new Error('empty stream');
    }
    tmSetBusy(false);
    const parsed = tmParseEdit(buf);
    if (!parsed) { block.className = 'tm-b tm-err'; block.textContent = t('The reply did not contain a whole file, so nothing was applied.'); return; }
    block.remove();
    tmApplyEdit(parsed);
  } catch (e) {
    tmSetBusy(false);
    block.className = 'tm-b tm-err';
    /* The terminal is a surface he reads too, so the same rule holds here: the reason goes to the log
       and he gets a sentence. */
    if (e && e.name === 'AbortError') block.textContent = t('Stopped before the file came back.');
    else { diag('tm-edit', String((e && e.message) || e)); block.textContent = t('The answer stopped arriving before any text came through. Check your connection and send again.'); }
  }
}

function tmUndo() {
  const e = TMEDIT.stack.pop();
  if (!e) return tmBlock('note', t('Nothing to undo.'));
  const q = cvCur(); q.files[e.key] = e.before; q.updated = Date.now();
  try { cvSave(); cvSync(); } catch (er) {}
  tmBlock('out', t('Undid the last change to {name}.', { name: e.name }));
}

function tmDiff() {
  const e = TMEDIT.last;
  if (!e) return tmBlock('note', t('No edit yet. Type an instruction in plain language.'));
  const cur = String((cvCur().files || {})[e.key] || '');
  const d = tmLineDiff(e.before, cur);
  const changed = d.filter(x => x.t !== ' ');
  const head = t('{name}: {a} added, {b} removed', { name: e.name,
    a: changed.filter(x => x.t === '+').length, b: changed.filter(x => x.t === '-').length });
  tmBlock('out', head + '\n' + changed.slice(0, 60).map(x => (x.t === '+' ? '+ ' : '- ') + x.s).join('\n'));
}

function tmSave() {
  try { cvSave(); tmBlock('out', t('Saved to this device.')); }
  catch (e) { diag('tm-save', String((e && e.message) || e)); tmBlock('err', t('Could not save the file')); }
}

})();

/* ---------- one cache, named after the build that is actually running ---------- */
/* The worker derives its cache name from the bytes it serves, but a worker that outlives its deploy can
   still write once more after activate has swept. The page is the one thing that is certainly the new
   build, so it does the last sweep: any LUCID cache whose name is not this build's is deleted. */
(function () {
  if (!('caches' in window)) return;
  var m = document.querySelector('meta[name=lucid-build]');
  var b = m && m.content ? m.content : '';
  if (!b) return;
  /* The name has to be the one the worker actually uses. The worker names its cache exactly the build
     id ("v4365761"); this line used to build "lucid-v4365761", so the sweep deleted the worker's cache
     on every single load and the app spent a year with an empty offline copy while every gate looked
     green. Keep the worker's name, and keep sweeping the legacy lucid- names and older builds. */
  var keep = b;
  window.addEventListener('load', function () {
    caches.keys().then(function (ks) {
      ks.filter(function (k) { return k !== keep && /^(lucid-|v[0-9])/.test(k); })
        .forEach(function (k) { caches.delete(k); });
    }).catch(function () {});
  });
})();

/* ---------- what the service worker could not cache ---------- */
/* The worker reports the files it failed to precache. Console-only was the wrong place: a worker that
   fails to install silently disables offline use and cache eviction, and it did so here for days. */
(function () {
  if (!('serviceWorker' in navigator)) return;
  function say(text) {
    var host = document.getElementById('aboutCacheWarn');
    if (!host) {
      var about = document.querySelector('[data-panel="about"]');
      if (!about) return;
      host = document.createElement('p');
      host.id = 'aboutCacheWarn';
      host.className = 'hint';
      about.insertBefore(host, about.firstChild);
    }
    host.textContent = text;
  }
  navigator.serviceWorker.addEventListener('message', function (e) {
    var d = e.data; if (!d || d.type !== 'precache-failed' || !d.files || !d.files.length) return;
    say('Warning: ' + d.files.length + ' file(s) could not be cached for offline use.');
  });
  /* The worker's own report is the only thing that used to fill this in, and a worker that stores
     nothing at all sends nothing - which is how this app told a person nothing while its offline copy
     was empty. So the page counts the cache itself once the worker says it is ready: the number comes
     from the cache, not from a flag the worker set. An empty or missing cache is said out loud in
     About, in the same place the file-level warning goes. */
  function verify() {
    if (!('caches' in window)) return;
    var m = document.querySelector('meta[name=lucid-build]');
    var name = m && m.content ? m.content : '';
    if (!name) return;
    caches.open(name).then(function (c) { return c.keys(); }).then(function (keys) {
      if (keys.length) return;
      say('Offline copy not saved: the app stored none of its files, so it needs a connection every time it opens.');
    }).catch(function () {
      say('Offline copy not saved: this browser would not let the app store its files, so it needs a connection every time it opens.');
    });
  }
  try { navigator.serviceWorker.ready.then(function () { setTimeout(verify, 3000); }); } catch (e) {}
  window.addEventListener('pageshow', function () { setTimeout(verify, 9000); });
})();

/* ---------- running version + build id (read from the served bytes, never hardcoded) ---------- */
(function () {
  function verSync() {
    var el = document.getElementById('verLine'); if (!el) return;
    var m = document.querySelector('meta[name=lucid-build]');
    var b = (m && m.content) ? m.content : '';
    var ua = navigator.userAgent || '';
    var av = '';
    var hit = ua.match(/(?:LUCID|Lucid|aethon-desktop)[\/ ]([0-9]+\.[0-9]+\.[0-9]+)/) || ua.match(/Version\/([0-9]+\.[0-9]+\.[0-9]+)/);
    if (hit) av = hit[1];
    var plat = (window.aethonDesktop && window.aethonDesktop.platform) ? 'desktop' : (av ? 'app' : 'web');
    el.textContent = [b, av, plat].filter(Boolean).join(' · ');
    /* About shows the version, from the bytes the site serves rather than from a constant in the page:
       version.json is what a phone compares against, so it is what this line must say. A failed read
       leaves the dash, which is a fact about the read and not a version. */
    var av2 = document.querySelector('[data-ver]');
    if (av2 && !av2.dataset.asked) {
      av2.dataset.asked = '1';
      AethonVersionCheck.fetchDoc('version.json')
        .then(function (x) { return x && x.doc; })
        .then(function (v) { if (v && v.version) av2.textContent = 'Version ' + v.version; })
        .catch(function () {});
    }
  }
  if (document.readyState !== 'loading') verSync();
  else document.addEventListener('DOMContentLoaded', verSync);
  window.addEventListener('pageshow', verSync);
})();
