/* LUCID opening screen — the one screen between the launcher and the app.
 *
 * One screen, then the app. Nothing else plays before LUCID: no welcome panel, no second overlay,
 * no white frame. The first frame of this screen is the same picture as the Android launch drawable
 * (res/drawable-port-xxhdpi/splash.png): flat #06060d, the LUCID orb dead centre at 29.6% of the
 * short side, fully opaque. The native splash therefore hands over to this frame with no cut, and
 * the motion starts from that settled still — the mark never blinks out and comes back.
 *
 * LUCID's own identity, not a shared one: the orb is the mark, the palette is LUCID's violet
 * #7C5CFF with its cyan rim, and the motion is LUCID's aurora — the glow blooms behind the orb
 * while it grows, the orbit rings travel out, and a light sweep crosses the orb at the end.
 *
 * Three motion styles, rotated on every open (rise, pulse, tilt) — the user's choice, 2026-11-30:
 * "احنا نعمل التلاتة كل مرة تتغير".
 *
 * When it goes: when LUCID's own chrome is in the frame, not on a timer and not on a paint entry.
 * Two earlier versions of this rule were both wrong in the same direction. A fixed 0.9s fade meant
 * a slow phone showed a black window while the page loaded. A paint signal (first-contentful-paint,
 * then an Element Timing entry on #app) meant the overlay could hide on a paint the renderer
 * recorded for a box before anything reached the screen: on an Android WebView the mark left and
 * four empty frames followed. So the app now says when it is built (app.js sets data-lucid-ready
 * after its first render), and the chrome that means "LUCID is up" - the model chip and the
 * composer - has to be laid out, visible and survive several presented frames after that. The 2.5s
 * ceiling stays, so a page that never gets there cannot hold the mark forever. One tap skips it;
 * any error removes it.
 *
 * It keeps moving under prefers-reduced-motion by design (standing rule), but it is shorter there.
 */
