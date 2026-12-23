/* LUCID device layer (web, Android app, desktop app).
   - Settings > Permissions (Device): real microphone status ON/OFF/ASK with Allow + Open settings.
   - Android: saves downloads to Downloads/LUCID through the native plugin (WebView cannot save blob: links).
   - Desktop: custom title bar (drag area, window controls overlay) and OS-level microphone access.
   Plain web: uses the browser's own permission API and normal downloads. */
(function () {
  'use strict';
  var C = window.Capacitor;
  var android = !!(C && C.isNativePlatform && C.isNativePlatform() && C.getPlatform && C.getPlatform() === 'android');
  var desk = window.aethonDesktop || null;
  var root = document.documentElement;
  if (desk) { root.classList.add('shell-desktop', 'plat-' + (desk.platform || 'x')); }
  var NA = null;
  function na() { if (NA) return NA; try { NA = (C && C.Plugins && C.Plugins.LucidNative) || (C && C.registerPlugin ? C.registerPlugin('LucidNative') : {}); } catch (e) { NA = {}; } return NA; }

  var T = {
    en: { title: 'Permissions', mic: 'Microphone', micd: 'Used for voice calls and nothing else.', on: 'ON', off: 'OFF', ask: 'NOT ASKED', na: 'UNAVAILABLE',
      allow: 'Allow', retry: 'Try again', settings: 'Open settings', files: 'Saving files', filesAndroid: 'Downloads go to Downloads/LUCID. No storage permission needed.',
      filesDesk: 'You pick where each file is saved.', filesWeb: 'Downloads go to your browser download folder.', none: 'LUCID asks only for what it uses.', notif: 'Notifications', notifd: 'Used for the update notice and for what the control service reports back.', install: 'Installing updates', installd: 'Android asks this the first time an update is installed.', askNow: 'Ask now',
      webOff: 'Blocked. Change it from the lock icon in your browser address bar, then tap Refresh.', refresh: 'Refresh', saved: 'Saved to ', saveFail: 'Could not save the file',
      deskOff: 'Blocked by the system. Open settings and allow LUCID, then tap Refresh.', linuxHint: 'Your system asks for microphone access only when a call starts.' },
    ar: { title: 'الصلاحيات', mic: 'الميكروفون', micd: 'تُستخدم للمكالمات الصوتية فقط، ولا شيء غيرها.', on: 'شغّال', off: 'مقفول', ask: 'لسه متسألش', na: 'مش متاح',
      allow: 'اسمح', retry: 'جرّب تاني', settings: 'افتح الإعدادات', files: 'حفظ الملفات', filesAndroid: 'التحميلات بتتحفظ في Downloads/LUCID. مش محتاج صلاحية تخزين.',
      filesDesk: 'إنت اللي بتختار مكان حفظ كل ملف.', filesWeb: 'التحميلات بتروح لمجلد التحميل في المتصفح.', none: 'LUCID بيطلب بس اللي بيستخدمه.', notif: 'الإشعارات', notifd: 'بتُستخدم لإشعار التحديث ولللي خدمة التحكم بتبلّغ عنه.', install: 'تثبيت التحديثات', installd: 'أندرويد بيسأل عنها أول مرة يتثبّت تحديث.', askNow: 'اسأل دلوقتي',
      webOff: 'متمنوع. غيّره من أيقونة القفل جنب العنوان في المتصفح وبعدين دوس تحديث.', refresh: 'تحديث', saved: 'اتحفظ في ', saveFail: 'معرفتش أحفظ الملف',
      deskOff: 'النظام مانعه. افتح الإعدادات واسمح لـ LUCID وبعدين دوس تحديث.', linuxHint: 'النظام بيسأل عن الميكروفون لما المكالمة تبدأ.' }
  };
  function L() { return /^ar/i.test(String(root.lang || '')) ? T.ar : T.en; }
  function TT(x) { try { return typeof trText === 'function' ? trText(x) : x; } catch (e) { return x; } }
  function say(m) { try { if (typeof window.toast === 'function') return window.toast(m); } catch (e) {} }

  /* ---------- microphone ---------- */
  async function micStatus() {
    try {
      if (android) { var r = await na().checkPermissions(); return r.microphone === 'granted' ? 'granted' : (r.microphone === 'denied' || r.microphone === 'prompt-with-rationale' ? 'denied' : 'prompt'); }
      if (desk && desk.micStatus) { var s = await desk.micStatus(); return s === 'granted' ? 'granted' : (s === 'denied' || s === 'restricted' ? 'denied' : 'prompt'); }
      if (navigator.permissions && navigator.permissions.query) { var p = await navigator.permissions.query({ name: 'microphone' }); return p.state; }
    } catch (e) {}
    return 'unknown';
  }
  async function micRequest() {
    try {
      if (android) { var r = await na().requestPermissions({ permissions: ['microphone'] }); return r.microphone === 'granted' ? 'granted' : 'denied'; }
      if (desk && desk.askMic) { var d = await desk.askMic(); return d === 'granted' ? 'granted' : (d === 'prompt' ? 'prompt' : 'denied'); }
      var st = await navigator.mediaDevices.getUserMedia({ audio: true }); st.getTracks().forEach(function (t) { t.stop(); }); return 'granted';
    } catch (e) { return 'denied'; }
  }
  async function openSettings() {
    try { if (android) { await na().openSettings(); return true; } if (desk && desk.openPrivacy) return await desk.openPrivacy(); } catch (e) {}
    return false;
  }

  /* ---------- notifications and installing updates ----------
     Both are read from the OS at the moment the panel paints. Nothing here remembers a grant: a row
     that showed what we last asked for would be a panel that flatters rather than reports. Where a
     platform genuinely cannot answer - a browser tab has no "install unknown apps" switch, a desktop
     build has no notification permission of its own - the row says UNAVAILABLE rather than a tick. */
  async function notifStatus() {
    try {
      if (android) {
        var p = (C && C.Plugins && C.Plugins.LucidUpdate) || null;
        if (p && p.permState) { var r = await p.permState(); return (r && r.notifications) || 'unknown'; }
        return 'unknown';
      }
      if (typeof Notification !== 'undefined' && Notification.permission) {
        var v = Notification.permission;
        return v === 'granted' ? 'granted' : v === 'denied' ? 'denied' : 'prompt';
      }
    } catch (e) {}
    return 'unknown';
  }
  async function installStatus() {
    try {
      if (android) {
        var p = (C && C.Plugins && C.Plugins.LucidUpdate) || null;
        if (p && p.permState) { var r = await p.permState(); return (r && r.installUnknownApps) || 'unknown'; }
        return 'unknown';
      }
    } catch (e) {}
    /* Not applicable anywhere but Android: a browser or a desktop build installs nothing this way. */
    return 'na';
  }
  async function notifAsk() {
    try {
      if (android) {
        /* The OS sheet, raised by the platform. If the plugin cannot ask, nothing is flipped here -
           a variable we set ourselves is the fake grant he is describing. */
        var p = (C && C.Plugins && C.Plugins.LucidUpdate) || null;
        if (p && p.askNotifications) { await p.askNotifications(); return; }
        return;
      }
      if (typeof Notification !== 'undefined' && Notification.requestPermission) await Notification.requestPermission();
    } catch (e) {}
  }

  /* ---------- settings panel ---------- */
  var panel;
  function pill(state) {
    var t = L(), on = state === 'granted', off = state === 'denied';
    var label = on ? t.on : off ? t.off : state === 'prompt' ? t.ask : t.na;
    var col = on ? 'var(--accent)' : off ? '#f87171' : 'var(--muted)';
    return '<span class="perm-pill" data-state="' + state + '" style="border:1px solid ' + col + ';color:' + col + ';border-radius:999px;padding:3px 12px;font-size:12px;font-weight:700">' + label + '</span>';
  }
  async function render() {
    if (!panel) return;
    var t = L(), s = await micStatus();
    var ns = await notifStatus(), is = await installStatus();
    var hint = '';
    if (s === 'denied') hint = android || desk ? (desk ? t.deskOff : '') : t.webOff;
    var fileLine = android ? t.filesAndroid : desk ? t.filesDesk : t.filesWeb;
    var canSettings = android || (desk && desk.platform !== 'linux');
    panel.innerHTML =
      '<div class="row col" id="permMic"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px;width:100%"><span>' + t.mic + '</span>' + pill(s) + '</div>' +
      '<p class="hint" style="margin:6px 0">' + t.micd + (hint ? ' ' + hint : '') + (desk && desk.platform === 'linux' ? ' ' + t.linuxHint : '') + '</p>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
      (s !== 'granted' ? '<button class="ghost-btn" id="permAllow">' + (s === 'denied' ? t.retry : t.allow) + '</button>' : '') +
      (s === 'denied' && canSettings ? '<button class="ghost-btn" id="permSettings">' + t.settings + '</button>' : '') +
      '<button class="ghost-btn" id="permRefresh">' + t.refresh + '</button></div></div>' +
      '<div class="row col"><span>' + t.files + '</span><p class="hint" style="margin:6px 0">' + fileLine + '</p></div>' +
      /* Notifications and installing updates, each read from the OS on this paint. A row offers the
         real ask behind it, or the real settings screen after a refusal, or nothing at all where the
         platform cannot answer - never a control that pretends to grant. */
      '<div class="row col" id="permNotif"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px;width:100%"><span>' + t.notif + '</span>' + pill(ns) + '</div>' +
      '<p class="hint" style="margin:6px 0">' + t.notifd + '</p>' +
      (ns === 'granted' || ns === 'na' || ns === 'unknown' ? '' :
        '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="ghost-btn" id="permNotifAsk">' + (ns === 'denied' ? t.settings : t.askNow) + '</button></div>') + '</div>' +
      '<div class="row col" id="permInstall"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px;width:100%"><span>' + t.install + '</span>' + pill(is) + '</div>' +
      '<p class="hint" style="margin:6px 0">' + t.installd + '</p>' +
      (is === 'denied' ? '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="ghost-btn" id="permInstallOpen">' + t.settings + '</button></div>' : '') + '</div>' +
      '<p class="hint">' + t.none + '</p>';
    var a = panel.querySelector('#permAllow'); if (a) a.onclick = async function () { await micRequest(); render(); };
    var b = panel.querySelector('#permSettings'); if (b) b.onclick = function () { openSettings(); };
    panel.querySelector('#permRefresh').onclick = render;
    var nA = panel.querySelector('#permNotifAsk');
    if (nA) nA.onclick = async function () {
      /* Android stops showing the sheet after a refusal, so a refused row's button opens settings and
         only a not-yet-asked row asks. */
      if (ns === 'denied') { openSettings(); return; }
      await notifAsk(); render();
    };
    var iO = panel.querySelector('#permInstallOpen');
    if (iO) iO.onclick = function () {
      try {
        var p = (C && C.Plugins && C.Plugins.LucidUpdate) || null;
        if (p && p.openInstallPermission) { p.openInstallPermission(); return; }
      } catch (e) {}
      openSettings();
    };
  }
  function mountSettings() {
    var tabs = document.getElementById('settingsTabs'); if (!tabs || document.querySelector('[data-tab="device"]')) return;
    var card = tabs.parentNode;
    var btn = document.createElement('button'); btn.className = 'tab'; btn.dataset.tab = 'device'; btn.setAttribute('data-notr', ''); btn.textContent = TT(L().title);
    var dataTab = tabs.querySelector('[data-tab="data"]'); tabs.insertBefore(btn, dataTab);
    panel = document.createElement('div'); panel.className = 'tab-body'; panel.dataset.panel = 'device'; panel.hidden = true;
    card.appendChild(panel);
    tabs.addEventListener('click', function (e) { if (e.target.dataset.tab === 'device') render(); });
    new MutationObserver(function () { btn.textContent = TT(L().title); if (!panel.hidden) render(); }).observe(root, { attributes: true, attributeFilter: ['dir', 'lang'] });
    window.addEventListener('focus', function () { if (panel && !panel.hidden) render(); });
  }

  /* ---------- Android downloads ---------- */
  function blobToBase64(b) { return new Promise(function (res, rej) { var f = new FileReader(); f.onload = function () { res(String(f.result).split(',')[1] || ''); }; f.onerror = rej; f.readAsDataURL(b); }); }
  async function nativeSave(href, name) {
    try {
      var blob = await (await fetch(href)).blob();
      var r = await na().saveFile({ name: name || 'lucid-file', mime: blob.type || 'application/octet-stream', base64: await blobToBase64(blob) });
      say(L().saved + (r && r.path ? r.path : 'Downloads'));
    } catch (e) { say(L().saveFail); }
  }
  if (android) {
    document.addEventListener('click', function (e) {
      var a = e.target && e.target.closest && e.target.closest('a[download]'); if (!a) return;
      e.preventDefault(); e.stopPropagation(); nativeSave(a.href, a.getAttribute('download'));
    }, true);
  }

  /* ---------- desktop title bar ---------- */
  function mountAppbar() {
    if (!desk || document.getElementById('appbar')) return;
    var bar = document.createElement('div'); bar.id = 'appbar';
    /* macOS keeps its own traffic lights; everywhere else the page draws mac-style dots. */
    var dots = (desk.platform === 'darwin') ? '' :
      '<span class="ab-dots">' +
      '<button class="ab-dot ab-close" type="button" aria-label="Close" title="Close"></button>' +
      '<button class="ab-dot ab-min" type="button" aria-label="Minimize" title="Minimize"></button>' +
      '<button class="ab-dot ab-max" type="button" aria-label="Maximize" title="Maximize"></button>' +
      '</span>';
    /* The name and the credit sit in the middle of the bar, not beside the traffic lights: on 11 Dec he
       asked for exactly that, and it is a placement rule only - the dots, their colours and the shape of
       the bar are untouched. On macOS the native lights are at the left too, so the same centring keeps
       the title off them. */
    /* THE CREDIT MARK CARRIES ITS KEY. There are two elements with this class: the static <small> in the
       sidebar, which has always translated, and this one, which was a hard-coded English string with no key.
       document.querySelector('.credit-mark') returns whichever comes first in the document, so once this bar
       existed a scan read the untranslated one and every fix aimed at the sidebar node measured a node that
       already worked. Stamping the key is not enough on its own - this bar is built after the first paint, so
       the pass that reads the key is asked for here, once the node is in the document. */
    bar.innerHTML = dots + '<span class="ab-title"><span class="ab-orb"></span><b>LUCID</b><i class="credit-mark" data-i18n="by DATUM">by DATUM</i></span>';
    document.body.insertBefore(bar, document.body.firstChild);
    /* The app's theme pass is not a global (it lives inside app.js's own scope), so this asks the one
       translator that is: window.LUCID_T. If the pack has not arrived yet this returns the English key and
       nothing changes - and the app's own [data-i18n] pass, which now runs when the pack lands, finishes the
       job on the node this key made findable. */
    try { var cm = bar.querySelector('.credit-mark');
          if (cm && typeof window.LUCID_T === 'function') { var cv = window.LUCID_T('by DATUM'); if (cv && cv !== 'by DATUM') cm.textContent = cv; } } catch (e) {}
    if (desk.platform !== 'darwin') {
      var q = function (s) { return bar.querySelector(s); };
      q('.ab-close').addEventListener('click', function (e) { e.stopPropagation(); if (desk.winClose) desk.winClose(); });
      q('.ab-min').addEventListener('click', function (e) { e.stopPropagation(); if (desk.winMinimize) desk.winMinimize(); });
      q('.ab-max').addEventListener('click', function (e) { e.stopPropagation(); if (desk.winToggleMax) desk.winToggleMax(); });
      bar.addEventListener('dblclick', function (e) { if (e.target.closest('.ab-dot')) return; if (desk.winToggleMax) desk.winToggleMax(); });
    }
    var push = function () { var th = root.dataset.theme; if (desk.setTheme) desk.setTheme(th === 'light' ? 'light' : 'dark'); };
    new MutationObserver(push).observe(root, { attributes: true, attributeFilter: ['data-theme'] }); push();
    
  }
  function init() { mountSettings(); mountAppbar(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  window.LucidDevice = { micStatus: micStatus, micRequest: micRequest, openSettings: openSettings, render: render, android: android, desktop: !!desk };
})();
