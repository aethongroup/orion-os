/* FORGE opening screen - the one screen before the app.
 *
 * FORGE's own mark on FORGE's own dark (#121413) in FORGE's lime (#a3e635).
 * First painted frame = the Android launch drawable: background, mark at 29.6% of the short side,
 * centred, nothing else. Everything else starts invisible.
 *
 * Three styles, a different one on every open (the user's rule, 2026-11-30):
 *   0 strike - a lime bar drops across the mark once and throws sparks
 *   1 sparks - embers rise past the mark and cool
 *   2 heat   - the mark heats up from the bottom, a lime rim closing around it
 *
 * Self-starting from its own script tag (data-bg only; the mark is embedded), no inline call needed.
 */
(function () {
  window.__forgeOpen = 1;   /* tells the page's film not to play: one opening screen, not two */
  var STYLE_KEY = 'forge.open.style';
  var COUNT = 3;
  var LIME = '#a3e635';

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

  function play(o) {
    o = o || {};
    var done = false, root = null, raf = 0, t0 = 0, hard = 0;

    try {
      var calm = false;
      try { calm = matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}

      var idx = (typeof o.style === 'number') ? o.style : nextStyle();
      var mark = o.mark || THUMB;
      var BG = o.bg || '#121413';

      var H0 = Math.round(Math.min(innerWidth, innerHeight) * 0.296);
      var W0 = Math.round(H0 * 310 / 356);
      /* Timing standard: first frame immediate, settled by 0.50, fade 0.70-0.90, gone by 1.15.
         The design clock below keeps its original numbers; WALL scales it so the whole surface
         finishes inside the standard instead of the film running three seconds. */
      var WALL = calm ? 0.90 : 1.15;
      /* Exit rule (standard, 2026-12-07): the mark stays until the app has painted. The 2.5 s ceiling is
         measured from the app's own first paint, not from this overlay's start, so a slow launch keeps its
         mark for as long as it needs. Three guards: a floor so the mark never flashes, a freeze so a mark
         held for seconds looks patient instead of stuck, and an 8 s backstop so a page that never paints
         cannot hold the mark forever. */
      var FLOOR = 0.65;
      var FREEZE_AT = 2.5;
      var CEIL_AFTER_PAINT = 2.5;
      var BACKSTOP = 8.0;
      var DESIGN = 1.95;
      var K = DESIGN / (WALL * 0.78);
      var DUR = DESIGN;

      if (!document.getElementById('forgeOpenKF')) {
        var st = document.createElement('style');
        st.id = 'forgeOpenKF';
        st.textContent = '@keyframes forgeOpenBackstop{0%{opacity:1}96%{opacity:1}100%{opacity:0;visibility:hidden;pointer-events:none}}' +
          '@media (prefers-reduced-motion: reduce){#forgeopen{animation-duration:' + BACKSTOP + 's !important}}';
        document.head.appendChild(st);
      }
      root = document.createElement('div');
      root.id = 'forgeopen';
      root.setAttribute('aria-hidden', 'true');
      root.style.cssText =
        'position:fixed;inset:0;z-index:2147483000;background:' + BG +
        ';overflow:hidden;touch-action:manipulation;opacity:1;will-change:opacity,visibility;pointer-events:none';

      var glow = document.createElement('div');
      glow.style.cssText =
        'position:absolute;left:50%;top:50%;width:' + Math.round(W0 * 3) + 'px;height:' +
        Math.round(W0 * 3) + 'px;margin:' + Math.round(-W0 * 1.5) + 'px 0 0 ' + Math.round(-W0 * 1.5) +
        'px;border-radius:50%;background:radial-gradient(circle,rgba(163,230,53,.20),rgba(163,230,53,.05) 45%,transparent 70%);opacity:0';

      /* the strike bar (style 0): a thin lime line that crosses the mark */
      var bar = document.createElement('div');
      bar.style.cssText =
        'position:absolute;left:0;right:0;top:50%;height:2px;background:linear-gradient(to right,transparent,' +
        LIME + ',transparent);box-shadow:0 0 18px 4px rgba(163,230,53,.55);opacity:0';

      /* the rim (style 2): a lime ring that closes around the mark. SVG, because FORGE's own CSS
         resets border-radius, and an ellipse cannot be flattened by it. */
      var NS = 'http://www.w3.org/2000/svg';
      var svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('viewBox', '0 0 ' + innerWidth + ' ' + innerHeight);
      svg.setAttribute('width', innerWidth);
      svg.setAttribute('height', innerHeight);
      svg.style.cssText = 'position:absolute;inset:0;overflow:visible;pointer-events:none';
      var RCX = innerWidth / 2, RCY = innerHeight / 2;
      var rim = document.createElementNS(NS, 'ellipse');
      rim.setAttribute('cx', RCX); rim.setAttribute('cy', RCY);
      rim.setAttribute('rx', Math.round(W0 * 0.95)); rim.setAttribute('ry', Math.round(H0 * 0.95));
      rim.setAttribute('fill', 'none');
      rim.setAttribute('stroke', LIME);
      rim.setAttribute('stroke-width', 1.6);
      rim.setAttribute('opacity', '0');
      svg.appendChild(rim);

      var box = document.createElement('div');
      box.style.cssText =
        'position:absolute;left:50%;top:50%;width:' + W0 + 'px;height:' + H0 + 'px;margin-top:' + (-H0 / 2) + 'px;margin-left:' + (-W0 / 2) + 'px';

      /* The mark is a plain static image inside the opening layer. No will-change, no transform, no
         filter, no animation on it: a promoted mark gets its own composited layer, and while the main
         thread is busy the compositor paints the cover's fill without it - a blank dark screen that
         looks like a dead app. Motion lives in the glow, bar, rim and sparks, which are decorations
         outside the layer that has to survive a busy main thread. tests/check-open-layer.js asserts it. */
      var mk = document.createElement('div');
      mk.setAttribute('data-fmk', '1');
      mk.style.cssText =
        'position:absolute;inset:0;background:url(' + THUMB + ') center/contain no-repeat;opacity:1';
      box.appendChild(mk);

      /* sparks: eight small embers, placed once, invisible until their moment */
      var sparks = [];
      for (var s = 0; s < 8; s++) {
        var sp = document.createElement('div');
        var sz = 2 + (s % 3);
        sp.style.cssText =
          'position:absolute;left:50%;top:50%;width:' + sz + 'px;height:' + sz + 'px;margin:' + (-sz / 2) +
          'px 0 0 ' + (-sz / 2) + 'px;border-radius:50%;background:' + LIME + ';opacity:0';
        sparks.push(sp);
      }

      root.appendChild(glow);
      root.appendChild(svg);
      root.appendChild(bar);
      for (var k = 0; k < sparks.length; k++) root.appendChild(sparks[k]);
      root.appendChild(box);
      (document.body || document.documentElement).appendChild(root);

      /* Nothing inside the cover may sit on its own compositor layer. A promoted descendant (will-change,
         perspective, preserve-3d) is composited separately, so a busy main thread can paint the cover's
         fill without it - the mark disappears and the screen reads as blank. One layer: fill and mark
         together. The cover root keeps its own single promotion so its fade and hide run on the
         compositor during a stall. Motion stays in the script, painting into that one layer. */
      try {
        var desc = root.querySelectorAll('*');
        for (var d = 0; d < desc.length; d++) {
          var ds = desc[d].style;
          if (ds) { ds.willChange = 'auto'; ds.perspective = 'none'; ds.transformStyle = 'flat'; }
        }
      } catch (e) {}

      /* No fetch for the mark: the layer above is created with the embedded mark already in it, so the
         first frame cannot be a fill waiting on a decode. A call site that hands over a mark path would
         put the fetch back, so tests/check-open-mark.js fails the ship if any call site does. */

      function finish() {
        if (done) return;
        done = true;
        cancelAnimationFrame(raf);
        clearTimeout(hard);
        clearInterval(decideTimer);
        try {
          root.style.opacity = '0';
          /* the node leaves the DOM soon after the fade ends, so the whole surface is gone inside the 1.15 s standard */
          setTimeout(function () {
            try { root.remove(); } catch (e) {}
            if (o.onDone) o.onDone();
          }, 200);
        } catch (e) { if (o.onDone) o.onDone(); }
      }

      /* The opening layer never takes a touch. It is decoration over a live app, not a gate: a first tap
         that lands on it must reach the app underneath, or the person taps once, sees nothing, and
         concludes the app is broken. tests/check-open-timing.js taps a real control in the first second
         and asserts the app reacted. */

      var painted = function () { return !!window.__forgePainted; };
      var exiting = false, paintAt = -1, frozen = false, decideTimer = 0;
      window.__forgeOpenFrames = 0;   /* diagnostic: a starved frame loop is otherwise invisible */

      /* The fade is a CSS transition on a timer. rAF is starved during the Android launch hand-off - the
         WebView produces no frames while the activity hands over - so anything that waits on a frame stalls
         there while timers keep running. Frames may draw; they decide nothing. */
      var beginExit = function () {
        if (exiting || done) return;
        exiting = true;
        try { root.style.animation = 'none'; } catch (e) {}
        try { cancelAnimationFrame(raf); } catch (e) {}
        try { root.style.transition = 'opacity 0.20s linear'; root.style.opacity = '0'; } catch (e) {}
        clearTimeout(hard);
        hard = setTimeout(finish, 260);
      };

      /* The decision runs on an interval for the same reason. The app's own report is the first path; the
         poll of that report is the second, so a missed event still hides the screen. */
      var decide = function () {
        if (done || exiting) return;
        var tw = (performance.now() - t0) / 1000;
        if (painted() && paintAt < 0) paintAt = tw;
        if ((painted() && tw >= FLOOR) || (paintAt >= 0 && tw >= paintAt + CEIL_AFTER_PAINT) || tw >= BACKSTOP) beginExit();
      };

      var frame = function (now) {
        if (done) return;
        window.__forgeOpenFrames++;
        if (!t0) t0 = now;
        var tw = (now - t0) / 1000;
        if (tw >= FREEZE_AT) frozen = true;
        var vt = frozen ? Math.min(tw, FREEZE_AT) : tw;   /* motion settles, the mark stays */
        var t = vt * K;
        /* The mark's growth is drawn by sizing its box, not by transforming it. A scale on the mark puts it
           on its own compositor layer, and a busy main thread then paints the fill without it. Sizing is
           layout plus paint into the cover's single layer, so the look is the settled one and nothing
           promotes. */
        var grow = eio(sg(tw, 0.05, 0.50));
        var Sz = 1 + 0.34 * grow;
        var sw = Math.round(W0 * Sz), sh = Math.round(H0 * Sz);
        box.style.width = sw + 'px'; box.style.height = sh + 'px';
        box.style.marginLeft = (-sw / 2) + 'px'; box.style.marginTop = (-sh / 2) + 'px';
        glow.style.opacity = 0.95 * eo(sg(tw, 0.08, 0.52));

        if (idx === 0) {
          /* strike: the bar drops through the mark, then the embers fly */
          var d = eo(sg(t, 0.26, 0.72));
          bar.style.opacity = d > 0 && d < 1 ? String(1 - 0.35 * d) : '0';
          bar.style.transform = 'translateY(' + (-H0 * 1.1 + d * H0 * 2.2) + 'px)';
          rim.setAttribute('opacity', '0');
          for (var i = 0; i < sparks.length; i++) {
            var q = sg(t, 0.55 + i * 0.05, 1.25 + i * 0.05);
            var ang = (i / sparks.length) * Math.PI * 2;
            var rr = 20 + q * (W0 * 0.9);
            sparks[i].style.opacity = (q > 0 && q < 1) ? String(0.95 * (1 - q)) : '0';
            sparks[i].style.transform = 'translate(' + (Math.cos(ang) * rr) + 'px,' + (Math.sin(ang) * rr) + 'px)';
          }
        } else if (idx === 1) {
          /* sparks: embers rise past the mark and cool */
          bar.style.opacity = 0;
          rim.setAttribute('opacity', '0');
          for (var j = 0; j < sparks.length; j++) {
            var p = sg(t, 0.30 + j * 0.06, 1.35 + j * 0.06);
            var dx = ((j % 4) - 1.5) * W0 * 0.30;
            var dy = H0 * 0.55 - p * H0 * 1.9;
            sparks[j].style.opacity = (p > 0 && p < 1) ? String(0.95 * (1 - p)) : '0';
            sparks[j].style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
          }
        } else {
          /* heat: the rim closes and the mark warms from the bottom */
          bar.style.opacity = 0;
          var h = eo(sg(t, 0.28, 1.10));
          rim.setAttribute('opacity', String(0.8 * eo(sg(t, 0.28, 1.10)) * (1 - sg(t, 1.30, 1.80))));
          var rs = 1.55 - 0.55 * h;
          rim.setAttribute('transform', 'translate(' + RCX + ' ' + RCY + ') scale(' + rs + ') translate(' + (-RCX) + ' ' + (-RCY) + ')');
          for (var m = 0; m < sparks.length; m++) sparks[m].style.opacity = '0';
        }

        raf = requestAnimationFrame(frame);
      };

      /* The clock starts when the surface is actually visible, not when it is built. While the
         document is hidden the animation is not started and the 4s ceiling is not armed at all, so a
         cold start behind a hidden window cannot burn the opening screen before anyone sees it. */
      var startClock = function () {
        if (document.visibilityState === 'hidden') {
          document.addEventListener('visibilitychange', function once() {
            if (document.visibilityState === 'hidden') return;
            document.removeEventListener('visibilitychange', once);
            startClock();
          });
          return;
        }
        /* The surface leaves on a CSS animation, not on a timer: if the main thread is blocked while the
           shell loads, a timer never runs and the screen would sit there for seconds. Opacity runs on the
           compositor and visibility is stepped in the same animation, so the screen goes even with no JS.
           It is attached here, on the first visible frame, so a hidden tab cannot burn it in the background. */
        /* The animation here is the 8 s backstop, not the exit: it holds the mark and removes it only if
           nothing else did. The exit itself is paint-driven in frame(), which cancels this animation the
           moment the fade starts. */
        t0 = performance.now();
        root.style.animation = 'forgeOpenBackstop ' + BACKSTOP + 's linear forwards';
        raf = requestAnimationFrame(frame);
        decideTimer = setInterval(decide, 60);
        hard = setTimeout(finish, Math.round(BACKSTOP * 1000) + 400);
      };
      startClock();
    } catch (err) {
      try { if (root && root.parentNode) root.parentNode.removeChild(root); } catch (e) {}
      if (o.onDone) { try { o.onDone(); } catch (e) {} }
    }
  }

  window.FORGEOpen = { play: play, nextStyle: nextStyle };

  try {
    var cs = document.currentScript;
    /* Self-starts from this file, not from an attribute: the overlay no longer takes a mark path, so a
       call site cannot reintroduce the fetch by passing one. */
    if (cs && /forge-open\.js/.test(cs.getAttribute('src') || '')) {
      play({ bg: cs.getAttribute('data-bg') || undefined });
    }
  } catch (e) {}
})();
