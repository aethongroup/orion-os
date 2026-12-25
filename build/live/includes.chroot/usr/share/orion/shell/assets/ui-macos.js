/* ============================================================================
   ORBIT — macOS interface behaviour.

   The stylesheet carries the geometry; this file carries the parts a sheet
   cannot: the menu bar's menus, the clock the way macOS writes it, the
   right-click menu on the desktop, and the traffic-light / dock behaviour
   that has to answer a click.

   Everything is scoped: it only runs while <html data-ui="macos">, and every
   write is guarded so switching interface away leaves nothing behind.
   ========================================================================= */
(function () {
  'use strict';

  var W = window;
  function ui() { return document.documentElement.getAttribute('data-ui'); }
  function mac() { return ui() === 'macos'; }
  function el(sel, root) { return (root || document).querySelector(sel); }
  function all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function T(k, fb) { try { if (typeof W.t === 'function') { var v = W.t(k); if (v && v !== k && String(v).indexOf('[[') !== 0) return v; } } catch (e) { } return fb; }
  function focusedWin() { try { return W.focused || null; } catch (e) { return null; } }
  function winBtn(sel) { var w = focusedWin(); if (!w || !w.el) return null; return el(sel, w.el); }
  function click(sel) { var b = winBtn(sel); if (b) { b.click(); return true; } return false; }

  /* ---------------------------------------------------------------- clock */
  /* macOS writes "Thu 11 Sep 8:53 PM" (or "Thu Sep 11 8:53 PM" in the US).
     The shell writes 24-hour HH:MM, which is the single clearest tell in the
     strip, so the strip's own text is rewritten here after the shell paints. */
  /* macOS follows the system region, so the order of weekday, month and day
     comes from the browser's locale rather than from a hard-coded one: en-US
     reads "Thu Sep 11 8:53 PM", en-GB reads "Thu 11 Sep 8:53 PM". */
  function macClock(d) {
    var loc = document.documentElement.getAttribute('lang') || 'en';
    var ar = document.documentElement.getAttribute('dir') === 'rtl';
    if (ar) loc = 'ar-EG';
    var date, time;
    try {
      var df = new Intl.DateTimeFormat(loc, { weekday: 'short', month: 'short', day: 'numeric' });
      var ps = df.formatToParts(d), map = {};
      ps.forEach(function (x) { map[x.type] = x.value; });
      var order = ps.filter(function (x) { return x.type === 'month' || x.type === 'day'; })
                    .map(function (x) { return x.type; });
      date = map.weekday + ' ' + (order[0] === 'month'
        ? map.month + ' ' + map.day : map.day + ' ' + map.month);
      var tf = new Intl.DateTimeFormat(loc, { hour: 'numeric', minute: '2-digit' });
      time = tf.format(d);
    } catch (e) {
      var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      var DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      var h = d.getHours(), ap = h < 12 ? 'AM' : 'PM', h12 = h % 12 || 12;
      var mm = (d.getMinutes() < 10 ? '0' : '') + d.getMinutes();
      date = DAY[d.getDay()] + ' ' + MON[d.getMonth()] + ' ' + d.getDate();
      time = h12 + ':' + mm + ' ' + ap;
    }
    return date + ' ' + time;
  }
  var clockTimer = 0;
  function paintClock() {
    if (!mac()) return;
    var c = document.getElementById('tclk');
    if (!c) return;
    var want = macClock(new Date());
    if (c.textContent !== want) c.textContent = want;
  }
  function clockLoop() {
    clearInterval(clockTimer);
    clockTimer = setInterval(paintClock, 5000);
    paintClock();
  }

  /* ----------------------------------------------------------------- menus */
  var pop = null;
  function closePop() {
    if (pop && pop.parentNode) pop.parentNode.removeChild(pop);
    pop = null;
    all('#macmenu .mm').forEach(function (b) { b.classList.remove('open'); });
  }
  function openPop(anchor, spec) {
    closePop();
    var m = document.createElement('div');
    m.id = 'macpop';
    spec.forEach(function (it) {
      if (it.sep) { var s = document.createElement('div'); s.className = 'sp'; m.appendChild(s); return; }
      var b = document.createElement('button');
      b.className = 'mi' + (it.dis ? ' dis' : '') + (it.on ? ' on' : '');
      var lab = document.createElement('span'); lab.className = 'lb'; lab.textContent = it.l;
      b.appendChild(lab);
      if (it.sc) { var sc = document.createElement('span'); sc.className = 'sc'; sc.textContent = it.sc; b.appendChild(sc); }
      if (!it.dis) b.onclick = function () { closePop(); try { it.run && it.run(); } catch (e) { console.warn('menu action failed', e); } };
      m.appendChild(b);
    });
    m.style.left = '0px'; m.style.top = '0px';
    document.body.appendChild(m);
    var r = m.getBoundingClientRect(), a = anchor.getBoundingClientRect();
    var x = a.left, y = a.bottom + 1;
    if (document.documentElement.dir === 'rtl') x = a.right - r.width;
    x = Math.max(4, Math.min(x, innerWidth - r.width - 4));
    y = Math.min(y, innerHeight - r.height - 4);
    m.style.left = Math.round(x) + 'px';
    m.style.top = Math.round(y) + 'px';
    pop = m;
    anchor.classList.add('open');
    setTimeout(function () {
      document.addEventListener('pointerdown', onOutside, { once: true, capture: true });
      document.addEventListener('keydown', onEsc);
    }, 0);
  }
  function onOutside(e) { if (pop && !pop.contains(e.target)) closePop(); }
  function onEsc(e) { if (e.key === 'Escape') { e.preventDefault(); closePop(); } }

  function goSide(label) {
    var rows = document.querySelectorAll('#wins .win.focus .mf-side-i');
    for (var i = 0; i < rows.length; i++) {
      var lb = rows[i].querySelector('.lb');
      if (lb && lb.textContent.trim() === label) { rows[i].click(); return; }
    }
  }

  /* On a Mac the first menu carries the name of the app in front, not the
     name of the window: the Finder when the desktop has focus, and whichever
     program is front otherwise. Our programs keep their own names, so this
     reads the app's own label, not the window title the shell writes. */
  var APP_FALLBACK = {
    files: 'Files', term: 'Terminal', notes: 'Notes', edit: 'Text Edit', set: 'Settings',
    mon: 'System Monitor', calc: 'Calculator', about: 'About', pdf: 'Preview', media: 'Media',
    view: 'Viewer', clock: 'Clock', weather: 'Weather', store: 'Store', net: 'Network',
    cam: 'Camera', shot: 'Screenshot', legal: 'Legal'
  };
  function appLabel(id) {
    if (!id) return null;
    var n = T('a_' + id, null);
    if (n) return n;
    return APP_FALLBACK[id] || null;
  }
  /* the focused window's app, from the shell's own record when it is reachable
     and from the dock's front task when it is not */
  function frontApp() {
    var f = focusedWin();
    if (f && f.app) return f.app;
    var b = el('#mdock .mdk.foc img[data-app], #mdock .mdk.foc [data-app], #mdock .mdk.active img[data-app]');
    if (b) return b.getAttribute('data-app');
    return null;
  }
  function appName() {
    return appLabel(frontApp()) || appLabel('files') || 'Files';
  }

  function buildBar() {
    if (!mac()) { var old = document.getElementById('macmenu'); if (old) old.remove(); closePop(); return; }
    var left = el('.topbar .l');
    if (!left) return;
    var host = document.getElementById('macmenu');
    if (!host) {
      host = document.createElement('div');
      host.id = 'macmenu';
      var bn = el('.topbar .bname', left);
      if (bn) left.insertBefore(host, bn); else left.appendChild(host);
    }
    var name = appName();
    var f = focusedWin();
    var model = (f && f.menuModel) || [];
    var appItems = [];
    model.forEach(function (g) { (g.items || []).forEach(function (it) { appItems.push({ l: T(it.k, it.k), run: it.run }); }); });

    var groups = [
      {
        k: name, items: [
          { l: T('mac_about', 'About ' + name), run: function () { try { W.openApp && W.openApp('set'); } catch (e) { } } },
          { sep: 1 },
          { l: T('mac_prefs', 'Settings…'), sc: '⌘,', run: function () { try { W.openSettings ? W.openSettings(null) : W.openApp('set'); } catch (e) { } } },
          { sep: 1 },
          { l: T('mac_hide', 'Hide ' + name), sc: '⌘H', run: function () { click('.dot.m'); } },
          { l: T('mac_hideothers', 'Hide Others'), sc: '⌥⌘H', dis: 1 },
          { l: T('mac_showall', 'Show All'), run: function () { try { (W.WINS || []).forEach(function (w) { if (w.min) W.restore(w); }); } catch (e) { } } },
          { sep: 1 },
          {
            l: T('mac_quit', 'Quit ' + name), sc: '⌘Q', run: function () {
              try { (W.WINS || []).filter(function (w) { return w.app === (f && f.app); }).forEach(function (w) { W.closeWin(w); }); } catch (e) { }
            }
          }
        ]
      },
      {
        k: T('mac_m_file', 'File'), items: [{ l: T('mac_newwin', 'New Window'), sc: '⌘N', run: function () { try { W.openApp && W.openApp(f && f.app); } catch (e) { } } }]
          .concat(appItems.length ? [{ sep: 1 }].concat(appItems) : [])
          .concat([{ sep: 1 }, { l: T('mac_close', 'Close Window'), sc: '⌘W', run: function () { click('.dot.c'); } }])
      },
      {
        k: T('mac_m_edit', 'Edit'), items: [
          { l: T('mac_undo', 'Undo'), sc: '⌘Z', run: function () { try { document.execCommand('undo'); } catch (e) { } } },
          { l: T('mac_redo', 'Redo'), sc: '⇧⌘Z', run: function () { try { document.execCommand('redo'); } catch (e) { } } },
          { sep: 1 },
          { l: T('mac_cut', 'Cut'), sc: '⌘X', run: function () { try { document.execCommand('cut'); } catch (e) { } } },
          { l: T('mac_copy', 'Copy'), sc: '⌘C', run: function () { try { document.execCommand('copy'); } catch (e) { } } },
          { l: T('mac_paste', 'Paste'), sc: '⌘V', run: function () { try { document.execCommand('paste'); } catch (e) { } } },
          { sep: 1 },
          { l: T('mac_selall', 'Select All'), sc: '⌘A', run: function () { try { document.execCommand('selectAll'); } catch (e) { } } }
        ]
      },
      {
        k: T('mac_m_view', 'View'), items: [
          { l: T('mac_full', 'Enter Full Screen'), sc: '⌃⌘F', run: function () { click('.dot.x'); } },
          { l: T('mac_toolbar', 'Show Toolbar'), dis: 1 }
        ]
      },
      {
        k: T('mac_m_go', 'Go'), items: [
          { l: T('mac_back', 'Back'), sc: '⌘[', run: function () { var b = el('#wins .win.focus .mf-tb[data-nav=up]'); if (b) b.click(); } },
          { l: T('mac_fwd', 'Forward'), sc: '⌘]', dis: 1 },
          { l: T('mac_encl', 'Enclosing Folder'), sc: '⌘↑', run: function () { var b = el('#wins .win.focus .mf-tb[data-nav=up]'); if (b) b.click(); } },
          { sep: 1 },
          { l: T('mac_recents', 'Recents'), sc: '⇧⌘F', run: function () { goSide('Recents'); } },
          { l: T('mac_documents', 'Documents'), sc: '⇧⌘O', run: function () { goSide('Documents'); } },
          { l: T('mac_desktop', 'Desktop'), sc: '⇧⌘D', run: function () { goSide('Desktop'); } },
          { l: T('mac_downloads', 'Downloads'), sc: '⌥⌘L', run: function () { goSide('Downloads'); } },
          { l: T('mac_home', 'Home'), sc: '⇧⌘H', run: function () { goSide('ORBIT'); } },
          { l: T('mac_utils', 'Utilities'), sc: '⇧⌘U', dis: 1 },
          { sep: 1 },
          { l: T('mac_gotofolder', 'Go to Folder…'), sc: '⇧⌘G', dis: 1 }
        ]
      },
      {
        k: T('mac_m_window', 'Window'), items: [
          { l: T('mac_min', 'Minimise'), sc: '⌘M', run: function () { click('.dot.m'); } },
          { l: T('mac_zoom', 'Zoom'), run: function () { click('.dot.x'); } },
          { sep: 1 },
          { l: T('mac_front', 'Bring All to Front'), run: function () { try { (W.WINS || []).forEach(function (w) { if (!w.min) W.focus(w); }); } catch (e) { } } }
        ]
      },
      {
        k: T('mac_m_help', 'Help'), items: [
          { l: T('mac_help', name + ' Help'), run: function () { try { W.openApp && W.openApp('set'); } catch (e) { } } }
        ]
      }
    ];

    var sig = name + '|' + (f ? f.id : '-') + '|' + model.map(function (g) { return g.k; }).join(',');
    if (host.dataset.sig === sig) return;
    host.dataset.sig = sig;
    host.innerHTML = '';
    groups.forEach(function (g) {
      var b = document.createElement('button');
      b.className = 'mm';
      b.textContent = g.k;
      b.onclick = function (e) { e.preventDefault(); e.stopPropagation(); openPop(b, g.items); };
      b.oncontextmenu = function (e) { e.preventDefault(); openPop(b, g.items); };
      host.appendChild(b);
    });
  }

  /* --------------------------------------------------- desktop right-click */
  function desktopMenu(x, y) {
    var items = [
      { l: T('mac_newfolder', 'New Folder'), run: function () { try { W.mkdirp && W.mkdirp(W.home && W.home() || '/home/guest', 'New Folder'); } catch (e) { } } },
      { l: T('mac_getinfo', 'Get Info'), dis: 1 },
      { sep: 1 },
      { l: T('mac_wall', 'Change Wallpaper…'), run: function () { try { W.openSettings ? W.openSettings(null) : W.openApp('set'); } catch (e) { } } },
      { l: T('mac_stacks', 'Use Stacks'), dis: 1 },
      { l: T('mac_sortby', 'Sort By Name'), dis: 1 },
      { sep: 1 },
      { l: T('mac_viewopts', 'Show View Options'), dis: 1 }
    ];
    var fake = { getBoundingClientRect: function () { return { left: x, right: x, bottom: y - 1, top: y - 1, width: 0, height: 0 }; }, classList: { add: function () { }, remove: function () { } } };
    openPop(fake, items);
  }
  function wireDesktop() {
    if (wireDesktop.done) return;
    var d = document.getElementById('desktop');
    if (!d) return;
    d.addEventListener('contextmenu', function (e) {
      if (!mac()) return;
      var t = e.target;
      if (t.closest('.win') || t.closest('#mdock') || t.closest('.topbar') || t.closest('#homegrid')) return;
      e.preventDefault();
      desktopMenu(e.clientX, e.clientY);
    }, true);
    wireDesktop.done = 1;
  }

  /* --------------------------------------------------------- dock behaviour */
  /* macOS grows the icon under the pointer and lets its neighbours grow less.
     The shell already scales by --mg; here the value is driven from distance. */
  function dockMag() {
    var dock = document.getElementById('mdock');
    if (!dock || dock.dataset.macmag) return;
    dock.dataset.macmag = '1';
    dock.addEventListener('mousemove', function (e) {
      if (!mac()) return;
      var icons = all('.mdk', dock);
      icons.forEach(function (b) {
        var r = b.getBoundingClientRect();
        var cx = r.left + r.width / 2;
        var d = Math.abs(e.clientX - cx);
        var m = Math.max(1, 1.42 - d / 190);
        b.style.setProperty('--mg', m.toFixed(3));
      });
    });
    dock.addEventListener('mouseleave', function () {
      all('.mdk', dock).forEach(function (b) { b.style.setProperty('--mg', '1'); });
    });
  }

  /* --------------------------------------------------------------- wiring */
  /* The shell injects its skins as <style> blocks while it runs, after the
     <link> that carries this interface's geometry. Moving the link to the end
     of the body puts it last in the cascade without a single !important race. */
  function hoistSkin() {
    var l = document.getElementById('mac-skin');
    if (!l) { l = document.querySelector('link[href*="ui-macos.css"]'); if (l) l.id = 'mac-skin'; }
    if (!l || !document.body) return;
    if (document.body.lastElementChild === l) return;
    var after = false, n = l.nextElementSibling;
    while (n) {
      if (n.tagName === 'STYLE' || (n.tagName === 'LINK' && /css/.test(n.getAttribute('href') || ''))) { after = true; break; }
      n = n.nextElementSibling;
    }
    if (after) document.body.appendChild(l);
  }

  var pending = 0;
  function refresh() {
    try { hoistSkin(); } catch (e) { }
    if (pending) return;
    pending = requestAnimationFrame(function () {
      pending = 0;
      try { buildBar(); } catch (e) { console.warn('mac menu bar', e); }
      try { paintClock(); } catch (e) { }
    });
  }

  function boot() {
    wireDesktop();
    dockMag();
    clockLoop();
    refresh();
    /* the shell rebuilds its strip when the focused window changes; the bar
       follows the same events rather than polling the DOM for them. */
    document.addEventListener('click', function () { setTimeout(refresh, 0); }, true);
    document.addEventListener('keydown', function () { setTimeout(refresh, 0); }, true);
    new MutationObserver(refresh).observe(document.documentElement, { attributes: true, attributeFilter: ['data-ui', 'class'] });
    setInterval(refresh, 1500);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();

/* ============================================================================
   The strip's own items, and the Finder window's chrome.

   A Mac's menu bar carries the system's items - search, Control Centre, the
   assistant - not the desktop's. ORBIT's person, bell and update move into
   Control Centre, which is where a Mac keeps that sort of thing, and the
   three slots they were sitting in now carry what identifies the system.
   ========================================================================= */
(function () {
  'use strict';
  function mac() { return document.documentElement.getAttribute('data-ui') === 'macos'; }
  function $(s, r) { return (r || document).querySelector(s); }

  /* ---------------------------------------------------------- battery */
  function macBattery() {
    if (!mac()) return;
    var host = document.getElementById('tbat'); if (!host) return;
    var b = (window.DEV && window.DEV.batt) || {};
    var pct = b.known ? Math.max(0, Math.min(100, Math.round(b.level * 100))) : null;
    var bolt = !!(b.known && b.charging);
    var fill = pct === null ? 0 : Math.round(16.2 * pct / 100);
    var svg = '<svg width="26" height="13" viewBox="0 0 26 13" aria-hidden="true" style="display:block">' +
      '<rect x=".65" y=".65" width="21.4" height="11.7" rx="3.3" fill="none" stroke="currentColor" stroke-opacity=".7" stroke-width="1.1"/>' +
      '<rect x="23.2" y="4.3" width="2" height="4.4" rx="1" fill="currentColor" fill-opacity=".5"/>' +
      (fill > 0 ? '<rect x="3" y="3" width="' + fill + '" height="7" rx="1.5" fill="currentColor"/>' : '') +
      (bolt ? '<path d="M13.6 1.5 8.9 7.1h3l-1.5 4.5 4.9-5.9h-3.1z" fill="currentColor"/>' : '') +
      '</svg>';
    if (host.getAttribute('data-macbatt') !== svg) {
      host.setAttribute('data-macbatt', svg);
      host.innerHTML = svg;
      host.setAttribute('aria-label', pct === null ? 'Battery' : pct + '%' + (bolt ? ' charging' : ''));
    }
  }

  /* --------------------------------------------------- control centre */
  var CC = null;
  function closeCC() { if (CC && CC.parentNode) CC.parentNode.removeChild(CC); CC = null; }
  function toggleCC(anchor) { if (CC) { closeCC(); return; } openCC(anchor); }

  function ccRow(btn, label) {
    var b = document.createElement('button');
    b.className = 'cc-row';
    b.innerHTML = '<span class="ic">' + (btn ? (btn.querySelector('svg') ? btn.querySelector('svg').outerHTML : '') : '') + '</span><span class="lb">' + label + '</span>';
    b.onclick = function (e) {
      e.stopPropagation();
      if (btn) { btn.click(); closeCC(); }
    };
    return b;
  }

  function openCC(anchor) {
    closeCC();
    var p = document.createElement('div');
    p.id = 'maccc';
    p.innerHTML =
      '<div class="cc-grid">' +
      '<div class="cc-tile"><b>Wi-Fi</b><span>ORBIT</span></div>' +
      '<div class="cc-tile"><b>Bluetooth</b><span>On</span></div>' +
      '<div class="cc-tile"><b>Do Not Disturb</b><span>Off</span></div>' +
      '<div class="cc-tile"><b>Dark Mode</b><span>System</span></div>' +
      '</div>' +
      '<div class="cc-slider"><span>Display</span><i style="--v:72%"></i></div>' +
      '<div class="cc-slider"><span>Sound</span><i style="--v:48%"></i></div>' +
      '<div class="cc-list" id="maccc-list"></div>';
    document.body.appendChild(p);
    var list = $('#maccc-list', p);
    [['datumAccountBtn', 'Account'], ['tbell', 'Notifications'], ['tupd', 'Updates'], ['tlang', 'Language'], ['tpow', 'Power']].forEach(function (pair) {
      var el = document.getElementById(pair[0]);
      if (el) list.appendChild(ccRow(el, pair[1]));
    });
    var r = p.getBoundingClientRect(), a = anchor.getBoundingClientRect();
    var x = a.right - r.width;
    x = Math.max(6, Math.min(x, innerWidth - r.width - 6));
    p.style.left = Math.round(x) + 'px';
    p.style.top = Math.round(a.bottom + 6) + 'px';
    CC = p;
    setTimeout(function () {
      document.addEventListener('pointerdown', function onOut(e) {
        if (CC && !CC.contains(e.target) && e.target !== anchor) { closeCC(); document.removeEventListener('pointerdown', onOut, true); }
      }, true);
      document.addEventListener('keydown', function onEsc(e) {
        if (e.key === 'Escape') { closeCC(); document.removeEventListener('keydown', onEsc); }
      });
    }, 0);
  }

  /* -------------------------------------------------------- strip items */
  function ensureItems() {
    if (!mac()) return;
    var r = $('.topbar .r'); if (!r) return;
    var clk = document.getElementById('tclk');
    if (!document.getElementById('macsiri')) {
      var siri = document.createElement('button');
      siri.id = 'macsiri'; siri.className = 'tbtn'; siri.setAttribute('aria-label', 'LUCID');
      siri.innerHTML = '<span class="siri-orb"></span>';
      siri.onclick = function () { try { window.openLucid ? window.openLucid() : null; } catch (e) { } };
      r.insertBefore(siri, clk || null);
    }
    if (!document.getElementById('maccc-btn')) {
      var cc = document.createElement('button');
      cc.id = 'maccc-btn'; cc.className = 'tbtn'; cc.setAttribute('aria-label', 'Control Centre');
      cc.innerHTML = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7">' +
        '<rect x="2.6" y="4.4" width="18.8" height="6.2" rx="3.1"/><rect x="2.6" y="13.4" width="18.8" height="6.2" rx="3.1"/>' +
        '<circle cx="15.6" cy="7.5" r="1.9" fill="currentColor" stroke="none"/><circle cx="8.4" cy="16.5" r="1.9" fill="currentColor" stroke="none"/></svg>';
      cc.onclick = function (e) { e.stopPropagation(); toggleCC(cc); };
      r.insertBefore(cc, document.getElementById('macsiri') || clk || null);
    }
    var q = document.getElementById('tbq');
    if (q && r.contains(q) === false) {
      var bat = document.getElementById('tbat');
      r.insertBefore(q, bat ? bat.nextSibling : (document.getElementById('maccc-btn') || clk || null));
    }
    /* the three that were in those slots live in the panel now */
    ['daHost', 'tbell', 'tupd'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el && el.style.display !== 'none') el.style.setProperty('display', 'none', 'important');
    });
  }

  /* ------------------------------------------------------- Finder chrome */
  var VIEW = 'list';
  function sideItem(label, path, icon, w) {
    var b = document.createElement('button');
    b.className = 'mf-side-i';
    b.innerHTML = '<span class="ic">' + icon + '</span><span class="lb">' + label + '</span>';
    b.onclick = function () {
      try {
        if (path === '@apps') { w.st.apps = true; } else { w.st.apps = false; w.st.path = path; }
        if (typeof window.renderFiles === 'function') window.renderFiles(w);
      } catch (e) { }
    };
    return b;
  }
  function svgI(d, size) {
    return '<svg width="' + (size || 16) + '" height="' + (size || 16) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>';
  }
  var I = {
    clock: '<circle cx="12" cy="12" r="8.4"/><path d="M12 7.4V12l3.1 1.9"/>',
    app: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.6"/>',
    desk: '<rect x="3" y="5" width="18" height="12" rx="2"/><path d="M8 20h8"/>',
    doc: '<path d="M7 3.5h6.5L18 8v12.5H7z"/><path d="M13 3.5V8h5"/>',
    dl: '<path d="M12 4v10"/><path d="M8 11l4 4 4-4"/><path d="M5 19h14"/>',
    music: '<path d="M9 18V6l9-2v12"/><circle cx="7" cy="18" r="2.2"/><circle cx="16" cy="16" r="2.2"/>',
    pic: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M4.5 17l5-5 4.5 4.5 3-2.5 3 3"/>',
    home: '<path d="M4 11l8-6.5 8 6.5"/><path d="M6.5 10v9h11v-9"/>',
    disk: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2"/>',
    net: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.7 4 5.5 4 8.5s-1.4 5.8-4 8.5c-2.6-2.7-4-5.5-4-8.5s1.4-5.8 4-8.5z"/>'
  };

  function buildFinderDom(win, fm) {
    if (!mac()) return;
    var b = win.querySelector('.wb') || win;
    var fl = b.querySelector('#fl'); if (!fl) return;
    if (fm.querySelector('.mf')) return;
    var cur = (b.querySelector('.apphdr .path') || {}).textContent || '';
    var title = cur.split('/').filter(Boolean).pop() || 'ORBIT';

    var wrap = document.createElement('div'); wrap.className = 'mf';
    var side = document.createElement('aside'); side.className = 'mf-side';
    function go(name) {
      return function () {
        var row = b.querySelector('.frow[data-n="' + name + '"]');
        if (row) { row.click(); return; }
        var up = b.querySelector('#fu'); if (up) up.click();
      };
    }
    function home() { var h = b.querySelector('#fh'); if (h) h.click(); }
    // a Mac sidebar opens with Recents and Shared, then the Favorites header
    [['Recents', home, I.clock], ['Shared', home, I.net]].forEach(function (r) {
      var btn = document.createElement('button');
      btn.className = 'mf-side-i';
      btn.innerHTML = '<span class="ic">' + svgI(r[2]) + '</span><span class="lb">' + r[0] + '</span>';
      btn.onclick = r[1];
      side.appendChild(btn);
    });
    var favs = document.createElement('div'); favs.className = 'mf-side-h'; favs.textContent = 'Favorites';
    side.appendChild(favs);
    [['Applications', home, I.app], ['Desktop', go('Desktop'), I.desk],
     ['Documents', go('Documents'), I.doc], ['Downloads', go('Downloads'), I.dl],
     ['Music', go('Music'), I.music], ['Pictures', go('Pictures'), I.pic],
     ['Notes', go('Notes'), I.doc]].forEach(function (r) {
      var btn = document.createElement('button');
      btn.className = 'mf-side-i';
      btn.innerHTML = '<span class="ic">' + svgI(r[2]) + '</span><span class="lb">' + r[0] + '</span>';
      btn.onclick = r[1];
      side.appendChild(btn);
    });
    var loc = document.createElement('div'); loc.className = 'mf-side-h'; loc.textContent = 'Locations';
    side.appendChild(loc);
    var h1 = document.createElement('button'); h1.className = 'mf-side-i';
    h1.innerHTML = '<span class="ic">' + svgI(I.disk) + '</span><span class="lb">ORBIT</span>'; h1.onclick = home; side.appendChild(h1);
    var h2 = document.createElement('button'); h2.className = 'mf-side-i';
    h2.innerHTML = '<span class="ic">' + svgI(I.net) + '</span><span class="lb">Network</span>'; h2.onclick = home; side.appendChild(h2);

    var tags = document.createElement('div'); tags.className = 'mf-side-h'; tags.textContent = 'Tags';
    side.appendChild(tags);
    [['Red', '#ff5f57'], ['Orange', '#ff9f0a'], ['Yellow', '#ffd60a']].forEach(function (t) {
      var row = document.createElement('div'); row.className = 'mf-tag';
      row.innerHTML = '<i style="background:' + t[1] + '"></i>' + t[0];
      side.appendChild(row);
    });

    var main = document.createElement('main'); main.className = 'mf-main';
    var tool = document.createElement('div'); tool.className = 'mf-tool';
    tool.innerHTML =
      '<div class="mf-nav">' +
      '<button class="mf-tb" data-nav="up" aria-label="'+T('br_back', "Back")+'">' + svgI('<path d="M14.5 5.5 8 12l6.5 6.5"/>', 17) + '</button>' +
      '<button class="mf-tb" aria-label="'+T('br_fwd', "Forward")+'" disabled>' + svgI('<path d="M9.5 5.5 16 12l-6.5 6.5"/>', 17) + '</button>' +
      '</div>' +
      '<div class="mf-title"></div>' +
      '<div class="mf-actions">' +
      '<button class="mf-tb" data-view="icons" aria-label="'+T('icons', "Icons")+'">' + svgI('<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/>', 15) + '</button>' +
      '<button class="mf-tb on" data-view="list" aria-label="List">' + svgI('<path d="M4 7h16M4 12h16M4 17h16"/>', 15) + '</button>' +
      '<button class="mf-tb" data-act="newfolder" aria-label="'+T('f_newf', "New Folder")+'">' + svgI('<path d="M12 6v12M6 12h12"/>', 15) + '</button>' +
      '<button class="mf-tb" data-act="search" aria-label="'+T('search', "Search")+'">' + svgI('<circle cx="11" cy="11" r="6.2"/><path d="M16 16l4.2 4.2"/>', 15) + '</button>' +
      '</div>';
    tool.querySelector('.mf-title').textContent = title;

    var body = document.createElement('div'); body.className = 'mf-body';
    var head = document.createElement('div'); head.className = 'mf-head';
    head.innerHTML = '<b class="k">Name</b><b class="d">Date Modified</b><b class="s">Size</b>';
    body.appendChild(head);
    body.appendChild(fl);
    var tt = win.querySelector('.tb .tt');
    if (tt) tt.textContent = title;
    var path = document.createElement('div'); path.className = 'mf-path';
    path.textContent = cur || '/';
    var tb = win.querySelector('.tb');
    if (tb) { tb.appendChild(tool); win.classList.add('mf-unified'); }
    else { main.appendChild(tool); }
    main.appendChild(body); main.appendChild(path);
    wrap.appendChild(side); wrap.appendChild(main);
    fm.appendChild(wrap); fm.classList.add('mf-on');

    tool.querySelectorAll('[data-view]').forEach(function (btn) {
      btn.onclick = function () {
        VIEW = btn.dataset.view;
        tool.querySelectorAll('[data-view]').forEach(function (o) { o.classList.toggle('on', o === btn); });
        body.classList.toggle('mf-icons', VIEW === 'icons');
      };
    });
    var up = tool.querySelector('[data-nav="up"]');
    if (up) up.onclick = function () { var u = b.querySelector('#fu'); if (u) u.click(); };
    var nf = tool.querySelector('[data-act="newfolder"]');
    if (nf) nf.onclick = function () { var o = b.querySelector('#fnf'); if (o) o.click(); };
    var se = tool.querySelector('[data-act="search"]');
    if (se) se.onclick = function () { try { window.openSearch && window.openSearch(); } catch (e) { } };
  }

  function sweep() {
    if (!mac()) return;
    macBattery(); ensureItems();
    try {
      var wins = document.querySelectorAll('#wins .win');
      for (var i = 0; i < wins.length; i++) {
        var fm = wins[i].querySelector('.fm');
        if (fm && !fm.classList.contains('mf-on')) buildFinderDom(wins[i], fm);
        /* THE APP'S TOOLBAR BELONGS TO THE APP'S ROWS, NOT TO THE CAPTION. Finder builds its navigation into
           the caption strip after the window exists, so the shell's pass at creation never saw it: measured
           2026-12-21 the strip held the lights, the navigation and the title together and the folder was
           named twice. Moved under the menu row, where the order is caption, menu row, toolbar, content, and
           the shell is asked to re-place the row so the two never fight. Guarded, so it happens once. */
        try {
          var tb_ = wins[i].querySelector('.tb');
          var mt_ = tb_ ? tb_.querySelector('.mf-tool') : null;
          var wb_ = wins[i].querySelector('.wb');
          var row_ = wb_ ? wb_.querySelector('.wmrow') : null;
          if (mt_ && wb_ && row_ && row_.parentNode === wb_ && row_.nextSibling !== mt_) {
            wb_.insertBefore(mt_, row_.nextSibling);
          }
          if (mt_) for (var k = 0; k < WINS.length; k++) if (WINS[k].el === wins[i]) { winShdrEnsure(WINS[k]); break; }
        } catch (e) { }
      }
    } catch (e) { }
  }
  setInterval(sweep, 400);
  document.addEventListener('DOMContentLoaded', sweep);
})();

/* ============================================================================
   The desktop's widgets.

   A Mac's desktop is not empty: the calendar and the weather sit at the top
   left, and their absence is the first thing anyone sees when they compare a
   real screen with ours. The calendar is the system's own date, so it is real
   on every frame. The weather is a live reading when the network answers and
   an honest blank when it does not: a made-up temperature on a widget is a
   lie about the weather, so nothing is shown that was not measured.
   ========================================================================= */
(function () {
  'use strict';
  var W = window;
  function mac() { return document.documentElement.getAttribute('data-ui') === 'macos'; }
  function $(s, r) { return (r || document).querySelector(s); }
  function rtl() { return document.documentElement.getAttribute('dir') === 'rtl'; }
  function loc() { return rtl() ? 'ar-EG' : (document.documentElement.getAttribute('lang') || 'en'); }

  var MOON = '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">'
    + '<path d="M20.5 15.2A8.6 8.6 0 019.6 4.3a8.9 8.9 0 1010.9 10.9z" fill="#fff"/>'
    + '<path d="M17.4 4.1l.55 1.35L19.3 6l-1.35.55L17.4 7.9l-.55-1.35L15.5 6l1.35-.55z" fill="#fff"/>'
    + '<path d="M20.6 8.4l.35.85.85.35-.85.35-.35.85-.35-.85-.85-.35.85-.35z" fill="#fff"/></svg>';

  function monthName(d) {
    try { return new Intl.DateTimeFormat(loc(), { month: 'long' }).format(d); } catch (e) { return ''; }
  }
  /* the week starts where the locale starts it: Sunday in the US, Monday in
     most of Europe and the Arab world */
  function firstDay() {
    try {
      var l = new Intl.Locale(loc());
      var wi = l.weekInfo || (l.getWeekInfo && l.getWeekInfo());
      if (wi && typeof wi.firstDay === 'number') return wi.firstDay % 7;
    } catch (e) { }
    return 0;
  }
  function weekHead() {
    var f = firstDay(), out = [];
    var df = new Intl.DateTimeFormat(loc(), { weekday: 'narrow' });
    var base = new Date(2024, 0, 7); /* a Sunday */
    for (var i = 0; i < 7; i++) {
      var d = new Date(base.getTime() + ((f + i) % 7) * 864e5);
      out.push(df.format(d));
    }
    return out;
  }

  function paintCal() {
    var m = $('#macw .mwm'), wh = $('#macw .mwwh'), gd = $('#macw .mwd');
    if (!m || !wh || !gd) return;
    var now = new Date();
    var mk = monthName(now) + now.getMonth() + now.getFullYear();
    if (gd.dataset.mk === mk) return;
    gd.dataset.mk = mk;
    m.textContent = monthName(now);
    var f = firstDay();
    var heads = weekHead();
    wh.innerHTML = heads.map(function (x) { return '<span>' + x + '</span>'; }).join('');
    var days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    /* the blank cells before the 1st belong to the month's own first weekday,
       not to today's: reading today's weekday here put every date in the
       wrong column */
    var lead = (new Date(now.getFullYear(), now.getMonth(), 1).getDay() - f + 7) % 7;
    var cells = [];
    for (var i = 0; i < lead; i++) cells.push('<b class="mute"></b>');
    for (var d = 1; d <= days; d++) {
      var on = d === now.getDate();
      cells.push('<b class="' + (on ? 'now' : '') + '">' + d + '</b>');
    }
    gd.innerHTML = cells.join('');
  }

  /* ------------------------------------------------------------- weather */
  var wx = { at: 0, city: '', temp: null, cond: '' };
  var WX_CODE = {
    0: ['Clear', 'sun'], 1: ['Mostly clear', 'sun'], 2: ['Partly cloudy', 'cloud'], 3: ['Cloudy', 'cloud'],
    45: ['Fog', 'cloud'], 48: ['Fog', 'cloud'], 51: ['Drizzle', 'rain'], 53: ['Drizzle', 'rain'], 55: ['Drizzle', 'rain'],
    61: ['Light rain', 'rain'], 63: ['Rain', 'rain'], 65: ['Heavy rain', 'rain'], 66: ['Freezing rain', 'rain'], 67: ['Freezing rain', 'rain'],
    71: ['Light snow', 'snow'], 73: ['Snow', 'snow'], 75: ['Heavy snow', 'snow'], 77: ['Snow', 'snow'],
    80: ['Showers', 'rain'], 81: ['Showers', 'rain'], 82: ['Heavy showers', 'rain'],
    85: ['Snow showers', 'snow'], 86: ['Snow showers', 'snow'],
    95: ['Thunderstorm', 'rain'], 96: ['Thunderstorm', 'rain'], 99: ['Thunderstorm', 'rain']
  };
  function cityFromZone() {
    try {
      var z = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
      var last = z.split('/').pop().replace(/_/g, ' ');
      return last || '';
    } catch (e) { return ''; }
  }
  function paintWx() {
    var c = $('#macw .mwc2'), b = $('#macw .mwtn'), t = $('#macw .mwcond');
    if (!c || !b || !t) return;
    c.textContent = wx.city || cityFromZone() || 'Weather';
    if (wx.temp === null) { b.textContent = '--'; t.textContent = 'Weather unavailable'; }
    else {
      b.textContent = String(Math.round(wx.temp));
      t.textContent = wx.cond || '';
    }
  }
  var fetching = false;
  function fetchWx() {
    if (fetching || !mac()) return;
    if (Date.now() - wx.at < 15 * 60 * 1000) return;
    var city = cityFromZone();
    if (!city) return;
    fetching = true;
    wx.at = Date.now();
    var geo = 'https://geocoding-api.open-meteo.com/v1/search?count=1&language=en&format=json&name=' + encodeURIComponent(city);
    fetch(geo).then(function (r) { return r.json(); }).then(function (j) {
      var g = j && j.results && j.results[0];
      if (!g) throw new Error('no city');
      wx.city = g.name || city;
      var u = 'https://api.open-meteo.com/v1/forecast?latitude=' + g.latitude + '&longitude=' + g.longitude
        + '&current=temperature_2m,weather_code&timezone=auto';
      return fetch(u).then(function (r) { return r.json(); });
    }).then(function (j) {
      var cur = j && j.current;
      if (!cur) throw new Error('no reading');
      wx.temp = cur.temperature_2m;
      var m = WX_CODE[cur.weather_code] || ['', 'cloud'];
      wx.cond = m[0];
      paintWx();
    }).catch(function () {
      wx.temp = null; wx.cond = '';
      paintWx();
    }).then(function () { fetching = false; });
  }

  function build() {
    if (!mac()) { var o = document.getElementById('macw'); if (o) o.remove(); return; }
    var d = document.getElementById('desktop');
    if (!d) return;
    if (!document.getElementById('macw')) {
      var w = document.createElement('div');
      w.id = 'macw';
      w.innerHTML =
        '<div class="mw mwcal"><div class="mwm"></div>'
        + '<div class="mwwh"></div><div class="mwd"></div></div>'
        + '<div class="mw mwwx"><div class="mwc2"></div><div class="mwbig"><span class="mwtn"></span><span class="dg">\u00b0</span></div>'
        + '<div class="mwf">' + MOON + '<div class="mwcond"></div></div></div>';
      d.appendChild(w);
    }
    paintCal();
    paintWx();
    fetchWx();
  }

  function boot() {
    build();
    setInterval(build, 2000);
    setInterval(paintCal, 30000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();

/* ============================================================================
   The dock's trailing end.

   A Mac's dock ends with a divider and the Trash. Ours ended with the last
   program, which reads as a difference at a glance. The canister is drawn
   here in our own line language - no vendor artwork - and it opens Files at
   the trash folder, which is the honest mapping: ORBIT keeps its deleted
   files there, so the tile shows what is actually in it.
   ========================================================================= */
(function () {
  'use strict';
  var W = window;
  function mac() { return document.documentElement.getAttribute('data-ui') === 'macos'; }
  var CAN = '<svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">'
    + '<defs><linearGradient id="mcan" x1="0" y1="0" x2="1" y2="0">'
    + '<stop offset="0" stop-color="#f2f5f8"/><stop offset=".28" stop-color="#cdd5de"/>'
    + '<stop offset=".62" stop-color="#e6ebf1"/><stop offset="1" stop-color="#aeb8c4"/></linearGradient></defs>'
    + '<rect x="19.5" y="7.5" width="9" height="3.4" rx="1.7" fill="#dfe4ea"/>'
    + '<rect x="12.6" y="11.4" width="22.8" height="4.2" rx="2.1" fill="url(#mcan)" stroke="#9aa4b0" stroke-width=".7"/>'
    + '<path d="M15.2 16.6h17.6l-1.5 23.1a4.2 4.2 0 01-4.2 3.9h-6.2a4.2 4.2 0 01-4.2-3.9L15.2 16.6z" fill="url(#mcan)" stroke="#9aa4b0" stroke-width=".7"/>'
    + '<path d="M22.6 21.5v15.6M27.6 21.5v15.6" stroke="#8e98a4" stroke-width="1.5" stroke-linecap="round" opacity=".75"/>'
    + '</svg>';
  function build() {
    var dock = document.getElementById('mdock');
    if (!mac()) {
      var old = dock && dock.querySelector('.mactrash');
      if (old) { old.previousSibling && old.previousSibling.remove(); old.remove(); }
      return;
    }
    if (!dock || dock.querySelector('.mactrash')) return;
    var sep = document.createElement('span');
    sep.className = 'macsep';
    var b = document.createElement('button');
    b.className = 'mdk mactrash';
    b.setAttribute('aria-label', 'Trash');
    b.title = 'Trash';
    b.innerHTML = CAN;
    /* The trash folder is created on first use, then the Files window is
       pointed at it. The home path is read from the window the shell just
       opened rather than assumed, so a machine whose home is not
       /home/guest still lands in the right place. */
    b.onclick = function () {
      var w = null;
      try { w = W.openApp && W.openApp('files'); } catch (e) { }
      if (!w) return;
      var base = '';
      try {
        var p = w.body && w.body.querySelector('.apphdr .path');
        base = p ? p.textContent.trim() : '';
      } catch (e) { }
      if (!base) return;
      var t = base.replace(/\/+$/, '') + '/.Trash';
      try { if (W.mkdirp) W.mkdirp(t); } catch (e) { }
      try {
        if (w.st) { w.st.path = t; w.render(); }
      } catch (e) { }
    };
    dock.appendChild(sep);
    dock.appendChild(b);
  }
  function boot() { build(); setInterval(build, 2000); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
