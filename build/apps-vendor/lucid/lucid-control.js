/* LUCID phone control, from a request.
   One request, one real task, and nothing invented in between.

   What exists on the device is one task: turn the Wi-Fi on, in four announced steps, with Stop in the
   notification (ControlEngine.runWifiTask). This file does not add a second action and it does not let
   a model choose one. It reads what the person typed, and it answers in exactly three ways:

     task    - the sentence asks for the one task there is. The panel opens with that task armed, and
               it starts by itself only when the sentence named the action, not only the thing.
     refuse  - the sentence asks the phone to do something LUCID has no task for. It says so, on
               screen, at once, in the words below. It never becomes a chat reply that sounds like it
               might have happened.
     chat    - anything else. The caller sends it to the model as usual.

   Rules this file keeps:
     - no task for a sentence that was not a request: a question about the Wi-Fi is a question;
     - no screen taken for a task nobody started: only an explicit "turn the Wi-Fi on" auto-starts, a
       bare "الواي فاي" opens the panel with the button in front of him and waits for his press;
     - the words are the product's own, both registers, and they say what will happen before it does;
     - a bridge that is not there is said out loud, never swallowed.

   Registers: the app's Arabic is فصحى and this file matches it. The Egyptian phrasings it understands
   are the person's own ("شغل الواي فاي", "مش عايز", "عايز") and are read, not written back at him. */
