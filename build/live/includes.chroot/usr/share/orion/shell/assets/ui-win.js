/* ============================================================================
   ORBIT — Windows 11 interface behaviour.

   Only ever runs while <html data-ui="windows">. It paints the two-line clock
   the way Windows 11 does (time over date, following the system region) and
   keeps the tray in the order a Windows 11 tray uses.
   ========================================================================= */
(function () {
  'use strict';

  function win() {
    return document.documentElement.getAttribute('data-ui') === 'windows';
  }

  /* the shell loads its own skins before this file, so the sheet is moved to
     the end of <body> to keep its geometry ahead of the shell's inline rules */
  function placeSheet() {
    var l = document.querySelector('link[data-orion-win]');
    if (l && l.parentNode !== document.body) document.body.appendChild(l);
  }

  function parts(d) {
    /* The document's language, never the device's (his rule, 2026-12-25). */
    var loc = document.documentElement.getAttribute('lang') || 'en';
    if (document.documentElement.getAttribute('dir') === 'rtl') loc = 'ar-EG';
    var time, date;
    try {
      time = new Intl.DateTimeFormat(loc, { hour: 'numeric', minute: '2-digit' }).format(d);
      date = new Intl.DateTimeFormat(loc, { year: 'numeric', month: 'numeric', day: 'numeric' }).format(d);
    } catch (e) {
      var h = d.getHours(), ap = h < 12 ? 'AM' : 'PM', h12 = h % 12 || 12;
      var mm = (d.getMinutes() < 10 ? '0' : '') + d.getMinutes();
      time = h12 + ':' + mm + ' ' + ap;
      date = (d.getMonth() + 1) + '/' + d.getDate() + '/' + d.getFullYear();
    }
    return { time: time, date: date };
  }

  function paintClock() {
    if (!win()) return;
    var box = document.querySelector('#mdock .tbstat #tclk2');
    if (!box) return;
    if (!box.querySelector('.t1')) {
      box.innerHTML = '<span class="t1"></span><span class="t2"></span>';
    }
    var p = parts(new Date());
    var a = box.querySelector('.t1'), b = box.querySelector('.t2');
    if (a && a.textContent !== p.time) a.textContent = p.time;
    if (b && b.textContent !== p.date) b.textContent = p.date;
  }

  /* the tray a Windows 11 desktop shows: network, volume, battery, clock */
  function ensureVolume() {
    var stat = document.querySelector('#mdock .tbstat');
    if (!stat || stat.querySelector('.stt[data-stat="vol"]')) return;
    var bat = stat.querySelector('.stt[data-stat="bat"]');
    var sp = document.createElement('span');
    sp.className = 'stt';
    sp.setAttribute('data-stat', 'vol');
    sp.setAttribute('title', 'Volume');
    sp.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3.2L12 5.4v13.2L7.2 14.5H4z"/><path d="M15.4 9.2a4 4 0 010 5.6"/><path d="M17.8 6.6a7.6 7.6 0 010 10.8"/></svg>';
    if (bat && bat.parentNode) bat.parentNode.insertBefore(sp, bat);
    else stat.appendChild(sp);
  }

  /* Windows 11 order in the tray: network, volume, battery, then the clock */
  function orderTray() {
    if (!win()) return;
    var stat = document.querySelector('#mdock .tbstat');
    var clock = document.querySelector('#mdock .tb-clock');
    if (!stat || !clock) return;
    ensureVolume();
    var want = ['net', 'vol', 'bat'];
    var have = stat.querySelectorAll('.stt');
    for (var i = 0; i < want.length; i++) {
      var el = stat.querySelector('.stt[data-stat="' + want[i] + '"]');
      if (el && el.getAttribute('data-ord') !== String(i)) {
        el.setAttribute('data-ord', String(i));
        el.style.order = String(i);
      }
    }
    if (have.length && stat.nextElementSibling !== clock && clock.parentNode === stat.parentNode) {
      clock.parentNode.insertBefore(clock, stat.nextSibling);
    }
  }


  /* the account control Windows 11 keeps at the foot of Start, and the power
     button beside it: both live in the Start panel, not on the taskbar */
  function buildFooter() {
    if (!win()) return;
    var card = document.querySelector('#launcher .smcard');
    if (!card) return;
    var foot = card.querySelector('.winfoot');
    if (!foot) {
      foot = document.createElement('div');
      foot.className = 'winfoot';
      card.appendChild(foot);
    }
    var host = document.getElementById('daHost');
    if (host && host.parentNode !== foot) foot.appendChild(host);
    if (!foot.querySelector('.wfpwr')) {
      var p = document.createElement('button');
      p.className = 'wfpwr';
      p.setAttribute('aria-label', 'Power');
      p.title = 'Power';
      p.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v8"/><path d="M7.3 6.6a7.6 7.6 0 109.4 0"/></svg>';
      foot.appendChild(p);
    }
  }


  /* ------------------------------------------------------------- Start menu
     The shell's launcher is a full-screen app grid with ORBIT's mark behind
     it; a Windows 11 Start panel is a 640x700 acrylic card on the taskbar.
     This builds that card and borrows the shell's own app list from the
     launcher's tiles, so there is one registry of programs. */
  var WSTART = null;

  function appsFromShell() {
    var out = [];
    try {
      openLauncher();
      var l = document.getElementById('launcher');
      if (l) {
        Array.prototype.forEach.call(l.querySelectorAll('.lapp,.smlist2 .lrow,.smlist .lrow,.smlist2>*,.smlist>*'), function (b) {
          var img = b.querySelector('img');
          if (!b.getAttribute('data-a') && !b.dataset) return;
          var lb = b.querySelector('.lb');
          out.push({
            id: b.getAttribute('data-a') || '',
            label: ((lb && lb.textContent) || b.title || b.textContent || '').trim(),
            img: img ? img.outerHTML : ''
          });
        });
      }
      closeLauncher();
    } catch (e) { }
    return out;
  }


  /* Recommended is filled from ORBIT's own file system: the files with the
     newest modified time, home files first, because that is what a Windows 11
     Recommended list shows. Real files, never invented ones. */
  function recents() {
    var out = [], seen = {};
    function push(path, m) {
      if (seen[path]) return;
      seen[path] = 1;
      var parts = path.split('/').filter(Boolean);
      for (var j = 0; j < parts.length; j++) { if (parts[j].charAt(0) === '.') return; }
      var name = parts.pop() || path;
      out.push({ name: name, path: path, sub: parts.length ? parts[parts.length - 1] : 'Recently added', m: m || 0, home: /^\/home\//.test(path) });
    }
    try {
      var r = (window.S && S.recents) || [];
      r.forEach(function (x) {
        if (typeof x === 'string') push(x, 0);
        else if (x && (x.path || x.name)) push(x.path || x.name, x.m || 0);
      });
    } catch (e) { }
    try {
      var root = S && S.fs;
      (function walk(node, path, depth) {
        if (!node || depth > 6) return;
        var c = node.c;
        if (c) {
          var ks = Object.keys(c);
          for (var i = 0; i < ks.length; i++) {
            var k = ks[i], ch = c[k];
            if (!ch) continue;
            if (ch.t === 'f' && typeof ch.m === 'number') push(path + '/' + k, ch.m);
            else if (ch.t === 'd') walk(ch, path + '/' + k, depth + 1);
          }
        }
      })(root, '', 0);
    } catch (e) { }
    out.sort(function (a, b) {
      if (a.home !== b.home) return a.home ? -1 : 1;
      return b.m - a.m;
    });
    return out.slice(0, 4);
  }


  /* the same routing ORBIT's own search uses for a file path */
  function openPath(p) {
    if (!p) return;
    try {
      if (/\.(svg|png|jpe?g|gif|webp)$/i.test(p)) return openApp('files', { path: p.replace(/\/[^\/]*$/, '') || '/' });
      if (/\.pdf$/i.test(p)) return openApp('pdf', { sel: p });
      if (/\.(mp3|mp4|wav|ogg|webm|mkv)$/i.test(p)) return openApp('media', { sel: p });
      if (/\/Notes\//.test(p) && /\.(md|txt)$/i.test(p)) return openApp('notes', { path: p });
      return openApp('edit', { path: p });
    } catch (e) { }
  }

  function buildStart() {
    if (WSTART) return WSTART;
    var apps = appsFromShell();
    var ric = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M5.5 3.5h7.6l4 4v13H5.5z" fill="#ffffff" stroke="#b9c0c9" stroke-width="1"/><path d="M13.1 3.5v4h4" fill="#eef1f5" stroke="#b9c0c9" stroke-width="1"/><path d="M8 12.4h6.6M8 15h6.6M8 17.6h4.2" stroke="#9aa4b0" stroke-width=".9"/></svg>';
    var wrap = document.createElement('div');
    wrap.id = 'winstart';
    wrap.className = 'ws';
    var tiles = apps.map(function (a) {
      return '<button class="wstile" data-a="' + a.id + '" title="' + a.label + '">' +
        (a.img || '') + '<span class="lb">' + a.label + '</span></button>';
    }).join('');
    wrap.innerHTML =
      '<div class="wscard">' +
      '<div class="wshead"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>' +
      '<input class="wssb" autocomplete="off" spellcheck="false" placeholder="Search"></div>' +
      '<div class="wsbody"><div class="wssec"><b>Pinned</b><span class="wsall">All apps</span></div>' +
      '<div class="wstiles">' + tiles + '</div>' +
      '<div class="wssec wsrec-h"><b>Recommended</b><span class="wsall">More</span></div>' +
      '<div class="wsrec"></div></div>' +
      '<div class="wsfoot"></div></div>';
    document.body.appendChild(wrap);
    var rec = wrap.querySelector('.wsrec');
    var rl = recents();
    if (rec) {
      if (!rl.length) {
        var h = wrap.querySelector('.wsrec-h');
        if (h) h.classList.add('off');
        rec.classList.add('off');
      } else {
        rec.innerHTML = rl.map(function (r) {
          return '<button class="wsrec-i" data-p="' + (r.path || '') + '"><span class="ric">' + ric +
            '</span><span class="rnm">' + r.name + '</span><span class="rsub">' + r.sub + '</span></button>';
        }).join('');
      }
    }
    var foot = wrap.querySelector('.wsfoot');
    var name = 'Guest', sub = 'Local account';
    var host = document.getElementById('daHost');
    if (host) {
      var nm = host.querySelector('.nm,.lb,.name');
      if (nm && nm.textContent.trim()) name = nm.textContent.trim();
      var sb2 = host.querySelector('.sub,.em,small');
      if (sb2 && sb2.textContent.trim()) sub = sb2.textContent.trim();
    }
    var acct = document.createElement('button');
    acct.className = 'wsacct';
    acct.innerHTML = '<span class="av">' + (name.charAt(0).toUpperCase() || 'G') + '</span>' +
      '<span class="nm"><b>' + name + '</b><i>' + sub + '</i></span>';
    foot.appendChild(acct);
    var pwr = document.createElement('button');
    pwr.className = 'wspwr';
    pwr.title = 'Power';
    pwr.setAttribute('aria-label', 'Power');
    pwr.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M12 4v8"/><path d="M7.3 6.6a7.6 7.6 0 109.4 0"/></svg>';
    foot.appendChild(pwr);
    wrap.addEventListener('click', function (e) {
      var ri = e.target.closest ? e.target.closest('.wsrec-i') : null;
      if (ri && ri.getAttribute('data-p')) { openPath(ri.getAttribute('data-p')); closeStart(); return; }
      if (e.target === wrap) closeStart();
      var t = e.target.closest ? e.target.closest('.wstile') : null;
      if (t) { closeStart(); try { openApp(t.getAttribute('data-a')); } catch (er) { } }
    });
    var sb = wrap.querySelector('.wssb');
    if (sb) sb.addEventListener('input', function () {
      var q = sb.value.toLowerCase();
      Array.prototype.forEach.call(wrap.querySelectorAll('.wstile'), function (t) {
        t.style.display = (!q || t.title.toLowerCase().indexOf(q) >= 0) ? '' : 'none';
      });
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeStart();
    });
    WSTART = wrap;
    return wrap;
  }

  function openStart() {
    var w = buildStart();
    w.classList.add('on');
  }
  function closeStart() {
    if (WSTART) WSTART.classList.remove('on');
  }
  function toggleStart() {
    var w = buildStart();
    if (w.classList.contains('on')) closeStart(); else openStart();
  }

  function wireStart() {
    if (!win()) return;
    var b = document.querySelector('#mdock .tb-start .mdk');
    if (b && b.getAttribute('data-wswired') !== '1') {
      b.setAttribute('data-wswired', '1');
      b.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); toggleStart(); }, true);
    }
  }


  /* -------------------------------------------------------------- Explorer
     The title bar, caption buttons and file rows are the shell's; this adds
     the three rows a Windows 11 Explorer carries above the list - tabs,
     command bar, address bar - so the window reads as Explorer rather than a
     list with a title. */
  function buildExplorer(win) {
    if (!win) return;
    var b = win.querySelector('.wb') || win;
    var fm = b.querySelector('.fm');
    if (!fm || fm.querySelector('.wx')) return;
    var fl = fm.querySelector('#fl');
    var hdr = fm.querySelector('.apphdr');
    var path = '';
    var pEl = hdr && hdr.querySelector('.path');
    if (pEl) path = pEl.textContent.trim();
    if (!path) path = 'C:\\Users\\guest';
    var title = path.split(/[\\/]/).filter(Boolean).pop() || 'Files';

    var wrap = document.createElement('div'); wrap.className = 'wx';
    var tabs = document.createElement('div'); tabs.className = 'wx-tabs';
    var tab = document.createElement('div'); tab.className = 'wx-tab on';
    tab.innerHTML = '<span class="tico">' + (fm.querySelector('.apphdr img') ? '<img src="' + fm.querySelector('.apphdr img').getAttribute('src') + '" alt="">' : '') + '</span>' +
      '<span class="lb">' + title + '</span>' +
      '<span class="cl"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></span>';
    tabs.appendChild(tab);
    var ntab = document.createElement('button'); ntab.className = 'wx-newtab';
    ntab.title = 'New tab';
    ntab.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
    tabs.appendChild(ntab);

    var cmd = document.createElement('div'); cmd.className = 'wx-cmd';
    function cb(html, cls, title) {
      var b2 = document.createElement('button');
      b2.className = 'wx-cb' + (cls ? ' ' + cls : '');
      if (title) b2.title = title;
      b2.innerHTML = html;
      return b2;
    }
    var I = {
      plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 8.2v7.6M8.2 12h7.6"/></svg>',
      cut: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="6" cy="18" r="2.4"/><circle cx="18" cy="18" r="2.4"/><path d="M7.6 16.2L17 4M16.4 16.2L7 4"/></svg>',
      copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 6.5V5a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2h1.5"/></svg>',
      paste: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9.5 4V2.8h5V4"/></svg>',
      rename: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 20h4l10-10-4-4L4 16z"/><path d="M14 6l4 4"/></svg>',
      share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M8 12l9-5M8 12l9 5"/><circle cx="6" cy="12" r="2.4"/><circle cx="18" cy="6" r="2.4"/><circle cx="18" cy="18" r="2.4"/></svg>',
      del: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M5 7h14M9 7V5h6v2M7 7l1 13h8l1-13"/></svg>',
      sort: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M7 5v14M4 16l3 3 3-3M14 7h6M14 12h4M14 17h2"/></svg>',
      view: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 7h16M4 12h10M4 17h13"/><circle cx="19" cy="12" r="1.4"/></svg>',
      filter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 5h16l-6 7v6l-4-2v-4z"/></svg>',
      more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>',
      back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M15 5l-7 7 7 7"/></svg>',
      fwd: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M9 5l7 7-7 7"/></svg>',
      up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
      folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 7a2 2 0 012-2h4l2 2h6a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/></svg>',
      refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M19 12a7 7 0 11-2.1-5"/><path d="M19 4.5V9h-4.4"/></svg>'
    };
    var nw = cb(I.plus, '', 'New');
    nw.insertAdjacentHTML('beforeend', '<span>New</span><span class="cr">&#9662;</span>');
    cmd.appendChild(nw);
    cmd.appendChild(Object.assign(document.createElement('span'), { className: 'wx-div' }));
    [['cut', 'Cut'], ['copy', 'Copy'], ['paste', 'Paste'], ['rename', 'Rename'], ['share', 'Share'], ['del', 'Delete']].forEach(function (x) {
      cmd.appendChild(cb(I[x[0]], 'ic', x[1]));
    });
    cmd.appendChild(Object.assign(document.createElement('span'), { className: 'wx-div' }));
    [['sort', 'Sort'], ['view', 'View'], ['filter', 'Filter']].forEach(function (x) {
      var b3 = cb(I[x[0]], '', x[1]);
      b3.insertAdjacentHTML('beforeend', '<span>' + x[1] + '</span><span class="cr">&#9662;</span>');
      cmd.appendChild(b3);
    });
    cmd.appendChild(Object.assign(document.createElement('span'), { className: 'wx-div' }));
    cmd.appendChild(cb(I.more, 'ic', 'More'));

    var addr = document.createElement('div'); addr.className = 'wx-addr';
    var back = cb(I.back, 'ic', 'Back'); back.disabled = true;
    var fwd = cb(I.fwd, 'ic', 'Forward'); fwd.disabled = true;
    var up = cb(I.up, 'ic', 'Up');
    addr.appendChild(back); addr.appendChild(fwd); addr.appendChild(up);
    var pbox = document.createElement('div'); pbox.className = 'wx-path';
    var segs = path.split(/[\\/]/).filter(Boolean);
    pbox.innerHTML = I.folder + segs.map(function (s) {
      return '<span class="seg">' + s + '</span>';
    }).join('<span class="sep">&#8250;</span>');
    addr.appendChild(pbox);
    var rf = cb(I.refresh, 'ic', 'Refresh');
    addr.appendChild(rf);
    var sb = document.createElement('div'); sb.className = 'wx-search';
    sb.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg><input placeholder="Search" autocomplete="off" spellcheck="false">';
    addr.appendChild(sb);

    wrap.appendChild(tabs); wrap.appendChild(cmd); wrap.appendChild(addr);
    fm.insertBefore(wrap, fm.firstChild);
    /* THE MENU ROW FOLLOWS THE CAPTION, AND THE CAPTION IS BUILT HERE. The shell put the row at the top of the
       body when the window was made, which is before this strip exists, so the row has to be re-placed once
       the tab strip is in the document - otherwise the window opens with the menu where its caption should be. */
    try {
      var wobj = null;
      for (var wi = 0; wi < WINS.length; wi++) if (WINS[wi].el === win) { wobj = WINS[wi]; break; }
      if (wobj) winShdrEnsure(wobj);
    } catch (e) { }
    fm.classList.add('wx-on');
    if (hdr) hdr.style.display = 'none';
    var tt = win.querySelector('.tb .tt');
    if (tt) tt.textContent = title;
    up.onclick = function () { var u = b.querySelector('#fu'); if (u) u.click(); };
  }

  function tagRows() {
    if (!win()) return;
    var rows = document.querySelectorAll('#wins .win .fm.wx-on .frow');
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (r.getAttribute('data-wxk')) continue;
      var t = (r.textContent || '').toLowerCase();
      var isFolder = /\bitems?\b/.test(t) || r.classList.contains('drv');
      r.setAttribute('data-wxk', '1');
      r.classList.add(isFolder ? 'wx-folder' : 'wx-file');
    }
  }

  function sweepExplorer() {
    if (!win()) return;
    tagRows();
    var wins = document.querySelectorAll('#wins .win');
    for (var i = 0; i < wins.length; i++) {
      if (wins[i].querySelector('.fm')) buildExplorer(wins[i]);
    }
  }


  /* ------------------------------------------------- snap layouts on maximise
     Windows 11 opens four layout choices when the pointer rests on the
     maximise button. The zones are drawn to the same shapes Windows uses. */
  var SNAP = null;
  function buildSnap() {
    if (SNAP) return SNAP;
    var box = document.createElement('div');
    box.id = 'winsnap';
    box.innerHTML =
      '<button class="snl" style="grid-template-columns:1fr 1fr"><i></i><i></i></button>' +
      '<button class="snl" style="grid-template-columns:1.6fr 1fr"><i></i><i></i></button>' +
      '<button class="snl" style="grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr"><i></i><i></i><i></i><i></i></button>' +
      '<button class="snl" style="grid-template-columns:1.6fr 1fr;grid-template-rows:1fr 1fr"><i style="grid-row:span 2"></i><i></i><i></i></button>';
    document.body.appendChild(box);
    box.addEventListener('click', function (ev) {
      var z = ev.target.closest ? ev.target.closest('i') : null;
      var lay = z ? z.closest('.snl') : null;
      if (z && lay) snapTo(z, lay);
      box.classList.remove('on');
    });
    SNAP = box;
    return box;
  }


  /* clicking a zone moves the focused window into it: the thumbnail's own
     proportions are scaled to the desktop above the taskbar */
  function snapTo(zone, layout) {
    var w = document.querySelector('#wins .win.focus') || document.querySelector('#wins .win');
    if (!w) return;
    var lr = layout.getBoundingClientRect(), zr = zone.getBoundingClientRect();
    var pad = 5;                                     /* the thumbnail's inner padding */
    var lw = lr.width - pad * 2, lh = lr.height - pad * 2;
    var fx = (zr.left - lr.left - pad) / lw, fy = (zr.top - lr.top - pad) / lh;
    var fw = zr.width / lw, fh = zr.height / lh;
    var bar = 48;
    var availW = window.innerWidth, availH = window.innerHeight - bar;
    var x = Math.round(fx * availW), y = Math.round(fy * availH);
    var ww = Math.round(fw * availW), hh = Math.round(fh * availH);
    w.style.setProperty('transition', 'left .16s ease, top .16s ease, width .16s ease, height .16s ease', 'important');
    w.style.setProperty('left', x + 'px', 'important');
    w.style.setProperty('top', y + 'px', 'important');
    w.style.setProperty('width', ww + 'px', 'important');
    w.style.setProperty('height', hh + 'px', 'important');
    w.style.setProperty('right', 'auto', 'important');
    w.style.setProperty('bottom', 'auto', 'important');
    w.style.setProperty('max-width', 'none', 'important');
    w.style.setProperty('max-height', 'none', 'important');
  }

  function wireSnap() {
    if (!win()) return;
    var dots = document.querySelectorAll('#wins .win .dot.m');
    for (var i = 0; i < dots.length; i++) {
      var d = dots[i];
      if (d.getAttribute('data-snap') === '1') continue;
      d.setAttribute('data-snap', '1');
      d.addEventListener('mouseenter', function (e) {
        var box = buildSnap();
        var r = e.currentTarget.getBoundingClientRect();
        box.style.left = Math.max(8, Math.round(r.right - 300)) + 'px';
        box.style.top = Math.round(r.bottom + 4) + 'px';
        box.classList.add('on');
        var hide = function (ev) {
          if (!box.contains(ev.target) && ev.target !== d) {
            box.classList.remove('on');
            document.removeEventListener('mousemove', hide);
          }
        };
        setTimeout(function () { document.addEventListener('mousemove', hide); }, 400);
      });
    }
  }


  /* Windows does not swap the wallpaper with the theme. The shell ships a
     "-light" variant of every wallpaper and switches to it in light mode, so
     in the Windows face the light variant is swapped back for the one the user
     chose. Derived from whatever wallpaper is active, not hard-coded. */
  /* the URL the sheet paints the wallpaper with, read from the stylesheet
     itself so it works even when our own override is the rule in effect */
  function wallUrlFromSheets(el) {
    for (var i = 0; i < document.styleSheets.length; i++) {
      var ss = document.styleSheets[i], rules;
      try { rules = ss.cssRules; } catch (e) { continue; }
      if (!rules) continue;
      for (var j = 0; j < rules.length; j++) {
        var r = rules[j];
        if (!r.selectorText || !r.style) continue;
        var bi = r.style.backgroundImage || '';
        if (bi.indexOf('/wall/') < 0 && bi.indexOf('wall/') < 0) continue;
        var sels = r.selectorText.split(',');
        for (var k = 0; k < sels.length; k++) {
          try { if (el.matches(sels[k].trim())) return bi; } catch (e) { }
        }
      }
    }
    return '';
  }

  function keepWallpaper() {
    var el = document.getElementById('wall') || document.querySelector('.wall');
    if (!el) return;
    var root = document.documentElement;
    if (!root.classList.contains('light')) {
      if (root.style.getPropertyValue('--win-wall')) root.style.removeProperty('--win-wall');
      return;
    }
    if (root.style.getPropertyValue('--win-wall')) return;
    var bi = wallUrlFromSheets(el) || getComputedStyle(el).backgroundImage || '';
    var m = /url\(["']?([^"')]+)["']?\)/.exec(bi);
    if (!m) return;
    var src = m[1];
    var dark = /-light\.(jpg|jpeg|png|webp)/i.test(src) ? src.replace(/-light\.(jpg|jpeg|png|webp)/gi, '.$1') : src;
    root.style.setProperty('--win-wall', 'url("' + dark + '")');
  }

  function tick() {
    if (!win()) return;
    wireStart();
    placeSheet();
    paintClock();
    orderTray();
    buildFooter();
    sweepExplorer();
    wireSnap();
  }

  setInterval(tick, 700);
  document.addEventListener('DOMContentLoaded', tick);
  tick();
})();
