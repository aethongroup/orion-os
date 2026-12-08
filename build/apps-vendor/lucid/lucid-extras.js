/* LUCID extras: read aloud, quote reply, keyboard shortcuts. Works on top of the existing chat DOM; nothing here changes stored data. */
(function () {
  'use strict';
  var root = document.documentElement;
  /* ar-EG and ar-SA are Arabic too: testing for the legacy code 'ar' left the account block and
     the download labels in English for every Arabic interface that ships today. */
  var ar = function () { return /^ar/i.test(String(root.lang || '')); };
  var $ = function (s) { return document.querySelector(s); };
  var tx = { listen: ['Listen', 'اسمع'], stop: ['Stop', 'وقّف'], quote: ['Quote', 'اقتبس'], keys: [
    'Shortcuts: Ctrl/Cmd+K search, Ctrl/Cmd+Shift+O new chat, / focus message, Esc stop or close, Ctrl/Cmd+, settings',
    'اختصارات: Ctrl/Cmd+K بحث، Ctrl/Cmd+Shift+O محادثة جديدة، / للكتابة، Esc للإيقاف أو الإغلاق، Ctrl/Cmd+, إعدادات'] };
  function T(k) { return tx[k][ar() ? 1 : 0]; }
  function toast(m) { try { if (typeof window.toast === 'function') window.toast(m); } catch (e) {} }

  var speaking = null;
  function speak(btn, text) {
    var s = window.speechSynthesis; if (!s) { return; }
    if (speaking === btn) { s.cancel(); speaking = null; btn.textContent = T('listen'); return; }
    s.cancel();
    if (speaking) speaking.textContent = T('listen');
    var u = new SpeechSynthesisUtterance(text.slice(0, 4000));
    u.lang = /[\u0600-\u06FF]/.test(text) ? 'ar-EG' : 'en-US';
    u.onend = u.onerror = function () { if (speaking === btn) { speaking = null; btn.textContent = T('listen'); } };
    speaking = btn; btn.textContent = T('stop'); s.speak(u);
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
    var d = document.createElement('div'); d.className = 'row'; d.id = 'xAccount';
    var s = document.createElement('span'); var b = document.createElement('button'); b.type = 'button'; b.className = 'ghost-btn';
    function paint() { var A = window.AethonAuth; s.textContent = ar() ? 'الحساب' : 'Account'; b.textContent = A && A.signedIn ? (ar() ? 'خروج (' + (A.email || '') + ')' : 'Sign out (' + (A.email || '') + ')') : (ar() ? 'تسجيل الدخول' : 'Sign in'); }
    b.onclick = function () { var A = window.AethonAuth; if (!A) return; if (A.signedIn && A.signOut) { A.signOut(); paint(); } else if (A.open) A.open(); else if (A.signIn) A.signIn(); };
    d.appendChild(s); d.appendChild(b); row.parentElement.insertBefore(d, row.nextSibling); paint();
    try { new MutationObserver(paint).observe(document.documentElement, { attributes: true, attributeFilter: ['lang', 'dir'] }); } catch (e) {}
    window.addEventListener('aethon-auth', paint);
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
    if (e.key === '?' && !typing) { toast(T('keys')); return; }
    if (e.key === 'Escape') {
      var open = document.querySelector('.modal:not([hidden])'); if (open) { var c = open.querySelector('.icon-btn'); if (c) c.click(); return; }
      var sb2 = $('.composer.gen #sendBtn'); if (sb2) sb2.click();
    }
  });
})();

/* ---- Download button (web only): links to /dl/<os>, which the site Worker resolves to the latest release.
   On a Mac the build differs by chip: arm64 and Intel dmgs are separate files and an arm64 dmg does not
   run on an Intel Mac. The button picks by the browser's own architecture report and says on its face
   which build it picked, so the choice is never a silent guess; the two links under it are the manual
   switch for any browser that cannot tell (Safari has no userAgentData, and most Mac users are on it).
   When the architecture genuinely cannot be determined the button stays on /dl/mac, the arm64 build,
   and the label makes no claim about which chip. ---- */