(function () {
  'use strict';

  var T = {
    en: {
      turning: 'Turning the Wi-Fi on. LUCID opens Settings, presses the Wi-Fi switch and checks it stayed on. Stop is in the notification.',
      armed: 'Phone control is open with the Wi-Fi task ready. Press Start.',
      refuse: 'I cannot do that yet. The only thing I can do on the phone right now is turn the Wi-Fi on.',
      phoneOnly: 'That works in the LUCID Android app only.',
      noBridge: 'This build of the app has no phone-control bridge, so nothing was started.',
      rowTitle: 'Phone control'
    },
    ar: {
      turning: 'أشغّل الواي فاي الآن: أفتح الإعدادات، أضغط مفتاح الواي فاي، وأتحقق أنه بقي شغّالًا. الإيقاف من الإشعار.',
      armed: 'لوحة التحكم مفتوحة ومهمة الواي فاي جاهزة. اضغط بدء.',
      refuse: 'لا أستطيع فعل هذا بعد. الشيء الوحيد الذي أستطيع فعله على الهاتف الآن هو تشغيل الواي فاي.',
      phoneOnly: 'هذا يعمل في تطبيق LUCID على أندرويد فقط.',
      noBridge: 'هذه النسخة من التطبيق لا تحمل جسر التحكم في الهاتف، فلم يبدأ شيء.',
      rowTitle: 'التحكم في الهاتف'
    }
  };

  function isAr() {
    try { return /^ar/i.test(String((document.documentElement && document.documentElement.lang) || '')); }
    catch (e) { return false; }
  }
  function s(key) { return (isAr() ? T.ar : T.en)[key] || T.en[key]; }

  /* ---------- reading the sentence ---------- */

  /* Egyptian Arabic is written without hamza and without the diacritics that carry the imperative, so
     the reader folds the letters that people actually vary (أ إ آ -> ا, ى -> ي, ة -> ه), drops the
     diacritics and the tatweel, and then matches whole words. Folding is what lets "شغّل" and "شغل"
     be one word and "الوايفاي" and "الواي فاي" be one thing. */
  function norm(text) {
    return String(text == null ? '' : text)
      .toLowerCase()
      .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
      .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627')
      .replace(/\u0649/g, '\u064A')
      .replace(/\u0629/g, '\u0647')
      .replace(/\u0624/g, '\u0648')
      .replace(/\u0626/g, '\u064A')
      .replace(/[\u0660-\u0669]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); })
      .replace(/[^0-9a-z\u0621-\u064A]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /* The verbs, as stems, with the prefixes and suffixes Arabic puts on them. A stem of three letters
     is never matched by prefix-of-word, because "شغالة" would then read as an order to turn something
     on and "الواي فاي شغال؟" is a question. */
  var ON_STEMS = ['شغل', 'فعل', 'فتح', 'وصل', 'حول'];
  var OFF_STEMS = ['قفل', 'طفي', 'عطل', 'غلق', 'وقف', 'الغى'];
  var PRE = ['', '\u0627', '\u0648', '\u0647', '\u064A', '\u062A', '\u0646', '\u0641', '\u0628'];
  var SUF = ['', '\u0647', '\u0647\u0627', '\u0644\u064A', '\u064A', '\u0648\u0627'];

  function form(stem, pre, suf) { return pre + stem + suf; }
  function buildSet(stems) {
    var set = {};
    for (var i = 0; i < stems.length; i++) {
      for (var p = 0; p < PRE.length; p++) {
        for (var q = 0; q < SUF.length; q++) set[form(stems[i], PRE[p], SUF[q])] = 1;
      }
    }
    return set;
  }
  var ON = buildSet(ON_STEMS);
  var OFF = buildSet(OFF_STEMS);

  /* Latin verbs, folded to one spelling each: turn on, switch on, enable, open. */
  /* "turn" and "switch" are not "on" on their own: "turn off wifi" is the opposite request, and a
     reader that treats the verb as the action runs the wrong task on a real sentence. "on" is the
     word that carries the direction. */
  var ON_EN = { on: 1, enable: 1, activate: 1, open: 1, start: 1 };
  var OFF_EN = { off: 1, disable: 1, deactivate: 1, stop: 1, close: 1 };

  /* The hyphen is a separator by the time a sentence gets here, so "wi-fi" arrives as two
     words; both spellings are the same thing to the reader. */
  var WIFI = { '\u0648\u0627\u064A \u0641\u0627\u064A': 1, '\u0648\u0627\u064A\u0641\u0627\u064A': 1, '\u0648\u064A\u0641\u064A': 1, 'wifi': 1, 'wi fi': 1, 'wlan': 1, 'wireless': 1 };

  /* Every other thing the phone can be asked to do that LUCID has no task for. Kept as whole words
     after folding, so "صوت" in a sentence about a song is not read as a device command. */
  var OTHER_DEVICE = ['\u0628\u0644\u0648\u062A\u0648\u062B', 'bluetooth', '\u0628\u064A\u0627\u0646\u0627\u062A', '\u062F\u0627\u062A\u0627',
    '\u0637\u064A\u0631\u0627\u0646', '\u0631\u0633\u0627\u0644\u0647', '\u0631\u0633\u0627\u064A\u0644', '\u0645\u0633\u062C', '\u0645\u0643\u0627\u0644\u0645\u0647',
    '\u0627\u062A\u0635\u0627\u0644', '\u0645\u0646\u0628\u0647', '\u0643\u0627\u0645\u064A\u0631\u0627', '\u0633\u0637\u0648\u0639', '\u0635\u0648\u062A',
    '\u0646\u0648\u0631', 'alarm', 'camera', 'brightness', 'volume', 'airplane', 'message'];

  var QUESTION = ['\u0647\u0644', '\u0627\u0632\u0627\u064A', '\u0644\u064A\u0647', '\u0641\u064A\u0646', '\u0627\u0645\u062A\u0649', '\u0643\u0627\u0645', '\u0645\u064A\u0646',
    '\u0634\u063A\u0627\u0644', '\u0634\u063A\u0627\u0644\u0647', '\u0634\u063A\u0627\u0644\u064A\u0646', '\u0641\u064A\u0647', '\u0645\u0648\u062C\u0648\u062F', 'what', 'why', 'how', 'where', 'is'];
  var NEGATION = ['\u0645\u0634', '\u0645\u0641\u064A\u0634', '\u0645\u0627\u0641\u064A\u0634', '\u0645\u0627\u0628\u0642\u0627\u0634', '\u0628\u0644\u0627\u0634', '\u0644\u0627', 'not', "don't", 'dont', 'no'];
  var POLITE = ['\u0645\u0646 \u0641\u0636\u0644\u0643', '\u0644\u0648 \u0633\u0645\u062D\u062A', '\u0645\u0645\u0643\u0646', '\u0639\u0627\u064A\u0632', '\u0639\u0627\u0648\u0632', '\u0639\u0627\u064A\u0632\u0647',
    'please', 'can you', 'could you', 'i want', 'i need'];

  function has(list, tokens, joined) {
    for (var i = 0; i < list.length; i++) {
      if (list[i].indexOf(' ') >= 0) { if (joined.indexOf(' ' + list[i] + ' ') >= 0) return true; }
      else if (tokens.indexOf(list[i]) >= 0) return true;
    }
    return false;
  }
  function hasWifi(tokens, joined) {
    for (var k in WIFI) {
      if (k.indexOf(' ') >= 0) { if (joined.indexOf(' ' + k + ' ') >= 0) return true; }
      else if (tokens.indexOf(k) >= 0) return true;
    }
    return false;
  }
  function hasOn(tokens) {
    for (var i = 0; i < tokens.length; i++) if (ON[tokens[i]] || ON_EN[tokens[i]]) return true;
    return false;
  }
  function hasOff(tokens) {
    for (var i = 0; i < tokens.length; i++) if (OFF[tokens[i]] || OFF_EN[tokens[i]]) return true;
    return false;
  }
  function hasAnyVerb(tokens) { return hasOn(tokens) || hasOff(tokens); }

  /* Egyptian Arabic attaches the definite article to the noun he is talking about ("الواي فاي"), and
     the same word is a different string with it. So nouns and adjectives are matched on the token with
     a leading "ال" taken off, and verbs are matched on the token as typed: a verb does not take the
     article, and stripping it there would read "الشغل" (the work) as the order "شغل" (turn on). */
  function stripAl(t) {
    return (t.length > 3 && t.slice(0, 2) === '\u0627\u0644') ? t.slice(2) : t;
  }

  /* The reader. Returns one of the three answers and nothing else. */
  function classify(text) {
    var raw = String(text == null ? '' : text);
    var n = norm(raw);
    var tokens = n ? n.split(' ') : [];
    var base = tokens.map(stripAl);
    var joined = ' ' + base.join(' ') + ' ';
    var wifi = hasWifi(base, joined);
    var question = /[?\u061F]/.test(raw) || has(QUESTION, base, joined);
    var negation = has(NEGATION, base, joined);
    var on = hasOn(tokens);
    var off = hasOff(tokens);
    var other = has(OTHER_DEVICE, base, joined);

    if (wifi && on && !off && !negation && !question) {
      return { kind: 'task', task: 'wifi-on', autostart: true, why: 'the sentence named the action and the thing' };
    }
    if (wifi && !on && !off && !negation && !question && (tokens.length <= 6 || has(POLITE, base, joined))) {
      return { kind: 'task', task: 'wifi-on', autostart: false, why: 'the sentence named the thing, not the action: the panel opens and waits for his press' };
    }
    if (wifi && off && !on) {
      return { kind: 'refuse', why: 'turning the Wi-Fi off is a real request and there is no task for it' };
    }
    if (other && hasAnyVerb(tokens)) {
      return { kind: 'refuse', why: 'a device command with no task behind it' };
    }
    return { kind: 'chat', why: 'not a device request' };
  }

  /* ---------- doing it ---------- */

  function bridge() {
    try { return (typeof window !== 'undefined' && window.LucidAndroid) ? window.LucidAndroid : null; }
    catch (e) { return null; }
  }
  /* Present means the method exists, not that a string was found. A bridge without the method is the
     same as no bridge: it starts nothing and says so. */
  function available() {
    var b = bridge();
    return !!(b && typeof b.openControlPanel === 'function');
  }

  /* The whole path for one typed sentence. Returns null when the sentence is not about the device, so
     the caller goes on to the model; otherwise the line to put on screen, and the task started. */
  function run(text) {
    var c = classify(text);
    if (c.kind === 'chat') return null;
    if (c.kind === 'refuse') return { kind: 'refuse', text: s('refuse'), why: c.why };
    if (!available()) return { kind: 'refuse', text: s('phoneOnly'), why: 'no phone-control bridge on this platform' };
    try {
      bridge().openControlPanel(c.task, !!c.autostart);
    } catch (e) {
      return { kind: 'refuse', text: s('noBridge'), why: 'the bridge threw: ' + (e && e.message ? e.message : e) };
    }
    return { kind: 'task', task: c.task, autostart: !!c.autostart, text: s(c.autostart ? 'turning' : 'armed'), why: c.why };
  }

  /* The door in Settings: the panel with nothing armed. */
  function openPanel() {
    if (!available()) return { ok: false, text: s('phoneOnly') };
    try { bridge().openControlPanel('', false); return { ok: true }; }
    catch (e) { return { ok: false, text: s('noBridge') }; }
  }

  /* ---------- the door ---------- */

  /* One row in Settings, on the phone only: the panel is a native screen and the bridge is the
     Android app's, so a row on the web or the desktop build would be a door onto nothing. The row is
     injected rather than written into index.html because a static row carries data-i18n and would
     need a key in every pack, which is the languages lane's file and not this one's. */
  /* One string, and one key: the row says "Phone control" and carries an arrow. A hint line and a
     button label would be two more strings in no pack, and every extra English string in an Arabic app
     is the unfinished detail he notices. The key "Phone control" is routed to the languages lane; until
     it lands the label follows the app's language for Arabic and English and falls back to English,
     never to nothing. */
  function rowLabel() { return s('rowTitle'); }

  function relabel() {
    try {
      var el = document.getElementById('phoneControlLabel');
      if (el) el.textContent = rowLabel();
      var arrow = document.getElementById('phoneControlArrow');
      if (arrow) {
        var rtl = false;
        try { rtl = (document.documentElement.getAttribute('dir') || '').toLowerCase() === 'rtl'; } catch (e) {}
        arrow.style.transform = rtl ? 'scaleX(-1)' : '';
      }
    } catch (e) {}
  }

  function injectRow() {
    try {
      if (!available()) return false;
      var body = document.querySelector('#settings .tab-body[data-panel="general"]');
      if (!body) return false;
      if (document.getElementById('phoneControlRow')) { relabel(); return true; }
      var row = document.createElement('button');
      row.type = 'button';
      row.className = 'row';
      row.id = 'phoneControlRow';
      row.setAttribute('style', 'display:flex;align-items:center;justify-content:space-between;width:100%;background:none;border:0;padding:10px 0;color:inherit;font:inherit;text-align:inherit;cursor:pointer');
      var label = document.createElement('span');
      label.id = 'phoneControlLabel';
      label.textContent = rowLabel();
      var arrow = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      arrow.id = 'phoneControlArrow';
      arrow.setAttribute('viewBox', '0 0 24 24');
      arrow.setAttribute('width', '16');
      arrow.setAttribute('height', '16');
      arrow.setAttribute('fill', 'none');
      arrow.setAttribute('stroke', 'currentColor');
      arrow.setAttribute('stroke-width', '2');
      arrow.setAttribute('stroke-linecap', 'round');
      arrow.setAttribute('stroke-linejoin', 'round');
      arrow.setAttribute('aria-hidden', 'true');
      arrow.innerHTML = '<path d="M9 6l6 6-6 6"/>';
      row.appendChild(label);
      row.appendChild(arrow);
      row.onclick = function () { openPanel(); };
      body.appendChild(row);
      /* The language can land after this row is built: the boot path repaints the page's own strings
         once the pack is in, and a label read before that would stay English in an Arabic app. */
      try {
        new MutationObserver(relabel).observe(document.documentElement, { attributes: true, attributeFilter: ['lang', 'dir'] });
      } catch (e) {}
      relabel();
      return true;
    } catch (e) { return false; }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', injectRow);
    else injectRow();
  }

  window.LucidControl = {
    classify: classify,
    run: run,
    openPanel: openPanel,
    available: available,
    injectRow: injectRow,
    strings: s,
    /* for the self-test, which runs in node where there is no document */
    _norm: norm
  };
})();
