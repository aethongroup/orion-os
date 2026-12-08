/* ORION opening screen - the one screen before ORION.
 *
 * ORION's own mark (the twisted ribbon loop, blue through violet to magenta) on ORION's own dark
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
 * It also owns ORION's own boot: the shell's BIOS lines and its old splash panel are hidden, and
 * when this screen clears it hands straight to the desktop (or the installer) instead of running a
 * second boot screen behind it.
 *
 * Self-starting from its own script tag (data-mark / data-bg), no inline call needed.
 */
(function () {
  var STYLE_KEY = 'orion.open.style';
  var COUNT = 3;
  var AC1 = '#4c8dff';
  var AC2 = '#bf11f3';

  var THUMB = 'data:image/webp;base64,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';

  function nextStyle() {
    var last = -1;
    try {
      var v = parseInt(localStorage.getItem(STYLE_KEY), 10);
      if (v >= 0 && v < COUNT) last = v;
    } catch (e) {}
    var i = last < 0 ? Math.floor(Math.random() * COUNT) : (last + 1) % COUNT;
    try { localStorage.setItem(STYLE_KEY, String(i)); } catch (e) {}
    return i;
  }

  var cl = function (v, a, b) { return v < a ? a : (v > b ? b : v); };
  var sg = function (t, a, b) { return cl((t - a) / (b - a), 0, 1); };
  var eo = function (x) { return 1 - Math.pow(1 - x, 3); };
  var eio = function (x) { return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };

  /* ORION's own boot is replaced, not stacked under this screen: hide its terminal and splash panel,
     and when this screen is done, take the shell to where its boot would have ended. */
  function hideOwnBoot() {
    try {
      var st = document.createElement('style');
      st.id = 'orion-open-boot';
      st.textContent =
        '#boot .bios,#boot .splash,#boot .skip{display:none!important}' +
        '#boot{background:#07090f!important}';
      (document.head || document.documentElement).appendChild(st);
    } catch (e) {}
  }

  function desktopShown() {
    try {
      var d = document.getElementById('desktop');
      return !!(d && !d.classList.contains('hidden'));
    } catch (e) { return false; }
  }

  /* ORION's own boot, fast-forwarded through its own skip path: a press on its boot screen sets its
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
      var mark = o.mark;
      if (!mark) { /* the mark the static splash already painted: same bytes, no second fetch */
        var st = document.getElementById('orionopen-static');
        var im = st && st.querySelector('img');
        mark = (im && im.src) || 'orion-mark.png';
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
      ring.setAttribute('stroke-width', 1.4);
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
        try {
          root.style.animation = 'ae-splash-fade .20s linear 0s forwards,ae-splash-hide .20s linear 0s forwards';
        } catch (e) { try { root.style.opacity = '0'; } catch (e2) {} }
        setTimeout(function () { try { root.remove(); } catch (e) {} }, 320);
      }

      var frames = 0;
      var frame = function (now) {
        if (done) return;
        frames++;
        if (!t0) t0 = now;
        var t = (now - t0) / 1000;
        var grow = eio(sg(t, 0.22, 1.20));

        if (idx === 0) {
          /* orbit: a blue ring sweeps in and closes, the mark turns to face the viewer */
          var q = eo(sg(t, 0.16, 1.10));
          var rs = 1.85 - 0.83 * q;
          ring.setAttribute('opacity', String(0.85 * Math.min(1, q * 2.2) * (1 - sg(t, 1.15, 1.70))));
          ring.setAttribute('transform', 'translate(' + RCX + ' ' + RCY + ') scale(' + rs + ') translate(' + (-RCX) + ' ' + (-RCY) + ')');
          /* the mark itself is never transformed or filtered: a per-frame 3D transform or filter
             promotes it onto its own compositor layer, and during a busy main thread the compositor
             paints the cover's fill without it. The motion lives in the ring, glow, bloom and gloss. */
          glow.style.opacity = String(0.9 * eo(sg(t, 0.30, 1.20)));
          bloom.style.opacity = '0';
          gloss.style.opacity = '0';
        } else if (idx === 1) {
          /* ignite: magenta light rises from below and the mark lights up through itself */
          var p = eo(sg(t, 0.20, 1.25));
          bloom.style.opacity = String(0.95 * p * (1 - sg(t, 1.30, 1.80)));
          bloom.style.transform = 'translateY(' + (H0 * 0.42 * (1 - p)) + 'px)';
          /* mark static here too: the bloom carries the light, the mark only receives it */
          ring.setAttribute('opacity', '0');
          glow.style.opacity = String(0.7 * p);
          gloss.style.opacity = '0';
        } else {
          /* fold: the ribbon tumbles a full turn while the gloss travels across it */
          var f = eio(sg(t, 0.10, 1.30));
          /* no tumble on the mark: the gloss travelling across it is the motion */
          var g = sg(t, 0.30, 1.25);
          gloss.style.opacity = (g > 0 && g < 1) ? String(0.85 * Math.sin(Math.PI * g)) : '0';
          gloss.style.backgroundPosition = (200 * g) + '% 0';
          ring.setAttribute('opacity', '0');
          bloom.style.opacity = '0';
          glow.style.opacity = String(0.75 * eo(sg(t, 0.25, 1.20)));
        }
        if (t >= DUR) { return; }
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

      /* the app's own paint: the moment its chrome is laid out with real size */
      function painted() {
        if (paintedAt) return;
        paintedAt = nowMs();
        if (paintedAt - START > FREEZE_AT) settle();
        var wait = Math.max(0, START + FLOOR - paintedAt);
        setTimeout(finish, wait);
        setTimeout(function () { if (!done) finish(); }, wait + CEIL);   /* belt: never linger past the ceiling */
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

  window.ORIONOpen = { play: play, nextStyle: nextStyle };

  try {
    var cs = document.currentScript;
    if (cs) {
      /* no mark is passed in: the embedded THUMB is the only thing the first frame can draw */
      play({ bg: cs.getAttribute('data-bg') || undefined });
    }
  } catch (e) {}
})();
