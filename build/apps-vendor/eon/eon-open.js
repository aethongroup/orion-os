/* EON opening screen - the one screen before the app.
 *
 * EON's own mark on EON's own night (#030c1b) with EON's cyan (#70e0f0 / #22d3ee).
 * Nothing borrowed: no shared overlay, no film, no first-run dialog.
 *
 * First painted frame = the Android launch drawable: background #030c1b, the same mark at the same size in
 * dp, centred, every ring and beam still invisible. On Android the size is fixed to the platform splash; on a
 * desktop window, which has no platform splash to agree with, it scales with the window inside a clamp.
 *
 * Three styles, a different one on every open (the user's rule, 2026-11-30):
 *   0 orbit - two thin rings turn around the mark in opposite directions
 *   1 pulse - rings leave the mark outward and fade, like a heartbeat
 *   2 beam  - a light beam opens behind the mark and the mark lifts into it
 *
 * Self-starting from its own script tag (data-bg only: the mark is embedded, never fetched), so no
 * inline call is needed.
 */
(function () {
  var STYLE_KEY = 'eon.open.style';
  var COUNT = 3;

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

  var started = false;
  function play(o) {
    if (started) return;
    started = true;
    o = o || {};
    var done = false, root = null, raf = 0, t0 = 0, hard = 0, poll = 0, prevOverflow = '';

    try {
      var calm = false;
      try { calm = matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}

      var idx = (typeof o.style === 'number') ? o.style : nextStyle();
      var BG = o.bg || '#030c1b';

      /* Two numbers for two different constraints. Neither is a copy of the other.
         MARK_H_ANDROID_DP: on Android the platform splash is drawn on a fixed 288 dp canvas, so the app has to
           draw the mark at exactly this many dp for the hand-over to be invisible on any screen. The splash
           bitmaps are generated from this line (tools/make-splash-marks.py), so this is the only place it is
           written.
         DESKTOP_MARK_*: on a desktop window nothing has to agree with the mark, so it scales with the window -
           a share of the short side, clamped so it is never a speck on a small window or a billboard on a
           large one. This is the only surface that scales, and it is deliberately independent of the Android
           number above. */
      var MARK_H_ANDROID_DP = 106.56;
      var DESKTOP_MARK_FRACTION = 0.15, DESKTOP_MARK_MIN_PX = 140, DESKTOP_MARK_MAX_PX = 260;
      var ON_ANDROID = /Android/i.test(navigator.userAgent || '') || !!window.eonAndroid;
      var H0 = ON_ANDROID ? MARK_H_ANDROID_DP : Math.round(Math.min(DESKTOP_MARK_MAX_PX,
        Math.max(DESKTOP_MARK_MIN_PX, Math.min(innerWidth, innerHeight) * DESKTOP_MARK_FRACTION)));
      var W0 = H0 * 303 / 337;
      var DUR = calm ? 0.60 : 0.90;   /* fade completes here */
      var GONE = calm ? 0.80 : 1.15;  /* the overlay is removed here, so the app is up by 1.15s */
      var SPEED = 1.95 / 1.15;        /* the motion windows were authored for a 1.95s screen */

      /* the overlay is fixed to the window: suppress the document scrollbar while it is up so a
         desktop window does not shift the mark 7px left, then release it in finish() */
      try {
        prevOverflow = document.documentElement.style.overflow;
        document.documentElement.style.overflow = 'hidden';
      } catch (e) {}
      try {
        if (!document.getElementById('eonopenCSS')) {
          var st = document.createElement('style'); st.id = 'eonopenCSS';
          st.textContent = '@keyframes eonopen-out{0%,97%{opacity:1;visibility:visible}100%{opacity:0;visibility:hidden;pointer-events:none}';
          (document.head || document.documentElement).appendChild(st);
        }
      } catch (e) {}
      /* The opening screen already exists in index.html, painted by splash.css before the app mounts.
         Adopt that node: creating a second one would paint a fresh overlay over the first and the
         hand-over would be visible as a flash. */
      root = document.getElementById('eonopen');
      if (!root) {
        root = document.createElement('div');
        root.id = 'eonopen';
        root.setAttribute('aria-hidden', 'true');
      }
      root.style.cssText =
        /* the mark stays in the cover's own background after the script adopts the node: the film's
           mark is motion on top of it, never the only place the mark exists, so a stall can never show
           a fill with nothing in it */
        'position:fixed;inset:0;z-index:2147483000;background:' + BG + ' url(' + THUMB + ') center/126px 140px no-repeat' +
        ';overflow:hidden;touch-action:manipulation;opacity:1;will-change:opacity;pointer-events:none;' +
        'animation:eonopen-out 8s linear forwards';

      var NS = 'http://www.w3.org/2000/svg';
      var svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('viewBox', '0 0 ' + innerWidth + ' ' + innerHeight);
      svg.setAttribute('width', innerWidth);
      svg.setAttribute('height', innerHeight);
      svg.style.cssText = 'position:absolute;inset:0;overflow:visible;pointer-events:none';
      var cx = innerWidth / 2, cy = innerHeight / 2;

      /* the beam (style 2) sits behind the mark */
      var beam = document.createElement('div');
      beam.style.cssText =
        'position:absolute;left:50%;top:50%;width:' + Math.round(W0 * 0.5) + 'px;height:' +
        Math.round(innerHeight * 1.2) + 'px;margin:' + Math.round(-innerHeight * 0.6) + 'px 0 0 ' +
        Math.round(-W0 * 0.25) + 'px;background:linear-gradient(to bottom,transparent,rgba(112,224,240,.30) 35%,rgba(112,224,240,.55) 50%,rgba(112,224,240,.30) 65%,transparent);filter:blur(14px);opacity:0;transform:scaleX(.2)';

      var glow = document.createElement('div');
      glow.style.cssText =
        'position:absolute;left:50%;top:50%;width:' + Math.round(W0 * 3) + 'px;height:' +
        Math.round(W0 * 3) + 'px;margin:' + Math.round(-W0 * 1.5) + 'px 0 0 ' + Math.round(-W0 * 1.5) +
        'px;border-radius:50%;background:radial-gradient(circle,rgba(112,224,240,.20),rgba(34,211,238,.05) 45%,transparent 70%);opacity:0';

      var box = document.createElement('div');
      box.style.cssText =
        'position:absolute;left:50%;top:50%;width:' + W0 + 'px;height:' + H0 + 'px;margin:' +
        (-H0 / 2) + 'px 0 0 ' + (-W0 / 2) + 'px';

      /* The mark here is motion, not the guarantee. Promoting it (will-change:transform) let the
         compositor paint the cover's fill without it while the main thread was busy - a blank dark
         screen for seconds over an app that had already painted. The cover's own background carries
         the static mark (#eonopen in index.html), so the frame a person sees first never depends on
         this element existing or on any compositor decision about it. */
      var mk = document.createElement('div');
      mk.style.cssText =
        'position:absolute;inset:0;background:url(' + THUMB + ') center/contain no-repeat;opacity:1;' +
        'transform-origin:50% 50%';
      box.appendChild(mk);

      /* rings: two for orbit (style 0), three for pulse (style 1) */
      var rings = [];
      function ring(rx, ry, col, w) {
        var e = document.createElementNS(NS, 'ellipse');
        e.setAttribute('cx', cx); e.setAttribute('cy', cy);
        e.setAttribute('rx', rx); e.setAttribute('ry', ry);
        e.setAttribute('fill', 'none');
        e.setAttribute('stroke', col);
        e.setAttribute('stroke-width', w);
        e.setAttribute('opacity', '0');
        svg.appendChild(e);
        return e;
      }
      if (idx === 0) {
        rings.push(ring(W0 * 1.35, W0 * 0.62, '#70e0f0', 1.6));
        rings.push(ring(W0 * 0.78, W0 * 1.5, 'rgba(34,211,238,.55)', 1.2));
      } else if (idx === 1) {
        rings.push(ring(W0 * 0.62, W0 * 0.62, '#70e0f0', 1.6));
        rings.push(ring(W0 * 0.62, W0 * 0.62, '#70e0f0', 1.4));
        rings.push(ring(W0 * 0.62, W0 * 0.62, '#70e0f0', 1.2));
      }

      root.appendChild(beam);
      root.appendChild(glow);
      root.appendChild(svg);
      root.appendChild(box);
      (document.body || document.documentElement).appendChild(root);
      /* kept after it leaves: a resume raises this same node rather than building a second cover */
      EONApi.root = root;
      /* Nothing inside the cover may sit on its own compositor layer. A promoted descendant lets the
         compositor paint the cover's fill without it while the main thread is busy, which reads as a
         blank dark screen over an app that had already painted - the fault nine products shipped.
         The cover root keeps its own promotion: that is what lets its fade and hide run on the
         compositor during a stall. The mark is in the cover's own background, so the first frame does
         not depend on anything inside it. */
      (function stripPromotion(){
        var all = root.querySelectorAll('*');
        for (var i = 0; i < all.length; i++) {
          var st = all[i].style;
          if (!st) continue;
          st.willChange = 'auto';
          st.perspective = 'none';
          st.transformStyle = 'flat';
        }
      })();

      function finish(reason) {
        if (done) return;
        /* the up-marker survives the cover hiding: once the app has reported paint, a resume must say so */
        try { if (window.__eonAppUpAt) EONApi.painted = true; } catch (e) {}
        try {
          window.__eonOpenState = {
            startedAt: Math.round(EONApi.startedAt || 0),
            endedAt: Math.round(performance.now()),
            endedBy: reason || 'unknown',
            markFrozen: !!EONApi.frozen,
            frames: frames
          };
        } catch (e) {}
        done = true;
        cancelAnimationFrame(raf);
        clearTimeout(hard);
        if (poll) { clearInterval(poll); poll = 0; }
        try {
          /* the exit: the frame loop has eased the opacity, and this short fade finishes it the moment the
             app reports it has painted, so the opening never lingers as a second screen. No tap path exists:
             the layer is pointer-events:none for its whole life and can never take the first click. */
          root.style.transition = 'opacity .25s ease';
          root.style.opacity = '0';
          root.style.visibility = 'hidden';
          setTimeout(function () {
            try { root.remove(); } catch (e) {}
            try { document.documentElement.style.overflow = prevOverflow || ''; } catch (e) {}
            if (o.onDone) o.onDone();
          }, 270);
        } catch (e) { if (o.onDone) o.onDone(); }
      }

      /* Resume. The Android wrapper calls this when the app returns to the foreground and the page has
         not reported its first paint. It raises the SAME cover node - the one already built, with the
         cover's own fill and the mark static in its background - and the normal ready path takes it down
         when the app reports painted. Nothing here waits on a frame: the paint watch is a timer, the
         same one that owns the leave. */
      function recover() {
        if (!root) return 'gone';
        if (EONApi.painted) return 'gone';
        /* the cover can be in two states when a resume arrives: still in the document but hidden by the
           8 s inline animation, or already taken out. Both end the same way - the same node, made visible
           again - because a second cover built here would be a second look. */
        done = false;
        EONApi.frozen = false;
        try {
          root.style.transition = 'none';
          root.style.animation = 'none';
          root.style.opacity = '1';
          root.style.visibility = 'visible';
          document.documentElement.style.overflow = 'hidden';
          if (!root.isConnected) (document.body || document.documentElement).appendChild(root);
        } catch (e) { return 'gone'; }
        clearTimeout(hard);
        hard = setTimeout(function () { finish('backstop'); }, 8000);
        if (poll) { clearInterval(poll); poll = 0; }
        poll = setInterval(function () {
          if (done) return;
          try { if (window.__eonAppUpAt) { clearInterval(poll); poll = 0; ready(); } } catch (e) {}
        }, 120);
        return 'up';
      }
      recoverFn = recover;

      /* no tap-to-dismiss: an opening layer that takes the first click makes a working app look broken,
         and the layer is decoration over a live app, not a gate. Touches pass through it. */

      var frames = 0;
      var frame = function (now) {
        if (done) return;
        frames++;
        /* the clock starts when the surface is actually visible, never at construction: a packaged
           window can be painted while still hidden, and a ceiling armed then could fire before the
           window is ever shown */
        if (!t0) {
          try { if (document.visibilityState === 'hidden') { raf = requestAnimationFrame(frame); return; } } catch (e) {}
          t0 = now;
          clearTimeout(hard);
            }
        var t = (now - t0) / 1000;
        var fade = 1 - sg(t, calm ? 0.40 : 0.70, DUR);
        var ta = t * SPEED;
        var grow = eio(sg(ta, 0.30, 1.15));
        var S = 1 + 0.34 * grow;

        /* the box carries the mark, so it stays static: scaling it moves the mark through a promoted
           ancestor, and no amount of clearing will-change fixes that. The glow and the beam below are
           decorations and may move freely. */
        glow.style.opacity = 0.95 * eo(sg(ta, 0.34, 1.15));

        if (idx === 0) {
          /* orbit: the rings turn, one clockwise, one against it */
          var a = eo(sg(ta, 0.32, 1.10));
          rings[0].setAttribute('opacity', a > 0 ? String(0.85 * (1 - sg(ta, 1.30, 1.80))) : '0');
          rings[0].setAttribute('transform', 'rotate(' + (a * 46) + ' ' + cx + ' ' + cy + ')');
          rings[1].setAttribute('opacity', a > 0 ? String(0.55 * (1 - sg(ta, 1.30, 1.80))) : '0');
          rings[1].setAttribute('transform', 'rotate(' + (-a * 34) + ' ' + cx + ' ' + cy + ')');
          mk.style.transform = 'none';
          beam.style.opacity = 0;
        } else if (idx === 1) {
          /* pulse: three rings leave the mark, staggered */
          for (var k = 0; k < 3; k++) {
            var q = sg(ta, 0.34 + k * 0.22, 1.05 + k * 0.22);
            var sc = 0.75 + q * 1.35;
            rings[k].setAttribute('opacity', (q > 0 && q < 1) ? String(0.8 * (1 - q)) : '0');
            rings[k].setAttribute('transform', 'translate(' + cx + ' ' + cy + ') scale(' + sc + ') translate(' + (-cx) + ' ' + (-cy) + ')');
          }
          mk.style.transform = 'none';
          beam.style.opacity = 0;
        } else {
          /* beam: a light column opens behind the mark and the mark rises into it */
          var b = eio(sg(ta, 0.38, 1.15));
          beam.style.opacity = String(0.9 * eo(sg(ta, 0.38, 1.15)) * (1 - sg(ta, 1.25, 1.80)));
          beam.style.transform = 'scaleX(' + (0.2 + 0.9 * b) + ')';
          mk.style.transform = 'none';
        }

        /* the screen ends when the app reports its first paint (EONOpen.ready) or on a tap. If the app
           has not painted by 2.5 s the motion freezes and the settled mark stays: a mark still moving at
           four seconds reads as stuck. The 8 s CSS animation is the only thing that ends it after that,
           and it is a last resort for a page that never paints at all. */
        if (t >= 2.5) { EONApi.frozen = true; return; }
        raf = requestAnimationFrame(frame);
      };

      raf = requestAnimationFrame(frame);
      hard = setTimeout(function () { finish('backstop'); }, 8000);
      /* second path, and it is a timer on purpose: a missed report must still hide the screen. During the
         Android hand-off the WebView can stop producing frames, so nothing about hiding may wait on one.
         The poll asks for the app's own report and goes through ready(), so the floor still applies. */
      poll = setInterval(function () {
        if (done) return;
        try { if (window.__eonAppUpAt) { clearInterval(poll); poll = 0; ready(); } } catch (e) {}
      }, 120);
      EONApi.finish = finish;
      try { EONApi.startedAt = performance.now(); } catch (e) {}
    } catch (err) {
      try { if (root && root.parentNode) root.parentNode.removeChild(root); } catch (e) {}
      if (o.onDone) { try { o.onDone(); } catch (e) {} }
    }
  }

  var EONApi = {};
  var recoverFn = null;
  /* The page's own answer on resume, in the one shape the wrapper's gate reads. It asks the cover what it
     did rather than asserting, so a line that says cover=up means a cover is actually up. */
  function reportResume() {
    var cover = 'gone';
    try { cover = recoverFn ? recoverFn() : 'gone'; } catch (e) { cover = 'gone'; }
    /* current state, not a cleared marker: the app's own report is the authority on painted, and hidden is
       derived from the same reading as vis so the two can never contradict each other */
    var vis = document.visibilityState || 'unknown';
    var painted = (EONApi.painted || window.__eonAppUpAt) ? '1' : '0';
    var line = 'after resume vis=' + vis +
      ' hidden=' + (vis === 'hidden' ? 'true' : 'false') +
      ' cover=' + cover + ' painted=' + painted;
    try {
      if (window.eonAndroid && window.eonAndroid.mark) {
        window.eonAndroid.mark(line);
        /* what is in front, straight from the wrapper, in the same key=value shape: a gate parses this and
           fails when cur=unknown, instead of measuring whatever happens to be on screen */
        if (window.eonAndroid.focus) {
          var f = window.eonAndroid.focus();
          if (f) window.eonAndroid.mark(f);
        }
      }
    } catch (e) {}
    return line;
  }
  try {
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') { try { reportResume(); } catch (e) {} }
    });
  } catch (e) {}
  /* the app calls this from its first painted frame. The screen leaves then, except that it never
     leaves before MIN_MS of mark: a fast device would otherwise flash the mark for a quarter second,
     which reads as a glitch rather than an opening. A slow device hides it immediately. */
  function ready() {
    try {
      EONApi.painted = true;
      var MIN_MS = 700;
      var left = EONApi.startedAt ? (MIN_MS - (performance.now() - EONApi.startedAt)) : 0;
      if (left > 0) setTimeout(function () { try { if (EONApi.finish) EONApi.finish('app-ready'); } catch (e) {} }, left);
      else if (EONApi.finish) EONApi.finish('app-ready');
    } catch (e) {}
  }
  window.EONOpen = {
    play: play, nextStyle: nextStyle, ready: ready,
    recover: function () { try { return recoverFn ? recoverFn() : 'gone'; } catch (e) { return 'gone'; } },
    reportResume: reportResume
  };

  try {
    var cs = document.currentScript;
    /* the mark is embedded in this file and is the only thing the first frame can draw; a mark path
       here would reintroduce a fetch and a decode race, so the tag cannot pass one */
    if (cs) play({ bg: cs.getAttribute('data-bg') || undefined });  } catch (e) {}
})();
