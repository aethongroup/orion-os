/* LUCID extras: read aloud, quote reply, keyboard shortcuts. Works on top of the existing chat DOM; nothing here changes stored data. */
(function () {
  'use strict';
  var root = document.documentElement;
  /* ar-EG and ar-SA are Arabic too: testing for the legacy code 'ar' left the account block and
     the download labels in English for every Arabic interface that ships today. */
  var ar = function () { return /^ar/i.test(String(root.lang || '')); };
  var $ = function (s) { return document.querySelector(s); };
  /* One English source string per label, resolved by the page translator at render. The old table held
     one Arabic and one English string and chose by "is this Arabic", so a Hebrew or Hindi interface got
     English it could never change, and no pack could reach these labels at all. */
  var tx = { listen: 'Listen', stop: 'Stop', quote: 'Quote',
    keys: 'Shortcuts' };
  /* The key combinations stay Latin in every language: a translated key name would be a lie about
     which key to press, and the label in front of them is the only part a pack translates. */
  var KEYS_HINT = 'Ctrl/Cmd+K search, Ctrl/Cmd+Shift+O new chat, / focus message, Esc stop or close, Ctrl/Cmd+, settings';
  /* tt lives in the download-sheet block further down this file, which is a separate closure: calling it
     from here threw "tt is not defined" on every label this block paints. Each block resolves its own. */
  /* Pack first. trText() does not translate on an Arabic page, it wraps the Latin string in isolation
     marks, so every toast in this file read English beside Arabic. __PTR is the app's pack-first
     translator; trText() remains the fallback for a page that has not published it. */
  function tt(s) { try { return (typeof window.__PTR === 'function') ? window.__PTR(s) : (window.trText ? window.trText(s) : s); } catch (e) { return s; } }
  function T(k) { return tt(tx[k]); }
  function toast(m) { try { if (typeof window.toast === 'function') window.toast(m); } catch (e) {} }

  /* Read aloud. This control used to speak through the browser's own engine only, and where the
     engine has no voice for the language it flipped its own label back to "Listen" and stopped:
     a button that changes its label and does nothing else. An audit at 390 saw exactly that - no
     audio element, no request, no message. So: the server voice first (it answers with real bytes,
     which is something a person or a test can point at), the device voice as the fallback, and a
     sentence when neither works. The button carries data-engine and the audio element carries
     data-lucid-tts and data-bytes, so "it played" is a fact on the page rather than a claim. */
  var speaking = null, ttsAudio = null, ttsRun = 0;
  function ttsFail(m) { try { if (typeof window.toast === 'function') window.toast(m); } catch (e) {} }
  function ttsStop() {
    ttsRun++;
    try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) {}
    if (ttsAudio) { try { ttsAudio.pause(); } catch (e) {} try { ttsAudio.remove(); } catch (e) {} ttsAudio = null; }
    if (speaking) { speaking.textContent = T('listen'); speaking.removeAttribute('aria-pressed'); speaking.removeAttribute('data-engine'); speaking = null; }
  }
  function speakServer(btn, body, lang, run) {
    var url = '/api/tts?lang=' + encodeURIComponent(lang) + '&text=' + encodeURIComponent(body.slice(0, 900));
    return fetch(url).then(function (r) { if (!r.ok) throw new Error('tts ' + r.status); return r.blob(); }).then(function (blob) {
      if (run !== ttsRun || speaking !== btn) return false;
      if (!blob || !blob.size) throw new Error('empty');
      var a = document.createElement('audio');
      a.setAttribute('data-lucid-tts', lang);
      a.setAttribute('data-bytes', String(blob.size));
      a.preload = 'auto';
      a.src = URL.createObjectURL(blob);
      a.style.display = 'none';
      document.body.appendChild(a);
      ttsAudio = a;
      btn.setAttribute('data-engine', 'server-tts');
      a.onended = function () { if (speaking === btn) ttsStop(); };
      return a.play().then(function () { return true; }).catch(function () { throw new Error('blocked'); });
    });
  }
  function speak(btn, text) {
    if (speaking === btn) { ttsStop(); return; }
    ttsStop();
    var run = ttsRun;
    speaking = btn; btn.textContent = T('stop'); btn.setAttribute('aria-pressed', 'true');
    var body = String(text || '').slice(0, 4000);
    var lang = /[\u0600-\u06FF]/.test(body) ? 'ar' : 'en';
    speakServer(btn, body, lang, run).catch(function () {
      if (run !== ttsRun || speaking !== btn) return;
      var s = window.speechSynthesis;
      var voices = s ? (s.getVoices() || []).filter(function (v) { return String(v.lang || '').toLowerCase().indexOf(lang) === 0; }) : [];
      if (!s || !voices.length) { ttsStop(); ttsFail(tt('Could not speak the reply, read the text')); return; }
      var started = false;
      var u = new SpeechSynthesisUtterance(body);
      u.lang = voices[0].lang; u.voice = voices[0];
      u.onstart = function () { started = true; btn.setAttribute('data-engine', 'speechSynthesis'); };
      u.onend = function () { if (speaking === btn) ttsStop(); };
      u.onerror = function () { if (speaking === btn) { ttsStop(); ttsFail(tt('Could not speak the reply, read the text')); } };
      s.cancel(); s.speak(u);
      setTimeout(function () { if (speaking === btn && !started) { ttsStop(); ttsFail(tt('Sound is blocked. Tap the screen and try again')); } }, 1500);
    });
  }
  function decorate(msg) {
    if (msg.classList.contains('user')) return;
    var tools = msg.querySelector('.msg-tools'); if (!tools || tools.querySelector('.x-quote')) return;
    var md = msg.querySelector('.md'); if (!md || !md.textContent.trim()) return;
    if (window.speechSynthesis) {
      var l = document.createElement('button'); l.type = 'button'; l.className = 'tool-btn x-listen'; l.textContent = T('listen');
      l.onclick = function () { speak(l, md.innerText); }; tools.appendChild(l);
    }
    var q = document.createElement('button'); q.type = 'button'; q.className = 'tool-btn x-quote'; q.textContent = T('quote');
    q.onclick = function () {
      var inp = $('#input'); if (!inp) return;
      var sel = String(window.getSelection && window.getSelection() || '').trim();
      var body = (sel || md.innerText.trim()).slice(0, 280).replace(/\n+/g, ' ');
      inp.value = '> ' + body + '\n\n'; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.focus();
      inp.setSelectionRange(inp.value.length, inp.value.length);
    };
    tools.appendChild(q);
  }

  /* ---------- link cards: raw URLs and [text](url) become tappable chips ---------- */
  function chipify(a) {
    if (a.dataset.chip || a.closest('.code-block, pre, code, .sources')) return;
    var href = a.getAttribute('href') || ''; var u;
    try { u = new URL(href); } catch (e) { return; }
    if (!/^https?:$/.test(u.protocol)) return;
    a.dataset.chip = '1'; a.classList.add('link-chip');
    var host = u.hostname.replace(/^www\./, '');
    var label = (a.textContent || '').trim();
    var raw = !label || label === href || /^https?:\/\//.test(label);
    var path = (u.pathname + u.search).replace(/\/$/, '');
    if (path.length > 38) path = path.slice(0, 36) + '\u2026';
    var dot = document.createElement('span'); dot.className = 'lc-dot'; dot.textContent = host.charAt(0).toUpperCase();
    var tx = document.createElement('span'); tx.className = 'lc-text';
    var b = document.createElement('b'); b.textContent = raw ? host : label.slice(0, 70);
    var sm = document.createElement('small'); sm.textContent = raw ? (path || '') : host + path;
    tx.appendChild(b); if (sm.textContent) tx.appendChild(sm);
    var go = document.createElement('span'); go.className = 'lc-go'; go.textContent = '\u2197';
    a.textContent = ''; a.title = href; a.appendChild(dot); a.appendChild(tx); a.appendChild(go);
  }
  function chips() { var all = document.querySelectorAll('#messages .msg'); for (var i = Math.max(0, all.length - 3); i < all.length; i++) all[i].querySelectorAll('.md a:not([data-chip])').forEach(chipify); }

  /* ---------- sending: keep the newest message in view ---------- */
  var pinTimer = 0;
  function pinBottom() {
    var b = $('#chatScroll'); if (!b) return;
    b.style.scrollBehavior = 'auto'; var n = 0;
    clearTimeout(pinTimer);
    (function f() { b.scrollTop = b.scrollHeight; if (++n < 9) pinTimer = setTimeout(f, 70); else b.style.scrollBehavior = ''; })();
  }
  var lastCount = 0;
  function onMsgs(list) {
    chips();
    var n = document.querySelectorAll('#messages .msg').length;
    var last = document.querySelector('#messages .msg:last-child');
    var userJust = last && (last.classList.contains('user') || last.querySelector('.wait'));
    if (n > lastCount && userJust) pinBottom();
    lastCount = n;
  }
  /* call timer */
  var vt = 0, vs = 0;
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function watchVoice() {
    var v = document.getElementById('voice'); if (!v) return;
    new MutationObserver(function () {
      clearInterval(vt); var el = document.getElementById('vcTimer');
      if (!v.hidden) { vs = Date.now(); if (el) el.textContent = '00:00'; vt = setInterval(function () { var s = Math.floor((Date.now() - vs) / 1000); if (el) el.textContent = pad(Math.floor(s / 60)) + ':' + pad(s % 60); }, 1000); }
    }).observe(v, { attributes: true, attributeFilter: ['hidden'] });
  }
  function scan() { document.querySelectorAll('#messages .msg').forEach(decorate); }
  function ballTag() { var w = document.querySelectorAll('#messages .wait.anim-ball'); document.querySelectorAll('#messages .msg.ball-free').forEach(function (m) { if (!m.querySelector('.wait.anim-ball')) m.classList.remove('ball-free'); }); w.forEach(function (e) { var md = e.parentElement, m = e.closest('.msg'); if (m && md && md.classList.contains('md') && md.children.length === 1 && md.textContent.trim() === '') m.classList.add('ball-free'); }); }
  function scanTail() { ballTag(); var all = document.querySelectorAll('#messages .msg'); for (var i = Math.max(0, all.length - 3); i < all.length; i++) decorate(all[i]); }

  /* account: the floating sign-in button is gone, sign-in lives in Settings */
  function accountRow() {
    var nm = document.getElementById('setName'); if (!nm || document.getElementById('xAccount')) return;
    var row = nm.closest('label') || nm.parentElement; if (!row || !row.parentElement) return;
    /* The address and the action are two different things and they do not share a control. An action
       and an identifier in one pill reads as "sign out" applied to the email: the row's label says what
       the row is, the address is the row's value, and signing out is a control of its own at the row's
       end. Reading it left to right, or right to left, now gives the same sentence. */
    var d = document.createElement('div'); d.className = 'row acct-row'; d.id = 'xAccount';
    var s = document.createElement('span');
    var v = document.createElement('span'); v.className = 'acct-val';
    var b = document.createElement('button'); b.type = 'button'; b.className = 'ghost-btn acct-out';
    /* One auth object now: the shared control. It exposes user(), open() and signOut(), and it owns the
       dialog. Reading signedIn/email off it was reading LUCID's own module's shape, which no longer
       exists here, so the button said "Account" while the dialog knew the session - the same split, on
       the other side. The state comes from user(), which is the source the dialog renders from. */
    function me() { var A = window.AethonAuth; try { return (A && A.user) ? A.user() : null; } catch (e) { return null; } }
    /* The row's two words come from the pack, not from trText(). On an Arabic page trText() does not
       translate - it wraps the Latin string in isolation marks - so the row would read English beside
       Arabic. window.__PTR is the pack-first translator the app publishes; tt() stays as the fallback
       for a page that has not published it yet. */
    function L(str) { try { return (typeof window.__PTR === 'function') ? window.__PTR(str) : tt(str); } catch (e) { return tt(str); } }
    function paint() {
      var u = me();
      s.textContent = L('Account');
      v.textContent = (u && u.email) ? u.email : '';
      b.textContent = u ? L('Sign out') : L('Sign in');
      b.setAttribute('aria-label', b.textContent);
    }
    b.onclick = function () { var A = window.AethonAuth; if (!A) return; if (me() && A.signOut) A.signOut(); else if (A.open) A.open(); paint(); };
    d.appendChild(s); d.appendChild(v); d.appendChild(b); row.parentElement.insertBefore(d, row.nextSibling); paint();
    try { new MutationObserver(paint).observe(document.documentElement, { attributes: true, attributeFilter: ['lang', 'dir'] }); } catch (e) {}
    window.addEventListener('aethon-auth', paint);
    window.addEventListener('datum-auth', paint);
  }

  /* desktop: modern in-app exit dialog (Exit / Minimize to tray / Cancel) */
  function exitDialog() {
    var d = window.aethonDesktop, C = window.Capacitor, capApp = C && C.Plugins && C.Plugins.App;
    var mobile = !(d && d.onAskClose) && !!capApp;
    if (!(d && d.onAskClose) && !mobile) return;
    var box = null;
    function close(choice) {
      if (box) { box.remove(); box = null; }
      if (mobile) { try { if (choice === 'exit') capApp.exitApp(); else if (choice === 'tray') capApp.minimizeApp(); } catch (e) {} } else d.closeChoice(choice);
    }
    function ask() {
      if (box) return;
      var tx = mobile ? (ar() ? { t: 'تقفل LUCID؟', p: 'تقدر تقفله خالص أو تسيبه شغال في الخلفية.', x: 'خروج', m: 'تصغير', c: 'إلغاء' } : { t: 'Close LUCID?', p: 'Quit completely, or keep it in the background.', x: 'Exit', m: 'Minimize', c: 'Cancel' })
        : (ar() ? { t: 'تقفل LUCID؟', p: 'تقدر تقفله خالص أو تسيبه شغال في الخلفية.', x: 'خروج', m: 'تصغير للتراي', c: 'إلغاء' } : { t: 'Close LUCID?', p: 'Quit completely, or keep it running in the tray.', x: 'Exit', m: 'Minimize to tray', c: 'Cancel' });
      box = document.createElement('div'); box.className = 'exit-dlg'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
      var card = document.createElement('div'); card.className = 'exit-card';
      var h = document.createElement('h2'); h.textContent = tx.t; var p = document.createElement('p'); p.textContent = tx.p;
      var row = document.createElement('div'); row.className = 'exit-actions';
      function btn(label, cls, ch) { var b = document.createElement('button'); b.type = 'button'; b.className = cls; b.textContent = label; b.onclick = function () { close(ch); }; return b; }
      row.appendChild(btn(tx.c, 'exit-btn', 'cancel')); row.appendChild(btn(tx.m, 'exit-btn', 'tray')); row.appendChild(btn(tx.x, 'exit-btn danger', 'exit'));
      card.appendChild(h); card.appendChild(p); card.appendChild(row); box.appendChild(card);
      box.addEventListener('mousedown', function (e) { if (e.target === box) close('cancel'); });
      document.addEventListener('keydown', function esc(e) { if (!box) { document.removeEventListener('keydown', esc); return; } if (e.key === 'Escape') { document.removeEventListener('keydown', esc); close('cancel'); } });
      document.body.appendChild(box); var f = row.querySelector('.danger'); if (f) f.focus();
    }
    window.__lucidAskExit = ask;
    if (!mobile) d.onAskClose(ask);
  }
  function init() {
    accountRow(); var sb = document.getElementById('settingsBtn'); if (sb) sb.addEventListener('click', function () { setTimeout(accountRow, 50); });
    watchVoice();
    var m = $('#messages'); if (m) { var dt = 0, t0 = 0; new MutationObserver(function () { ballTag(); var now = Date.now(); if (!dt) t0 = now; clearTimeout(dt); var lm = document.querySelector('#messages .msg:last-child'); var fast = lm && (lm.classList.contains('user') || lm.querySelector('.wait')); dt = setTimeout(function () { dt = 0; scanTail(); onMsgs(); }, fast ? 60 : (now - t0 > 1500 ? 0 : 350)); }).observe(m, { childList: true, subtree: true }); scan(); lastCount = document.querySelectorAll('#messages .msg').length; chips(); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  document.addEventListener('keydown', function (e) {
    var mod = e.ctrlKey || e.metaKey, tag = (e.target && e.target.tagName) || '', typing = /INPUT|TEXTAREA|SELECT/.test(tag) || (e.target && e.target.isContentEditable);
    if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); var sb = $('#sidebar'); if (sb && !sb.classList.contains('open') && innerWidth <= 900) { var mb = $('#menuBtn'); if (mb) mb.click(); } var s = $('#chatSearch'); if (s) setTimeout(function () { s.focus(); s.select && s.select(); }, 60); return; }
    if (mod && e.shiftKey && e.key.toLowerCase() === 'o') { e.preventDefault(); var n = $('#newChat'); if (n) n.click(); return; }
    if (mod && e.key === ',') { e.preventDefault(); var st = $('#settingsBtn'); if (st) st.click(); return; }
    if (e.key === '/' && !typing && !mod) { var i = $('#input'); if (i) { e.preventDefault(); i.focus(); } return; }
    if (e.key === '?' && !typing) { toast(T('keys') + ': ' + KEYS_HINT); return; }
    if (e.key === 'Escape') {
      var open = document.querySelector('.modal:not([hidden])'); if (open) { var c = open.querySelector('.icon-btn'); if (c) c.click(); return; }
      var sb2 = $('.composer.gen #sendBtn'); if (sb2) sb2.click();
    }
  });
})();