(function () {
  if (window.LucidNative && window.LucidNative.isNative) return;
  var ua = navigator.userAgent || '', plat = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '';
  var touch = navigator.maxTouchPoints > 1, os = '';
  if (/Android/i.test(ua)) os = 'android';
  else if (/iPhone|iPad|iPod/i.test(ua) || (/Mac/i.test(plat) && touch)) os = 'ios';
  else if (/Win/i.test(plat) || /Windows/i.test(ua)) os = 'windows';
  else if (/Mac/i.test(plat) || /Macintosh/i.test(ua)) os = 'mac';
  else if (/Linux|X11|CrOS/i.test(plat + ua)) os = 'linux';
  var NAMES = { android: 'Android', windows: 'Windows', linux: 'Linux', mac: 'macOS', ios: '' };
  var OS_AR = { android: 'أندرويد', windows: 'ويندوز', linux: 'لينكس', mac: 'ماك', ios: '' };
  /* Chip names stay as they are in every language, the way the sheet below already shows them. */
  var CHIP = { arm64: 'Apple silicon', x86: 'Intel' };
  var arch = null;   // null means this browser did not say, not that the Mac is unknown
  function macHref() { return arch === 'x86' ? '/dl/mac-intel' : '/dl/mac'; }
  function label() {
    var isAr = /^ar/i.test(String(document.documentElement.lang || ''));
    var base = isAr ? (OS_AR[os] || '') : (NAMES[os] || '');
    if (os === 'mac' && arch && CHIP[arch]) base += ' · ' + CHIP[arch];
    return base;
  }
  function paint() {
    if (OFF.indexOf(os) >= 0) {
      document.querySelectorAll('[data-dl]').forEach(function (b) { b.hidden = true; });
      document.querySelectorAll('[data-dl-arch]').forEach(function (row) { row.hidden = true; });
      return;
    }
    var href = os === 'mac' ? macHref() : '/dl/' + os;
    document.querySelectorAll('[data-dl]').forEach(function (b) {
      if (os && os !== 'ios') b.href = href;
      var o = b.querySelector('.dl-os'); if (o) o.textContent = label();
    });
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
  var OFF = ['android'];
  var ALL = [['Android', 'android'], ['Windows', 'windows'], ['macOS (Apple silicon)', 'mac'], ['macOS (Intel)', 'mac-intel'], ['Linux AppImage', 'linux'], ['Linux .deb', 'linux-deb']];
  var ALL_AR = { 'Android': 'أندرويد', 'Windows': 'ويندوز', 'macOS (Apple silicon)': 'ماك (Apple silicon)', 'macOS (Intel)': 'ماك (Intel)', 'Linux AppImage': 'لينكس AppImage', 'Linux .deb': 'لينكس deb' };
  var sheet = null;
  function tt(s) { try { return window.trText ? window.trText(s) : s; } catch (e) { return s; } }
  function openSheet(e) {
    if (e) e.preventDefault();
    if (!sheet) {
      sheet = document.createElement('div'); sheet.className = 'dl-sheet'; sheet.hidden = true;
      var c = document.createElement('div'); c.className = 'dl-card';
      var h = document.createElement('h4'); h.textContent = tt('نزّل التطبيق'); c.appendChild(h);
      ALL.forEach(function (a) { if (OFF.indexOf(a[1]) >= 0) return; var l = document.createElement('a'); l.href = '/dl/' + a[1]; l.textContent = (document.documentElement.lang === 'ar') ? (ALL_AR[a[0]] || a[0]) : a[0]; c.appendChild(l); });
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
    w.classList.toggle('compact', pane < 560);
    w.classList.remove('tight');
    if (w.scrollHeight > pane + 1) w.classList.add('tight');
    w.classList.toggle('scrolls', w.scrollHeight > pane + 1);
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
