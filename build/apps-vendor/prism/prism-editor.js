/* PRISM — direction 01's editor, wired into the live app.

   This does not rebuild the app. It moves the app's own stage and transport into a centre column, adds a
   library panel that reads the app's own media (S.media) and adds to the timeline through the app's own
   addClipToTimeline, and leaves the app's tabbed panel as the inspector. On a phone the library and that
   panel become sheets inside the editor screen, opened from a bar above the timeline.

   Every surface that existed before still exists: the mode rail, the top bar, the transport, all five
   tabs, the timeline and its buttons. Nothing is re-implemented except the library list, which is a view
   of the same S.media the MEDIA tab already draws. */
(function () {
  'use strict';
  var PHONE = '(max-width:620px)';
  var DESK = '(min-width:1000px)';

  function t(ar, en) {
    var arLang = (document.documentElement.lang || 'en').toLowerCase().indexOf('ar') === 0 ||
      document.documentElement.dir === 'rtl';
    return arLang ? ar : en;
  }
  /* the app's own globals live in a classic script's lexical scope: reachable by name, not on window */
  function appState() { try { return typeof S !== 'undefined' ? S : null; } catch (e) { return null; } }
  function addClip(id) { try { if (typeof addClipToTimeline === 'function') { addClipToTimeline(id); return true; } } catch (e) { } return false; }
  function selected() { try { return typeof selClip === 'function' ? selClip() : null; } catch (e) { return null; } }

  function zeroScroll(root) {
    try { root.scrollTop = 0; } catch (e) { }
    var all = root.querySelectorAll('*');
    for (var i = 0; i < all.length; i++) {
      try { if (all[i].scrollTop) all[i].scrollTop = 0; } catch (e) { }
    }
    try { if (root.scrollIntoView) root.scrollIntoView({ block: 'start' }); } catch (e) { }
  }

  function showTab(name) { try { if (typeof curTab !== 'undefined') { curTab = name; buildTabs(); return true; } } catch (e) { } return false; }
  function say(msg) { try { if (typeof toast === 'function') toast(msg); } catch (e) { } }
  function fmtDur(d) {
    d = Math.max(0, Number(d) || 0);
    var m = Math.floor(d / 60), sec = d - m * 60;
    return m + ':' + (sec < 10 ? '0' : '') + sec.toFixed(1);
  }

  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }

  function boot() {
    var app = document.getElementById('app');
    var stage = document.getElementById('stage');
    var transport = document.getElementById('transport');
    var panel = document.getElementById('panel');
    var timeline = document.getElementById('timeline');
    if (!app || !stage || !transport || !panel || !timeline) return false;
    if (document.getElementById('pe-center')) return true;

    /* ---- centre column: the app's own stage and transport, moved, not copied ---- */
    var center = el('div');
    center.id = 'pe-center';
    app.insertBefore(center, stage);
    center.appendChild(stage);
    center.appendChild(transport);

    /* ---- library panel ---- */
    var lib = el('div');
    lib.id = 'pe-lib';
    lib.innerHTML =
      '<div class="pe-head"><b>' + t('المكتبة', 'Library') + '</b><span class="pe-n" data-pe-n></span>' +
      '<div class="sp"></div><button class="pe-x" type="button" aria-label="close" style="display:none">\u2715</button></div>' +
      '<div class="pe-search"><input type="search" data-pe-q placeholder="' + t('ابحث في المكتبة', 'Search library') + '"></div>' +
      '<div class="pe-grid" data-pe-grid></div>' +
      '<div class="pe-acts"><button type="button" data-pe-import>' + t('استيراد', 'Import') + '</button>' +
      '<button type="button" class="accent" data-pe-add>' + t('أضف إلى الخط الزمني', 'Add to timeline') + '</button></div>';
    app.insertBefore(lib, center);

    /* ---- phone bar ---- */
    var bar = el('div', 'pe-bar');
    bar.innerHTML =
      '<button type="button" data-pe-open="lib"><i>\u25a4</i><span>' + t('المكتبة', 'Library') + '</span></button>' +
      '<button type="button" data-pe-open="insp"><i>\u25e7</i><span>' + t('الخصائص', 'Properties') + '</span></button>' +
      '<div class="pe-sel"><b data-pe-name>\u2014</b><span data-pe-sub>\u2014</span></div>';
    app.insertBefore(bar, timeline);

    var bg = el('div', 'pe-bg');
    document.body.appendChild(bg);

    /* ---- library rendering, from the app's own media ---- */
    var pickedMedia = null;
    function fmt(d) { return fmtDur(d); }
    function renderLib() {
      var grid = lib.querySelector('[data-pe-grid]');
      var q = (lib.querySelector('[data-pe-q]').value || '').trim().toLowerCase();
      var S = appState();
      var media = (S && S.media) ? S.media : {};
      var ids = Object.keys(media);
      lib.querySelector('[data-pe-n]').textContent = ids.length ? String(ids.length) : '';
      grid.innerHTML = '';
      var shown = 0;
      ids.forEach(function (id) {
        var m = media[id];
        if (!m) return;
        if (q && String(m.name || '').toLowerCase().indexOf(q) < 0) return;
        shown++;
        var tile = el('div', 'pe-tile');
        tile.setAttribute('data-pe-media', id);
        if (m.thumb) {
          var c = document.createElement('canvas');
          c.width = 160; c.height = 100;
          try { c.getContext('2d').drawImage(m.thumb, 0, 0, 160, 100); } catch (e) { }
          tile.appendChild(c);
        } else {
          tile.appendChild(el('div', 'pe-aud', m.type === 'audio' ? '\u{1F399}' : '\u25A3'));
        }
        var meta = el('div', 'pe-m');
        var b = el('b'); b.textContent = m.name || id;      // full name, wraps
        var sp = el('span'); sp.textContent = (m.type || '') + (m.dur ? ' \u00b7 ' + fmt(m.dur) : '');
        meta.appendChild(b); meta.appendChild(sp);
        tile.appendChild(meta);
        tile.addEventListener('click', function () {
          pickedMedia = id;
          lib.querySelectorAll('.pe-tile').forEach(function (x) { x.style.borderColor = ''; });
          tile.style.borderColor = 'var(--acc1)';
        });
        tile.addEventListener('dblclick', function () { addClip(id); });
        grid.appendChild(tile);
      });
      if (!shown) grid.appendChild(el('div', 'pe-empty', t('لا توجد وسائط بعد', 'No media yet')));
    }
    lib.querySelector('[data-pe-q]').addEventListener('input', renderLib);
    lib.querySelector('[data-pe-import]').addEventListener('click', function () {
      var f = document.getElementById('fileIn'); if (f) f.click();
    });
    lib.querySelector('[data-pe-add]').addEventListener('click', function () {
      if (pickedMedia && addClip(pickedMedia)) { /* added through the app's own path */ }
      else say(t('اختر وسيطًا أولًا', 'Pick a media item first'));
    });

    /* the app re-renders its own media list; this panel follows the same source, so it re-reads it */
    var sig = '';
    setInterval(function () {
      var S2 = appState();
      var media = (S2 && S2.media) ? S2.media : {};
      var s = Object.keys(media).map(function (k) { return k + ':' + (media[k] && media[k].name); }).join('|');
      if (s !== sig) { sig = s; renderLib(); }
    }, 1200);

    /* ---- inspector: what the direction's inspector shows, reading the app's own clip ----
       The direction's inspector is a clip panel: name, start, duration, in, frames, three sliders, split
       and delete, and scopes under them. The app's own EDIT tab is a wall of operations, so it is not
       this column's default any more - it sits one click behind Tools and keeps every tab it had. */
    var insp = el('aside');
    insp.id = 'pe-insp';
    insp.innerHTML =
      '<div class="pe-ih"><b>' + t('\u062e\u0635\u0627\u0626\u0635 \u0627\u0644\u0645\u0642\u0637\u0639', 'Clip properties') + '</b>' +
      '<div class="sp"></div><button type="button" data-pe-tools>' + t('\u0623\u062f\u0648\u0627\u062a', 'Tools') + '</button></div>' +
      '<div class="pe-ibody" data-pe-ibody></div>';
    app.insertBefore(insp, panel);
    var ibody = insp.querySelector('[data-pe-ibody]');
    var toolsBtn = insp.querySelector('[data-pe-tools]');

    function call(fn, arg) { try { if (typeof fn === 'function') return fn(arg); } catch (e) { } return null; }
    function redraw() {
      call(typeof drawPreview === 'function' ? drawPreview : null);
    }
    function row(k, v) {
      return '<div class="pe-irow"><span>' + k + '</span><b>' + v + '</b></div>';
    }
    function slider(key, label, min, max, step, val, out) {
      return '<div class="pe-islide"><label>' + label + '</label>' +
        '<input type="range" min="' + min + '" max="' + max + '" step="' + step + '" value="' + val + '" data-pe-prop="' + key + '">' +
        '<span data-pe-out="' + key + '">' + out + '</span></div>';
    }
    var scopesHTML =
      '<div class="pe-scopes">' +
      '<div class="pe-scope"><span>' + t('\u0627\u0644\u0647\u064a\u0633\u062a\u0648\u062c\u0631\u0627\u0645', 'Histogram') + '</span><canvas data-pe-scope="hist"></canvas></div>' +
      '<div class="pe-scope"><span>' + t('\u0627\u0644\u062a\u0642\u0633\u064a\u0645', 'Parade') + '</span><canvas data-pe-scope="parade"></canvas></div>' +
      '<div class="pe-scope"><span>' + t('\u0627\u0644\u0645\u0648\u062c\u064a', 'Waveform') + '</span><canvas data-pe-scope="wave"></canvas></div>' +
      '<div class="pe-scope"><span>' + t('\u0627\u0644\u0645\u062a\u062c\u0647\u0627\u062a', 'Vectorscope') + '</span><canvas data-pe-scope="vector"></canvas></div>' +
      '</div>';

    function renderInsp() {
      var found = selected();
      var st = appState();
      var fps = (st && st.fps) || 30;
      if (!found) {
        ibody.innerHTML = '<div class="pe-iempty">' + t('\u0644\u0627 \u0645\u0642\u0637\u0639 \u0645\u062d\u062f\u062f \u2014 \u0627\u0636\u063a\u0637 \u0639\u0644\u0649 \u0645\u0642\u0637\u0639 \u0641\u064a \u0627\u0644\u062e\u0637 \u0627\u0644\u0632\u0645\u0646\u064a', 'No clip selected \u2014 tap a clip on the timeline') + '</div>' + scopesHTML;
        drawScopes();
        return;
      }
      var c = found.c;
      var op = c.props && c.props.opacity != null ? c.props.opacity : 1;
      var sc = c.props && c.props.scale != null ? c.props.scale : 1;
      var vol = c.volume == null ? 1 : c.volume;
      ibody.innerHTML =
        '<div class="pe-iname"><i></i><b data-pe-cname></b></div>' +
        '<div class="pe-irows">' +
        row(t('\u0627\u0644\u0628\u062f\u0627\u064a\u0629', 'Start'), fmtDur(c.start)) +
        row(t('\u0627\u0644\u0645\u062f\u0629', 'Duration'), fmtDur(c.dur)) +
        row(t('\u0627\u0644\u062f\u0627\u062e\u0644', 'In'), fmtDur(c.in || 0)) +
        row(t('\u0627\u0644\u0625\u0637\u0627\u0631\u0627\u062a', 'Frames'), String(Math.round((c.dur || 0) * fps))) +
        '</div>' +
        slider('opacity', t('\u0627\u0644\u0634\u0641\u0627\u0641\u064a\u0629', 'Opacity'), 0, 1, 0.01, op, Math.round(op * 100) + '%') +
        slider('scale', t('\u0627\u0644\u062d\u062c\u0645', 'Scale'), 0.6, 2, 0.01, sc, Math.round(sc * 100) + '%') +
        slider('volume', t('\u0627\u0644\u0635\u0648\u062a', 'Volume'), 0, 1.5, 0.01, vol, Math.round(vol * 100) + '%') +
        '<div class="pe-iact"><button type="button" data-pe-split>' + t('\u0642\u0635', 'Split') + '</button>' +
        '<button type="button" class="danger" data-pe-del>' + t('\u062d\u0630\u0641', 'Delete') + '</button></div>' +
        scopesHTML;
      var nameEl = ibody.querySelector('[data-pe-cname]');
      nameEl.textContent = c.name || t('\u0645\u0642\u0637\u0639', 'Clip');
      ibody.querySelectorAll('[data-pe-prop]').forEach(function (inp) {
        inp.addEventListener('input', function () {
          var k = inp.getAttribute('data-pe-prop');
          var v = parseFloat(inp.value);
          var f2 = selected();
          if (!f2) return;
          if (k === 'volume') f2.c.volume = v;
          else { f2.c.props = f2.c.props || {}; f2.c.props[k] = v; }
          var o = ibody.querySelector('[data-pe-out="' + k + '"]');
          if (o) o.textContent = Math.round(v * 100) + '%';
          redraw();
        });
      });
      ibody.querySelector('[data-pe-split]').addEventListener('click', function () {
        call(typeof splitSelected === 'function' ? splitSelected : null);
        call(typeof renderTimeline === 'function' ? renderTimeline : null);
        renderInsp();
      });
      ibody.querySelector('[data-pe-del]').addEventListener('click', function () {
        call(typeof delSelected === 'function' ? delSelected : null);
        renderInsp();
      });
      drawScopes();
    }

    /* ---- scopes, drawn from the app's own preview canvas ----
       The sample was a fixed 120x68, which is why they read as four dark boxes: at that size a 180px
       histogram has 64 buckets of three pixels each. The sample now follows the scope's own box (its CSS
       width times the device ratio, capped at 400px) and each scope draws at its own size.
       Cost: one drawImage plus one getImageData per redraw, up to 400x225 = 90k pixels, about 2-3ms,
       every 700ms and only while the inspector is on screen. */
    var sampleCv = null, sampleKey = '';
    function sample(want) {
      var pv = document.querySelector('#preview');
      if (!pv || !pv.width || !pv.height) return null;
      var w = Math.max(160, Math.min(400, Math.round(want || 320)));
      var h = Math.max(90, Math.round(w * (pv.height / pv.width)));
      var key = w + 'x' + h;
      sampleCv = sampleCv || document.createElement('canvas');
      if (sampleKey !== key) { sampleCv.width = w; sampleCv.height = h; sampleKey = key; }
      var g = sampleCv.getContext('2d', { willReadFrequently: true });
      try { g.drawImage(pv, 0, 0, w, h); } catch (e) { return null; }
      try { return g.getImageData(0, 0, w, h); } catch (e) { return null; }  /* tainted canvas */
    }
    function scopeCanvas(kind) { return insp.querySelector('[data-pe-scope="' + kind + '"]'); }
    function scopeBox(cv) {
      var r = cv.getBoundingClientRect();
      var dpr = Math.min(2, window.devicePixelRatio || 1);
      return [Math.max(120, Math.round((r.width || 160) * dpr)), Math.max(70, Math.round((r.height || 90) * dpr))];
    }
    function drawScopes() {
      var first = scopeCanvas('hist');
      var img = sample(first ? scopeBox(first)[0] : 320);
      ['hist', 'parade', 'wave', 'vector'].forEach(function (kind) {
        var cv = scopeCanvas(kind);
        if (!cv) return;
        var box = scopeBox(cv), w = box[0], h = box[1];
        if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
        var g = cv.getContext('2d');
        g.clearRect(0, 0, w, h);
        g.fillStyle = 'rgba(255,255,255,.025)'; g.fillRect(0, 0, w, h);
        g.strokeStyle = 'rgba(255,255,255,.07)'; g.lineWidth = 1;
        for (var q = 1; q < 4; q++) {
          g.beginPath(); g.moveTo(w * q / 4, 0); g.lineTo(w * q / 4, h); g.stroke();
          g.beginPath(); g.moveTo(0, h * q / 4); g.lineTo(w, h * q / 4); g.stroke();
        }
        if (!img) {
          g.fillStyle = 'rgba(255,255,255,.3)'; g.font = Math.round(h / 10) + 'px system-ui';
          g.fillText(t('لا إطار', 'no frame'), 8, h / 2);
          return;
        }
        var d = img.data, n = img.width * img.height;
        var R = new Array(64).fill(0), G = new Array(64).fill(0), B = new Array(64).fill(0);
        var waveX = new Array(w).fill(0), waveY = new Array(w).fill(0);
        var vec = [];
        for (var i = 0, p = 0; i < n; i++, p += 4) {
          var r = d[p], gg = d[p + 1], b = d[p + 2];
          R[Math.min(63, r >> 2)]++; G[Math.min(63, gg >> 2)]++; B[Math.min(63, b >> 2)]++;
          var col = i % img.width;
          var y = 0.299 * r + 0.587 * gg + 0.114 * b;
          var bx = Math.min(w - 1, Math.round((col / (img.width - 1)) * (w - 1)));
          waveX[bx] += y; waveY[bx]++;
          if (i % 2 === 0) {
            var cb = 128 - 0.168736 * r - 0.331264 * gg + 0.5 * b;
            var cr = 128 + 0.5 * r - 0.418688 * gg - 0.081312 * b;
            vec.push([cb, cr]);
          }
        }
        var mx = Math.max.apply(null, R.concat(G, B)) || 1;
        function curve(arr, color, dx, dw) {
          g.beginPath(); g.strokeStyle = color; g.lineWidth = 1.4;
          for (var k = 0; k < 64; k++) {
            var x = dx + (k / 63) * dw, yy = h - 3 - (arr[k] / mx) * (h - 8);
            k ? g.lineTo(x, yy) : g.moveTo(x, yy);
          }
          g.stroke();
        }
        if (kind === 'hist') {
          curve(R, 'rgba(255,95,115,.95)', 2, w - 4);
          curve(G, 'rgba(90,240,150,.95)', 2, w - 4);
          curve(B, 'rgba(125,155,255,.95)', 2, w - 4);
        }
        if (kind === 'parade') {
          var seg = (w - 8) / 3;
          curve(R, 'rgba(255,95,115,.95)', 2, seg);
          curve(G, 'rgba(90,240,150,.95)', 4 + seg, seg);
          curve(B, 'rgba(125,155,255,.95)', 6 + 2 * seg, seg);
        }
        if (kind === 'wave') {
          g.beginPath(); g.strokeStyle = 'rgba(180,235,255,.95)'; g.lineWidth = 1.3;
          for (var wx = 0; wx < w; wx++) {
            if (!waveY[wx]) continue;
            var ay = h - 3 - ((waveX[wx] / waveY[wx]) / 255) * (h - 8);
            wx ? g.lineTo(wx, ay) : g.moveTo(wx, ay);
          }
          g.stroke();
        }
        if (kind === 'vector') {
          var rad = Math.min(w, h) / 2 - 5;
          g.strokeStyle = 'rgba(255,255,255,.16)';
          g.beginPath(); g.arc(w / 2, h / 2, rad, 0, Math.PI * 2); g.stroke();
          g.beginPath(); g.moveTo(w / 2 - rad, h / 2); g.lineTo(w / 2 + rad, h / 2); g.stroke();
          g.beginPath(); g.moveTo(w / 2, h / 2 - rad); g.lineTo(w / 2, h / 2 + rad); g.stroke();
          for (var vi = 0; vi < vec.length; vi += 2) {
            var vx = w / 2 + ((vec[vi][0] - 128) / 128) * rad;
            var vy = h / 2 - ((vec[vi][1] - 128) / 128) * rad;
            g.fillStyle = 'rgba(140,255,220,.55)';
            g.fillRect(vx, vy, 1.4, 1.4);
          }
        }
      });
    }

    function inspVisible() { return !!(insp.offsetWidth && insp.offsetHeight && insp.getClientRects().length); }
    setInterval(function () { if (inspVisible()) drawScopes(); }, 700);
    var lastSel = '';
    setInterval(function () {
      var st = appState();
      var id = st && st.sel ? st.sel.clipId : '';
      if (id !== lastSel) { lastSel = id; renderInsp(); }
    }, 400);

    /* ================= the direction's screen: rail, four rows, demo =================
       The tree's own screen is the spec: its rail of eight workspaces, its four rows under the preview,
       its top bar. Five rail items open the app's own screens; the three the app has no screen for open
       the Tools panel on the nearest tab, which is a panel and not a screen - said plainly, not dressed
       as the tree's depth. */

    /* the rail's marks are drawn, not typed: the unicode glyphs the tree's font carries came out as
       empty boxes in the renderer, so each mark is an inline 16px SVG in currentColor */
    var ICON = {
      edit: '<path d="M2.5 13.5l.8-3 7.2-7.2 2.2 2.2-7.2 7.2z"/><path d="M9.6 4.4l2.2 2.2"/>',
      library: '<rect x="2.6" y="2.6" width="4.6" height="4.6" rx="1"/><rect x="8.8" y="2.6" width="4.6" height="4.6" rx="1"/><rect x="2.6" y="8.8" width="4.6" height="4.6" rx="1"/><rect x="8.8" y="8.8" width="4.6" height="4.6" rx="1"/>',
      nodes: '<path d="M8 2.2l5.2 2.9v5.8L8 13.8 2.8 10.9V5.1z"/><circle cx="8" cy="8" r="1.5"/>',
      grading: '<circle cx="8" cy="8" r="5.4"/><path d="M8 2.6a5.4 5.4 0 0 1 0 10.8z" fill="currentColor" stroke="none"/>',
      audio: '<path d="M4 6.2v3.6M8 3.4v9.2M12 5.4v5.2"/>',
      broadcast: '<circle cx="8" cy="8" r="4.6"/><circle cx="8" cy="8" r="1.4" fill="currentColor" stroke="none"/>',
      cinematic: '<path d="M5.6 3.9l6 4.1-6 4.1z"/>',
      board: '<path d="M2.8 7.6L8 3.4l5.2 4.2v5H2.8z"/>'
    };
    function icon(id) {
      return '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" ' +
        'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICON[id] || '') + '</svg>';
    }
    var RAIL = [
      ['edit', '\u2702', '\u062a\u062d\u0631\u064a\u0631', 'Edit', function () { mode('edit'); }],
      ['library', '\u25a4', '\u0645\u0643\u062a\u0628\u0629', 'Library', function () { openLib(); }],
      /* The nodes chip is hidden until there is a node surface behind it. It used to open the clip panel,
         which is somewhere plausible rather than somewhere true, and a control that cannot go where it says
         does not appear. Node-based compositing is the surface this chip is for, so it comes back when that
         surface exists rather than when someone remembers. buildRail draws exactly this list, so removing
         the entry is what hides the chip. */
      /* ['nodes', '\u2b21', '\u0639\u0642\u062f', 'Nodes', function () { tools('edit'); }], */
      ['grading', '\u25d0', '\u0623\u0644\u0648\u0627\u0646', 'Color', function () { tools('fx'); }],
      ['audio', '\u266a', '\u0635\u0648\u062a', 'Audio', function () { tools('edit'); }],
      ['broadcast', '\u25c9', '\u0628\u062b', 'Broadcast', function () { mode('broadcast'); }],
      ['cinematic', '\u25b7', '\u0633\u064a\u0646\u0645\u0627\u0626\u064a', 'Cinema', function () { mode('record'); }],
      ['board', '\u2302', '\u0644\u0648\u062d\u0629', 'Board', function () { mode('photo'); }]
    ];
    /* SECTIONS NEST. The rail used to stand seven workspaces side by side, three of which are doors into
       the editor's own panel rather than workspaces of their own. They are the editor's tools, so they now
       live inside it: the rail carries three sections, and the section that is open names its members on a
       strip at its top. Nothing is removed - every workspace is still one press away, one level in. */
    var GROUPS = [
      ['edit', '\u062a\u062d\u0631\u064a\u0631', 'Edit', ['edit', 'library', 'grading', 'audio']],
      ['broadcast', '\u0628\u062b', 'Broadcast', ['broadcast', 'cinematic']],
      ['board', '\u0644\u0648\u062d\u0629', 'Board', ['board']]
    ];
    var modeBar = document.getElementById('modeBar');

    function mode(m) { try { if (typeof window.setMode === 'function') window.setMode(m); } catch (e) { } }
    function tools(tab) {
      panel.classList.add('pe-tools');
      toolsBtn.classList.add('on');
      showTab(tab || 'edit');
      if (window.matchMedia(PHONE).matches) bg.classList.add('on');
      else insp.style.display = 'none';
    }
    function openLib() {
      if (window.matchMedia(PHONE).matches) openSheet('lib');
      else lib.scrollIntoView({ block: 'nearest' });
    }

    watchRows();

    function railItem(id) { for (var i = 0; i < RAIL.length; i++) if (RAIL[i][0] === id) return RAIL[i]; return null; }

    function stripFor(gid, activeId) {
      var g = null;
      for (var i = 0; i < GROUPS.length; i++) if (GROUPS[i][0] === gid) g = GROUPS[i];
      if (!g || g[3].length < 2) return null;
      var d = el('div', 'pe-strip');
      d.setAttribute('data-grp', gid);
      g[3].forEach(function (id) {
        var it = railItem(id);
        if (!it) return;
        /* the section's own name is not repeated in its strip at either width: the rail already carries it
           and lights it, and a word lit in two places on one screen reads as a defect however the two
           rows are arranged. The strip is its members, and it starts at its first member. */
        if (id === gid) return;
        var b = el('button');
        b.type = 'button';
        b.setAttribute('data-strip', id);
        b.innerHTML = '<i class="mi" aria-hidden="true">' + icon(id) + '</i><span class="ml">' + t(it[2], it[3]) + '</span>';
        b.setAttribute('aria-label', t(it[2], it[3]));
        if (id === activeId) b.classList.add('on');
        b.addEventListener('click', function () {
          d.querySelectorAll('button').forEach(function (x) { x.classList.remove('on'); });
          b.classList.add('on');
          it[4]();
        });
        d.appendChild(b);
      });
      return d;
    }

    /* The strip is put where the section it belongs to actually is: under the top bar for the editor, and
       inside the overlay for a section that opens one, because an overlay covers the app. */
    function placeStrip(gid) {
      var old = document.querySelectorAll('#app > .pe-strip');
      for (var i = 0; i < old.length; i++) old[i].parentNode.removeChild(old[i]);
      var s2 = stripFor(gid, gid);
      var tb = document.getElementById('topbar');
      if (!s2) return;
      var appEl = document.getElementById('app');
      /* on the phone the rail sits inside #app as a row of chips, so the strip goes directly under it:
         the sections first, then the members of the open one. */
      if (appEl && modeBar && modeBar.parentNode === appEl) appEl.insertBefore(s2, modeBar.nextSibling);
      else if (appEl && tb) appEl.insertBefore(s2, tb.nextSibling);
      else if (appEl) appEl.insertBefore(s2, appEl.firstChild);
    }

    function markRail(gid) {
      if (!modeBar) return;
      var bs = modeBar.querySelectorAll('button');
      for (var i = 0; i < bs.length; i++) bs[i].classList.toggle('on', bs[i].getAttribute('data-rail') === gid);
    }

    function stripIntoOverlays() {
      var ph = document.getElementById('photom');
      if (ph && ph.classList.contains('open')) markRail('board');
      var bc = document.getElementById('bcm');
      if (bc && bc.classList.contains('open')) markRail('broadcast');
      var rc = document.getElementById('recm');
      if (rc && rc.classList.contains('open')) markRail('broadcast');
      var hosts = [['bcm', 'broadcast', 'broadcast'], ['recm', 'broadcast', 'cinematic']];
      hosts.forEach(function (h) {
        var ov = document.getElementById(h[0]);
        if (!ov || !ov.classList.contains('open') || ov.querySelector('.pe-strip')) return;
        var st = stripFor(h[1], h[2]);
        if (!st) return;
        if (h[0] === 'recm') {
          var box = ov.querySelector('.box');
          var h2 = box ? box.querySelector('h2') : null;
          if (h2) box.insertBefore(st, h2.nextSibling);
          else if (box) box.insertBefore(st, box.firstChild);
        } else {
          var head = ov.querySelector('#psHead');
          if (head && head.parentNode === ov) ov.insertBefore(st, head.nextSibling);
          else ov.insertBefore(st, ov.firstChild);
        }
      });
    }

    function buildRail() {
      if (!modeBar) return;
      modeBar.innerHTML = '';
      GROUPS.forEach(function (g) {
        var b = el('button');
        b.type = 'button';
        b.setAttribute('data-rail', g[0]);
        b.innerHTML = '<i class="mi" aria-hidden="true">' + icon(g[0]) + '</i><span class="ml">' + t(g[1], g[2]) + '</span>';
        b.setAttribute('aria-label', t(g[1], g[2]));
        b.addEventListener('click', function () {
          modeBar.querySelectorAll('button').forEach(function (x) { x.classList.remove('on'); });
          b.classList.add('on');
          var first = railItem(g[3][0]);
          if (first) first[4]();
          placeStrip(g[0]);
        });
        modeBar.appendChild(b);
      });
      var first = modeBar.querySelector('[data-rail="edit"]');
      if (first) first.classList.add('on');
      /* the app's own STUDIO section has no slot in the tree's rail, so it lives in the top bar */
      var tb = document.getElementById('topbar');
      if (tb && !document.getElementById('pe-studio')) {
        var st = el('button', 'pe-topbtn', t('\u0627\u0644\u0627\u0633\u062a\u0648\u062f\u064a\u0648', 'Studio'));
        st.id = 'pe-studio'; st.type = 'button';
        st.addEventListener('click', function () {
          modeBar.querySelectorAll('button').forEach(function (x) { x.classList.remove('on'); });
          mode('studio');
        });
        tb.appendChild(st);
      }
    }

    /* the phone spec puts the workspace chips under the top bar, not at the bottom edge */
    function placeRail() {
      if (!modeBar) return;
      var phone = window.matchMedia(PHONE).matches;
      if (phone) {
        if (modeBar.parentElement !== app) app.insertBefore(modeBar, app.children[1] || null);
        modeBar.classList.add('pe-chips');
        /* one row of eight when every word fits it; otherwise two rows of four rather than a cut word */
        requestAnimationFrame(function () {
          if (!window.matchMedia(PHONE).matches) return;
          modeBar.classList.remove('pe-wrap');
          var clipped = [].some.call(modeBar.querySelectorAll('button .ml'), function (l) {
            return l.scrollWidth > l.clientWidth + 1;
          });
          if (clipped) modeBar.classList.add('pe-wrap');
        });
      } else {
        if (modeBar.parentElement !== document.body) document.body.appendChild(modeBar);
        modeBar.classList.remove('pe-chips');
      }
    }
    window.addEventListener('resize', placeRail);
    window.addEventListener('resize', edgeHints);

    /* the app sets .tlabel's text as a bare text node beside three toggles; in a header as narrow as
       --tlab that node clips at the edge. Wrapping it in its own element lets it centre and wrap. */
    /* BIDI, and this generalises past this file: any element in the RTL document that carries a numeric
       run needs dir="ltr" and unicode-bidi:isolate on the element itself, not on a parent. #timeLabel had
       it and survived; #tlInfo did not, so an RTL page reversed "0 : 18.0" into "18.0 : 0" and it read as
       18.0.0. The formatter now isolates its own output too (see fmtT in index.html), so a new readout
       cannot inherit this; the two lines here keep this element safe if anything else writes into it.
       The hair spaces stay: they were added on 2026-12-19 because at 11-12px a phone reader took "0:04.0"
       for "0.04.0". Isolation costs no width, so nothing about that fix is given up. */
    function tidyTlInfo() {
      var el = document.getElementById('tlInfo');
      if (!el) return;
      if (el.getAttribute('dir') !== 'ltr') { el.setAttribute('dir', 'ltr'); el.style.unicodeBidi = 'isolate'; }
    }
    function fixRowLabels() {
      var tl = document.getElementById('timeline'); if (!tl) return;
      tl.querySelectorAll('.tlabel').forEach(function (l) {
        if (l.querySelector('.pe-rl')) return;
        var tn = l.firstChild;
        if (tn && tn.nodeType === 3) {
          var sp = document.createElement('span');
          sp.className = 'pe-rl';
          sp.textContent = tn.textContent;
          l.replaceChild(sp, tn);
        }
      });
    }
    /* ---- the timeline says when it continues past the screen ----
       The timeline axis is always left to right (#tlScroll is dir=ltr), so overflow always continues to
       the right and a scrolled timeline has content to its left. The app's scroller is overflow:auto with
       no bar visible at rest, so on a phone a clip that runs off the edge read as broken rather than as
       continuing. Both fades are drawn, never typed, so no bidi rule can mirror them, and they take no
       pointer, so they never eat a drag or a trim. */
    function edgeHints() {
      var tl = document.getElementById('timeline'), sc = document.getElementById('tlScroll');
      if (!tl || !sc) return;
      var L = tl.querySelector('.pe-hint.pe-left'), R = tl.querySelector('.pe-hint.pe-right');
      if (!L) {
        L = document.createElement('div'); L.className = 'pe-hint pe-left'; L.innerHTML = '<i></i>';
        R = document.createElement('div'); R.className = 'pe-hint pe-right'; R.innerHTML = '<i></i>';
        tl.appendChild(L); tl.appendChild(R);
        sc.addEventListener('scroll', edgeHints, { passive: true });
      }
      var top = sc.offsetTop, h = sc.clientHeight;
      [L, R].forEach(function (n) { n.style.top = top + 'px'; n.style.height = h + 'px'; });
      L.style.left = '0px'; L.style.right = 'auto';
      R.style.right = '0px'; R.style.left = 'auto';
      /* The hint answers "is a clip cut off", not "is the scroller wider than its box": the app leaves a
         240px gutter past the project end to drag into, and a chevron over empty gutter would be noise.
         So the right edge measures against the end of the last clip, in the scroller's own coordinates. */
      var end = 0;
      document.querySelectorAll('#tlTracks .clip').forEach(function (c) {
        end = Math.max(end, c.offsetLeft + c.offsetWidth);
      });
      L.classList.toggle('on', sc.scrollLeft > 2);
      R.classList.toggle('on', end > 2 && sc.scrollLeft + sc.clientWidth < end - 2);
    }

    function watchRows() {
      var tl = document.getElementById('timeline'); if (!tl || tl.__peWatch) return;
      tl.__peWatch = true;
      var pending = false;
      new MutationObserver(function () {
        if (pending) return; pending = true;
        requestAnimationFrame(function () { pending = false; fixRowLabels(); tidyTlInfo(); edgeHints(); });
      }).observe(tl, { childList: true, subtree: true });
      fixRowLabels();
      tidyTlInfo();
      edgeHints();
    }

    /* ---- four rows: title, video, music, voiceover ---- */
    function rowLabel(kind) {
      if (kind === 'text') return t('\u0639\u0646\u0648\u0627\u0646', 'Title');
      if (kind === 'audio') return t('\u0645\u0648\u0633\u064a\u0642\u0649', 'Music');
      return t('\u0641\u064a\u062f\u064a\u0648', 'Video');
    }
    function ensureRows() {
      var st = appState(); if (!st || !st.tracks) return null;
      var text = st.tracks.find(function (x) { return x.kind === 'text'; });
      var media = st.tracks.find(function (x) { return x.kind === 'media'; });
      if (!text) text = newTrack('text');
      if (!media) media = newTrack('media');
      var audio = st.tracks.filter(function (x) { return x.kind === 'audio'; });
      while (audio.length < 2) {
        var nt = { id: (typeof uid === 'function' ? uid() : 'a' + Math.random().toString(36).slice(2)), kind: 'audio', label: 'A' + (audio.length + 1), clips: [] };
        st.tracks.push(nt); audio.push(nt);
      }
      var keep = [text, media, audio[0], audio[1]];
      /* a demo that arrives with a spare empty media row would show a fifth row the spec does not have */
      st.tracks = keep.concat(st.tracks.filter(function (x) {
        return keep.indexOf(x) < 0 && x.clips && x.clips.length;
      }));
      /* a clip added twice on the same media at the same start is the app's default state plus the
         demo's own add; the row should show the arrangement, not the duplicate */
      st.tracks.forEach(function (tk) {
        var seen = {};
        tk.clips = (tk.clips || []).filter(function (c) {
          var k = String(c.mediaId) + '@' + c.start;
          if (seen[k]) return false;
          seen[k] = 1; return true;
        });
      });
      text.label = rowLabel('text');
      media.label = rowLabel('media');
      audio[0].label = rowLabel('audio');
      audio[1].label = t('\u062a\u0639\u0644\u064a\u0642', 'Voiceover');
      return { title: text, video: media, music: audio[0], voice: audio[1] };
    }
    function rows() { return ensureRows(); }

    /* add through the app's own path, then re-parent the clip onto the row its kind belongs to */
    function addToRow(mediaId) {
      var st = appState(); var m = st && st.media ? st.media[mediaId] : null;
      if (!m) return false;
      var r = rows(); if (!r) return false;
      var isVoice = /voice|\u062a\u0639\u0644\u064a\u0642|vo\b/i.test(String(m.name || ''));
      var target = m.type === 'audio' ? (isVoice ? r.voice : r.music) : (m.type === 'text' ? r.title : r.video);
      addClip(mediaId);
      var found = selected();
      if (!found) return false;
      if (found.tr === target) { renderTimeline(); return true; }
      var i = found.tr.clips.indexOf(found.c);
      if (i >= 0) found.tr.clips.splice(i, 1);
      target.clips.push(found.c);
      try { sortTrack(target); } catch (e) { }
      try { renderTimeline(); drawPreview(); saveProject(true); } catch (e) { }
      return true;
    }

    /* ---- a demo project that is built, not staged: real clips through the app's own add path ---- */
    function wavBlob(buf) {
      var n = buf.length, out = new DataView(new ArrayBuffer(44 + n * 2));
      var ws = function (o, s) { for (var i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
      ws(0, 'RIFF'); out.setUint32(4, 36 + n * 2, true); ws(8, 'WAVEfmt ');
      out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
      out.setUint32(24, buf.sampleRate, true); out.setUint32(28, buf.sampleRate * 2, true);
      out.setUint16(32, 2, true); out.setUint16(34, 16, true); ws(36, 'data');
      out.setUint32(40, n * 2, true);
      var d = buf.getChannelData(0);
      for (var i2 = 0; i2 < n; i2++) {
        var v = Math.max(-1, Math.min(1, d[i2]));
        out.setInt16(44 + i2 * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
      }
      return new Blob([out], { type: 'audio/wav' });
    }
    function tone(dur, notes, kind) {
      var rate = 44100;
      var oc = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, Math.ceil(rate * dur), rate);
      notes.forEach(function (f, i) {
        var o = oc.createOscillator(), g = oc.createGain();
        o.type = kind || 'sine'; o.frequency.value = f;
        var t0 = kind === 'pad' ? 0 : i * (dur / Math.max(1, notes.length));
        g.gain.setValueAtTime(0.0001, 0);
        g.gain.linearRampToValueAtTime(0.18, t0 + 0.6);
        g.gain.linearRampToValueAtTime(0.0001, dur);
        o.connect(g); g.connect(oc.destination);
        o.start(0); o.stop(dur);
      });
      return oc.startRendering();
    }
    function addAudioMedia(id, name, dur, notes, kind) {
      return tone(dur, notes, kind).then(function (buf) {
        var blob = wavBlob(buf), url = URL.createObjectURL(blob), a = new Audio();
        a.src = url; a.preload = 'auto';
        var st = appState();
        st.media[id] = { id: id, name: name, type: 'audio', el: a, dur: dur, w: 0, h: 0, thumb: null };
        return id;
      }).catch(function () { return null; });
    }

    function buildDemo() {
      var st = appState(); if (!st || st.__peDemo) return;
      st.__peDemo = 1;
      var ids = Object.keys(st.media || {});
      var vid = null, img = null;
      ids.forEach(function (k) { var m = st.media[k]; if (!vid && m.type === 'video') vid = k; if (!img && m.type === 'image') img = k; });
      var chain = Promise.resolve();
      if (!ids.some(function (k) { return /music|\u0645\u0648\u0633\u064a\u0642\u0649/i.test(st.media[k].name || ''); })) {
        chain = chain.then(function () { return addAudioMedia('pe_music', t('\u0645\u0648\u0633\u064a\u0642\u0649 \u0627\u0644\u062e\u0644\u0641\u064a\u0629', 'Music bed'), 18, [110, 164.81, 220], 'sine'); });
      }
      if (!ids.some(function (k) { return /voice|\u062a\u0639\u0644\u064a\u0642/i.test(st.media[k].name || ''); })) {
        chain = chain.then(function () { return addAudioMedia('pe_voice', t('\u062a\u0639\u0644\u064a\u0642 \u0635\u0648\u062a\u064a', 'Voiceover'), 6, [196, 220], 'triangle'); });
      }
      chain.then(function () {
        var r = rows(); if (!r) return;
        var S2 = appState();
        /* title */
        try {
          if (!r.title.clips.length && typeof addTextClip === 'function') {
            addTextClip();
            var f = selected();
            if (f && f.tr !== r.title) { var i = f.tr.clips.indexOf(f.c); if (i >= 0) f.tr.clips.splice(i, 1); r.title.clips.push(f.c); }
            if (f) { f.c.dur = 5; f.c.start = 0; }
            try { sortTrack(r.title); } catch (e) { }
          }
        } catch (e) { }
        /* video: the demo's own media twice, through the app's add path and onto the video row */
        if (vid) {
          try { S2.t = 0; addToRow(vid); } catch (e) { }
          try { S2.t = 6; addToRow(vid); var v2 = selected(); if (v2) { v2.c.start = 6; v2.c.dur = 4; } } catch (e) { }
        } else if (img) { try { S2.t = 0; addToRow(img); } catch (e) { } }
        /* the music bed under everything, the voiceover from 3s */
        try {
          if (S2.media.pe_music) { S2.t = 0; addToRow('pe_music'); var mu = selected(); if (mu) { mu.c.start = 0; mu.c.dur = 18; } }
        } catch (e) { }
        try {
          if (S2.media.pe_voice) { S2.t = 3; addToRow('pe_voice'); var vo = selected(); if (vo) { vo.c.start = 3; vo.c.dur = 6; } }
        } catch (e) { }
        S2.t = 0;
        /* the app made an extra video row while adding; re-running the row pass drops any row left empty */
        try { rows(); } catch (e) { }
        /* on the phone the timeline starts fitted to the arrangement, as the tree's phone screen shows it;
           the app's default 48px per second showed four seconds. Both numbers here are read, not typed: the
           gutter is --tlab (the same variable the clips are drawn from, and it is not the same on every
           platform) and the span is the arrangement's own end, with a floor so a three-second project does
           not zoom to a wall of colour. */
        try {
          if (window.matchMedia(PHONE).matches) {
            var gutter = 100;
            try { gutter = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tlab')) || 100; } catch (e) { }
            var span = 20;
            try { if (typeof projectEnd === 'function') span = Math.max(12, projectEnd() || 20); } catch (e) { }
            var tlw = document.getElementById('tlScroll') || document.getElementById('timeline');
            var fit = tlw ? (tlw.clientWidth - gutter - 8) / span : 0;
            if (fit > 6) { S2.pps = Math.max(6, fit); renderTimeline(); }
            /* then widen the scale if a clip's name still needs more room than its bar has: a name
               that fits its bar is the whole point, and the cost is a shorter visible span */
            var need = 0;
            document.querySelectorAll('#timeline .clip').forEach(function (el) {
              var nm = el.querySelector('.nm'); if (!nm) return;
              var w = el.getBoundingClientRect().width, dur = w / S2.pps;
              if (dur > 0) need = Math.max(need, (nm.scrollWidth + 18) / dur);
            });
            if (need > S2.pps && need < 40) { S2.pps = need; }
          }
        } catch (e) { }
        try { renderTimeline(); drawPreview(); saveProject(true); } catch (e) { }
        renderLib();
      });
    }

    /* ---- the selected clip, in the bar ---- */
    function selName() {
      var nameEl = bar.querySelector('[data-pe-name]');
      var subEl = bar.querySelector('[data-pe-sub]');
      if (!nameEl) return;
      var found = selected();
      if (!found) {
        nameEl.textContent = t('لا مقطع محدد', 'No clip selected');
        subEl.textContent = t('اختر مقطعًا من الخط الزمني', 'Pick a clip on the timeline');
        return;
      }
      nameEl.textContent = found.c.name || t('مقطع', 'Clip');
      /* start -> end, in that order, and isolated: without the isolate an RTL paragraph reverses the two
         numbers, so a clip from 3s to 9s read as "0:09.0 - 0:03.0" - a start later than its end. */
      /* the times alone in their own LTR run: an Arabic row label in the same string made the bidi
         algorithm reorder the two numbers around it, so the label stays out of this line */
      subEl.innerHTML = '';
      var tspan = document.createElement('span');
      tspan.setAttribute('dir', 'ltr');
      tspan.style.unicodeBidi = 'isolate';
      /* an en dash, not an arrow: arrows are bidi-mirrored, so the mark between two times flipped
         with the page direction. The dash carries no direction and reads as the range it is. */
      tspan.textContent = fmt(found.c.start) + ' \u2013 ' + fmt(found.c.start + found.c.dur) + ' (' + fmt(found.c.dur) + ')';
      subEl.appendChild(tspan);
      subEl.setAttribute('dir', 'ltr');
      subEl.title = t('\u0645\u0646 \u0627\u0644\u0628\u062f\u0627\u064a\u0629 \u0625\u0644\u0649 \u0627\u0644\u0646\u0647\u0627\u064a\u0629', 'from start to end');
    }
    setInterval(selName, 700);

    /* ---- sheets ---- */
    var openSide = null;
    var sheets = { lib: lib, insp: insp };
    function head(side) {
      /* Only the library is my sheet. The inspector is the app's own panel, so it gets no grab bar and
         no close button: a stray handle on a docked panel is 50px of the app's own controls gone. */
      if (side !== 'lib' && side !== 'insp') return null;
      var host = side === 'lib' ? lib : insp;
      var h = host.querySelector('.pe-sheethead');
      if (!h) {
        h = el('div', 'pe-sheethead');
        h.innerHTML = '<span class="pe-grab"></span><div class="sp"></div><button type="button" aria-label="close">\u2715</button>';
        h.querySelector('button').addEventListener('click', function () { closeSheet(); });
        host.insertBefore(h, host.firstChild);
      }
      return h;
    }
    /* a head built into the panel by an earlier build must not survive a reload of this file */
    (function () { var stray = panel.querySelector('.pe-sheethead'); if (stray) stray.remove(); })();
    function closeSheet() {
      if (!openSide) return;
      sheets[openSide].classList.remove('open');
      var b = bar.querySelector('[data-pe-open="' + openSide + '"]'); if (b) b.classList.remove('on');
      bg.classList.remove('on');
      openSide = null;
    }
    function openSheet(side) {
      if (openSide === side) { closeSheet(); return; }
      closeSheet();
      openSide = side;
      head(side);

      sheets[side].classList.add('open');
      if (side === 'insp') setTimeout(drawScopes, 260);
      var b = bar.querySelector('[data-pe-open="' + side + '"]'); if (b) b.classList.add('on');
      bg.classList.add('on');
    }
    bar.querySelectorAll('[data-pe-open]').forEach(function (b) {
      b.addEventListener('click', function () { openSheet(b.getAttribute('data-pe-open')); });
    });
    bg.addEventListener('click', function () {
      closeSheet();
      if (panel.classList.contains('pe-tools')) { panel.classList.remove('pe-tools'); toolsBtn.classList.remove('on'); }
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeSheet(); });

    /* ---- desktop: the panel is the inspector, so it opens on EDIT ---- */
    function deskDefault() {
      if (!window.matchMedia(DESK).matches) return;
      if (panel.getAttribute('data-pe-desk') === '1') return;
      panel.setAttribute('data-pe-desk', '1');
      showTab('edit');
      try { panel.scrollTop = 0; } catch (e) { }
    }
    window.addEventListener('resize', function () {
      if (!window.matchMedia(PHONE).matches) closeSheet();
      deskDefault();
    });

    renderLib();
    selName();
    deskDefault();
    buildRail();
    placeRail();
    placeStrip('edit');
    try {
      new MutationObserver(function (ms) {
        for (var i = 0; i < ms.length; i++) {
          var tg = ms[i].target;
          if (tg && (tg.id === 'bcm' || tg.id === 'recm' || tg.id === 'photom')) { stripIntoOverlays(); return; }
        }
      }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });
    } catch (e) { }
    ensureRows();
    setTimeout(buildDemo, 900);
    window.__PE__ = { renderLib: renderLib, openSheet: openSheet, closeSheet: closeSheet };
    return true;
  }

  function wait() {
    if (boot()) return;
    var n = 0;
    var iv = setInterval(function () {
      if (boot() || ++n > 200) clearInterval(iv);
    }, 60);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wait);
  else wait();
})();