/* ---- Download button (web only): links to the DOWNLOADS host's /dl/lucid/<os>, absolutely.
   It used to be a relative /dl/<os>, which resolved against the LUCID host - and that host carries no /dl rules,
   so every download link on the live page answered 404 (measured 23:16, 13 Dec: the same paths on
   https://datum-dl.pages.dev/dl/lucid/<os> answer 302 to the release asset). The route lives on the downloads
   host, so the link has to name it.
   On a Mac the build differs by chip: arm64 and Intel dmgs are separate files and an arm64 dmg does not
   run on an Intel Mac. The button picks by the browser's own architecture report and says on its face
   which build it picked, so the choice is never a silent guess; the two links under it are the manual
   switch for any browser that cannot tell (Safari has no userAgentData, and most Mac users are on it).
   When the architecture genuinely cannot be determined the button stays on /dl/mac, the arm64 build,
   and the label makes no claim about which chip. ---- */
(function () {
  if (window.LucidNative && window.LucidNative.isNative) return;
  /* AND NOT INSIDE THE DESKTOP SHELL EITHER. The Electron app sets window.aethonDesktop, not
     LucidNative, so this panel used to paint inside the app and invite a person to download the app they
     were already running - naming their own machine and chip under it. A download chooser inside the
     installed app is a defect, not a design: the shell has an updater behind that same bridge, so the slot
     is handed to the update row below, and the site keeps its panel untouched because there it is the
     store. Found by looking at the mac install proof's own screenshot rather than at the code. */
  if (window.aethonDesktop && window.aethonDesktop.update) return;
  var ua = navigator.userAgent || '', plat = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '';
  var touch = navigator.maxTouchPoints > 1, os = '';
  if (/Android/i.test(ua)) os = 'android';
  else if (/iPhone|iPad|iPod/i.test(ua) || (/Mac/i.test(plat) && touch)) os = 'ios';
  else if (/Win/i.test(plat) || /Windows/i.test(ua)) os = 'windows';
  else if (/Mac/i.test(plat) || /Macintosh/i.test(ua)) os = 'mac';
  else if (/Linux|X11|CrOS/i.test(plat + ua)) os = 'linux';
  var NAMES = { android: 'Android', windows: 'Windows', linux: 'Linux', mac: 'macOS', ios: '' };
  /* Chip names stay as they are in every language, the way the sheet below already shows them. */
  var CHIP = { arm64: 'Apple silicon', x86: 'Intel' };
  var arch = null;   // null means this browser did not say, not that the Mac is unknown
  var DL_BASE = 'https://datum-dl.pages.dev/dl/lucid/';
  function macHref() { return DL_BASE + (arch === 'x86' ? 'mac-intel' : 'mac'); }
  function label() {
    var base = NAMES[os] ? tt(NAMES[os]) : '';
    if (os === 'mac' && arch && CHIP[arch]) base += ' · ' + CHIP[arch];
    return base;
  }
  function paint() {
    if (OFF.indexOf(os) >= 0) {
      document.querySelectorAll('[data-dl]').forEach(function (b) { b.hidden = true; });
      document.querySelectorAll('[data-dl-arch]').forEach(function (row) { row.hidden = true; });
      return;
    }
    var href = os === 'mac' ? macHref() : DL_BASE + os;
    document.querySelectorAll('[data-dl]').forEach(function (b) {
      if (os && os !== 'ios') b.href = href;
      var o = b.querySelector('.dl-os'); if (o) o.textContent = label();
    });
    /* The sheet is built once and kept, so a language change has to relabel it in place or it stays
       in the language it was opened in. */
    if (sheet) {
      var sh = sheet.querySelector('h4'); if (sh) sh.textContent = tt('Download app');
      sheet.querySelectorAll('a[data-code]').forEach(function (l) { l.textContent = tt(l.getAttribute('data-code')); });
    }
    document.querySelectorAll('[data-dl-arch]').forEach(function (row) {
      row.hidden = os !== 'mac';
      row.querySelectorAll('a[data-arch]').forEach(function (a) {
        if (a.getAttribute('data-arch') === arch) a.setAttribute('aria-current', 'true');
        else a.removeAttribute('aria-current');
      });
    });
  }
  /* The Android route is off until a build passes its control gate; lucid-web/_worker.js says the same
     thing in DL_OS. A card that leads to a 404 is its own defect, so the card is hidden and the sheet
     does not offer Android either. Both come back in the same change that turns the route on. */
  /* Nothing is off. Android used to be, on the reasoning that the Play Store carried it - but this page is the
     store, he has no computer, and his instruction was that every program installs from the browser on Android,
     Windows and iPhone without Play or the App Store. A page that hides its install button on the only device he
     owns is the store not working for the person it is for. The Android button points at the same /dl route as
     everything else and starts the APK download; it does not send anyone to Play. */
  var OFF = [];
  var ALL = [['Android', 'android'], ['Windows', 'windows'], ['macOS (Apple silicon)', 'mac'], ['macOS (Intel)', 'mac-intel'], ['Linux AppImage', 'linux'], ['Linux .deb', 'linux-deb']];
  var sheet = null;
  /* Pack first. trText() does not translate on an Arabic page, it wraps the Latin string in isolation
     marks, so every toast in this file read English beside Arabic. __PTR is the app's pack-first
     translator; trText() remains the fallback for a page that has not published it. */
  function tt(s) { try { return (typeof window.__PTR === 'function') ? window.__PTR(s) : (window.trText ? window.trText(s) : s); } catch (e) { return s; } }
  function openSheet(e) {
    if (e) e.preventDefault();
    if (!sheet) {
      sheet = document.createElement('div'); sheet.className = 'dl-sheet'; sheet.hidden = true;
      var c = document.createElement('div'); c.className = 'dl-card';
      var h = document.createElement('h4'); h.textContent = tt('Download app'); c.appendChild(h);
      ALL.forEach(function (a) { if (OFF.indexOf(a[1]) >= 0) return; var l = document.createElement('a'); l.href = DL_BASE + a[1]; l.setAttribute('data-code', a[0]); l.textContent = tt(a[0]); c.appendChild(l); });
      sheet.appendChild(c); sheet.onclick = function (ev) { if (ev.target === sheet) sheet.hidden = true; };
      document.body.appendChild(sheet);
    }
    sheet.hidden = false;
  }
  function init() {
    try { new MutationObserver(paint).observe(document.documentElement, { attributes: true, attributeFilter: ['lang', 'dir'] }); } catch (e) {}
    document.querySelectorAll('[data-dl]').forEach(function (b) {
      if (OFF.indexOf(os) >= 0) { b.hidden = true; return; }
      b.hidden = false;
      if (os === 'ios' || !os) { b.href = '#'; b.addEventListener('click', openSheet); }
    });
    paint();
    if (os === 'mac' && navigator.userAgentData && navigator.userAgentData.getHighEntropyValues) {
      navigator.userAgentData.getHighEntropyValues(['architecture']).then(function (v) {
        /* Chrome reports 'arm' for Apple silicon, not 'arm64', and 'x86' for Intel. Anything else is
           left as unknown rather than assumed, so the label never claims a chip it was not told. */
        var a = v && v.architecture ? String(v.architecture).toLowerCase() : '';
        if (/x86|intel/.test(a)) { arch = 'x86'; paint(); }
        else if (/arm/.test(a)) { arch = 'arm64'; paint(); }
      }).catch(function () {});
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();

/* Welcome fit: the fade only when the pane scrolls, and the compact layout when the pane is too short for the hero art. */
(function () {
  function fitWelcome() {
    var w = document.getElementById('welcome');
    if (!w) return;
    var pane = w.clientHeight;
    if (!pane) return;
    /* Measure the thing the check measures: the gap between the last card and the composer's top edge,
       not the pane's own overflow. The composer floats over the bottom of this list, so a pane that
       "fits" can still park the last card underneath it - the Linux UI check caught the last card
       12px under the composer at the default window size while every height test said it fitted.
       Tighten the cards first, drop the hero art only if that is still not enough, and re-measure
       after each step because both steps change the height they are measuring. */
    function gap() {
      var comp = document.querySelector('.composer');
      var sug = w.querySelectorAll('.sug');
      var last = sug.length ? sug[sug.length - 1] : null;
      if (!comp || !last) return null;
      return Math.round(comp.getBoundingClientRect().top - last.getBoundingClientRect().bottom);
    }
    w.classList.remove('compact', 'tight');
    var g = gap();
    if (g !== null && g < 8) w.classList.add('tight');
    g = gap();
    if (g !== null && g < 8) w.classList.add('compact');
    g = gap();
    w.classList.toggle('scrolls', w.scrollHeight > pane + 1 || (g !== null && g < 0));
  }
  function schedule() { clearTimeout(window.__fitT); window.__fitT = setTimeout(fitWelcome, 50); }
  if (document.readyState !== 'loading') schedule(); else document.addEventListener('DOMContentLoaded', schedule);
  window.addEventListener('resize', schedule);
  window.addEventListener('orientationchange', schedule);
  [200, 700, 1500, 3000].forEach(function (t) { setTimeout(fitWelcome, t); });
  var mo = new MutationObserver(schedule);
  document.addEventListener('DOMContentLoaded', function () {
    var w = document.getElementById('welcome');
    if (w) mo.observe(w, { childList: true, subtree: true });
    var m = document.querySelector('.main');
    if (m) mo.observe(m, { childList: true, subtree: false });
  });
  window.__fitWelcome = fitWelcome;
})();

/* ---- The update row (desktop only): what the sidebar says about updates once the download panel is
   gone. It exists because silence is a claim too. Three answers and nothing else:
     the check said this build is the newest  -> the version the app reported, as a fact
     the check could not be answered          -> the sentence the packs already carry for that
     anything else (checking, idle, not asked)-> nothing at all, because a check nobody ran is not news
   "Up to date" is deliberately not a word this row invents: the honest statement is the version the
   updater was told, and a new sentence would ship in English to ninety-six languages until somebody
   wrote it by hand. */
(function () {
  var U = window.aethonDesktop && window.aethonDesktop.update;
  if (!U) return;
  /* ITS OWN TRANSLATOR. This file has two other IIFEs and each declares tt inside itself; this one did not,
     so tt('Version') threw a ReferenceError on the very first paint. The promise chain caught it and the
     re-ask's catch swallowed it, and the row sat in the document empty and hidden through three releases
     while every reading said the updater knew the version. Found by running the page in a real browser
     against a stand-in bridge that answers exactly what the app answers: cbErr "tt is not defined", and with
     this one function added the same stand-in paints "Version 1.10.107". */
  function tt(s) { try { return (typeof window.__PTR === 'function') ? window.__PTR(s) : (window.trText ? window.trText(s) : s); } catch (e) { return s; } }
  var row = null;
  function label(s) {
    var st = (s && s.status) || '';
    if (st === 'current') return { text: tt('Version') + ' ' + ((s && s.current) || ''), state: 'current' };
    /* A STALE FEED IS NOT A NETWORK FAILURE, and saying "could not check" for it tells a person the wrong thing:
       the service did answer, with something old. The app's updater refuses a document whose own staleAfter has
       passed (update-doc.cjs, errorKind 'stale'), and that answer gets its own sentence so a person knows the
       difference between "the network failed" and "our service is answering with old information". */
    if ((st === 'unknown' || st === 'error') && s && s.errorKind === 'stale') return { text: tt('The update service is answering with old information. Try again shortly.'), state: 'unknown' };
    if (st === 'unknown' || st === 'error') return { text: tt('Could not check for updates.'), state: 'unknown' };
    return null;   /* available is the update card's job; checking and idle have nothing to say yet */
  }
  function build() {
    var side = document.getElementById('sidebar'); if (!side) return null;
    var dl = side.querySelector('.dl-btn');
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'dl-btn upd-row'; b.hidden = true;
    b.addEventListener('click', function () {
      /* A press on the failure row is the person asking again. */
      if (b.getAttribute('data-upd') !== 'current') { try { U.check(); } catch (e) {} }
    });
    if (dl && dl.parentNode) dl.parentNode.insertBefore(b, dl); else side.appendChild(b);
    return b;
  }
  var painted = false;
  function paint(s) {
    if (!row) row = build(); if (!row) return;
    var l = null;
    /* A THROW HERE IS RECORDED, NOT SWALLOWED. The ReferenceError that kept this row blank for three releases
       disappeared into a .catch() and a try/catch, so the only evidence was an empty button. Now the error is
       on the element itself, where a reading can find it, and in the console. */
    try { l = label(s); } catch (e) {
      row.setAttribute('data-upd-error', String((e && e.message) || e));
      try { if (window.console && console.warn) console.warn('LUCID update row: ' + ((e && e.message) || e)); } catch (e2) {}
      return;
    }
    row.removeAttribute('data-upd-error');
    if (!l) { row.hidden = true; row.removeAttribute('data-upd'); return; }
    row.hidden = false; row.setAttribute('data-upd', l.state); row.textContent = l.text; painted = true;
  }
  try { U.onState(function (s) { paint(s); }); } catch (e) {}
  try { Promise.resolve(U.state()).then(paint).catch(function () { paint({ status: 'unknown' }); }); } catch (e) {}
  /* THE ROW DOES NOT TRUST ONE EVENT. Measured on the mac proof, run 50801340506: the row was in the document,
     empty and hidden, because the page's first state() read landed while the check was still running and the
     answer was pushed before this listener existed. A row that is only right when an event beats a script is
     not right, so it asks twice more and then stops. A real answer paints on the first of these. */
  [1500, 6000].forEach(function (ms) {
    setTimeout(function () {
      if (painted) return;
      try { Promise.resolve(U.state()).then(paint).catch(function () {}); } catch (e) {}
    }, ms);
  });
})();

/* PLACEMENT OF THE PREFERENCE CONTROLS (2026-12-22). The settings gear and the interface-language
   picker sat at the very bottom of the sidebar, under New chat, in one row. The gear belongs with the
   account controls, and a preference control belongs beside the control it sits next to in kind - the
   day/night toggle for the picker, in the header. At phone width the sidebar is the drawer and the
   header row has no room for another two controls, so both stay in the drawer's foot there.
   One element each, moved by width: never a second copy, so there is never a second state to keep
   in step, and both ids keep the handlers app.js already bound to them. */
(function () {
  /* This file loads before the sidebar markup, so the nodes are looked up after the parse,
     and once more on load: app.js runs later and a move made too early would be undone by a
     repaint that rebuilds the row. place() only moves a node when it is in the wrong parent,
     so running it twice costs nothing. */
  function init() {
  var gear = document.getElementById('settingsBtn');
  var lang = document.getElementById('langQuick');
  var foot = document.querySelector('.side-foot');
  var actions = document.querySelector('.top-actions');
  var theme = document.getElementById('themeBtn');
  if (!gear || !foot || !actions) return;
  var wide = window.matchMedia('(min-width:901px)');
  function place() {
    if (wide.matches) {
      if (gear.parentNode !== actions) actions.insertBefore(gear, actions.firstChild);
      if (lang && theme && lang.parentNode !== actions) actions.insertBefore(lang, theme);
    } else {
      if (gear.parentNode !== foot) foot.appendChild(gear);
      if (lang && lang.parentNode !== foot) foot.insertBefore(lang, foot.firstChild);
    }
  }
  place();
  if (wide.addEventListener) wide.addEventListener('change', place);
  else if (wide.addListener) wide.addListener(place);
  window.addEventListener('load', place);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