(function () {
  var STYLE_KEY = 'lucid.open.style';
  var COUNT = 3;

  /* The mark, inline, generated from lucid-web/lucid-ball.webp by tools/make-open-mark.py - do not
     hand-edit the blob. It is assigned in the statement that creates the mark layer, so the very
     first frame of the overlay carries it; a background assigned inside a load or decode callback
     leaves the layer blank until the callback runs, which is the fault this replaced.
     320px, and the size is a measurement, not a preference: the mark is ~486 device px on a 360px
     phone at DPR 3, where a 320 and a 512 source are the same picture to the eye, and 320 costs
     12KB of base64 against 28KB on the path that blocks the first paint. Raising it buys nothing
     and costs every user a slower first frame. */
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

  var current = null;

  function play(o) {
    o = o || {};
    var done = false, root = null, raf = 0, t0 = 0, hard = 0;

    try {
      var calm = false;
      try { calm = matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}

      var idx = (typeof o.style === 'number') ? o.style : nextStyle();
      var BG = '#06060d';

      /* Geometry: the size the platform splash draws the mark, not a fraction of the screen.
         Android 12+ draws the splash icon inside a fixed 288dp box and splash_icon.png is 0.400 ink
         inside it, so the mark is 115dp on every device; below Android 12 the starting window is a
         layer-list that draws splash_mark.png at its intrinsic 107dp. Both are constants, and the
         activity's own window background uses the same two numbers (MainActivity.SPLASH_BOX_DP and
         SPLASH_ICON_INK). Measured on an API 34 emulator, 412dp wide: the splash drew the mark at
         114.0dp while this overlay drew it at 122.0dp, and the hand-over stepped by 8dp before the
         mark grew 1.52x. A browser and the desktop shell have no splash to match, so there the
         fraction of the short side still decides. */
      var SPLASH_DP = (function () {
        var ua = '';
        try { ua = navigator.userAgent || ''; } catch (e) {}
        var m = /Android\s+(\d+)/i.exec(ua);
        if (!m) return 0;
        return Number(m[1]) >= 12 ? Math.round(288 * 0.400) : Math.round(320 / 3);
      })();
      var S0 = SPLASH_DP || Math.round(Math.min(innerWidth, innerHeight) * 0.296);
      var S1 = Math.round(S0 * 1.52);
      var DUR = calm ? 1.05 : 1.15;   /* the mark's motion settles here, then it holds still */
      /* The mark stays until the app has painted. It is not on a clock: a 3.5 s cold launch keeps
         its mark for 3.5 s, because the mark is what tells the person the app is coming and a blank
         fill tells them it is broken. Three numbers bound it:
           FREEZE   the motion settles here and holds still - a mark still moving at four seconds
                    looks stuck, a mark that has settled looks patient
           FLOOR    a launch whose app paints inside this must not flash the mark away
           BACKSTOP the only timer that can take the mark down, for a page that never paints */
      var FREEZE = 2.5, FLOOR = 0.65, BACKSTOP = 8.0;

      root = document.createElement('div');

      try {

        if (!document.getElementById('ae-splash-css')) {

          var st = document.createElement('style'); st.id = 'ae-splash-css';

          st.textContent = '@keyframes ae-splash-out{0%{opacity:1}100%{opacity:0;visibility:hidden;pointer-events:none}}';

          (document.head || document.documentElement).appendChild(st);

        }

      } catch (e) {}
      root.id = 'lucidopen';
      root.setAttribute('aria-hidden', 'true');
      root.style.cssText =
        'will-change:opacity;transform:translateZ(0);position:fixed;inset:0;z-index:2147483000;pointer-events:none;background:' + BG +
        ';overflow:hidden;touch-action:manipulation;opacity:1;transition:opacity .40s ease;will-change:opacity';

      /* Aurora glow: violet, with LUCID's cyan rim as a second, smaller bloom. Both start at zero
         so the first frame is exactly the native splash, then bloom as the orb grows. */
      var glow = document.createElement('div');
      glow.style.cssText =
        'position:absolute;left:50%;top:50%;width:' + (S1 * 3.1) + 'px;height:' + (S1 * 3.1) + 'px;margin:' +
        (-S1 * 1.55) + 'px 0 0 ' + (-S1 * 1.55) + 'px;border-radius:50%;opacity:0;pointer-events:none;' +
        'background:radial-gradient(circle,rgba(124,92,255,.42),rgba(124,92,255,.10) 46%,rgba(6,6,13,0) 68%)';

      var glow2 = document.createElement('div');
      glow2.style.cssText =
        'position:absolute;left:50%;top:50%;width:' + (S1 * 1.9) + 'px;height:' + (S1 * 1.9) + 'px;margin:' +
        (-S1 * 0.95) + 'px 0 0 ' + (-S1 * 0.95) + 'px;border-radius:50%;opacity:0;pointer-events:none;' +
        'background:radial-gradient(circle,rgba(79,209,224,.20),rgba(79,209,224,0) 62%)';

      /* Orbit rings — thin, violet, travelling out from the mark. */
      var rings = [0, 1].map(function () {
        var r = document.createElement('div');
        r.style.cssText =
          'position:absolute;left:50%;top:50%;width:' + S0 + 'px;height:' + S0 + 'px;margin:' +
          (-S0 / 2) + 'px 0 0 ' + (-S0 / 2) + 'px;border-radius:50%;border:1.5px solid rgba(196,180,255,.55);' +
          'opacity:0;pointer-events:none';
        return r;
      });

      var box = document.createElement('div');
      box.style.cssText =
        /* No perspective and no will-change on the box or the mark. A promoted descendant is painted by
         the compositor on its own, so while the main thread is busy the cover's fill can land without
         its mark and the launch reads as a blank screen. The root keeps the one promotion that lets
         its own fade run during a stall; everything inside it stays in the same painted layer. */
        'position:absolute;left:50%;top:50%;width:' + S0 + 'px;height:' + S0 + 'px;margin:' +
        (-S0 / 2) + 'px 0 0 ' + (-S0 / 2) + 'px';

      /* The mark itself: settled, opaque, exactly the native splash frame.
         An <img decoding="sync">, not a CSS background. A background image is decoded when the
         compositor gets round to it: on the gate emulator the overlay painted its own fill at 4959ms
         and the mark did not arrive until 7630ms, so 2.7s of the launch was a flat dark screen that
         reads as a failed start. decoding="sync" makes the decode part of the paint that draws the
         element, so the fill and the mark land in the same frame. The bytes are the same embedded
         constant, and the size and position are unchanged. */
      var mark = document.createElement('img');
      mark.setAttribute('decoding', 'sync');
      mark.setAttribute('alt', '');
      mark.setAttribute('draggable', 'false');
      mark.src = THUMB;
      mark.style.cssText =
        'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;object-position:50% 50%;' +
        'display:block;opacity:1;transform-origin:50% 50%';
      box.appendChild(mark);

      root.appendChild(glow);
      root.appendChild(glow2);
      rings.forEach(function (r) { root.appendChild(r); });
      root.appendChild(box);

      /* His opening #5 is "orb + word on an empty screen". The orb was here and the word was not, so
         the screen was half of what he picked. The word arrives on the same bloom, one beat behind the
         glow, and it leaves with the cover rather than before it: the cover is what is removed on
         hand-over, so the first screen never has a wordmark sitting under it. Nothing here animates on
         its own - opacity is set from the same frame loop, so the word adds no layer. */
      var word = document.createElement('div');
      word.textContent = 'LUCID';
      word.setAttribute('aria-hidden', 'true');
      word.style.cssText = 'position:absolute;left:0;right:0;top:50%;' +
        'margin-top:calc(min(100vw,100vh) * 0.185);text-align:center;' +
        "font:700 15px/1 'Tajawal','Nunito',system-ui,-apple-system,'Segoe UI',sans-serif;" +
        'letter-spacing:.42em;text-indent:.42em;color:#EDE9FF;opacity:0;pointer-events:none';
      root.appendChild(word);

      /* Belt and braces: whatever any other stylesheet or future edit puts on a descendant of the
         cover, clear the promotion here, at the moment the cover is built. A layer that is present at
         opacity 1 over a painted app is a handover that never happened; a layer whose mark sits on its
         own compositor layer is a blank screen during a stall. */
      /* The pre-paint layer did its job: the first frame was the opening screen's colour while this
         script was still being fetched. The cover is opaque above it now, so take it out rather than
         leave a second full-screen layer under a live app. */
      try { var pre = document.getElementById('lucidopen-pre'); if (pre && pre.parentNode) pre.parentNode.removeChild(pre); } catch (e) {}

      (function clearPromotion(n) {
        for (var i = 0; i < n.children.length; i++) {
          var c = n.children[i];
          c.style.willChange = 'auto';
          c.style.perspective = 'none';
          c.style.transformStyle = 'flat';
          clearPromotion(c);
        }
      })(root);
      t0 = performance.now();   /* the floor and the backstop are measured from here */
      document.body.appendChild(root);

      /* The gate reads these two lines out of logcat, because on a slow device a frame strip writes a
         frame every 1.2-1.5s and a 2.5s ceiling falls between two frames. Both are the page's own
         performance.now(), on the navigation clock the app's pagepaint marker uses, so the gate can
         subtract them from its own numbers instead of counting frames. */
      function clockMark(what, at) {
        var ms = Math.round(at === undefined ? performance.now() : at);
        /* Read out of the page by the activity (MainActivity.pollPagePaint) and logged there: a
           console.log from this WebView does not reach logcat, which is why the gate found no marks at
           all on 1.9.26 even though these lines were being printed. */
        try { (window.__lucidOverlay = window.__lucidOverlay || {})[what] = ms; } catch (e) {}
        try { console.log('overlay ' + what + ' nav=' + ms); } catch (e) {}
      }
      clockMark('start');

      /* There is no compositor ceiling any more. The element used to carry a compositor animation that
         uncovered the screen at 2.3 s on its own schedule - and that is exactly what must not happen:
         a page whose app paints at 6 s was
         left showing a flat fill from 2.3 s until the app arrived (LUCID 1.9.26 on the gate emulator,
         seven blank frames, run 47743693532). The mark now stays, and the backstop below is the only
         timer left in it. */


      var fading = false;
      function fadeNow(via) {
        if (fading || done) return;
        var now = performance.now();
        /* The floor. A launch whose app painted inside 650 ms would otherwise flash the mark for a
           quarter of a second, which reads as a glitch rather than an opening. The hide is deferred
           to the floor, not skipped, so the screen is still one screen. */
        if (now - t0 < FLOOR * 1000) {
          setTimeout(function () { fadeNow(via); }, Math.ceil(FLOOR * 1000 - (now - t0)));
          return;
        }
        fading = true;
        try { diag.attr = String(document.documentElement.getAttribute('data-lucid-ready')); } catch (e) {}
        try { clearInterval(diagTimer); } catch (e) {}
        var why = 'via=' + (via || 'unknown') + ';evt=' + diag.evt + ';init=' + diag.init + ';attr=' + diag.attr
          + ';frames=' + diag.frames + ';first=' + diag.first + ';ticks=' + diag.ticks;
        try { (window.__lucidOverlay = window.__lucidOverlay || {}).hidewhy = why; } catch (e) {}
        try { console.log('overlay hidewhy ' + why); } catch (e) {}
        clockMark('hide', now);
        /* the fade itself is the compositor's job; this only decides when it starts */
        try { root.style.animation = 'ae-splash-out .20s linear 0s forwards'; }
        catch (e) { try { root.style.opacity = '0'; } catch (e2) {} }
        setTimeout(finish, 240);
      }

      function finish() {
        if (done) return;
        done = true;
        cancelAnimationFrame(raf);
        clearTimeout(hard);
        try { root.remove(); } catch (e) {}
        if (o.onDone) { try { o.onDone(); } catch (e) {} }
      }

      /* The hide is driven by the app's own announcement, and by nothing else.
         app.js sets data-lucid-ready and fires `lucid:ready` after its first render; it also stamps
         window.__lucidAppUp at that instant, which is the `appup nav=` line a device run logs. This
         overlay used to add a second, independent test - #app, #modelChip and #composer each visible
         with a minimum size, plus the shell's computed display - and on 1.9.29 that test never passed
         on the emulator even though the app had announced itself at 2838ms: the mark sat there until
         the 8s backstop took it down. Two signals for one fact, and the one that could fail was the
         one the hide listened to. So there is one signal now, and the settle below is frames, not
         boxes: the announcement arrives after the app's own two-frame wait, and two more presented
         frames are all this adds. */
      /* The settle after the announcement is a timer, not a frame count. The device run of 1.9.32
         said why, in its own words: via=backstop;evt=1760;init=null;attr=1;frames=3;first=1171;ticks=71.
         lucid:ready arrived on time at 1760, the frame watch had stopped after three frames at about
         1200, and the only path from the announcement to the hide ran through that watch. rAF is
         serviced only while the WebView is producing frames, and during the launch hand-off it is
         not; timers keep running in exactly that window (71 ticks over 8s). So the announcement
         schedules the hide itself, and the attribute is polled by the interval that demonstrably
         runs, so neither one depends on a frame arriving. */
      var HOLD_MS = 120;      /* the settle, on a timer */

      var announcedAt = 0;
      /* One line at hide time says which of the three things actually happened on the device: the
         announcement, the attribute poll, or the backstop. It also carries the frame count and the
         timer count, because a starved frame loop is invisible any other way - it is what the 1.9.32
         run caught. */
      var diag = { evt: -1, init: 'null', frames: 0, first: -1, ticks: 0, attr: 'null' };
      try { diag.init = String(document.documentElement.getAttribute('data-lucid-ready')); } catch (e) {}
      function announced(now) {
        if (announcedAt) return;
        announcedAt = now || performance.now();
        diag.evt = Math.round(announcedAt);
        try { console.log('overlay appup seen nav=' + Math.round(announcedAt)); } catch (e) {}
        setTimeout(appPainted, HOLD_MS);
      }
      try { window.addEventListener('lucid:ready', function () { announced(); }); } catch (e) {}

      var signalled = false;
      function appPainted() {
        if (signalled) return;
        signalled = true;
        fadeNow('appup');
      }

      var diagTimer = 0;
      try {
        diagTimer = setInterval(function () {
          diag.ticks++;
          if (!announcedAt) {
            try {
              if (document.documentElement.getAttribute('data-lucid-ready') === '1') announced();
            } catch (e) {}
          }
        }, 100);
      } catch (e) {}

      /* Frames are counted and decide nothing. They are in the hide line because a starved frame loop
         looks exactly like a missing announcement from outside, and that is what cost three builds. */
      (function countFrames() {
        if (signalled) return;
        requestAnimationFrame(function (now) {
          diag.frames++;
          if (diag.first < 0) diag.first = Math.round(now);
          countFrames();
        });
      })();

      current = { fade: fadeNow };


      var frame = function (now) {
        if (done) return;
        if (!t0) t0 = now;
        var t = (now - t0) / 1000;
        var grow = eio(sg(t, 0.18, 1.10));
        var S = S0 + (S1 - S0) * grow;
        var half = S / 2;

        box.style.width = S + 'px';
        box.style.height = S + 'px';
        box.style.margin = (-half) + 'px 0 0 ' + (-half) + 'px';

        /* Nothing inside the cover animates on its own any more. The mark used to be rotated in 3D and
           filtered every frame, and both of those put it on its own compositor layer: on a busy main
           thread the cover's fill arrived without the mark, which is the blank launch the whole cover
           exists to prevent. A node that is not animated is not promoted, so the mark is now static and
           the motion lives on the root, which keeps the one promotion its own fade already needs.
           The pulse is the root's opacity; the rings travel by size, which is layout and not a layer. */
        if (idx === 0) {
          /* rise: the orb lifts and opens up while the aurora blooms behind it */
          root.style.opacity = String(1 - 0.04 * grow);
          glow.style.opacity = 0.95 * eo(sg(t, 0.20, 1.05));
        } else if (idx === 1) {
          /* pulse: the orb brightens by swelling the whole cover's light, never by scaling the mark.
             The mark keeps exactly the size the platform splash drew. */
          var dip = Math.sin(cl(sg(t, 0.10, 0.62), 0, 1) * Math.PI);
          root.style.opacity = String(1 - 0.10 * dip);
          glow.style.opacity = 0.95 * eo(sg(t, 0.26, 1.05));
        } else {
          /* tilt: a light sweep crossing the mark, carried by the cover's own opacity */
          var tilt = Math.sin(cl(sg(t, 0.12, 1.10), 0, 1) * Math.PI);
          root.style.opacity = String(1 - 0.08 * tilt);
          glow.style.opacity = 0.95 * eo(sg(t, 0.34, 1.15));
        }

        glow2.style.opacity = 0.85 * eo(sg(t, 0.40, 1.18));
        /* the word follows the bloom: it starts as the glow is at full and settles by the same end */
        word.style.opacity = String(0.92 * eo(sg(t, 0.58, 1.22)));

        for (var k = 0; k < rings.length; k++) {
          var q = sg(t, 0.26 + k * 0.16, 1.15 + k * 0.16);
          rings[k].style.opacity = (q > 0 && q < 1) ? (1 - q) * 0.7 : 0;
          /* Size, not transform: a travelling ring is worth keeping, a promoted layer is not. */
          var R = S0 * (0.99 + q * 1.32);
          rings[k].style.width = R + 'px';
          rings[k].style.height = R + 'px';
          rings[k].style.margin = (-R / 2) + 'px 0 0 ' + (-R / 2) + 'px';
        }
        if (t >= DUR) { root.style.opacity = '1'; raf = 0; return; }   /* settled: hold this frame until the app paints */
        raf = requestAnimationFrame(frame);
      };

      raf = requestAnimationFrame(frame);
      /* The backstop: 8 s from here, for a page that never paints at all. It is the last resort, not
         pacing - anything sooner would take the mark away from a launch that is merely slow, which is
         the one thing the mark exists to cover. */
      hard = setTimeout(function () { fadeNow('backstop'); }, BACKSTOP * 1000);
    } catch (err) {
      try { if (root && root.parentNode) root.parentNode.removeChild(root); } catch (e) {}
      if (o.onDone) { try { o.onDone(); } catch (e) {} }
    }
  }

  window.LUCIDOpen = {
    play: play,
    nextStyle: nextStyle,
    /* the app calls this when its own shell has painted; the overlay fades on it */
    painted: function () { try { if (current) current.fade(); } catch (e) {} }
  };
})();
