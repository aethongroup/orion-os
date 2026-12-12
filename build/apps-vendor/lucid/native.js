/* LUCID native shell bridge — Capacitor 6 / Android.
   Loaded before aethon-auth.js and app.js, and does nothing on the plain web build.

   What it does in the app:
   1. The UI is bundled in the APK and served from https://localhost, so every
      relative /api/* call is rewritten to the LUCID API host.
      Those calls are sent as text/plain, which is a CORS-safelisted content type,
      so the WebView skips the preflight the worker does not answer. The worker
      parses the body with req.json() regardless of content-type.
   2. Real network state from @capacitor/network, and from whether a real API call
      actually failed. Nothing polls a synthetic endpoint.
   3. Sign-in through the in-app browser (Custom Tabs), returning on lucid://auth.
   4. A mirror of the chat store in native Preferences, so local history survives
      a WebView storage reset.
   5. Status bar colour follows the app theme, and Android back closes the
      sidebar / a sheet before it leaves the app.
*/
(function () {
  'use strict';

  var C = window.Capacitor;
  var isNative = !!(C && (C.isNativePlatform ? C.isNativePlatform() : (C.platform && C.platform !== 'web')));
  var API_BASE = 'https://lucid-aethon.pages.dev';
  /* Two return schemes during the migration, and the host decides which one this build may use.
     The DATUM handoff refuses lucid:// with bad_return, so no code was ever issued and the app had
     nothing to exchange - downstream that is indistinguishable from a verifier that was never stored,
     which is where everyone looked. A build that declares aethonlucid:// asks for it; a build that does
     not keeps asking for lucid:// and stays exactly as broken as it is today, which is no worse. The
     build number is the host's own (versionCode, through the App plugin), never a user agent string. */
  var AUTH_SCHEME_OLD = 'lucid', AUTH_SCHEME_NEW = 'aethonlucid', AUTH_SCHEME_MIN_BUILD = 2;
  var AUTH_SCHEME = AUTH_SCHEME_OLD;
  /* The whole decision, as one pure function, so a test can run it without a phone. */
  function authSchemeFor(build) {
    return (parseInt(String(build == null ? 0 : build), 10) || 0) >= AUTH_SCHEME_MIN_BUILD ? AUTH_SCHEME_NEW : AUTH_SCHEME_OLD;
  }

  var cache = {};
  function plugin(name) {
    if (cache[name] !== undefined) return cache[name];
    var p = null;
    try {
      if (C && C.Plugins && C.Plugins[name]) p = C.Plugins[name];
      else if (C && C.registerPlugin) p = C.registerPlugin(name);
    } catch (e) { p = null; }
    cache[name] = p;
    return p;
  }
  function call(name, method, args) {
    var p = plugin(name);
    if (!p || typeof p[method] !== 'function') return Promise.reject(new Error('no ' + name));
    try { return Promise.resolve(p[method](args)); } catch (e) { return Promise.reject(e); }
  }
  function listen(name, eventName, fn) {
    var p = plugin(name);
    if (!p || typeof p.addListener !== 'function') return;
    try { p.addListener(eventName, fn); } catch (e) {}
  }

  /* ---------------- network state ---------------- */
  var online = (typeof navigator.onLine === 'boolean') ? navigator.onLine : true;
  function setOnline(v) {
    v = !!v;
    if (v === online) return;
    online = v;
    try { window.dispatchEvent(new Event(v ? 'online' : 'offline')); } catch (e) {}
    try { window.dispatchEvent(new Event(v ? 'lucid-online' : 'lucid-offline')); } catch (e) {}
  }
  if (isNative) {
    call('Network', 'getStatus').then(function (s) { if (s && typeof s.connected === 'boolean') setOnline(s.connected); }).catch(function () {});
    listen('Network', 'networkStatusChange', function (s) { setOnline(s && s.connected); });
  }

  /* There used to be a synthetic reachability probe here: a fetch of /api/ping every 6 seconds while
     the app believed it was offline, on the theory that any HTTP answer meant the net was back. Two
     things were wrong with it. It cost a Worker request every 6 seconds per client, on a shared free
     allowance that real users need. And /api/ping was never a real endpoint - it answered the app shell
     with a 200, then after the API routes moved it answered a 404 - so the probe reported "reachable"
     for a 404 and could only ever confirm what it already assumed.
     Reachability is now read from the only thing that knows: the call the app was about to make. A
     response means online; a failed fetch means offline. See the fetch wrapper below. */

  /* ---------------- API calls ---------------- */
  function apiUrl(u) {
    if (typeof u !== 'string') return u;
    if (u.indexOf('/api/') === 0) return API_BASE + u;
    return u;
  }
  function plainHeaders(h) {
    var out = {}, key, val;
    if (!h) return out;
    if (typeof h.forEach === 'function' && typeof h.get === 'function') {
      h.forEach(function (v, k) { out[k] = v; });
    } else {
      for (key in h) if (Object.prototype.hasOwnProperty.call(h, key)) out[key] = h[key];
    }
    for (key in out) {
      if (!Object.prototype.hasOwnProperty.call(out, key)) continue;
      if (key.toLowerCase() === 'content-type' && /json/i.test(String(out[key]))) {
        out[key] = 'text/plain;charset=UTF-8'; /* keeps the request CORS-simple */
      }
    }
    return out;
  }
  if (isNative) {
    var origFetch = window.fetch ? window.fetch.bind(window) : null;
    if (origFetch) {
      window.fetch = function (input, init) {
        var url = (typeof input === 'string') ? input : (input && input.url) || '';
        var mapped = apiUrl(url);
        if (mapped === url) return origFetch(input, init);
        var opts = {};
        var i;
        if (init) for (i in init) if (Object.prototype.hasOwnProperty.call(init, i)) opts[i] = init[i];
        opts.headers = plainHeaders(opts.headers || (input && typeof input === 'object' ? input.headers : null));
        opts.mode = 'cors';
        opts.credentials = 'omit';
        /* No pre-check. The call itself is the reachability signal: an HTTP answer of any status means
           the network is up, a rejected fetch means it is not. Blocking the call while we thought we
           were offline was how a wrongly-offline WebView stayed offline forever once the probe was
           the only thing that could clear the flag. */
        return origFetch(mapped, opts).then(function (r) {
          if (!online) setOnline(true);
          return r;
        }, function (err) {
          setOnline(false);
          throw err;
        });
      };
    }
  }

  /* ---------------- sign-in: in-app browser + lucid:// return ---------------- */
  function closeBrowser() { call('Browser', 'close').catch(function () {}); }

  function deliverCode(code) {
    var tries = 0;
    (function attempt() {
      /* The PKCE client owns the exchange now: same verifier this page made before it left for the
         provider, and the session lands in the keys the whole app reads. */
      var O = window.DatumOAuth;
      if (O && typeof O.finishCode === 'function') {
        O.finishCode(code).then(function (r) {
          try { window.dispatchEvent(new CustomEvent('datum-auth', { detail: r && r.ok ? { email: r.email } : null })); } catch (e) {}
        }).catch(function () {});
        return;
      }
      var A = window.AethonAuth;
      if (A && typeof A.finish === 'function') {
        A.finish(code).then(function (ok) {
          try { window.dispatchEvent(new CustomEvent('aethon-auth', { detail: { signedIn: !!ok } })); } catch (e) {}
        }).catch(function () {});
        return;
      }
      if (tries++ < 60) setTimeout(attempt, 150);
    })();
  }

  /* Read the host's build once, at load. Until it answers the scheme is the old one, so a host that
     cannot answer (an older APK with no App plugin) keeps the old behaviour rather than guessing. */
  if (isNative) {
    call('App', 'getInfo').then(function (info) {
      AUTH_SCHEME = authSchemeFor(info && info.build);
    }).catch(function () {});
  }

  function onUrl(u) {
    /* Both prefixes are accepted for as long as both are declared: an intent can arrive on either one. */
    var s = String(u || '');
    if (s.indexOf(AUTH_SCHEME_OLD + '://') !== 0 && s.indexOf(AUTH_SCHEME_NEW + '://') !== 0) return false;
    closeBrowser();
    var m = String(u).match(/([0-9a-fA-F]{64})/);
    if (!m) return false;
    deliverCode(m[1]);
    return true;
  }

  /* Only the app gets this bridge. aethon-auth.js takes its native branch whenever the object exists,
     and that branch sends sign-in to the lucid:// scheme, which a browser cannot follow: on the live
     site "Continue with Google" opened datumhq and asked it to return to lucid://auth, so the handoff
     code never reached the page and the session never arrived. The listeners further down were already
     guarded; the export was not. */
  if (isNative) window.AethonAuthNative = {
    scheme: function () { return AUTH_SCHEME; },
    open: function (url) {
      call('Browser', 'open', { url: url, presentationStyle: 'popover', toolbarColor: '#06060d' })
        .catch(function () { try { window.open(url, '_blank'); } catch (e) {} });
    },
    fetch: function (id, url, method, auth, body) {
      var done = function (status, text) {
        try { if (window.AethonAuth && window.AethonAuth._cb) window.AethonAuth._cb(id, status, text); } catch (e) {}
      };
      var headers = {};
      if (body) headers['content-type'] = 'application/json';
      if (auth) headers.authorization = 'Bearer ' + auth;
      var data;
      if (body) { try { data = JSON.parse(body); } catch (e) { data = body; } }
      call('CapacitorHttp', 'request', {
        url: url, method: method, headers: headers, data: data,
        connectTimeout: 15000, readTimeout: 30000
      }).then(function (r) {
        var d = r && r.data;
        var text = (typeof d === 'string') ? d : JSON.stringify(d == null ? {} : d);
        done((r && r.status) || 0, text);
      }).catch(function () {
        if (!isNative) {
          fetch(url, { method: method, headers: headers, body: body || undefined })
            .then(function (r) { return r.text().then(function (t) { done(r.status, t); }); })
            .catch(function () { done(0, ''); });
          return;
        }
        done(0, '');
      });
    }
  };

  /* ---------------- Android back button ---------------- */
  function onBack() {
    var openEl = document.querySelector('.sheet:not([hidden]), .modal:not([hidden]), .pv-full');
    if (openEl) {
      var x = openEl.querySelector('[data-close-sheet], [data-close-plans], .pv-x');
      if (x) { x.click(); return; }
      openEl.hidden = true;
      return;
    }
    var side = document.getElementById('sidebar');
    if (side && side.classList.contains('open')) {
      var sc = document.getElementById('scrim');
      if (sc) { sc.click(); return; }
    }
    var inp = document.getElementById('input');
    if (inp && document.activeElement === inp) { inp.blur(); return; }
    call('App', 'minimizeApp').catch(function () {});
  }

  if (isNative) {
    listen('App', 'appUrlOpen', function (d) { onUrl(d && d.url); });
    listen('App', 'appStateChange', function (s) {
      if (s && s.isActive) {
        /* Network events can be missed while the app is in the background:
           ask the plugin for the real state, then let the page flush its outbox. */
        call('Network', 'getStatus').then(function (st) {
          if (st && typeof st.connected === 'boolean') setOnline(st.connected);
        }).catch(function () {});
        try { window.dispatchEvent(new Event('lucid-resume')); } catch (e) {}
        mirrorNow();
      }
    });
    listen('App', 'backButton', onBack);
    call('App', 'getLaunchUrl').then(function (d) { if (d && d.url) onUrl(d.url); }).catch(function () {});
  }

  /* ---------------- local store mirror (native Preferences) ---------------- */
  var LSKEY = 'lucid.v1', MK = 'lucid.v1.mirror';
  var mirrorTimer = null, lastMirror = '';
  function mirrorNow() {
    if (!isNative) return;
    var raw = '';
    try { raw = localStorage.getItem(LSKEY) || ''; } catch (e) { return; }
    if (!raw || raw === lastMirror) return;
    lastMirror = raw;
    call('Preferences', 'set', { key: MK, value: raw }).catch(function () {});
  }
  function mirrorSoon() {
    clearTimeout(mirrorTimer);
    mirrorTimer = setTimeout(mirrorNow, 2500);
  }
  if (isNative) {
    try {
      var _set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) {
        _set.apply(this, arguments);
        if (k === LSKEY) mirrorSoon();
      };
    } catch (e) {}
    (function restore() {
      var has = '';
      try { has = localStorage.getItem(LSKEY) || ''; } catch (e) {}
      if (has) { mirrorNow(); return; }
      call('Preferences', 'get', { key: MK }).then(function (r) {
        if (!r || !r.value) return;
        try { localStorage.setItem(LSKEY, r.value); } catch (e) {}
        try {
          if (!sessionStorage.getItem('lucid.restored')) {
            sessionStorage.setItem('lucid.restored', '1');
            location.reload();
          }
        } catch (e) {}
      }).catch(function () {});
    })();
  }

  /* ---------------- theme-aware status bar + native splash ---------------- */
  function themeNow() {
    var t = 'dark';
    try { t = document.documentElement.getAttribute('data-theme') || 'dark'; } catch (e) {}
    var light = /light/i.test(t);
    if (!isNative) return;
    call('StatusBar', 'setStyle', { style: light ? 'LIGHT' : 'DARK' }).catch(function () {});
    call('StatusBar', 'setBackgroundColor', { color: light ? '#F3F2FA' : '#06060d' }).catch(function () {});
  }
  if (isNative) {
    try {
      new MutationObserver(themeNow).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] });
    } catch (e) {}
    document.addEventListener('DOMContentLoaded', function () {
      themeNow();
      setTimeout(function () { call('SplashScreen', 'hide').catch(function () {}); }, 60);
    });
  }

  /* Files a WebView cannot deliver. A blob: URL handed to a download does nothing in an Android
     WebView, so an export started in the app wrote no file at all. MainActivity registers a
     LucidAndroid bridge that writes the bytes into the phone's Downloads folder and hands the same
     file to the system share sheet; without the bridge (plain web) both report unavailable and the
     browser download runs instead. */
  function b64(dataUrl) { return String(dataUrl || '').replace(/^data:[^,]*,/, ''); }
  window.LucidNative = {
    isNative: isNative,
    apiBase: API_BASE,
    online: function () { return online; },
    setOnline: setOnline,
    handleUrl: onUrl,
    mirror: mirrorNow,
    canSave: function () { return !!(window.LucidAndroid && window.LucidAndroid.saveToDownloads); },
    saveFile: function (name, mime, dataUrl) {
      if (!window.LucidAndroid || !window.LucidAndroid.saveToDownloads) return Promise.reject(new Error('no bridge'));
      try { window.LucidAndroid.saveToDownloads(String(name), String(mime || 'application/octet-stream'), b64(dataUrl)); return Promise.resolve(true); }
      catch (e) { return Promise.reject(e); }
    },
    shareFile: function (name, mime, dataUrl) {
      if (!window.LucidAndroid || !window.LucidAndroid.shareFile) return Promise.reject(new Error('no bridge'));
      try { window.LucidAndroid.shareFile(String(name), String(mime || 'application/octet-stream'), b64(dataUrl)); return Promise.resolve(true); }
      catch (e) { return Promise.reject(e); }
    }
  };
})();
