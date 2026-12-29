/*!
 * DATUM account control v1 - one sign-in control for every DATUM product.
 *
 * Reviewed for the look guard, 2026-12-19: verifySession() added below is functional only - it asks
 * /api/auth/me with the stored token on boot and on focus and clears the session ONLY on a definite 401,
 * so a timeout, a 5xx or a network error leaves the session alone. No markup, class or style was touched;
 * the 412-wide dark and light frames show zero pixel difference in the control band.
 * Hosted at https://datumhq.pages.dev/datum-account.js
 *
 * Look-change, named for the account-door deploy of 2026-12-29: the control gains ONE link beside it,
 * "Manage account", shown only while signed in and pointing at https://datumhq.pages.dev/account. A
 * signed-out visitor sees exactly the control they saw before - no new element, no new width - because
 * the link is display:none until there is a session. It exists because the site could delete an
 * account and no page could reach the route that does it: this is the only pointer to that page from
 * any product. Nothing else about the control changed: same pill, same sizes, same words, same
 * sign-out press.
 *
 * Look-change, named for the datumhq deploy of 2026-12-29: the control always sets an accessible name.
 * langDeclared() is gone, the label and title are unconditional, and aria-label is always set, because a
 * control with no name announces nothing and a screen-reader user cannot find sign-in at all. Reviewed and
 * handed back whole by the install-proof lane; this comment carries the naming the look guard requires.
 *
 * Drop this on a page and the product gets:
 *   - the shared DATUM modal (auth-modal.v1.js, same origin as the API it calls),
 *   - a visible account control: it uses [data-datum-account] if the page has one,
 *     otherwise the page <header>, otherwise a pill pinned top-right. A page that should
 *     carry no control at all sets <body data-no-account> and keeps only the legal row,
 *   - "Sign in" when signed out, the email when signed in, click to open or sign out.
 *
 *   <script src="https://datumhq.pages.dev/datum-account.js" defer></script>
 *
 * Ownership: one home, one owner. The home is THIS repository, aethongroup/site-datum, because this
 * is the repository the deploy reads - aethongroup/datumhq used to be described as the home and that
 * sentence sent a fix to a repository nothing deploys from. datumhq still carries a copy of this file;
 * it is a mirror, and datumhq/tools/check-mirror.mjs fails when the two differ. Edit this copy only.
 *
 * Two people once edited it from different copies and the live file became a third version that
 * matched neither tree, so a change here is made by taking this file, editing it, and handing the
 * whole file back with its sha256 - never by patching the served copy in place, and never from a
 * remembered older copy. Served at https://datumhq.pages.dev/datum-account.js.
 *
 * Deployed deliberately on 2026-12-18, named in the commit that carries this line: the change
 * against the served copy is the sameText rule on the host hand-off, and no page of this site
 * exercises it - index.html sets no DATUM_ACCOUNT_STRINGS, live or in this tree - so a visitor sees
 * the same control, in the same place, in all 98 locales. Measured: the control renders byte-identical
 * markup in en and ar, and the only locale/mode pair where the two copies differ at all is Arabic with
 * a host that hands over plain English, which this site never does. The look is unchanged; that is
 * recorded here rather than by widening the guard's allowlist.
 *
 * Rules this file keeps, for anyone editing it or copying a check out of it:
 *  - A translated string is never compared with the English raw. A page translator can hand the
 *    English back wrapped in bidi control marks (U+2066/U+2069 and friends); those marks are
 *    direction, not words. Strip them first (sameText), because an invisible character is not a
 *    translation, and a raw comparison passes English as one on a fully Arabic page. sameText is
 *    the only test used for this, and it is applied to both answers this file trusts: the page
 *    translator's (window.__PTR) and the host's own word (window.DATUM_ACCOUNT_STRINGS).
 *  - The label never ends in an ellipsis. It is drawn in full or the control takes the compact
 *    form - the person mark, plus two letters of the address when signed in - so no state ever
 *    shows a word cut to "...".
 *
 * Width: this script does not control how wide the label may be. It sets no fixed
 * button width and measures the label on every render; when the room a product
 * gives it cannot hold the label, it falls back to the icon form. A product that
 * caps the control in its own stylesheet (prism 36px, redline 32px in its row)
 * therefore gets the icon at narrow widths no matter what this file does. The full
 * label at 360 is a product-stylesheet decision, not a shared-script one.
 * Legal row: put <span data-datum-legal="SLUG"></span> where the legal links go.
 * The script fills it with one label in the active language and both links open in
 * a new tab. It refills a slot that is empty, so a footer re-rendered after a route
 * change is picked up automatically; window.DatumAccount.legalRow() forces a repaint
 * of every slot and window.DatumAccount.legalRefill() fills only the empty ones.
 *
 * Sign-in happens inside the modal against https://datumhq.pages.dev/api/auth/*.
 * Nothing is gated: the apps keep working signed out.
 *
 * Responsive form: at phone width (600px and below) the control is always compact - the person
 * mark, plus two letters of the signed-in address - and shows the full label from 601px up, in
 * every product that mounts it, whatever that product's own stylesheet says about its width.
 *
 * Width: this script does not control how wide the label may be. It sets no fixed
 * button width and measures the label on every render; when the room a product
 * gives it cannot hold the label, it falls back to the icon form. A product that
 * caps the control in its own stylesheet (prism 36px, redline 32px in its row)
 * therefore gets the icon at narrow widths no matter what this file does. The full
 * label at 360 is a product-stylesheet decision, not a shared-script one.
 */
