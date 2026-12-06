/* DATUM account sign-in (optional). One small script shared by PRISM, LUCID and OMNIVERSE.
   Flow: send the user to the DATUM sign-in page, get a one-time code back, exchange it for a token, keep it in app storage.
   Nothing is gated: apps work signed out. */
(function () {
  if (window.AethonAuth) return;
  var BASE = 'https://aethongroup.pages.dev', SK = 'aethon_auth_v1';
  var nat = window.AethonAuthNative, desk = window.aethonDesktop, cbs = {}, seq = 0;
  var st = { token: '', email: '' };
  try { var j = JSON.parse(localStorage.getItem(SK) || 'null'); if (j && j.token) st = j; } catch (e) {}
  function save() { try { if (st.token) localStorage.setItem(SK, JSON.stringify(st)); else localStorage.removeItem(SK); } catch (e) {} }
  function call(path, method, auth, body) {
    var url = BASE + path, b = body ? JSON.stringify(body) : '';
    if (nat && nat.fetch) return new Promise(function (res) { var id = 'c' + (++seq); cbs[id] = res; nat.fetch(id, url, method, auth || '', b); });
    if (desk && desk.fetch) return desk.fetch(url, method, auth || '', b);
    var h = {}; if (b) h['content-type'] = 'application/json'; if (auth) h.authorization = 'Bearer ' + auth;
    return fetch(url, { method: method, headers: h, body: b || undefined }).then(function (r) { return r.text().then(function (t) { return { status: r.status, text: t }; }); });
  }
  function json(r) { try { return JSON.parse(r.text); } catch (e) { return {}; } }
  function isAr() { return /^ar/i.test(document.documentElement.lang || navigator.language || ''); }
  var ar = isAr();
  var TAR = { sign: 'تسجيل الدخول', title: 'مرحباً بعودتك', sub: 'حساب واحد لكل تطبيقات DATUM. اختياري.', g: 'المتابعة باستخدام Google', h: 'المتابعة باستخدام GitHub', e: 'المتابعة بالبريد الإلكتروني', or: 'أو', note: 'تتم كتابة كلمة المرور في صفحة DATUM الآمنة، وليس داخل هذا التطبيق.', out: 'تسجيل الخروج', acct: 'حساب DATUM', close: 'إغلاق' }
  var TEN = { sign: 'Sign in', title: 'Welcome back', sub: 'One account for every DATUM app. Optional.', g: 'Continue with Google', h: 'Continue with GitHub', e: 'Continue with email', or: 'OR', note: 'You enter your password on the secure DATUM page, never inside this app.', out: 'Sign out', acct: 'DATUM account', close: 'Close' };
  /* Resolve through the app's live pack on every read, so a language chosen after this
     script loaded still reaches these strings. Falls back to the English text as authored. */
  function tr(s) { try { if (typeof window.__PTR === 'function') { var v = window.__PTR(s); if (v) return v; } } catch (e) {} return s; }
  Object.keys(TEN).forEach(function (k) { var e = TEN[k]; Object.defineProperty(TEN, k, { get: function () { return tr(e); }, configurable: true }); });
  var T = ar ? TAR : TEN;
  function syncLang() { ar = isAr(); T = ar ? TAR : TEN; }
  window.__PAUTH = function () { syncLang(); try { if (ui.out) ui.out.textContent = T.out; if (ui.btn) ui.btn.title = st.token ? T.acct : T.sub; if (ui.modal && ui.modal.parentNode) buildModal(); } catch (e) { try { (window.__I18NFAIL = window.__I18NFAIL || []).push({surface: 'account', reason: (e && e.message) || String(e), at: Date.now()}); console.error('[i18n] repaint failed: account', e); } catch (x) {} throw e; } };
  var ui = {};
  function paint() {
    if (!ui.btn) return;
    ui.btn.textContent = st.token ? (st.email || '?').charAt(0).toUpperCase() : '\u263A'; ui.btn.style.borderColor = st.token ? '#3ddc97' : '';
    ui.btn.title = st.token ? T.acct : T.sub;
    ui.pop.style.display = 'none';
    ui.mail.textContent = st.email;
  }
  function fire() { paint(); try { window.dispatchEvent(new CustomEvent('aethon-auth', { detail: { signedIn: !!st.token, email: st.email } })); } catch (e) {} }
  var A = window.AethonAuth = {
    get signedIn() { return !!st.token; }, get email() { return st.email; }, get token() { return st.token; },
    _cb: function (id, status, text) { var f = cbs[id]; delete cbs[id]; if (f) f({ status: status, text: text }); },
    signIn: function () {
      if (nat && nat.open) { nat.open(BASE + '/?return=' + encodeURIComponent(nat.scheme() + '://auth')); return Promise.resolve(); }
      if (desk && desk.beginAuth) return desk.beginAuth().then(function (c) { return c ? A.finish(c) : null; });
      location.assign(BASE + '/?return=' + encodeURIComponent(location.origin + location.pathname));
      return Promise.resolve();
    },
    finish: function (code) {
      if (!/^[0-9a-f]{64}$/.test(String(code))) return Promise.resolve(false);
      return call('/api/auth/handoff/exchange', 'POST', '', { code: code }).then(function (r) {
        var d = json(r); if (r.status !== 200 || !d.ok || !d.token) return false;
        st = { token: d.token, email: d.email || '' }; save(); fire(); return true;
      }).catch(function () { return false; });
    },
    open: function () { build(); buildModal(); if (ui.modal) { ui.modal.classList.toggle('lt', isLight()); ui.modal.classList.add('o'); } },
    signOut: function () { st = { token: '', email: '' }; save(); fire(); },
    check: function () {
      if (!st.token) return Promise.resolve(false);
      return call('/api/auth/me', 'GET', st.token).then(function (r) {
        if (r.status === 401 || r.status === 403) { A.signOut(); return false; }
        var d = json(r); if (d.ok && d.email && d.email !== st.email) { st.email = d.email; save(); fire(); } return !!d.ok;
      }).catch(function () { return !!st.token; });
    }
  };
  var G = '<svg width="18" height="18" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z"/><path fill="#FBBC05" d="M10.5 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.7l-7.9-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.8l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.8 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg>';
  var H = '<svg width="18" height="18" viewBox="0 0 16 16" fill="currentColor"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.5 7.5 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg>';
  function isLight() {
    try {
      var h = document.documentElement, t = h.getAttribute('data-theme') || (document.body && document.body.getAttribute('data-theme'));
      if (t) return /light/i.test(t);
      if (/light/i.test(h.className + ' ' + (document.body ? document.body.className : ''))) return true;
      var c = getComputedStyle(document.body).backgroundColor, m = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/.exec(c);
      if (!m || (m[4] !== undefined && +m[4] === 0)) { c = getComputedStyle(h).backgroundColor; m = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/.exec(c); }
      if (m && !(m[4] !== undefined && +m[4] === 0)) return (0.299 * m[1] + 0.587 * m[2] + 0.114 * m[3]) > 150;
      return !!(window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches);
    } catch (e) { return false; }
  }
  function build() {
    syncLang();
    if (ui.btn || !document.body) return;
    var s = document.createElement('style');
    s.textContent = '.aeth-auth{position:fixed;left:3px;bottom:3px;z-index:2147483000;font:600 12px system-ui,sans-serif}' +
      '.aeth-auth button,.aeth-m button{all:unset;cursor:pointer;box-sizing:border-box}' +
      '.aeth-auth>button{width:24px;height:24px;display:flex;align-items:center;justify-content:center;padding:0;font-size:11px;border-radius:50%;background:rgba(18,20,32,.82);color:#eef1fa;border:1px solid rgba(255,255,255,.18);backdrop-filter:blur(8px);opacity:.82}' +
      '.aeth-auth>button:hover{opacity:1}.aeth-auth .p{position:absolute;left:0;bottom:30px;min-width:190px;padding:10px;border-radius:12px;background:#12141f;color:#eef1fa;border:1px solid rgba(255,255,255,.18);display:none}' +
      '.aeth-auth .p div{margin-bottom:8px;font-weight:500;word-break:break-all}.aeth-auth .p button{padding:6px 10px;border-radius:8px;background:rgba(255,255,255,.1)}' +
      '.aeth-m{position:fixed;inset:0;z-index:2147483001;display:none;align-items:center;justify-content:center;padding:16px;background:rgba(3,5,12,.62);backdrop-filter:blur(10px);font-family:system-ui,sans-serif;color:#eef1fa}' +
      '.aeth-m.o{display:flex}.aeth-m .c{position:relative;width:100%;max-width:428px;max-height:92vh;overflow:auto;padding:26px 28px;border-radius:26px;background:linear-gradient(160deg,rgba(24,28,48,.94),rgba(10,12,24,.94));border:1px solid rgba(255,255,255,.12);box-shadow:0 24px 80px rgba(0,0,0,.55)}' +
      '.aeth-m h2{margin:0 0 6px;font-size:26px;font-weight:800;letter-spacing:.02em}.aeth-m p{margin:0 0 18px;color:#9aa4bd;font-size:14px;line-height:1.5}' +
      '.aeth-m .x{position:absolute;top:14px;inset-inline-end:14px;width:32px;height:32px;line-height:32px;text-align:center;border-radius:50%;font-size:20px;color:#9aa4bd}.aeth-m .x:hover{background:rgba(255,255,255,.08)}' +
      '.aeth-m .b{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;height:50px;margin-bottom:10px;border-radius:14px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.04);font-size:15px;font-weight:600}.aeth-m .b:hover{background:rgba(255,255,255,.09)}' +
      '.aeth-m .pri{border:none;color:#0b1020;background:linear-gradient(90deg,#8fb3ff,#5b8cff 55%,#c5d4ff);box-shadow:0 8px 28px rgba(91,140,255,.35);font-weight:700}.aeth-m .pri:hover{background:linear-gradient(90deg,#9dbcff,#6b97ff 55%,#d0ddff)}' +
      '.aeth-m .or{display:flex;align-items:center;gap:12px;margin:14px 0;color:#7c869e;font-size:12px;letter-spacing:.14em}.aeth-m .or:before,.aeth-m .or:after{content:"";flex:1;height:1px;background:rgba(255,255,255,.12)}' +
      '.aeth-m small{display:block;margin-top:6px;color:#7c869e;font-size:12px;line-height:1.5;text-align:center}' +
'.aeth-m.lt{background:rgba(230,234,248,.6);color:#12162b}.aeth-m.lt .c{background:linear-gradient(160deg,rgba(255,255,255,.97),rgba(240,243,255,.97));border-color:rgba(15,25,70,.16);box-shadow:0 24px 70px rgba(30,40,100,.25)}' +
      '.aeth-m.lt p,.aeth-m.lt small,.aeth-m.lt .x{color:#465070}.aeth-m.lt .b{border-color:rgba(15,25,70,.2);background:rgba(15,25,70,.04);color:#12162b}.aeth-m.lt .b:hover{background:rgba(15,25,70,.09)}' +
      '.aeth-m.lt .pri{color:#fff;background:linear-gradient(90deg,#5a78ff,#3347d1);box-shadow:0 8px 24px rgba(51,71,209,.3)}.aeth-m.lt .or{color:#465070}.aeth-m.lt .or:before,.aeth-m.lt .or:after{background:rgba(15,25,70,.18)}' +
      '.aeth-auth.lt>button{background:rgba(255,255,255,.9);color:#12162b;border-color:rgba(15,25,70,.25)}.aeth-auth.lt .p{background:#fff;color:#12162b;border-color:rgba(15,25,70,.2)}.aeth-auth.lt .p button{background:rgba(15,25,70,.08);color:#12162b}' +
      '@media(max-width:576px){.aeth-m .c{padding:22px 18px;border-radius:22px}.aeth-m h2{font-size:22px}}';
    document.head.appendChild(s);
    var w = document.createElement('div'); w.className = 'aeth-auth';
    ui.btn = document.createElement('button'); ui.pop = document.createElement('div'); ui.pop.className = 'p';
    ui.mail = document.createElement('div'); var out = document.createElement('button'); out.textContent = T.out; ui.out = out;
    ui.pop.appendChild(ui.mail); ui.pop.appendChild(out); w.appendChild(ui.pop); w.appendChild(ui.btn); document.body.appendChild(w);
    ui.btn.onclick = function () { ui.btn.parentNode.classList.toggle('lt', isLight()); if (st.token) ui.pop.style.display = ui.pop.style.display === 'block' ? 'none' : 'block'; else A.open(); };
    out.onclick = function () { A.signOut(); };
    paint();
  }
  function buildModal() {
    syncLang();
    if (!document.body) return;
    if (ui.modal && ui.modal.parentNode) ui.modal.parentNode.removeChild(ui.modal);
    ui.modal = null;
    var m = document.createElement('div'); m.className = 'aeth-m'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); if (document.documentElement.dir === 'rtl') m.dir = 'rtl';
    m.innerHTML = '<div class="c"><button class="x" aria-label="' + T.close + '">\u00d7</button><h2>' + T.title + '</h2><p>' + T.sub + '</p>' +
      '<button class="b pri" data-go="1">' + T.e + '</button><div class="or">' + T.or + '</div>' +
      '<button class="b" data-go="1">' + G + '<span>' + T.g + '</span></button><button class="b" data-go="1">' + H + '<span>' + T.h + '</span></button><small>' + T.note + '</small></div>';
    document.body.appendChild(m); ui.modal = m;
    m.addEventListener('click', function (e) { var t = e.target; if (t === m || (t.closest && t.closest('.x'))) { m.classList.remove('o'); return; } if (t.closest && t.closest('[data-go]')) { m.classList.remove('o'); A.signIn(); } });
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && ui.modal) ui.modal.classList.remove('o'); });

  function boot() {
    build();
    var m = /[?&]code=([0-9a-f]{64})(?:&|$)/.exec(location.search);
    if (m) { try { var u = new URL(location.href); u.searchParams.delete('code'); history.replaceState(null, '', u.pathname + (u.search || '') + u.hash); } catch (e) {} A.finish(m[1]); }
    else A.check();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
