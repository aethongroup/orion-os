/* ORION opening screen - the one screen before ORION.
 *
 * ORION's own mark - the four-circle tile he sent, the same image as the app icon - on ORION's own dark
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
      if (navigator.userAgent && navigator.userAgent.indexOf('ORION-Android/') >= 0) return true;
      if (window.ORION_HOST && typeof window.ORION_HOST.insets === 'function') return true;
    } catch (e) {}
    return false;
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