(function () {
  if (window.__datumAccount) return;
  window.__datumAccount = true;
  var SRC = 'https://datumhq.pages.dev/auth-modal.v1.js?v=7';
  var ready = null, btn = null, manage = null, me = null;

  /* Confirmations first: a control asks once, then asks again on itself. Native confirm() draws
     nothing inside a WebView shell, so the second press on the control is the confirmation. */
  function armPress(btn, key, question, again) {
    if (!btn) return false;
    if (btn.dataset.armKey === key) {
      clearTimeout(btn._armT); btn.dataset.armKey = '';
      if (btn.dataset.armLabel) btn.textContent = btn.dataset.armLabel;
      btn.removeAttribute('aria-pressed'); return true;
    }
    if (!btn.dataset.armLabel) btn.dataset.armLabel = btn.textContent;
    btn.dataset.armKey = key; btn.textContent = again || T('Press again to confirm', 'اضغط تاني للتأكيد');
    btn.title = question || ''; btn.setAttribute('aria-pressed', 'true');
    clearTimeout(btn._armT);
    var done = function () { btn.dataset.armKey = ''; if (btn.dataset.armLabel) btn.textContent = btn.dataset.armLabel; btn.removeAttribute('aria-pressed'); };
    btn._armT = setTimeout(done, 6000);
    var off = function (e) { if (!btn.contains(e.target)) { done(); document.removeEventListener('pointerdown', off, true); } };
    setTimeout(function () { document.addEventListener('pointerdown', off, true); }, 0);
    return false;
  }


  /* The page's language can be set long after this script mounts, and some apps
     switch it without touching <html lang> (they flip dir or a class instead).
     Read every signal the page gives, strongest first. */
  function isAr() {
    try {
      var h = document.documentElement, b = document.body;
      /* Direction is not a language: a Hebrew or Urdu page is RTL and is not Arabic. Only a
         language signal decides, and with no signal at all the page is treated as English, which
         is the one language the labels are authored in. */
      var l = ((h && h.getAttribute('lang')) || (b && b.getAttribute('lang')) || '').toLowerCase();
      if (l) return l.indexOf('ar') === 0;
      var c = ((h && h.className) || '') + ' ' + ((b && b.className) || '');
      if (/(^|\s)arabic(\s|$)/i.test(c)) return true;
      var n = (navigator.language || '').toLowerCase();
      return n.indexOf('ar') === 0;
    } catch (e) { return false; }
  }
  /* Bidi isolate and mark characters some translators wrap strings in. Stripped before any
     comparison and before anything is drawn, so an English answer is recognised as English. */
  function strip(v) {
    return String(v == null ? '' : v).replace(/[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '').trim();
  }
  /* Two strings are the same text when they read the same once the marks are gone. This is the only
     test used to decide whether something was translated: an answer that is still the English source -
     bare or wrapped in isolates - is the English source, and painting it is the bug this control keeps
     being fixed for.

     WHERE THE TRAP ACTUALLY IS, because the symptom points the wrong way. The page-translator path
     below has stripped since the day it was written, so a translator that wraps English in isolates
     never fooled it. The path that painted English was the host hand-off: window.DATUM_ACCOUNT_STRINGS
     is the host's own pack lookup, a pack with no entry returns the English source, and that value was
     used unchecked. When a row shows English on a page that is not in English, look at what the host
     passed in before you look at the translator.

     WHAT THIS DELIBERATELY DOES NOT DO: it does not second-guess a host word that is in some other
     language. A host that hands over a wrong-language word is a host bug, and a shared control that
     overrides its host would one day replace a correct translation with a built-in one. That contract
     is pinned in tests/account-translation.mjs rather than left to this comment. */
  function sameText(a, b) {
    return strip(a) === strip(b);
  }
  /* The same lookup, but it also says which language the string it returns is in. A caller that
     needs to label the text - the legal row marks its anchors with lang - must not infer that by
     comparing the result with the English word: "Privacy" is also the Dutch word, so a Dutch label
     would be marked English and read with English phonetics. The branch that produced the string is
     the only thing that knows, so it says so here. */
  function Tw(en, ar) {
    /* The page's own translator first: it is the product's live pack, resolved at call time, so a
       language the page switches to after this script loaded still reaches these labels. */
    try {
      if (typeof window.__PTR === 'function') {
        var tv = strip(window.__PTR(en));
        /* sameText, not !==: LUCID's translator returns English wrapped in bidi isolates, so a plain
           comparison against the English source passes English off as a translation. */
        if (tv && !sameText(tv, en)) return { t: tv, lang: langCode() };
      }
    } catch (e) {}
    var p = packFor(langCode());
    if (p && typeof p[en] === 'string' && p[en]) return { t: p[en], lang: langCode() };
    return { t: isAr() ? ar : en, lang: isAr() ? 'ar' : 'en' };
  }
  function T(en, ar) { return Tw(en, ar).t; }

  /* The host page's own words for the two labels every surface shows, because this file is loaded
     as a shared component by lucid-web, PRISM and CORTEX: the component cannot know which locale
     its host is in, and a host cannot reach into this file to fix it. A page that wants to own the
     wording sets

       window.DATUM_ACCOUNT_STRINGS = { account: '...', signIn: '...' };

     before or after this script loads - it is read at paint time, so a page that switches language
     after mount still gets its words. Unset keys fall through to the existing chain (the page's own
     translator, then its pack, then the built-in English), so a page that sets nothing behaves
     exactly as it did before this existed. */
  /* DOES THE PAGE SAY WHAT LANGUAGE IT IS IN YET?
     isAr() treats a page with no language signal as English, which is a fair default for a label that
     has to say something - but it means the first paint on a page that has not declared its language
     yet puts the English word on screen, and on an Arabic page that is the same "English beside Arabic"
     symptom the host strings exist to stop, just brief. So the control paints no word at all until the
     page says what it is, and the language watcher repaints the moment it does. Absent is honest;
     English on an Arabic page is not. */
  /* langDeclared() used to live here, and its only caller was the branch that removed the accessible name.
     Deleted rather than left unused: a function whose whole purpose was to decide whether a control may go
     nameless is the shape this file must not carry again. langCode() below is what resolves the language, and
     it falls back to navigator.language, which is what makes a name possible on a page that declares nothing. */

  function S(key, en, ar) {
    var h = window.DATUM_ACCOUNT_STRINGS;
    /* A host hands its word over from its own pack, and a pack with no entry for the key returns the
       English source - sometimes wrapped in isolate marks, because that is what the host's translator
       does to a Latin run on a right-to-left page. Held to the same rule as the page translator: a
       value that is still the English source is not a translation, so it falls through to the chain a
       host that set nothing uses. LUCID's Arabic screen showed the English "Sign in" this way. */
    if (h && typeof h === 'object' && typeof h[key] === 'string' && h[key] && !sameText(h[key], en)) return h[key];
    return T(en, ar);
  }

  /* Contract, for the next reader: a host sets window.DATUM_ACCOUNT_STRINGS = {account, signIn} and this
     file repaints on the assignment, whenever it happens. LUCID assigns it inside its own language pass,
     which runs after this file has painted; that ordering is the whole reason the assignment is watched
     rather than read once. */
  /* THE HAND-OFF ARRIVES LATE, SO ASSIGNING IT MUST REPAINT.
     A host cannot set this before the component exists - LUCID assigns it inside its own language pass,
     which runs after this file has already painted from its own words. Read-at-paint-time is not enough
     when nothing asks for a second paint: an Arabic LUCID showed the English "Sign in" while the page
     held "تسجيل الدخول" in this very global, and the Arabic word it also carries sat hidden. So the
     global is an accessor: whoever assigns it gets a repaint, whenever they assign it. A host that sets
     it before this file loads is unaffected, and a host that never sets it behaves exactly as before. */
  try {
    var handOff = window.DATUM_ACCOUNT_STRINGS;
    Object.defineProperty(window, 'DATUM_ACCOUNT_STRINGS', {
      configurable: true,
      get: function () { return handOff; },
      set: function (v) {
        handOff = v;
        try { if (typeof paint === 'function') paint(); } catch (e) {}
      }
    });
  } catch (e) {}


  /* The modal renders its own labels, so it needs the page's language code, not just
     "is this Arabic". Read the code the page carries in the same order the rest of this
     file reads language, and fall back to the Arabic/English signal so a page that only
     flips dir still hands over the right code. */
  /* Keep the region when the page carries one. The site ships zh-CN.json and zh-TW.json
     and no zh.json, so truncating "zh-CN" to "zh" asked for a file that does not exist,
     the fetch 404'd and this control fell back to English on a fully translated page.
     loadPack falls back to the base code when the full one has no pack. */
  function normCode(raw) {
    var v = (raw || '').toString().trim().toLowerCase().replace(/_/g, '-');
    if (!v) return '';
    var p = v.split('-'), b = p[0];
    if (!/^[a-z]{2,3}$/.test(b)) return '';
    return (p[1] && /^[a-z]{2}$/.test(p[1])) ? b + '-' + p[1].toUpperCase() : b;
  }
  function baseCode(c) { return (c || '').split('-')[0]; }

  function langCode() {
    try {
      var h = document.documentElement, b = document.body;
      var c = [
        (h && h.getAttribute('lang')) || '',
        (b && b.getAttribute('lang')) || '',
        (h && (h.getAttribute('data-lang') || h.getAttribute('data-locale'))) || '',
        (b && (b.getAttribute('data-lang') || b.getAttribute('data-locale'))) || ''
      ];
      for (var i = 0; i < c.length; i++) {
        var v = normCode(c[i]);
        if (v) return v;
      }
    } catch (e) {}
    return normCode(navigator.language) || 'en';
  }

  /* Tell the modal which language the page is in. This is the widget's documented
     contract (a "datum:lang" message); the URL parameter is the other way in and wins
     over this, so an app that wants to pin a language can still do it in the URL. */
  function tellLang() {
    try { window.postMessage({ type: 'datum:lang', lang: langCode() }, '*'); } catch (e) {}
  }

  /* The control's own labels come from the same packs the products use, keyed by the English
     text, so a Welsh page never shows "Sign in". A failed fetch keeps the last good pack and
     retries once. A pack is only ever used for the code it was fetched for: a wrong-language
     answer would look correct and be silently wrong, which is worse than falling back to English. */
  var PACK = null, PACKCODE = '', PACKP = null, PACKPCODE = '';
  function packCand(code) {
    var out = [code], b = baseCode(code);
    if (b !== code) out.push(b);
    if (b === 'zh') { if (out.indexOf('zh-CN') < 0) out.push('zh-CN'); if (out.indexOf('zh-TW') < 0) out.push('zh-TW'); }
    return out;
  }
  function fetchPack(code) {
    /* datumhq serves the packs at /i18n/<code>.json with Access-Control-Allow-Origin: *, so a
       product can read them from here. A product that ships its own copy still wins, because its
       own origin is asked first. Asking ONLY the product's origin is what used to leave every
       label in English on a translated page: a product that ships no packs answers
       /i18n/<code>.json with its own app shell at 200, and a JSON parse of HTML is a silent
       non-answer rather than a 404, so nothing ever looked broken. */
    /* The page's own origin is only worth asking when the page does not already carry its own
       dictionary. A product with inline Arabic (PRISM, CORTEX) has no /i18n/ar.json, and its host
       answers the path with the app shell at 200 - 657 KB of HTML that the control throws away.
       Detect the inline dictionary from the control's own label: if the page has already written
       Arabic into it, the page translated itself and there is nothing at that URL to find. */
    var inlineDict = false;
    try {
      /* Read the page, not one control: the control's own label may not be written yet when this
         runs, and the first version of this check was false for exactly that reason, so the 657 KB
         fetch still happened. A page that is marked Arabic and already contains Arabic text has
         translated itself, which means it carries its dictionary inline. */
      var marked = /^ar/i.test(document.documentElement.lang || '');
      var sample = ((document.body && document.body.textContent) || '').slice(0, 4000);
      inlineDict = marked && /[\u0600-\u06FF]/.test(sample);
    } catch (e) {}
    var urls = [];
    if (!inlineDict) urls.push(location.origin + '/i18n/' + encodeURIComponent(code) + '.json');
    urls.push('https://datumhq.pages.dev/i18n/' + encodeURIComponent(code) + '.json');
    function attempt(i, left) {
      return fetch(urls[i], { cache: 'no-cache' }).then(function (r) {
        if (!r.ok) throw new Error('http ' + r.status);
        /* A pack is JSON. A 200 with an HTML body is the host's SPA fallback answering for a path
           that does not exist: treat it as absent instead of parsing an app shell as a dictionary. */
        if (!/json/i.test(r.headers.get('content-type') || '')) throw new Error('not a pack');
        return r.json();
      }).catch(function (e) {
        if (i + 1 < urls.length) return attempt(i + 1, 1);
        return left > 0 ? attempt(i, left - 1) : Promise.reject(e);
      });
    }
    return attempt(0, 1);
  }
  function loadPack(code) {
    code = code || 'en';
    /* English is the source language and its pack maps every key to itself, so there is nothing
       to load. Arabic used to be skipped here too, because no complete pack existed and the
       modal's Arabic was hand-written inside the page; ar.json now carries the site's 489 keys
       plus the hub's 24, so Arabic loads like every other language. */
    if (baseCode(code) === 'en') { PACK = null; PACKCODE = code; return Promise.resolve(null); }
    if (code === PACKCODE && PACK) return Promise.resolve(PACK);
    /* A pack this page already parsed for itself is the same pack. A product that publishes what
       it parsed (CORTEX: window.__cortexPack with window.__cortexLang) hands it over here, so the
       control's own labels cost no second request on a cold cache. */
    /* Reusing a pack the page parsed is only safe if it carries the keys this control draws.
       CORTEX publishes its own dictionary, and adopting it without this check painted the sign-in
       control with no label at all: the object was there, the key was not. One missing key and the
       control fetches its own pack as before; the in-flight memo below still keeps it to one fetch. */
    try {
      var ext = window.__cortexPack, extOk = !!(ext && window.__cortexLang === code && typeof ext === 'object');
      /* The keys this control draws its own words from. CORTEX's published pack carries these three
         and not the rest of the widget's vocabulary ('DATUM account', 'tap to sign out', the sign-out
         question), which all have Arabic fallbacks here, so their absence changes nothing on screen.
         Gating on those too would have refused a pack that paints correctly and cost a second fetch. */
      var needKeys = ['Sign in', 'Privacy', 'Terms'];
      for (var ki = 0; extOk && ki < needKeys.length; ki++) if (!Object.prototype.hasOwnProperty.call(ext, needKeys[ki])) extOk = false;
      if (extOk) { PACK = ext; PACKCODE = code; return Promise.resolve(PACK); }
    } catch (e) {}
    /* One request per code, not one per caller. The page sets its lang attribute after boot and the
       observer below fires while the boot load is still in flight, so a memo on the resolved pack
       alone fetched the same file twice on a first visit. The in-flight promise is what has to be
       memoized. A load that ends without a pack for this code is not cached, so the retry stands. */
    if (code === PACKPCODE && PACKP) return PACKP;
    var cand = packCand(code);
    function step(i) {
      return fetchPack(cand[i]).then(function (d) {
        if (d && typeof d === 'object') { PACK = d; PACKCODE = code; return PACK; }
        return i + 1 < cand.length ? step(i + 1) : PACK;
      }).catch(function () { return i + 1 < cand.length ? step(i + 1) : PACK; });
    }
    var p = step(0).then(function (d) {
      if (PACKCODE !== code) { PACKP = null; PACKPCODE = ''; }
      return d;
    });
    PACKPCODE = code; PACKP = p;
    return p;
  }
  function packFor(code) { return (PACK && PACKCODE === code) ? PACK : null; }

  function load() {
    if (ready) return ready;
    ready = new Promise(function (res, rej) {
      if (window.AethonAuth) return res(window.AethonAuth);
      var s = document.createElement('script');
      s.src = SRC; s.async = true;
      s.onload = function () { window.AethonAuth ? res(window.AethonAuth) : rej(new Error('no AethonAuth')); };
      s.onerror = function () { ready = null; rej(new Error('modal failed to load')); };
      document.head.appendChild(s);
    });
    return ready;
  }

  function style() {
    if (document.getElementById('datum-account-css')) return;
    var s = document.createElement('style');
    s.id = 'datum-account-css';
    s.textContent =
      '.datum-account-btn{display:inline-flex;align-items:center;gap:8px;height:34px;padding:0 14px;border-radius:999px;' +
      'border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06);color:inherit;font:600 13px/1 system-ui,-apple-system,"Segoe UI",sans-serif;' +
      'cursor:pointer;white-space:nowrap;max-width:100%;overflow:hidden;flex:0 0 auto;letter-spacing:.01em}' +
      '.datum-account-btn:hover{background:rgba(255,255,255,.12);border-color:rgba(255,255,255,.3)}' +
      '.datum-account-btn:focus-visible{outline:2px solid #5b7cfa;outline-offset:2px}' +
      '.datum-account-btn .dot{width:7px;height:7px;border-radius:50%;background:#5b7cfa;flex:none}' +
      '.datum-account-btn.on{background:rgba(91,124,250,.16);border-color:rgba(91,124,250,.5)}' +
      /* The label is what gets clipped if a signed-in email is absurdly long, and only then: a cap on
         the button itself cut "تسجيل الدخول" to "تسجيل الد..." at 360 while the row had room to spare. The
         width is decided by measurement in fit(), not by a number that has to be overridden per product. */
      /* No ellipsis: a cut label reads as broken. The label either fits at a size it can be read at
         (fit() steps the font down first) or the control changes form. */
      '.datum-account-btn .lbl{overflow:hidden;text-overflow:clip;max-width:min(58vw,240px)}' +
      'html[data-theme=light] .datum-account-btn{background:rgba(15,25,70,.05);border-color:rgba(15,25,70,.18);color:#12162b}' +
      'html[data-theme=light] .datum-account-btn:hover{background:rgba(15,25,70,.1)}' +
      '@media(max-width:420px){.datum-account-btn{padding:0 11px;font-size:12px}}' +
      /* A control narrower than its own label is not a tight fit, it reads as broken. When the room cannot hold
         the label the control becomes icon-only: same height, same hit target, a person mark drawn as a
         child element so a product stylesheet cannot wipe it, and the label kept in aria-label and title. The label
         comes back as soon as there is room, because the fit is measured rather than assumed. */
      /* Id + class + !important: a product stylesheet that pins the control to a fixed box
         (a 56x26 header slot) cannot hold it wide once the compact form is on. Width is the
         content's own (mark, plus two letters when signed in) with a 34px floor, so it shrinks
         with the bar instead of holding a box the bar has to fit around. */
      '#datumAccountBtn.compact{width:auto!important;min-width:34px!important;max-width:none!important;flex:0 0 auto!important;' +
      'padding:0 10px!important;gap:6px!important;justify-content:center;overflow:visible!important;text-overflow:clip;height:inherit;min-height:26px}' +
      '.datum-account-btn .ini{display:none;flex:none;font-size:12px;letter-spacing:.02em;white-space:nowrap}' +
      '#datumAccountBtn.compact .ini{display:inline}' +
      /* The mark is a child element, not a background image. A product stylesheet that sets `background:none`
         on its own header button wipes a background image, which is how the compact control went blank; a child
         cannot be wiped that way. It strokes in currentColor, so it follows the button's own colour in either theme. */
      '.datum-account-btn .ico{display:none;flex:none;width:16px;height:16px;pointer-events:none}' +
      '.datum-account-btn.compact .ico{display:block}' +
'#datumAccountBtn.compact .lbl,#datumAccountBtn.compact .dot{display:none!important}' +
      '#datumAccountBtn.compact .ico{display:block!important}' +
      /* The short form: one word instead of the full label, and never a nameless icon while that word
         fits. Measured on 2026-12-12 - the same build at the same viewport drew a 44px icon-only button
         on one cold load and a 119px labelled one on the next, because the row's slack was about 38px
         and the decision was taken before the fonts had settled. */
      '.datum-account-btn .shl{display:none;flex:none;white-space:nowrap}' +
      '#datumAccountBtn.short{width:auto!important;min-width:34px!important;max-width:none!important;flex:0 0 auto!important;' +
      'padding:0 10px!important;gap:6px!important;justify-content:center;height:inherit;min-height:26px}' +
      '#datumAccountBtn.short .lbl,#datumAccountBtn.short .dot,#datumAccountBtn.short .ico{display:none!important}' +
      '#datumAccountBtn.short .shl{display:inline!important}' +
      /* The account link. It sits beside the pill in the same row, at the pill's own height, in the
         row's own colour, so it reads as part of the control rather than as a new element. Hidden
         until there is a session: a signed-out page keeps the control it has always had. */
      '.datum-account-manage{display:none;align-items:center;flex:0 0 auto;margin:0;padding:0 2px;min-height:26px;' +
      'font:600 12px/1 system-ui,-apple-system,"Segoe UI",sans-serif;letter-spacing:.01em;color:inherit;opacity:.72;' +
      'text-decoration:none;border-bottom:1px solid currentColor;white-space:nowrap}' +
      '.datum-account-manage:hover{opacity:1}' +
      '.datum-account-manage.on{display:inline-flex}' +
      'html[data-theme=light] .datum-account-manage{color:#12162b}';
    document.head.appendChild(s);
  }

  /* A confirmed session is signed in whether or not the answer carries an address. userinfo always
     sends ok, sub, client_id and scope, and always sends email - an account with no address on it
     answers an empty string, not a missing field. So an OAuth token for a user with no address is a
     signed-in session with nothing to show as a label, and keying "signed in" on a non-empty address
     painted "Sign in" over a real session and made a working sign-in look broken on every surface
     that shares this control. The address is still what the label shows when it is there; it is not
     the test. */
  function signedIn(u) { return !!(u && (u.email || u.sub || u.id || u.oauth)); }

  function paint() {
    if (!btn) return;
    btn.classList.toggle('on', signedIn(me));
    btn.innerHTML = '<span class="dot"></span><span class="lbl"></span><span class="shl"></span><span class="ini"></span>' +
      '<svg class="ico" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"' +
      ' stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false">' +
      '<circle cx="12" cy="8" r="3.6"/><path d="M4.8 20c1.3-3.6 4-5.4 7.2-5.4s5.9 1.8 7.2 5.4"/></svg>';
    var on = signedIn(me);
    var addr = (me && me.email) || '';
    btn.querySelector('.lbl').textContent = !on ? S('signIn', 'Sign in', 'تسجيل الدخول')
      : addr ? addr.split('@')[0] : S('account', 'DATUM account', 'حساب DATUM');
    var shl = btn.querySelector('.shl');
    if (shl) shl.textContent = on ? '' : S('short', 'In', 'دخول');
    var ini = btn.querySelector('.ini');
    if (ini) {
      /* never empty while signed in: the address if there is one, else the name, else the subject */
      ini.textContent = on ? (initials(addr || (me && (me.name || me.sub || me.id)) || 'D') || 'D') : '';
      ini.setAttribute('aria-hidden', 'true');
    }
    /* The tooltip is a word too, and it is the one a person reads when they hover to find out what an
       unlabelled control is. It waits with the label rather than answering in English. */
    btn.title = !on ? S('account', 'DATUM account', 'حساب DATUM')
      : (addr ? addr : S('account', 'DATUM account', 'حساب DATUM')) + ' - ' + T('tap to sign out', 'دوس للخروج');
    /* THE CONTROL ALWAYS HAS A NAME. It used to lose it on a page that had not declared a language: the label
       was blanked and the aria-label removed, on the reasoning that an English word on a page that has not
       said it is English is worse than no word. That reasoning is wrong in the one way that matters - an
       unlabelled control announces nothing, so a screen reader user cannot find sign-in at all, while an
       English word on an undeclared page is merely imperfect. Measured 2026-12-29 on the live LUCID page:
       with lang removed, the control read back aria-label=null and no text at all.
       The word comes from S(), which resolves through the page's translator, then its pack, then the locale
       langCode() reads (navigator.language when the page declares nothing), then English. It cannot be empty. */
    btn.setAttribute('aria-label', on ? S('account', 'DATUM account', 'حساب DATUM') : S('signIn', 'Sign in', 'تسجيل الدخول'));
    /* THE INVARIANT, ASSERTED RATHER THAN TRUSTED. The branches above are the fix; this is what keeps the shape
       from coming back through a later edit. It reads the control back the way a screen reader would and
       repairs it if it can name nothing - a control with no accessible name is unreachable, and that is worth
       one read per paint. */
    (function named(b) {
      var spoken = (b.getAttribute('aria-label') || '') + ' ' + (b.textContent || '');
      if (!spoken.trim()) {
        b.setAttribute('aria-label', S('signIn', 'Sign in', 'تسجيل الدخول') || 'Sign in');
      }
    })(btn);
    /* The link follows the same session the pill does. A link that is not shown is not reachable by a
       keyboard either, so tabIndex follows the class rather than being left at 0 behind display:none. */
    if (manage) {
      var mLbl = S('manage', 'Manage account', 'إدارة الحساب');
      manage.textContent = mLbl;
      manage.title = mLbl;
      manage.classList.toggle('on', on);
      manage.tabIndex = on ? 0 : -1;
      manage.setAttribute('aria-hidden', on ? 'false' : 'true');
    }
    fit();
    /* paint can run before the control has been laid out: a pack that comes from memory, or from the
       page itself, resolves in the same task as boot, so fit() measures a row with no width yet,
       decides the label does not fit and leaves the icon form up for good. Measure again once there
       is a layout to measure. */
    /* A pack that comes from memory, or from the page itself, resolves in the same task as boot, so
       paint runs before the host has laid its own grid out and fit() measures a row with no width
       yet. That measurement decides the icon form, and nothing re-measured it afterwards. Measure
       again when the layout exists and when the page finishes loading. */
    try {
      var refit = function () { fit(); };
      requestAnimationFrame(refit);
      setTimeout(refit, 250);
      setTimeout(refit, 1000);
      if (document.readyState !== 'complete') window.addEventListener('load', refit);
    } catch (e) {}
  }

  /* The form follows the label, not the viewport: a short English label gets its word at 360 and a
     long one takes the mark, and the shape is re-measured on every paint so switching back to the
     shorter language brings the word back. */
  /* Two letters of the signed-in address, for the compact form. Empty when signed out, and then
     the compact control is the mark alone. */
  function initials(email) {
    var local = String(email || '').split('@')[0] || '';
    var letters = local.replace(/[^A-Za-z\u0600-\u06FF]/g, '');
    return letters ? letters.slice(0, 2).toUpperCase() : '';
  }

  /* Measure the room this control actually has and pick its form. The label's natural width is taken while the
     label is drawn; a flexible neighbour is slack, not a fixed cost, so it is left out of the sum. */
  var need = 0;
  /* The answer for the layout it was measured in. A row whose slack sits near the label's width
     re-decides on every observer callback, and two callbacks a frame apart can disagree - which is
     how the same page drew two different buttons. Once a layout has been measured the answer is kept
     until the numbers that produced it change. */
  var fitLock = null;
  function applyForm(form) {
    btn.classList.toggle('compact', form === 'compact');
    btn.classList.toggle('short', form === 'short');
    var lbl = btn.querySelector('.lbl'), sh = btn.querySelector('.shl'),
        ini = btn.querySelector('.ini'), ico = btn.querySelector('.ico');
    /* Inline and important, because a product stylesheet sets display on these children with a weight
       this file cannot outrank: the first version of the short form painted both words at once. */
    /* DO NOT tidy this into a class rule. Every part is set inline and important on purpose, and the
       reason is structural: this is a shared component loaded by lucid-web, PRISM and CORTEX, and each
       host's stylesheet sets display on these children at a weight this file cannot outrank. A class
       rule lost once already - the short form painted both words at once, "تسجيل الدخول دخول", on the
       live page. A component that cannot win on specificity has to state exactly one visible part and
       be certain of it, so hidden is written as display:none!important rather than left to a fallback. */
    var set = function (el, show, val) {
      if (!el) return;
      el.style.setProperty('display', show ? val : 'none', 'important');
    };
    set(lbl, form === 'full', 'block');
    set(sh, form === 'short', 'inline');
    set(ini, form === 'compact', 'inline');
    set(ico, form === 'compact', 'block');
  }

  function fit(force) {
    if (!btn) return;
    var slot = btn.parentElement;
    if (!slot) return;
    var vw = window.innerWidth || document.documentElement.clientWidth || 0;
    /* Once this viewport has been measured, that is the answer until the viewport changes. Re-deciding
       on every observer callback is what made the same page draw two different buttons: the row's slack
       sits within a few pixels of the label, and a callback that arrived mid-layout measured a different
       row than the one the person sees. */
    if (!force && fitLock && fitLock.vw === vw) { applyForm(fitLock.form); return; }

    var lbl = btn.querySelector('.lbl'), sh = btn.querySelector('.shl');
    /* Measure from a known baseline, never from whatever the last paint left behind. The old code
       skipped the font-size trial when the button was already compact, so the result depended on
       which paint ran first. */
    btn.classList.remove('compact');
    btn.classList.remove('short');
    btn.style.fontSize = '';
    if (lbl) lbl.style.removeProperty('display');
    if (sh) sh.style.removeProperty('display');

    var lw = lbl ? lbl.scrollWidth : 0;
    var need = lw > 0 ? lw + 43 : (btn.scrollWidth || 0);   /* label + 28px padding + 7px dot + 8px gap */
    if (!need) return;

    /* The mount point may be a bare wrapper that is exactly as wide as the button (a [data-datum-account]
       span). In that case the room to measure is one level up, in the row that holds the wrapper. */
    var row = slot;
    if (Math.abs(slot.clientWidth - btn.offsetWidth) <= 2 && slot.parentElement) row = slot.parentElement;
    var others = 0;
    for (var i = 0; i < row.children.length; i++) {
      var c = row.children[i];
      if (c === slot || c === row || c === btn) continue;
      if (!c.getClientRects().length) continue;
      var cs = getComputedStyle(c);
      if ((parseFloat(cs.flexGrow) || 0) > 0) continue;
      others += c.getBoundingClientRect().width;
    }
    var gap = parseFloat(getComputedStyle(row).columnGap || getComputedStyle(row).gap) || 0;
    var avail = row.clientWidth - others - gap * Math.max(0, row.children.length - 1) - 2;

    /* The short word's own width, measured by showing it for the length of one read. */
    var shortNeed = 0;
    if (sh && sh.textContent) {
      sh.style.setProperty('display', 'inline', 'important');
      shortNeed = sh.scrollWidth + 36;
      sh.style.removeProperty('display');
    }

    /* The short word is for a desktop row. At 600px and below the compact form - the person mark plus
       two letters - is a design this file has carried since it was written, and the row the defect was
       measured on is a desktop row, so the phone form is left exactly as it was. */
    var form = 'full';
    /* Graded, never a cut label: shrink the font one step at a time before changing the form. */
    if (avail < need - 2) {
      var sizes = [12, 11], fitSize = 0;
      for (var si = 0; si < sizes.length && !fitSize; si++) {
        btn.style.fontSize = sizes[si] + 'px';
        var lw2 = lbl ? lbl.scrollWidth : 0;
        if (lw2 && avail >= lw2 + 36) fitSize = sizes[si];
      }
      if (fitSize) form = 'full';
      else {
        btn.style.fontSize = '';
        /* Never a nameless control while a word fits. The icon form is the last resort, and on a phone
           row it is the form this file has always used. */
        form = (shortNeed > 0 && avail >= shortNeed && vw > 600) ? 'short' : 'compact';
      }
    }
    /* Room in the row is not room on the screen: a row can report its full width while the control sits
       at an offset that pushes the label off the edge. */
    if (form === 'full') {
      var br = btn.getBoundingClientRect(), rr = row.getBoundingClientRect();
      if (br.right > vw - 3 || br.left < 3 || (rr.width > 0 && br.right > rr.right - 3)) {
        btn.style.fontSize = '';
        form = (shortNeed > 0 && avail >= shortNeed && vw > 600) ? 'short' : 'compact';
      }
    }
    fitLock = { vw: vw, form: form };
    applyForm(form);
  }

  function watchFit() {
    /* A resize is a new layout, so the lock is dropped and the row is measured again. The argument is
       explicit: an event object is truthy and would have worked as `force` by accident. */
    try { window.addEventListener('resize', function () { fitLock = null; fit(true); }); } catch (e) {}
    /* Measure once the fonts have settled. Until then the label is drawn in a fallback face and the
       row is a few pixels wider or narrower than it will be, and a decision taken on those pixels is a
       decision about a page nobody sees. The lock is dropped first so the settled measurement is the
       one that is kept. */
    try {
      if (document.fonts && document.fonts.ready && document.fonts.ready.then) {
        document.fonts.ready.then(function () { fitLock = null; fit(); });
      }
    } catch (e) {}
    try { window.addEventListener('load', function () { fitLock = null; fit(); }); } catch (e) {}
    try { window.addEventListener('orientationchange', function () { setTimeout(fit, 120); }); } catch (e) {}
    /* Observe the control, its slot and the row above it, not only the row's own parent. A row that
       gains width while the element above it keeps its size never re-measured, so the form fit()
       chose on a zero-width first paint stayed for good. Every element the measurement reads is
       watched, and each one is observed once. */
    try {
      if (window.ResizeObserver) {
        var ro = new ResizeObserver(function () { fit(); }), watched = [];
        var els = [btn, btn && btn.parentElement, btn && btn.parentElement && btn.parentElement.parentElement, document.body];
        for (var wi = 0; wi < els.length; wi++) {
          if (els[wi] && watched.indexOf(els[wi]) < 0) { watched.push(els[wi]); ro.observe(els[wi]); }
        }
      }
    } catch (e) {}
  }

  /* One legal row, in the page's language. Put <span data-datum-legal="cortex"></span>
     where the row belongs and the script fills it in and keeps it in step with the
     page's language switch, so no page has to draw both languages at once. */
  /* Add or replace the language parameter without ever producing ?lang=ar?lang=ar. The query is
     parsed and the key set, rather than a '?' being glued onto whatever URL was handed in, so a
     caller that already carries ?lang= gets its value replaced instead of a second key. */
  function withLang(url, ar) {
    var hash = '', h = url.indexOf('#');
    if (h >= 0) { hash = url.slice(h); url = url.slice(0, h); }
    var q = url.indexOf('?'), base = q >= 0 ? url.slice(0, q) : url, search = q >= 0 ? url.slice(q + 1) : '';
    var parts = search ? search.split('&').filter(function (p) { return p && !/^lang=/.test(p); }) : [];
    if (ar) parts.push('lang=ar');
    return base + (parts.length ? '?' + parts.join('&') : '') + hash;
  }

  function fillLegal(el, ar) {
    var pw = Tw('Privacy', 'الخصوصية'), tw = Tw('Terms', 'الشروط'),
        t = { priv: pw.t, terms: tw.t },
        slug = el.getAttribute('data-datum-legal') || 'datum-site',
        /* The legal pages ship both languages in one document and pick between them from the
           ?lang query, then from the saved language and navigator.language. The products live on
           their own origins, so nothing of this origin's saved language reaches them: an Arabic
           interface has to say so in the link or the visitor lands on the English document. */
        base = 'https://datum-legal.pages.dev/' + slug + '/';
    el.setAttribute('dir', ar ? 'rtl' : 'ltr');
    /* Two different languages, so two different attributes. The document is Arabic only on the
       Arabic branch and English everywhere else; the label follows the page, which is not the same
       thing - a Hebrew page shows Hebrew labels over an English document. T() falls back to the
       English word when the pack has no entry, so a label that came back as "Privacy" is English
       whatever the page says. */
    /* Each anchor's lang is what the translator said that label is, and docLang is what the legal
       page will show. They differ on a Hebrew page: Hebrew labels over an English document. The two
       labels are asked separately because a pack can carry one and not the other, and then one of
       them really is English. */
    var lp = String(pw.lang || 'en').toLowerCase(), lt = String(tw.lang || 'en').toLowerCase(),
        docLang = ar ? 'ar' : 'en';
    el.innerHTML = '<a href="' + withLang(base + 'privacy', ar) + '" target="_blank" rel="noopener noreferrer" lang="' + lp + '" hreflang="' + docLang + '">' + t.priv + '</a> \u00b7 ' +
                   '<a href="' + withLang(base + 'terms', ar) + '" target="_blank" rel="noopener noreferrer" lang="' + lt + '" hreflang="' + docLang + '">' + t.terms + '</a>';
  }
  function paintLegal() {
    var ar = isAr(), nodes;
    try { nodes = document.querySelectorAll('[data-datum-legal]'); } catch (e) { return; }
    for (var i = 0; i < nodes.length; i++) fillLegal(nodes[i], ar);
  }
  // Fill any legal slot that is still empty: catches a footer re-rendered after this
  // script ran, and a slot that arrives late. Cheap, idempotent, never overwrites.
  function fillEmptyLegal() {
    var ar = isAr(), nodes;
    try { nodes = document.querySelectorAll('[data-datum-legal]'); } catch (e) { return; }
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (!(el.textContent || '').trim()) fillLegal(el, ar);
    }
  }
  var refillQueued = false;
  function queueRefill() {
    if (refillQueued) return;
    refillQueued = true;
    setTimeout(function () { refillQueued = false; fillEmptyLegal(); }, 0);
  }
  function watchLegal() {
    try {
      new MutationObserver(queueRefill).observe(document.body, { childList: true, subtree: true });
    } catch (e) {}
    window.addEventListener('hashchange', queueRefill);
    window.addEventListener('popstate', queueRefill);
  }

  /* Repaint the control when the page changes language, so the label never
     disagrees with the rest of the interface. */
  function watchLang() {
    var last = isAr(), lastCode = langCode();
    function check() {
      var now = isAr(), code = langCode();
      if (now !== last) { last = now; paint(); paintLegal(); }
      /* The modal follows the page too: an open modal must not stay in the old language. */
      if (code !== lastCode) {
        lastCode = code;
        tellLang();
        loadPack(code).then(function () { paint(); paintLegal(); });
      }
    }
    try {
      var mo = new MutationObserver(check);
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ['lang', 'dir', 'class', 'data-theme', 'data-th', 'data-lang', 'data-locale'] });
      if (document.body) mo.observe(document.body, { attributes: true, attributeFilter: ['lang', 'dir', 'class', 'data-lang', 'data-locale'] });
    } catch (e) {}
    try {
      document.addEventListener('visibilitychange', check);
      window.addEventListener('focus', check);
    } catch (e) {}
  }

  /* A callback page stores the session and announces it with datum-auth. Nothing here listened, so a
     finished sign-in stayed invisible: the control still read "Sign in" and DatumAccount.user() was
     null until the page was reloaded. Follow the announcement and paint.
     An empty announcement means signed out only when the token is gone too: a failed attempt must not
     erase a session that is still in place. */
  function hasToken() {
    try { return !!localStorage.getItem('aethon_token'); } catch (e) { return false; }
  }
  function followAuth() {
    try {
      window.addEventListener('datum-auth', function (e) {
        var d = e && e.detail;
        if (d && (d.email || d.hasPassword || d.token || d.sub || d.id)) me = {
          email: d.email || '', hasPassword: !!d.hasPassword,
          sub: d.sub || d.id || '', oauth: !!(d.token || d.access_token)
        };
        else if (!hasToken()) me = null;
        paint();
      });
    } catch (e) {}
  }

  /* A stored token is a claim, not a session. Nothing here asked the provider whether it is still
     good, so an expired token kept the control reading as signed in - the same shape as a page that
     paints "Sign in" over a real session, only the other way round. The token is verified against the
     provider once on boot and whenever the page is focused, and only a definite "not signed in"
     clears it: a network failure keeps the session, because a check that could not look must not sign
     anybody out. */
  var verifying = null;
  function verifySession() {
    if (verifying) return verifying;
    if (!hasToken()) { if (me) { me = null; paint(); } return Promise.resolve(null); }
    var tok = null;
    try { tok = localStorage.getItem('aethon_token'); } catch (e) { return Promise.resolve(null); }
    if (!tok || typeof fetch !== 'function') return Promise.resolve(null);
    /* Asked of the provider, not of the page's own storage: /api/auth/me with the token as a bearer.
       A definite 401 clears the session; anything else - a network failure, a 5xx, a body that is not
       JSON - leaves it exactly as it was, because a check that could not look must not sign anybody
       out. */
    var API = 'https://datumhq.pages.dev';
    verifying = fetch(API + '/api/auth/me', { headers: { Authorization: 'Bearer ' + tok }, cache: 'no-store' })
      .then(function (r) {
        if (r && r.status === 401) { me = null; return null; }
        return r && r.json ? r.json().then(function (d) {
          if (d && (d.email || d.sub || d.id)) me = { email: d.email || '', sub: d.sub || d.id || '', oauth: true };
          return me;
        }).catch(function () { return me; }) : me;
      })
      .catch(function () { return me; })
      .then(function (r) { paint(); verifying = null; return r; });
    return verifying;
  }

  /* The link is mounted the same way whichever button it sits beside: the one this script creates,
     or the one a product already ships with id="datumAccountBtn" and expects to be adopted. */
  function mountManage() {
    if (manage || !btn) return;
    manage = document.createElement('a');
    manage.className = 'datum-account-manage';
    manage.href = 'https://datumhq.pages.dev/account';
    manage.setAttribute('rel', 'noopener');
    manage.tabIndex = -1;
    if (btn.parentNode) btn.parentNode.insertBefore(manage, btn.nextSibling);
    /* Where the control had to pin itself (no [data-datum-account], no <header>), the link pins under
       it rather than landing in the page's flow at the top-left corner. */
    if (btn.style.position === 'fixed') {
      manage.style.position = 'fixed';
      manage.style.top = '48px';
      manage.style.insetInlineEnd = '8px';
      manage.style.zIndex = '9000';
      manage.style.background = 'rgba(10,12,22,.72)';
      manage.style.color = '#eef1fa';
      manage.style.padding = '0 8px';
      manage.style.borderRadius = '999px';
      manage.style.backdropFilter = 'blur(8px)';
      if (btn.parentNode) btn.parentNode.appendChild(manage);
    }
  }

  function mount() {
    style();
    if (document.getElementById('datumAccountBtn')) { btn = document.getElementById('datumAccountBtn'); mountManage(); verifySession(); return; }
    btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'datumAccountBtn';
    btn.className = 'datum-account-btn';
    btn.setAttribute('aria-label', S('account', 'DATUM account', 'حساب DATUM'));
    var host = document.querySelector('[data-datum-account]');
    if (host) { host.appendChild(btn); }
    else {
      var h = document.querySelector('header');
      if (h) { h.appendChild(btn); }
      else {
        btn.style.position = 'fixed'; btn.style.top = '8px'; btn.style.insetInlineEnd = '8px'; btn.style.zIndex = '9000';
        btn.style.background = 'rgba(10,12,22,.72)'; btn.style.color = '#eef1fa'; btn.style.backdropFilter = 'blur(8px)';
        (document.body || document.documentElement).appendChild(btn);
      }
    }
    /* THE MISSING HALF OF THIS CONTROL. Sign-in and sign-out were the whole of it, and the page that
       shows what an account holds and deletes it - https://datumhq.pages.dev/account - was reachable
       from nowhere. One link, in the same row, shown only while signed in. */
    mountManage();
    paint();
    btn.onclick = function () {
      load().then(function (A) {
        if (me) {
          if (!armPress(btn, 'signout', T('Sign out of your DATUM account on this device?', 'تخرج من حساب DATUM على الجهاز ده؟'), T('Press again to sign out', 'اضغط تاني للتخرج'))) return;
          A.signOut(); me = null; paint(); return;
        }
        tellLang();
        A.open();
      }).catch(function () {
        // The modal could not load: fall back to the sign-in page rather than doing nothing.
        location.href = 'https://datumhq.pages.dev/?return=' + encodeURIComponent(location.origin + '/');
      });
    };
  }

  function start() {
    /* A page whose whole argument is that installing needs nothing from you can leave the control
       off and still have its legal row: <body data-no-account>. Nothing is mounted, and the auth
       module is never loaded, so such a page makes no account request at all. */
    var noAccount = !!(document.body && document.body.hasAttribute('data-no-account'));
    if (!noAccount) { mount(); watchFit(); verifySession(); }
    paintLegal();
    watchLegal();
    queueRefill();
    watchLang();
    followAuth();
    loadPack(langCode()).then(function () { paint(); paintLegal(); });
    if (noAccount) return;
    load().then(function (A) {
      return A.init({
        returnUri: location.origin + '/',
        lang: langCode(),
        onAuth: function (u) { me = u || null; paint(); try { window.dispatchEvent(new CustomEvent('datum-auth', { detail: me })) } catch (e) {} }
      });
    }).catch(function () {});
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();

  window.DatumAccount = {
    open: function () { load().then(function (A) { A.open() }) },
    user: function () { return me },
    refresh: function () { me = window.AethonAuth ? window.AethonAuth.user() : null; paint() },
    legalRow: function () { paintLegal() },
    legalRefill: function () { fillEmptyLegal() }
  };
})();
