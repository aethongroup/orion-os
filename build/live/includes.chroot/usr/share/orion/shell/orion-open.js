/* ORBIT opening screen - the one screen before ORBIT.
 *
 * ORBIT's own mark - the four-circle tile he sent, the same image as the app icon - on ORBIT's own dark
 * (#07090f). Nothing else: no wordmark, no progress bar, no BIOS text, no "by DATUM" line.
 *
 * First painted frame = the Android launch drawable: #07090f, the mark at 29.6% of the short side,
 * centred, nothing else. Every other layer starts invisible.
 *
 * Three styles, a different one on every open (the user's rule, 2026-11-30):
 *   0 orbit  - a blue ring sweeps in around the mark and the mark turns in 3D to face you
 *   1 ignite - a magenta bloom rises from below and the mark lights up through itself
 *   2 fold   - the ribbon tumbles a full turn in 3D while a gloss travels across it
 *
 * It also owns ORBIT's own boot: the shell's BIOS lines and its old splash panel are hidden, and
 * when this screen clears it hands straight to the desktop (or the installer) instead of running a
 * second boot screen behind it.
 *
 * Self-starting from its own script tag (data-mark / data-bg), no inline call needed.
 */
(function () {
  /* a language switch reloads the page and is not a boot: the shell sets this before this file
     runs, and the opening does not play for it */
  if (window.__orionSkipOpening) {
    try { var q = document.getElementById('orionopen-static'); if (q) q.remove(); } catch (e) {}
    return;
  }
  var STYLE_KEY = 'orion.open.style';
  var CYCLE_KEY = 'orion.open.cycle';
  var FORCE_KEY = 'orion.open.force';   /* dev: pin one entry; the shipped path rotates the picks */
  var COUNT = 16;   /* the ten, the variant he chose (orbs, word, ring) as 11, and the three the shell
                       shipped before the set of ten kept at 12-14 so the set replaces nothing */
  /* Shipped: one fixed opening. Ten exist, and he picks one; until he does, the shell opens on
     DEFAULT_STYLE. The cycle through all ten is a dev switch (localStorage orion.open.cycle=1), and a
     valid index in STYLE_KEY is used directly, so a recording can force a style through the same key
     the layer itself reads - a recording can never show a style the shell would not choose. */
  /* the opening he picked: the mark assembling out of its four orbs, the wordmark set under it, and
     the word becoming the loading ring. Recorded in the openings thread, 2026-12-14 22:43. */
  var DEFAULT_STYLE = 15;
  /* the motions he picked, in his order: the fuse into the small ring, and the fuse into the two rings
     turning against each other. Declared up here because nextStyle() runs long before the STYLES table
     below is reached - as a var down there it was still undefined, and the rotation threw instead of
     advancing. The shell rotates between them on each open, the way CORTEX, EON and FORGE rotate theirs. */
  var PICKS = [15];
  var AC1 = '#4c8dff';
  var AC2 = '#bf11f3';

  var THUMB = 'data:image/webp;base64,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';

  function nextStyle() {
    var last = -1, cycle = false;
    try {
      var v = parseInt(localStorage.getItem(STYLE_KEY), 10);
      if (v >= 0 && v < COUNT) last = v;
      cycle = localStorage.getItem(CYCLE_KEY) === '1';
    } catch (e) {}
    /* a pinned style is a dev switch of its own, so the shipped path is free to advance: pinning
       through STYLE_KEY used to shadow the rotation entirely and the shell opened on one motion forever */
    var forced = -1;
    try { forced = parseInt(localStorage.getItem(FORCE_KEY), 10); } catch (e) {}
    if (forced >= 0 && forced < COUNT) return forced;
    if (!cycle) {
      /* rotate through the motions he picked, not through everything the file can draw */
      var at = PICKS.indexOf(last);
      var next = PICKS[(at + 1) % PICKS.length];
      try { localStorage.setItem(STYLE_KEY, String(next)); } catch (e) {}
      return next;
    }
    var i = last < 0 ? 0 : (last + 1) % COUNT;
    try { localStorage.setItem(STYLE_KEY, String(i)); } catch (e) {}
    return i;
  }

  var cl = function (v, a, b) { return v < a ? a : (v > b ? b : v); };
  var sg = function (t, a, b) { return cl((t - a) / (b - a), 0, 1); };
  var eo = function (x) { return 1 - Math.pow(1 - x, 3); };
  var eio = function (x) { return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };

  /* ORBIT's own boot is replaced, not stacked under this screen: hide its terminal and splash panel,
     and when this screen is done, take the shell to where its boot would have ended. */
  function hideOwnBoot(hideAll) {
    try {
      var st = document.createElement('style');
      st.id = 'orion-open-boot';
      /* hideAll is the wrapper case: the platform splash has already drawn the mark, so the page
         paints no opening at all - not the shell's boot panel, not its ribbon, not its splash. The
         first thing the page shows is the desktop. */
      st.textContent = hideAll
        ? '#boot,#orionopen-static{display:none!important}'
        : ('#boot .bios,#boot .splash,#boot .skip{display:none!important}' +
           '#boot{background:#07090f!important}');
      (document.head || document.documentElement).appendChild(st);
    } catch (e) {}
  }

  /* Inside the Android wrapper the platform splash is the opening: it draws the mark at 83dp on the
     same fill, and a fixed-dp system splash cannot be made to match a mark drawn at 29.6% of the short
     side. Two openings would show the mark twice at two sizes, so in the wrapper the page paints none:
     it hides the shell's own boot panel and hands straight to the desktop. On the web, where there is
     no platform splash, the opening below is unchanged. */
  function inWrapper() {
    try {
      if (navigator.userAgent && /ORBIT-Android\/|ORION-Android\//.test(navigator.userAgent)) return true;
      var H = window.ORION_HOST || window.ORBIT_HOST;
      if (H && typeof H.insets === 'function') return true;
    } catch (e) {}
    return false;
  }

  function desktopShown() {
    try {
      var d = document.getElementById('desktop');
      return !!(d && !d.classList.contains('hidden'));
    } catch (e) { return false; }
  }

  /* ORBIT's own boot, fast-forwarded through its own skip path: a press on its boot screen sets its
     internal skip flag, so its BIOS lines and progress bar run to the end in milliseconds and it
     takes itself to the desktop exactly as it would have, only sooner. Nothing is re-implemented. */
  function pressSkip() {
    try {
      var b = document.getElementById('boot');
      if (!b) return;
      var ev;
      try { ev = new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 1 }); }
      catch (e) {
        ev = document.createEvent('MouseEvents');
        ev.initEvent('pointerdown', true, true);
      }
      b.dispatchEvent(ev);
    } catch (e) {}
  }

  function handOver() {
    try { bootToken++; } catch (e) {}
    try {
      var d = document.getElementById('desktop');
      if (d && !d.classList.contains('hidden')) return;   /* already there */
    } catch (e) {}
    try {
      if (location.hash === '#setup') { installer(true); return; }
    } catch (e) {}
    try {
      if (S && S.installed) {
        try { S.boots++; save(true); } catch (e) {}
        try { clearSplash(); } catch (e) {}
        desktop();
      } else {
        firstRun();
      }
    } catch (e) {}
  }

  function play(o) {
    o = o || {};
    try { console.log('[orion] play start ' + (document.currentScript ? 'from-tag' : 'called')); } catch (e) {}
    var done = false, root = null, raf = 0, t0 = 0, hard = 0;

    try {
      var calm = false;
      try { calm = matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}

      var idx = (typeof o.style === 'number') ? o.style : nextStyle();
      /* Recording switches, for making a video of the opening and nothing else. They are read from the
         query string only, they are never set by the shell, and they change nothing a user sees:
           openscale=<n>  play the motion at n times speed (0.4 = slower, so a 10fps capture can see it)
           openhold=1     do not hand over to the desktop; the layer stays until the page is closed
         The hide rules below are the product's; these only let a recorder look at the motion. */
      var Q = {};
      try {
        var qs = (location.search || '').replace(/^\?/, '').split('&');
        for (var qi = 0; qi < qs.length; qi++) {
          var kv = qs[qi].split('=');
          if (kv[0]) Q[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1] || '');
        }
      } catch (e) {}
      var SCALE = parseFloat(Q.openscale || '1'); if (!(SCALE > 0)) SCALE = 1;
      var HOLD = Q.openhold === '1';
      var mark = o.mark;
      if (!mark) { /* the mark the static splash already painted: same bytes, no second fetch */
        var st = document.getElementById('orionopen-static');
        var im = st && st.querySelector('img');
        /* the app icon's own artwork, at full size, so the opening and the launcher icon are one image */
        mark = 'icon-512.png';
      }
      var BG = o.bg || '#07090f';

      var H0 = Math.round(Math.min(innerWidth, innerHeight) * 0.296);
      var W0 = Math.round(H0 * 564 / 948);
      var DUR = 1.15;

      hideOwnBoot();

      root = document.createElement('div');

      try {

        if (!document.getElementById('ae-splash-css')) {

          var st = document.createElement('style'); st.id = 'ae-splash-css';

          st.textContent =
            '@keyframes ae-splash-fade{0%{opacity:1}100%{opacity:0}}' +
            '@keyframes ae-splash-hide{0%,99%{visibility:visible}100%{visibility:hidden}}';

          (document.head || document.documentElement).appendChild(st);

        }

      } catch (e) {}
      root.id = 'orionopen';
      root.setAttribute('aria-hidden', 'true');
      root.style.cssText =
        'will-change:opacity;transform:translateZ(0);position:fixed;inset:0;z-index:2147483000;pointer-events:none;background:' + BG +
        ';overflow:hidden;touch-action:manipulation;opacity:1;will-change:opacity';

      /* soft colour field behind the mark - the mark's own blue on one side, magenta on the other */
      var glow = document.createElement('div');
      glow.style.cssText =
        'position:absolute;left:50%;top:50%;width:' + Math.round(W0 * 4) + 'px;height:' +
        Math.round(W0 * 4) + 'px;margin:' + Math.round(-W0 * 2) + 'px 0 0 ' + Math.round(-W0 * 2) +
        'px;border-radius:50%;background:radial-gradient(circle at 38% 40%,rgba(76,141,255,.22),transparent 58%),' +
        'radial-gradient(circle at 62% 62%,rgba(191,17,243,.20),transparent 60%);opacity:0';

      /* the bloom (style 1): magenta light rising from below the mark */
      var bloom = document.createElement('div');
      bloom.style.cssText =
        'position:absolute;left:50%;top:50%;width:' + Math.round(W0 * 5) + 'px;height:' +
        Math.round(H0 * 2.2) + 'px;margin:' + Math.round(-H0 * 1.1) + 'px 0 0 ' + Math.round(-W0 * 2.5) +
        'px;border-radius:50%;background:radial-gradient(ellipse at 50% 100%,rgba(191,17,243,.38),rgba(76,141,255,.12) 45%,transparent 72%);opacity:0';

      /* the ring (style 0): SVG, so no page CSS can flatten it */
      var NS = 'http://www.w3.org/2000/svg';
      var svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('viewBox', '0 0 ' + innerWidth + ' ' + innerHeight);
      svg.setAttribute('width', innerWidth);
      svg.setAttribute('height', innerHeight);
      svg.style.cssText = 'position:absolute;inset:0;overflow:visible;pointer-events:none';
      var RCX = innerWidth / 2, RCY = innerHeight / 2;
      var ring = document.createElementNS(NS, 'ellipse');
      ring.setAttribute('cx', RCX); ring.setAttribute('cy', RCY);
      ring.setAttribute('rx', Math.round(W0 * 0.86)); ring.setAttribute('ry', Math.round(H0 * 0.62));
      ring.setAttribute('fill', 'none');
      ring.setAttribute('stroke', AC1);
      ring.setAttribute('stroke-width', 2);
      ring.setAttribute('opacity', '0');
      svg.appendChild(ring);

      /* the mark and the boxes carrying it must not sit on their own compositor layers: during a busy
         main thread the compositor would paint the cover's fill without them and the screen would read
         as blank. The root keeps its single promotion; nothing inside it keeps one. */
      function flatten(){
        try{
          var kids = root.querySelectorAll('*');
          for (var i = 0; i < kids.length; i++) {
            var k = kids[i];
            k.style.willChange = 'auto';
            k.style.perspective = 'none';
            k.style.transformStyle = 'flat';
          }
        }catch(e){}
      }
      var box = document.createElement('div');
      box.style.cssText =
        'position:absolute;left:50%;top:50%;width:' + W0 + 'px;height:' + H0 + 'px;' +
        'margin-top:' + (-H0 / 2) + 'px;margin-left:' + (-W0 / 2) + 'px;will-change:transform;perspective:900px';

      var mk = document.createElement('div');
      mk.style.cssText =
        'position:absolute;inset:0;background:url(' + THUMB + ') center/contain no-repeat;opacity:1;' +
        'will-change:transform,filter;transform-origin:50% 50%;border-radius:0';
      box.appendChild(mk);

      /* the gloss (style 2): a diagonal highlight travelling across the ribbon */
      var gloss = document.createElement('div');
      gloss.style.cssText =
        'position:absolute;inset:0;border-radius:0;mix-blend-mode:screen;opacity:0;' +
        'background:linear-gradient(104deg,transparent 34%,rgba(255,255,255,.62) 50%,transparent 66%) no-repeat;background-size:300% 100%;background-position:0% 0';
      box.appendChild(gloss);

      /* Ten openings, one per open, cycled through localStorage. Every one of them is built out of
         layers around the mark, never by transforming the mark: a per-frame transform or filter on the
         mark promotes it onto its own compositor layer, and during a busy main thread the compositor
         paints the cover's fill without it - a blank screen where the mark should be. So the mark
         stays still in every style and the motion lives in the layers named here. */

      /* 1 aperture: a cover whose circular hole opens and closes over the mark */
      var cover = document.createElement('div');
      cover.style.cssText = 'position:absolute;inset:0;background:' + BG + ';opacity:0';
      root.appendChild(cover);

      /* 3 ruled sheet: a page rising from the bottom edge, with its rules */
      var sheet = document.createElement('div');
      /* paper, not a card: no fill, no top edge, no left or right end. Only rules, faded at the frame's
         edges and at the top, so what arrives is a page of light rather than a rectangle appearing. */
      sheet.style.cssText = 'position:absolute;inset:-2px;background:transparent;opacity:0;' +
        '-webkit-mask-image:linear-gradient(180deg,transparent 0,rgba(0,0,0,.15) 18%,#000 42%,#000 100%),' +
        'linear-gradient(90deg,transparent 0,#000 22%,#000 78%,transparent 100%);' +
        '-webkit-mask-composite:source-in;mask-image:linear-gradient(180deg,transparent 0,rgba(0,0,0,.15) 18%,#000 42%,#000 100%),' +
        'linear-gradient(90deg,transparent 0,#000 22%,#000 78%,transparent 100%);mask-composite:intersect';
      root.appendChild(sheet);

      /* 2 setting type / 6 check-in: a line of type, and a four-line log */
      var typebox = document.createElement('div');
      typebox.style.cssText = 'position:absolute;left:0;right:0;top:calc(50% + ' + Math.round(H0 * 0.62) +
        'px);text-align:center;font:600 ' + Math.max(18, Math.round(H0 * 0.34)) + 'px/1.35 system-ui,sans-serif;' +
        'letter-spacing:.30em;color:rgba(255,255,255,.96);opacity:0;white-space:pre;text-shadow:0 0 24px rgba(120,170,255,.55)';
      root.appendChild(typebox);

      var logbox = document.createElement('div');
      logbox.style.cssText = 'position:absolute;left:50%;top:calc(50% + ' + Math.round(H0 * 0.62) +
        'px);transform:translateX(-50%);text-align:start;font:500 ' + Math.max(11, Math.round(H0 * 0.155)) +
        'px/1.7 ui-monospace,SFMono-Regular,Menlo,monospace;color:rgba(255,255,255,.62);opacity:0';
      var loglines = [];
      /* a level being captured, not a loading skeleton: unequal bars whose heights move, and a line
         that grows as if something is being recorded */
      var BARS = 26, bars = [];
      var barrow = document.createElement('div');
      barrow.style.cssText = 'display:flex;align-items:flex-end;justify-content:center;gap:' +
        Math.max(3, Math.round(W0 * 0.030)) + 'px;height:' + Math.round(H0 * 0.62) +
        'px;margin-bottom:' + Math.round(H0 * 0.10) + 'px';
      for (var bi = 0; bi < BARS; bi++) {
        var bd = document.createElement('div');
        bd.style.cssText = 'width:' + Math.max(3, Math.round(W0 * 0.026)) + 'px;height:3px;border-radius:2px;' +
          'background:linear-gradient(180deg,#eaf2ff,rgba(140,180,255,.85));' +
          'box-shadow:0 0 10px rgba(150,190,255,.55);opacity:0';
        barrow.appendChild(bd); bars.push(bd);
      }
      logbox.appendChild(barrow);
      for (var li = 0; li < 4; li++) {
        var ln = document.createElement('div');
        ln.style.cssText = 'opacity:0;white-space:pre';
        logbox.appendChild(ln); loglines.push(ln);
      }
      root.appendChild(logbox);

      /* 7 sweep / 10 cut: a band of light, and the single line of light that crosses the mark */
      var band = document.createElement('div');
      /* The band is a window, not an object that moves: the element covers the frame and only its
         gradient moves, so the light is always inside the frame and can never be cut by an edge. */
      band.style.cssText = 'position:absolute;inset:0;opacity:0;' +
        '-webkit-mask-image:linear-gradient(90deg,transparent 0,#000 24%,#000 76%,transparent 100%);' +
        'mask-image:linear-gradient(90deg,transparent 0,#000 24%,#000 76%,transparent 100%)';
      root.appendChild(band);

      /* 0 aperture: the hole has a field of its own - light inside the opening, drawn under the
         veil, so only the part inside the hole is ever seen */
      var hole = document.createElement('div');
      hole.style.cssText = 'position:absolute;left:50%;top:50%;border-radius:50%;opacity:0;' +
        'background:radial-gradient(circle at 50% 50%,rgba(255,255,255,.60) 0,rgba(226,238,255,.40) 24%,' +
        'rgba(150,190,255,.20) 52%,rgba(90,140,255,.07) 74%,transparent 86%)';
      root.appendChild(hole);

      var cutline = document.createElement('div');
      /* a line that arrives from beyond the frame: both ends are feathered over a third of the width,
         so it has no stub to see, and the glow is part of the gradient rather than a box-shadow, which
         would end in a straight edge of its own */
      cutline.style.cssText = 'position:absolute;left:-2%;right:-2%;top:50%;height:9px;opacity:0;background:' +
        'linear-gradient(180deg,transparent 0,rgba(190,215,255,.30) 34%,#ffffff 50%,' +
        'rgba(190,215,255,.30) 66%,transparent 100%);' +
        '-webkit-mask-image:linear-gradient(90deg,transparent 0,rgba(0,0,0,.55) 16%,#000 42%,#000 58%,rgba(0,0,0,.55) 84%,transparent 100%);' +
        'mask-image:linear-gradient(90deg,transparent 0,rgba(0,0,0,.55) 16%,#000 42%,#000 58%,rgba(0,0,0,.55) 84%,transparent 100%)';
      root.appendChild(cutline);

      /* 8 ripple: three rings that travel outward from the mark, each gone before it reaches an edge */
      var plates = [];
      for (var pi = 0; pi < 3; pi++) {
        var pl = document.createElement('div');
        pl.style.cssText = 'position:absolute;left:50%;top:50%;border-radius:50%;opacity:0;' +
          'border:1.5px solid rgba(210,230,255,.55);' +
          'box-shadow:0 0 22px 2px rgba(140,180,255,.30),inset 0 0 18px rgba(150,190,255,.22)';
        root.appendChild(pl); plates.push(pl);
      }

      /* 9 weave: a lattice of hairlines that draws itself, then fills in a diagonal wave */
      var weave = document.createElementNS(NS, 'svg');
      /* The lattice is drawn across three times the frame in each direction and hung one frame out on
         every side, so every line runs past the frame's edge instead of stopping inside it: a lattice
         whose outermost line is visible is a card, not a field. The frame crops it; the rules never do. */
      var EX = innerWidth * 3, EY = innerHeight * 3;
      weave.setAttribute('viewBox', '0 0 ' + EX + ' ' + EY);
      weave.setAttribute('width', EX); weave.setAttribute('height', EY);
      weave.style.cssText = 'position:absolute;left:-100%;top:-100%;width:300%;height:300%;' +
        'pointer-events:none;opacity:0';
      var wlines = [];
      var cols = 39, rowsN = Math.max(27, Math.round(39 * EY / EX));
      var i2;
      for (i2 = 0; i2 <= cols; i2++) {
        var vl = document.createElementNS(NS, 'line');
        vl.setAttribute('x1', String(EX * i2 / cols)); vl.setAttribute('x2', String(EX * i2 / cols));
        vl.setAttribute('y1', '0'); vl.setAttribute('y2', String(EY));
        vl.setAttribute('stroke', 'rgba(255,255,255,.40)'); vl.setAttribute('stroke-width', '1');
        weave.appendChild(vl); wlines.push(vl);
      }
      for (i2 = 0; i2 <= rowsN; i2++) {
        var hl = document.createElementNS(NS, 'line');
        hl.setAttribute('x1', '0'); hl.setAttribute('x2', String(EX));
        hl.setAttribute('y1', String(EY * i2 / rowsN)); hl.setAttribute('y2', String(EY * i2 / rowsN));
        hl.setAttribute('stroke', 'rgba(255,255,255,.40)'); hl.setAttribute('stroke-width', '1');
        weave.appendChild(hl); wlines.push(hl);
      }
      root.appendChild(weave);

      /* 11 - the four orbs of the mark, the wordmark, and the word becoming a loading ring.
         The orbs land on the mark's own four lobes, so what arrives is the mark assembling; the ring
         forms where the word was, so the word is what turns into it, not a spinner beside it. */
      var ORBC = ['#4c8dff', '#bf11f3', '#ff8a2b', '#22d3c5'];
      var orbs = [];
      for (var oi = 0; oi < 4; oi++) {
        var ob = document.createElement('div');
        ob.style.cssText = 'position:absolute;left:50%;top:50%;width:' + Math.round(W0 * 0.34) + 'px;height:' +
          Math.round(W0 * 0.34) + 'px;border-radius:50%;opacity:0;' +
          'margin:' + Math.round(-W0 * 0.17) + 'px 0 0 ' + Math.round(-W0 * 0.17) + 'px;' +
          'background:radial-gradient(circle at 36% 30%,rgba(255,255,255,.75),' + ORBC[oi] + ' 58%,' + ORBC[oi] + ');' +
          'box-shadow:0 0 34px 6px ' + ORBC[oi] + '55';
        root.appendChild(ob); orbs.push(ob);
      }
      var spinner = document.createElement('div');
      spinner.style.cssText = 'position:absolute;left:50%;top:calc(50% + ' + Math.round(H0 * 0.62 + W0 * 0.20) +
        'px);width:0;height:0;opacity:0';
      var sdots = [], SDN = 8;
      for (var si = 0; si < SDN; si++) {
        var sd = document.createElement('div');
        sd.style.cssText = 'position:absolute;left:0;top:0;width:' + Math.round(W0 * 0.058) + 'px;height:' +
          Math.round(W0 * 0.058) + 'px;border-radius:50%;background:#ffffff;' +
          'box-shadow:0 0 6px 1px rgba(180,210,255,.55);opacity:0';
        spinner.appendChild(sd); sdots.push(sd);
      }
      root.appendChild(spinner);
      /* the second motion he picked: two rings turning against each other while it loads */
      var twins = [];
      for (var ti = 0; ti < 2; ti++) {
        var tw = document.createElement('div');
        /* two different diameters, or the pair reads as one ring whose gap moves: at the same size the
           two arcs sit on top of each other and the counter-rotation is invisible */
        var td = W0 * (ti ? 0.21 : 0.30);
        tw.style.cssText = 'position:absolute;left:50%;top:calc(50% + ' + Math.round(H0 * 0.62) +
          'px);width:' + Math.round(td) + 'px;height:' + Math.round(td) + 'px;opacity:0;' +
          'margin:' + Math.round(-td / 2) + 'px 0 0 ' + Math.round(-td / 2) + 'px;border-radius:50%;' +
          'border:' + Math.max(1.5, Math.round(W0 * 0.028)) + 'px solid transparent;' +
          'border-top-color:' + (ti ? '#bf11f3' : '#4c8dff') + ';border-inline-end-color:' + (ti ? '#bf11f3' : '#4c8dff') + ';' +
          'filter:drop-shadow(0 0 6px ' + (ti ? 'rgba(191,17,243,.55)' : 'rgba(76,141,255,.55)') + ')';
        root.appendChild(tw); twins.push(tw);
      }

      /* 4 grain: noise that resolves, so the field itself is what moves */
      var grain = document.createElement('canvas');
      /* fine noise, not blocks: the canvas is half the frame and drawn smooth, and a mask takes it
         away at the frame's edges so the field has no boundary */
      grain.width = 195; grain.height = 422;
      grain.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;opacity:0;' +
        '-webkit-mask-image:radial-gradient(closest-side ellipse at 50% 50%,#000 34%,transparent 76%);' +
        'mask-image:radial-gradient(closest-side ellipse at 50% 50%,#000 34%,transparent 76%)';
      root.appendChild(grain);
      var gctx = null;
      try { gctx = grain.getContext('2d'); } catch (e) {}

      root.appendChild(glow);
      root.appendChild(bloom);
      root.appendChild(svg);
      root.appendChild(box);
      (document.body || document.documentElement).appendChild(root);

      /* the pre-paint splash that is in the HTML itself hands over to this one in the same task:
         same background, same mark, so there is no frame between them */
      try { var pre = document.getElementById('orionopen-static'); if (pre) pre.parentNode.removeChild(pre); } catch (e) {}

      setTimeout(pressSkip, 200);
      setTimeout(pressSkip, 500);
      setTimeout(pressSkip, 1100);

      try {
        var full = new Image();
        full.onload = function () { try { mk.style.backgroundImage = 'url(' + mark + ')'; } catch (e) {} };
        setTimeout(flatten, 0); setTimeout(flatten, 120);
        full.src = mark;
      } catch (e) {}

      function finish() {
        if (done) return;
        if (HOLD) return;   /* recording: the layer stays so the motion can be captured */
        done = true;
        cancelAnimationFrame(raf);
        clearTimeout(hard);
        /* hand over only when the app has shown nothing at all: a login, an installer or a
           shutdown is a screen the person is meant to see, not something to skip past */
        try {
          console.log('[orion] open hide frames=' + frames + ' now=' + Math.round(nowMs()) +
            ' up=' + (window.__orionUp ? window.__orionUp.now : 'none') +
            ' first=' + Math.round(t0 || 0) +
            ' by=' + (paintedAt ? 'app-report' : 'backstop'));
        } catch (e) {}
        try { if (!anyScreen()) handOver(); } catch (e) {}   /* app behind the screen before it fades */
        /* the motion layers are cleared before the veil fades: otherwise the app is visible under a
           band that is still crossing, which reads as the opening drawing on top of the desktop */
        try { resetLayers(); } catch (e) {}
        try {
          root.style.animation = 'ae-splash-fade .20s linear 0s forwards,ae-splash-hide .20s linear 0s forwards';
        } catch (e) { try { root.style.opacity = '0'; } catch (e2) {} }
        setTimeout(function () { try { root.remove(); } catch (e) {} }, 320);
      }

      /* ---- the ten openings ----------------------------------------------------------------
         Each one is a motion idea, not a skin: what moves, and where it moves, is different in
         every entry. All of them obey the rules above - the mark is never transformed, nothing
         animates past DUR, and the layer is decoration over a live app. */
      var BRAND = 'ORBIT';   /* the brand stays Latin in every language, by the brand rule */
      function resetLayers() {
        cover.style.opacity = '0'; cover.style.webkitMaskImage = ''; cover.style.maskImage = '';
        mk.style.opacity = '1';
        sheet.style.opacity = '0'; sheet.style.transform = 'translateY(100%)';
        typebox.style.opacity = '0'; typebox.textContent = '';
        typebox.style.transform = ''; typebox.style.letterSpacing = '.30em';
        logbox.style.opacity = '0';
        for (var i = 0; i < loglines.length; i++) loglines[i].style.opacity = '0';
        band.style.opacity = '0'; band.style.transform = '';
        cutline.style.opacity = '0'; cutline.style.transform = '';
        for (var j = 0; j < plates.length; j++) { plates[j].style.opacity = '0'; plates[j].style.transform = ''; }
        weave.style.opacity = '0';
        for (var k = 0; k < wlines.length; k++) wlines[k].setAttribute('opacity', '0');
        grain.style.opacity = '0';
        spinner.style.opacity = '0'; spinner.style.transform = '';
        for (var so = 0; so < sdots.length; so++) { sdots[so].style.opacity = '0'; sdots[so].style.transform = ''; }
        for (var oo = 0; oo < orbs.length; oo++) { orbs[oo].style.opacity = '0'; orbs[oo].style.transform = ''; }
        for (var tt = 0; tt < twins.length; tt++) { twins[tt].style.opacity = '0'; twins[tt].style.transform = ''; }
        ring.setAttribute('opacity', '0');
        glow.style.opacity = '0'; bloom.style.opacity = '0'; gloss.style.opacity = '0';
      }

      var STYLES = [
        /* 0 - Aperture: a hole closes to a point and opens again, and the mark is what it opens onto */
        function (t) {
          var close = eo(sg(t, 0.00, 0.42));
          var open = eio(sg(t, 0.42, 1.10));
          var R = Math.max(W0, H0) * (1.55 - 1.50 * close + 1.60 * open);
          var g = 'radial-gradient(circle at 50% 50%,transparent ' + Math.round(R) + 'px,#000 ' + Math.round(R + 1) + 'px)';
          cover.style.background = 'rgba(5,7,12,.94)';
          cover.style.opacity = String(1 - sg(t, 1.02, 1.15));
          cover.style.webkitMaskImage = g; cover.style.maskImage = g;
          /* the hole is lit: a disc of light sits under the veil, so what the aperture opens onto is
             brighter than the field around it. Only the part inside the hole is ever visible. */
          var D = Math.round(R * 2);
          hole.style.width = D + 'px'; hole.style.height = D + 'px';
          hole.style.margin = Math.round(-R) + 'px 0 0 ' + Math.round(-R) + 'px';
          hole.style.opacity = String(Math.min(1, (1 - close * 0.55) * (1 - sg(t, 1.00, 1.15))));
          /* the cover is the same colour as the field, so the hole alone has no edge: draw the edge */
          ring.setAttribute('opacity', String(0.55 * (1 - sg(t, 1.02, 1.15))));
          ring.setAttribute('rx', String(Math.round(R * 0.72)));
          ring.setAttribute('ry', String(Math.round(R * 0.72)));
          ring.setAttribute('transform', 'translate(' + RCX + ' ' + RCY + ') scale(1) translate(' + (-RCX) + ' ' + (-RCY) + ')');
          glow.style.opacity = String(0.85 * sg(t, 0.50, 1.10));
        },
        /* 1 - Setting type: the wordmark is set letter by letter under the mark */
        function (t) {
          var n = Math.min(BRAND.length, Math.floor(sg(t, 0.02, 0.52) * (BRAND.length + 0.001)));
          typebox.textContent = BRAND.slice(0, n);
          typebox.style.opacity = String(1 - sg(t, 1.02, 1.15));
          glow.style.opacity = String(0.8 * sg(t, 0.15, 0.9));
        },
        /* 2 - Ruled sheet: a ruled page rises and the mark is printed on it */
        function (t) {
          var rise = eio(sg(t, 0.00, 0.30));
          sheet.style.opacity = String(0.95 * (1 - sg(t, 0.95, 1.15)));
          sheet.style.transform = 'translateY(' + Math.round(100 * (1 - rise)) + '%)';
          /* the rules and the page's own fill in one declaration: assigning the rules alone replaced the
             fill, which left the sheet reading as a single visible edge over a black field */
          /* rules only: the fill and the boundary are gone, and the mask fades them at the frame's edges,
             so what arrives is a page of light rather than a rectangle */
          sheet.style.backgroundImage = 'repeating-linear-gradient(180deg,transparent 0,transparent ' +
            Math.round(H0 * 0.19) + 'px,rgba(235,242,255,.62) ' + Math.round(H0 * 0.19) + 'px,rgba(235,242,255,.62) ' +
            Math.round(H0 * 0.19 + 1.6) + 'px)';
          glow.style.opacity = String(0.75 * rise);
        },
        /* 3 - Grain: the field resolves out of noise while the mark never moves at all */
        function (t) {
          var p = sg(t, 0.05, 1.00);
          grain.style.opacity = String(0.52 * (1 - p));
          if (gctx) {
            gctx.clearRect(0, 0, 195, 422);
            var n = Math.round(12000 * (1 - p));
            for (var i = 0; i < n; i++) {
              var v = 150 + Math.round(Math.random() * 105);
              gctx.fillStyle = 'rgba(' + v + ',' + v + ',' + Math.min(255, v + 14) + ',0.55)';
              gctx.fillRect(Math.random() * 195 | 0, Math.random() * 422 | 0, 1, 1);
            }
          }
          glow.style.opacity = String(0.9 * eo(p));
        },
        /* 4 - Orbit: three dots orbit one point and converge into the mark */
        function (t) {
          var q = eo(sg(t, 0.10, 1.05));
          var rs = 1.85 - 0.83 * q;
          ring.setAttribute('opacity', String(0.75 * Math.min(1, q * 2.2) * (1 - sg(t, 1.05, 1.15))));
          ring.setAttribute('transform', 'translate(' + RCX + ' ' + RCY + ') scale(' + rs + ') translate(' + (-RCX) + ' ' + (-RCY) + ')');
          if (!STYLES._dots) {
            STYLES._dots = [];
            for (var i = 0; i < 3; i++) {
              var d = document.createElement('div');
              d.style.cssText = 'position:absolute;left:50%;top:50%;width:' + Math.round(W0 * 0.07) + 'px;height:' +
                Math.round(W0 * 0.07) + 'px;border-radius:50%;background:' + (i % 2 ? AC2 : AC1) + ';opacity:0';
              root.appendChild(d); STYLES._dots.push(d);
            }
          }
          for (var k = 0; k < 3; k++) {
            var ang = (Math.PI * 2 * k / 3) + q * Math.PI * 1.6;
            var rad = W0 * 1.05 * (1 - q);
            var dx = Math.cos(ang) * rad, dy = Math.sin(ang) * rad * 0.62;
            var dot = STYLES._dots[k];
            dot.style.opacity = String(Math.min(1, q * 3) * (1 - sg(t, 1.05, 1.15)));
            dot.style.transform = 'translate(' + Math.round(dx - W0 * 0.035) + 'px,' + Math.round(dy - W0 * 0.035) + 'px)';
          }
          glow.style.opacity = String(0.85 * q);
        },
        /* 5 - Check-in: four hairlines fill one after the other, the way a system comes up */
        function (t) {
          /* a level being captured: bars arrive left to right, each one's height moving as if it were
             reading something, and the whole row breathing - not four equal hairlines */
          logbox.style.opacity = '1';
          var HMAX = H0 * 0.62;
          for (var i = 0; i < bars.length; i++) {
            var appear = sg(t, 0.02 + i * 0.018, 0.16 + i * 0.018);
            var wobble = 0.55 + 0.45 * Math.sin(t * 9 + i * 0.9);
            var env = Math.min(1, 0.35 + 1.1 * Math.sin(Math.PI * Math.min(1, sg(t, 0.00, 1.05))));
            var h = Math.max(2, Math.round(HMAX * appear * wobble * env));
            bars[i].style.height = h + 'px';
            bars[i].style.opacity = String(appear * (0.55 + 0.45 * wobble));
          }
          for (var k2 = 0; k2 < loglines.length; k2++) loglines[k2].style.opacity = '0';
          glow.style.opacity = String(0.85 * sg(t, 0.05, 0.85));
        },
        /* 6 - Sweep: a band of light crosses the frame and the mark is what it leaves behind */
        function (t) {
          var p = sg(t, 0.00, 0.70);
          var y = -18 + 136 * eio(p);              /* the bright core's position, in per cent of the frame */
          var w = 3.2;                             /* half the thickness of the core */
          band.style.opacity = '1';
          /* a bright core with a wide falloff either side of it: the core is what reads as light at
             phone scale, and the falloff is what keeps it from having an edge */
          band.style.background = 'linear-gradient(180deg,' +
            'transparent ' + (y - w * 7).toFixed(1) + '%,' +
            'rgba(120,160,235,.10) ' + (y - w * 4.2).toFixed(1) + '%,' +
            'rgba(190,215,255,.34) ' + (y - w * 2.0).toFixed(1) + '%,' +
            'rgba(245,250,255,.92) ' + (y - w * 0.8).toFixed(1) + '%,' +
            '#ffffff ' + y.toFixed(1) + '%,' +
            'rgba(245,250,255,.92) ' + (y + w * 0.8).toFixed(1) + '%,' +
            'rgba(190,215,255,.34) ' + (y + w * 2.0).toFixed(1) + '%,' +
            'rgba(120,160,235,.10) ' + (y + w * 4.2).toFixed(1) + '%,' +
            'transparent ' + (y + w * 7).toFixed(1) + '%)';
          glow.style.opacity = String(0.85 * p);
        },
        /* 7 - Ripple: three rings travel outward from the mark and are gone before they reach an edge */
        function (t) {
          for (var i = 0; i < plates.length; i++) {
            var a = i * 0.10, p = eio(sg(t, a, a + 0.55));
            var r = W0 * (0.55 + 2.10 * p);
            var d = Math.round(r * 2);
            plates[i].style.width = d + 'px'; plates[i].style.height = d + 'px';
            plates[i].style.margin = Math.round(-r) + 'px 0 0 ' + Math.round(-r) + 'px';
            /* dimmest as it is born and as it dies, so a ring never appears or vanishes as a hard circle */
            plates[i].style.opacity = String(0.60 * Math.sin(Math.PI * Math.min(1, sg(t, a, a + 0.55))) *
              (1 - 0.20 * i));
          }
          glow.style.opacity = String(0.85 * eo(sg(t, 0.10, 0.85)));
        },
        /* 8 - Weave: a lattice draws itself, then the light fills it in a diagonal wave */
        function (t) {
          weave.style.opacity = '1';
          /* drawn outward from the mark, not swept in file order: each line arrives at a time set by how
             far it is from the centre, so the lattice grows out of the mark instead of filling a panel */
          var cxm = EX / 2, cym = EY / 2, maxd = Math.sqrt(cxm * cxm + cym * cym);
          var fmax = Math.sqrt(innerWidth * innerWidth / 4 + innerHeight * innerHeight / 4);
          for (var i = 0; i < wlines.length; i++) {
            var ln2 = wlines[i];
            var lx = parseFloat(ln2.getAttribute('x1')), ly = parseFloat(ln2.getAttribute('y1'));
            var dx = lx - cxm, dy = ly - cym;
            var d = Math.min(1, Math.sqrt(dx * dx + dy * dy) / fmax);
            var a = 0.00 + d * 0.34;
            /* far lines are not dimmed to nothing: the field has to reach the frame's edge at full
               strength, or the edge itself becomes the boundary */
            ln2.setAttribute('opacity', String((0.55 + 0.45 * (1 - d)) * eo(sg(t, a, a + 0.16)) * (1 - sg(t, 1.02, 1.15))));
          }
          glow.style.opacity = String(0.32 * eo(sg(t, 0.45, 1.10)));
        },
        /* 9 - Cut: the mark holds dead still, then one line of light crosses it */
        function (t) {
          glow.style.opacity = String(0.75);
          var p = eio(sg(t, 0.26, 0.78));
          cutline.style.opacity = String(1.6 * Math.sin(Math.PI * sg(t, 0.24, 0.80)));
          cutline.style.transform = 'translateY(' + Math.round(-H0 * 0.55 + H0 * 1.1 * p) + 'px)';
        },
        /* 10 - Orbs into the word into the ring: the four orbs of the mark come in from outside and
           land on it, the wordmark is set under it, and then the word itself becomes the loading ring.
           Times are seconds on this style's own 3 s timeline. */
        function (t) {
          /* the mark is not drawn before the orbs arrive: it resolves under them as they land, so what
             the four circles do is become the mark rather than fly past one already there */
          mk.style.opacity = String(sg(t, 0.45, 0.66));
          /* the four orbs: in from outside on four lines, each landing on one lobe of the mark */
          var arrive = eo(sg(t, 0.00, 0.55));
          for (var i = 0; i < orbs.length; i++) {
            var ax = (i % 2 ? 1 : -1), ay = (i < 2 ? -1 : 1);
            var far = 2.9 * (1 - arrive);
            var tx = ax * W0 * (0.105 + far), ty = ay * W0 * (0.105 + far);
            orbs[i].style.opacity = String(Math.min(1, sg(t, 0.02, 0.12)) * (1 - sg(t, 0.55, 0.74)));
            orbs[i].style.transform = 'translate(' + Math.round(tx) + 'px,' + Math.round(ty) + 'px) scale(' +
              (0.75 + 0.25 * arrive).toFixed(3) + ')';
          }
          /* the wordmark is set under the mark, then the word is what becomes the ring */
          var n = Math.min(BRAND.length, Math.floor(sg(t, 0.70, 1.35) * (BRAND.length + 0.001)));
          typebox.textContent = BRAND.slice(0, n);
          var collapse = sg(t, 1.45, 1.70);
          typebox.style.opacity = String(sg(t, 0.66, 0.74) * (1 - collapse));
          typebox.style.transform = 'scale(' + (1 - 0.55 * collapse).toFixed(3) + ')';
          typebox.style.letterSpacing = (0.30 - 0.30 * collapse).toFixed(3) + 'em';
          /* the ring takes over from the word at the same place, and then turns for the rest of the
             opening, so the wait after it is never a frozen screen */
          var grow = eio(sg(t, 1.62, 1.84));
          var spin = t * 0.85 * Math.PI * 2;
          spinner.style.opacity = String(sg(t, 1.58, 1.72));
          spinner.style.transform = 'rotate(' + (spin * 57.2958).toFixed(2) + 'deg) scale(' + (0.55 + 0.45 * grow).toFixed(3) + ')';
          var R = W0 * 0.20, ds = W0 * 0.058;
          for (var j = 0; j < SDN; j++) {
            var ang = Math.PI * 2 * j / SDN;
            var dx = Math.cos(ang) * R - ds / 2, dy = Math.sin(ang) * R - ds / 2;
            sdots[j].style.transform = 'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px)';
            /* the tail: each dot dimmer than the one before it, which is what makes a ring of dots read
               as turning rather than as a pattern */
            sdots[j].style.opacity = String(sg(t, 1.60, 1.78) * (0.34 + 0.66 * Math.pow(j / (SDN - 1), 1.35)));
          }
          glow.style.opacity = String(0.55 * sg(t, 0.05, 0.50) + 0.25 * sg(t, 1.75, 2.15));
        },
        /* 11-13: the three motions the shell shipped before the set of ten, kept so the set replaces
           nothing. Same code, same timings, same 1.15 s; they are not the default and a user only sees
           one if the dev cycle is switched on. */
        function (t) {
          /* orbit: a blue ring sweeps in and closes */
          var q = eo(sg(t, 0.16, 1.10));
          var rs = 1.85 - 0.83 * q;
          ring.setAttribute('opacity', String(0.85 * Math.min(1, q * 2.2) * (1 - sg(t, 1.15, 1.70))));
          ring.setAttribute('transform', 'translate(' + RCX + ' ' + RCY + ') scale(' + rs + ') translate(' + (-RCX) + ' ' + (-RCY) + ')');
          glow.style.opacity = String(0.9 * eo(sg(t, 0.30, 1.20)));
          bloom.style.opacity = '0';
          gloss.style.opacity = '0';
        },
        function (t) {
          /* ignite: magenta light rises from below and the mark lights up through itself */
          var p = eo(sg(t, 0.20, 1.25));
          bloom.style.opacity = String(0.95 * p * (1 - sg(t, 1.30, 1.80)));
          bloom.style.transform = 'translateY(' + (H0 * 0.42 * (1 - p)) + 'px)';
          ring.setAttribute('opacity', '0');
          glow.style.opacity = String(0.7 * p);
          gloss.style.opacity = '0';
        },
        function (t) {
          /* fold: the gloss travels across the ribbon */
          var g = sg(t, 0.30, 1.25);
          gloss.style.opacity = (g > 0 && g < 1) ? String(0.85 * Math.sin(Math.PI * g)) : '0';
          gloss.style.backgroundPosition = (200 * g) + '% 0';
          ring.setAttribute('opacity', '0');
          bloom.style.opacity = '0';
          glow.style.opacity = String(0.75 * eo(sg(t, 0.25, 1.20)));
        },
        /* 14 - the same fuse, then two rings turning against each other while it loads: the second
           motion he picked on 2026-12-08 22:30, in his own order - circles fuse, then two turn */
        function (t) {
          mk.style.opacity = String(sg(t, 0.45, 0.66));
          var arrive = eo(sg(t, 0.00, 0.55));
          for (var i = 0; i < orbs.length; i++) {
            var ax = (i % 2 ? 1 : -1), ay = (i < 2 ? -1 : 1);
            var far = 2.9 * (1 - arrive);
            var tx = ax * W0 * (0.105 + far), ty = ay * W0 * (0.105 + far);
            orbs[i].style.opacity = String(Math.min(1, sg(t, 0.02, 0.12)) * (1 - sg(t, 0.55, 0.74)));
            orbs[i].style.transform = 'translate(' + Math.round(tx) + 'px,' + Math.round(ty) + 'px) scale(' +
              (0.75 + 0.25 * arrive).toFixed(3) + ')';
          }
          var n = Math.min(BRAND.length, Math.floor(sg(t, 0.70, 1.35) * (BRAND.length + 0.001)));
          typebox.textContent = BRAND.slice(0, n);
          /* the word clears before the two rings arrive: his motion has the circles fuse and then two
             turn, and the rings sit where the word sits, so both at once read as a collision */
          typebox.style.opacity = String(sg(t, 0.66, 0.74) * (1 - sg(t, 1.28, 1.44)));
          typebox.style.transform = 'scale(1)';
          typebox.style.letterSpacing = '0.30em';
          var on = sg(t, 1.42, 1.60);
          twins[0].style.opacity = String(on);
          twins[1].style.opacity = String(on);
          twins[0].style.transform = 'rotate(' + (t * 150).toFixed(1) + 'deg)';
          twins[1].style.transform = 'rotate(' + (-t * 150).toFixed(1) + 'deg)';
          spinner.style.opacity = '0';
          glow.style.opacity = String(0.55 * sg(t, 0.05, 0.50) + 0.25 * sg(t, 1.55, 1.95));
        },
        /* 15 - the opening he picked, whole: the four circles fuse into the mark, the mark itself turns
           while it loads, the name sets under it, the name becomes the small loading ring, and the two
           rings he chose take over from it and turn against each other to the end. This is the shipped
           opening; 10 and 14 stay in the file as the two halves it was built from. */
        function (t) {
          mk.style.opacity = String(sg(t, 0.45, 0.66));
          var arrive = eo(sg(t, 0.00, 0.55));
          for (var i = 0; i < orbs.length; i++) {
            var ax = (i % 2 ? 1 : -1), ay = (i < 2 ? -1 : 1);
            var far = 2.9 * (1 - arrive);
            var tx = ax * W0 * (0.105 + far), ty = ay * W0 * (0.105 + far);
            orbs[i].style.opacity = String(Math.min(1, sg(t, 0.02, 0.12)) * (1 - sg(t, 0.55, 0.74)));
            orbs[i].style.transform = 'translate(' + Math.round(tx) + 'px,' + Math.round(ty) + 'px) scale(' +
              (0.75 + 0.25 * arrive).toFixed(3) + ')';
          }
          /* the mark turns while it loads. The wrapper is turned, never the mark element: the wrapper is
             this file's single deliberate promotion, so the mark keeps transform:none and no second
             compositor layer is created. A slow steady turn, not a spin. */
          var turn = sg(t, 0.66, 0.95) * 0.30 * Math.PI * 2 * (t - 0.66);
          box.style.transform = 'rotate(' + (turn * 57.2958).toFixed(2) + 'deg)';
          var n = Math.min(BRAND.length, Math.floor(sg(t, 0.75, 1.40) * (BRAND.length + 0.001)));
          typebox.textContent = BRAND.slice(0, n);
          var collapse = sg(t, 1.45, 1.70);
          typebox.style.opacity = String(sg(t, 0.71, 0.79) * (1 - collapse));
          typebox.style.transform = 'scale(' + (1 - 0.55 * collapse).toFixed(3) + ')';
          typebox.style.letterSpacing = (0.30 - 0.30 * collapse).toFixed(3) + 'em';
          /* the word becomes the small loading ring, then the two rings he chose take over from it */
          var grow = eio(sg(t, 1.62, 1.86));
          spinner.style.opacity = String(sg(t, 1.58, 1.72) * (1 - sg(t, 1.80, 1.96)));
          spinner.style.transform = 'rotate(' + (t * 3.2 * 57.2958).toFixed(2) + 'deg) scale(' + (0.55 + 0.45 * grow).toFixed(3) + ')';
          var R = W0 * 0.20, ds = W0 * 0.058;
          for (var j = 0; j < SDN; j++) {
            var ang = Math.PI * 2 * j / SDN;
            sdots[j].style.transform = 'translate(' + (Math.cos(ang) * R - ds / 2).toFixed(1) + 'px,' + (Math.sin(ang) * R - ds / 2).toFixed(1) + 'px)';
            sdots[j].style.opacity = String(sg(t, 1.60, 1.78) * (1 - sg(t, 1.80, 1.96)) * (0.34 + 0.66 * Math.pow(j / (SDN - 1), 1.35)));
          }
          var on = sg(t, 1.88, 2.06);
          /* the pair is the loading indicator once the word is gone, so it carries more size here than
             in entry 14: 0.44 and 0.30 of the mark's width, two clearly different circles */
          for (var ti2 = 0; ti2 < 2; ti2++) {
            var td2 = Math.round(W0 * (ti2 ? 0.30 : 0.44));
            twins[ti2].style.width = td2 + 'px'; twins[ti2].style.height = td2 + 'px';
            twins[ti2].style.margin = Math.round(-td2 / 2) + 'px 0 0 ' + Math.round(-td2 / 2) + 'px';
            twins[ti2].style.opacity = String(on);
          }
          twins[0].style.transform = 'rotate(' + (t * 150).toFixed(1) + 'deg)';
          twins[1].style.transform = 'rotate(' + (-t * 150).toFixed(1) + 'deg)';
          glow.style.opacity = String(0.55 * sg(t, 0.05, 0.50) + 0.25 * sg(t, 1.95, 2.35));
        }
      ];
      /* one opening runs longer than the rest: the ring at the end has to be seen turning, not
         caught on its first frame */
      var DURS = { 10: 3.0, 14: 2.6, 15: 3.6 };
      var styled = false;

      var frames = 0;
      var frame = function (now) {
        if (done) return;
        if (!styled) { styled = true; try { resetLayers(); } catch (e) {} }
        frames++;
        if (!t0) t0 = now;
        var t = (now - t0) / 1000 * SCALE;
        var grow = eio(sg(t, 0.22, 1.20));

        if (STYLES[idx]) STYLES[idx](t);
        if (t >= (DURS[idx] || DUR)) {
          if (!openDone) { openDur = (DURS[idx] || DUR); openingFinished(); }
          /* past its own length the layer is a wait, not a motion: the style's phases have all
             completed, and the spinner carries on turning from its own animation */
          if (done || HOLD) { return; }
        }
        raf = requestAnimationFrame(frame);
      };

      raf = requestAnimationFrame(frame);

      /* Hide rule, 2026-12-07 (the user's decision, relayed by main):
       *   - the mark stays until the app has painted; a slow start keeps its mark, because a
       *     blank fill tells the person the app is broken;
       *   - the 2.5 s ceiling is measured from the app's own paint, not from this screen's start,
       *     so a 3.5 s cold start keeps its mark for 3.5 s;
       *   - an absolute 8 s backstop from this screen's start covers a page that never paints;
       *   - under the floor (650 ms) the mark would flash, so it is held to the floor;
       *   - held past 2.5 s the mark's motion freezes: a settled mark reads as patient, an
       *     animating one reads as stuck. */
      var START = (function () { try { return performance.now(); } catch (e) { return Date.now(); } })();
      var FLOOR = 650, FREEZE_AT = 2500, CEIL = 2500, BACKSTOP = 8000;
      var paintedAt = 0;

      function nowMs() { try { return performance.now(); } catch (e) { return Date.now(); } }

      /* stop the motion and leave the mark at rest: the mark stays, its animation does not */
      function settle() {
        /* a waiting screen that stops moving reads as broken (his words, 2026-12-08 22:24), so the two
           styles that end on a turning ring keep their clock: the ring is the wait */
        if (idx === 10 || idx === 14) { try { glow.style.opacity = '0.85'; } catch (e) {} return; }
        try { cancelAnimationFrame(raf); } catch (e) {}
        try {
          mk.style.transform = 'none';
          mk.style.filter = 'none';
          gloss.style.opacity = '0';
          bloom.style.opacity = '0';
          ring.setAttribute('opacity', '0');
          glow.style.opacity = '0.85';
        } catch (e) {}
      }

      /* The opening owns its own length (2026-12-14, his rule «عايز الافتتاحية كاملة»): the app being
         ready never cuts it short. It ends when the motion has finished AND the app has painted - on a
         fast machine the ring turns for a moment after the motion, on a slow one for as long as it takes,
         which is the Windows boot behaviour rather than a flash. */
      var openDur = 0, openDone = false;
      function openingFinished() {
        if (openDone) return;
        openDone = true;
        maybeFinish();
      }
      function maybeFinish() {
        if (!openDone || !paintedAt) return;
        if (HOLD) return;
        finish();
      }
      /* the app's own paint: the moment its chrome is laid out with real size */
      function painted() {
        if (paintedAt) return;
        paintedAt = nowMs();
        if (paintedAt - START > FREEZE_AT) settle();
        maybeFinish();
        setTimeout(function () { if (!done) finish(); }, Math.max(0, openDur * 1000) + BACKSTOP);
      }

      /* a screen of the app that is actually laid out */
      function shown(id) {
        try {
          var e = document.getElementById(id);
          if (!e || e.classList.contains('hidden')) return false;
          var r = e.getBoundingClientRect();
          return r.width > 8 && r.height > 8;
        } catch (e2) { return false; }
      }

      /* The app has painted when a real screen of it is laid out - not only the desktop. A locked
         session boots to #login, a fresh install to #installer, a shutdown to #off. Recognising
         only the desktop would hold the mark over a screen that is already there, and then
         handOver() would force the desktop and skip the login the person is meant to see. */
      function appUp() {
        try {
          var d = document.getElementById('desktop');
          if (d && !d.classList.contains('hidden')) {
            var b = document.querySelector('#mdock') || document.querySelector('#tbar') || d.firstElementChild;
            if (b) { var r = b.getBoundingClientRect(); if (r.width < 8 || r.height < 8) return false; }
            return true;
          }
          return shown('login') || shown('installer') || shown('off');
        } catch (e) { return false; }
      }

      function anyScreen() {
        try { return desktopShown() || shown('login') || shown('installer') || shown('off'); }
        catch (e) { return false; }
      }
      /* the shell's own up-event: hides on that instant, and makes a deleted report a build failure */
      try {
        window.addEventListener('orion:app-up', function () {
          if (done || paintedAt) return;
          clearInterval(poll); painted();
        }, { once: true });
      } catch (e) {}
      var poll = setInterval(function () {
        if (done) { clearInterval(poll); return; }
        /* the app's own report first: window.__orionUp is set by the shell when a real screen is
           up, so the mark hides on that instant rather than on a guess about the DOM */
        if (window.__orionUp || appUp()) { clearInterval(poll); painted(); }
      }, 60);

      /* still not up at 2.5 s: freeze the mark's motion, keep the mark */
      setTimeout(function () { if (!done && !paintedAt) settle(); }, FREEZE_AT);
      /* the last resort, not pacing: a page that never paints must not hold a mark forever */
      hard = setTimeout(finish, BACKSTOP);
    } catch (err) {
      try { if (root && root.parentNode) root.parentNode.removeChild(root); } catch (e) {}
      try { handOver(); } catch (e) {}
    }
  }

  window.ORBITOpen = { play: play, nextStyle: nextStyle };

  try {
    var cs = document.currentScript;
    if (inWrapper()) {
      hideOwnBoot(true);
      var settled = false;
      var go = function () {
        if (settled) return;
        if (desktopShown()) { settled = true; return; }
        try { if (typeof clearSplash === 'function') clearSplash(); } catch (e) {}
        try { handOver(); } catch (e) {}
        if (desktopShown()) settled = true;
      };
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', go);
      } else { go(); }
      /* the shell's own boot may still be finishing when this script runs, so keep nudging it to the
         desktop until it is there; nothing is drawn in the meantime */
      setTimeout(go, 400); setTimeout(go, 1000); setTimeout(go, 2000);
      try { console.log('[orion] opening skipped: platform splash owns the mark'); } catch (e) {}
    } else if (cs) {
      /* no mark is passed in: the embedded THUMB is the only thing the first frame can draw */
      play({ bg: cs.getAttribute('data-bg') || undefined });
    }
  } catch (e) {}
})();
