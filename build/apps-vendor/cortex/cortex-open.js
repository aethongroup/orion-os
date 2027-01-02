/* CORTEX opening screen — the one screen between the launcher and the app.
 *
 * One screen, then the app. CORTEX's launch today is the shared aethon-splash.js overlay in a
 * browser tab, and nothing at all inside the installed app (it deliberately adds no web splash on
 * top of the system one). Either way the screen is not CORTEX's. This is.
 *
 * Identity: CORTEX is the OS line — emerald #10B981 and gold on #04100B, and its accent is the
 * user's own choice from its theme list. The screen carries the mark and an accent halo behind it,
 * and nothing else: "the app's icon only, moving in 3D" (2026-11-30 00:11), and no spinner anywhere
 * (2026-12-05 16:16). The dot field, the drawing arc, the expanding rings and the scan line that
 * this screen used to carry were decoration around a still mark; they read as a loading spinner and
 * they are gone.
 *
 * The first frame is the same picture as the Android launch drawable: flat #04100B, the CORTEX
 * mark dead centre at 29.6% of the short side, fully opaque. Every motion starts from that settled
 * still, so the mark never blinks out and comes back.
 *
 * Four motions, rotated on every open: the four the user picked for CORTEX on 2026-12-05 14:06 -
 * "اول 4 فيديوهات لكورتكس يتغيرو كل مرة" - from the five numbered films sent that afternoon
 * (spin together, unfurl out of the core, open and close like a flower, the gold blade chasing).
 * They move the mark's own blades, not decoration around it, which is why the blades are drawn as
 * three separate shapes rather than one picture. The 2026-11-30 note this replaces ("احنا نعمل
 * التلاتة كل مرة تتغير") was the site-wide three-style rotation, superseded by the per-app picks.
 *
 * Self-starting: it reads data-open and data-bg from its own script tag, so index.html needs no
 * inline call and the page's Content-Security-Policy hashes stay valid. The call site passes NO mark:
 * the first frame draws the embedded THUMB and nothing else, and the full-resolution file is a
 * constant inside this file, used only as an upgrade after it has decoded. A call site that passes a
 * mark path makes the embed unreachable and puts the fetch back in front of the first frame.
 *
 * Never blocks: pointer-events:none for its whole life, so the first tap reaches the app underneath. The exit is the app's own first paint (two
 * painted frames after #root is unhidden), with a 0.60s floor so a fast paint is not a flash. A slow
 * launch keeps the mark for as long as it takes; the motion settles at 1.95s and the mark holds
 * still, because a mark still animating at four seconds looks stuck. The only other exit is an 8.00s
 * CSS backstop that needs no JavaScript, for a page that never paints at all. It keeps moving under
 * prefers-reduced-motion by design (standing rule), but it is shorter there.
 */
(function () {
  var FULL_MARK = '/cortex-mark.png';
  var STYLE_KEY = 'cortex.open.style';
  var COUNT = 4;

  /* The mark at 96px, inline: on screen in the very first web frame, no wait for a network image. */
  var THUMB = 'data:image/webp;base64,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';

  var ACCENTS = {
    emerald: '#10b981', glass: '#5b8cff', neon: '#c04bff', frost: '#3b6bff', sunset: '#ff7a45',
    forest: '#2fd48a', ocean: '#2aa8ff', amoled: '#ffffff', sakura: '#ff6fa8', crimson: '#ff2d55',
    gold: '#ffcf4d', mint: '#2fe0b4', lavender: '#7a5ae0', graphite: '#8a93a8', cyber: '#fff200',
    desert: '#e0a85a', arctic: '#3a86c8'
  };

  function readAccent() {
    try {
      var a = localStorage.getItem('omni.accent');
      if (a) { try { a = JSON.parse(a); } catch (e) {} if (typeof a === 'string' && a.charAt(0) === '#') return a; }
      var t = localStorage.getItem('omni.theme');
      if (t) { try { t = JSON.parse(t); } catch (e) {} if (ACCENTS[t]) return ACCENTS[t]; }
    } catch (e) {}
    return ACCENTS.emerald;
  }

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

  function hexA(hex, a) {
    var h = (hex || '#10b981').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  /* A blade's transform, in the mark's own user space: the pivot is the trefoil's hub at (50,50),
     not the bounding box centre, so a blade turns around the point its shape grows from. */
  var bladeT = function (a, k) {
    return 'rotate(' + a.toFixed(2) + ' 50 50) translate(50 50) scale(' + k.toFixed(3) + ') translate(-50 -50)';
  };
  var cl = function (v, a, b) { return v < a ? a : (v > b ? b : v); };
  var sg = function (t, a, b) { return cl((t - a) / (b - a), 0, 1); };
  var eo = function (x) { return 1 - Math.pow(1 - x, 3); };
  var eio = function (x) { return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };

  function play(o) {
    o = o || {};
    var done = false, root = null, raf = 0, t0 = 0;
    var created = (window.performance && performance.now) ? performance.now() : Date.now();
    var FLOOR = 0.60, FADE = 0.45;   /* the mark is on screen at least this long, and the fade is this long */
    var SETTLE = 0.25;               /* a slow launch waits this long after the app's report before fading */

    try {
      var calm = false;
      try { calm = matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}

      var idx = (typeof o.style === 'number') ? o.style : nextStyle();
      /* upgrade source only: the layer is created with THUMB below, so this cannot be what the
         first frame draws, whatever a caller passes */
      var mark = o.mark || FULL_MARK;
      var BG = o.bg || '#04100b';
      var AC = o.accent || readAccent();

      var S0 = Math.round(Math.min(innerWidth, innerHeight) * 0.296);
      var S1 = Math.round(S0 * 1.52);
      var DUR = calm ? 1.05 : 1.95;

      /* The fade is CSS on the compositor, but WHEN it starts is not a timer: the screen goes when the
         app reports its own chrome painted, because a mark that leaves on schedule in front of an
         unpainted app is a black window. So the default animation is only a LAST RESORT: a page that
         never paints has no first paint to measure from, and at 8.00s (7.55 + .45) the overlay comes
         down anyway. cortexopen-out is swapped in the moment the app is up, and fades then. A slow
         launch keeps its mark for as long as it takes - the mark is what tells the person the app is
         coming, and a blank fill tells them it is broken. */
      if (!document.getElementById('cortexopen-css')) {
        try {
          var st = document.createElement('style');
          st.id = 'cortexopen-css';
          st.textContent = '@keyframes cortexopen-out{0%{opacity:1}44.4%{opacity:0}100%{opacity:0;visibility:hidden;pointer-events:none}}' +
            '@keyframes cortexopen-backstop{0%{opacity:1}44.4%{opacity:0}100%{opacity:0;visibility:hidden;pointer-events:none}}' +
            '#cortexopen{animation:cortexopen-backstop .45s ease 7.55s forwards}';
          (document.head || document.documentElement).appendChild(st);
        } catch (e) {}
      }

      root = document.createElement('div');
      root.id = 'cortexopen';
      root.setAttribute('aria-hidden', 'true');
      /* pointer-events:none for its whole life: this layer is decoration over a live app, not a gate.
         A mark that takes the first tap makes a person tap once, see nothing, and conclude it is broken. */
      root.style.cssText =
        'position:fixed;inset:0;z-index:2147483000;background:' + BG +
        ';overflow:hidden;touch-action:manipulation;pointer-events:none;opacity:1;will-change:opacity';

      /* accent halo behind the mark */
      var glow = document.createElement('div');
      glow.style.cssText =
        'position:absolute;left:50%;top:50%;width:' + (S1 * 2.6) + 'px;height:' + (S1 * 2.6) + 'px;margin:' +
        (-S1 * 1.3) + 'px 0 0 ' + (-S1 * 1.3) + 'px;border-radius:50%;opacity:0;pointer-events:none;' +
        'background:radial-gradient(circle,' + hexA(AC, 0.30) + ',' + hexA(AC, 0.06) + ' 46%,' + hexA(BG, 0) + ' 70%)';

      var box = document.createElement('div');
      box.style.cssText =
        'position:absolute;left:50%;top:50%;width:' + S0 + 'px;height:' + S0 + 'px;margin:' +
        (-S0 / 2) + 'px 0 0 ' + (-S0 / 2) + 'px;perspective:' + (S0 * 3.2) + 'px;will-change:transform';

      var mk = document.createElement('div');
      mk.style.cssText =
        'position:absolute;inset:0;background:url(' + THUMB + ') center/contain no-repeat;opacity:1;' +
        'will-change:transform;transform-origin:50% 50%';
      box.appendChild(mk);

      /* The mark's own blades, inline, in the same first frame as the embed. The four motions the
         user picked move the blades themselves, so the mark has to be drawable as three separate
         shapes. Geometry and colours are icon.svg's own three paths; the viewBox is the mark's tight
         bounds, measured from a 512px render of that file (alpha bbox 123,114-413,431 -> 24.0,22.3
         56.6x61.9 in user units, widened to the webp's 470:512 to sit exactly over it), so this layer
         covers the embedded still to the pixel and the hand-over between them is invisible.
         No fetch and no decode: an SVG element in the document paints in the first frame, like the
         data URI does, so this cannot put a blank frame in front of the app either. */
      var NS = 'http://www.w3.org/2000/svg';
      var BLADES = [
        'M50 50C50 24 70 14 84 22 82 40 70 50 50 50Z',
        'M50 50C72 62 70 82 56 88 40 78 38 60 50 50Z',
        'M50 50C28 40 18 56 22 70 38 76 52 66 50 50Z'
      ];
      var FILLS = ['#10b981', '#ffd86b', '#0f8f65'];
      var svg = null, grp = null, bg1 = [];
      try {
        svg = document.createElementNS(NS, 'svg');
        svg.setAttribute('viewBox', '24 22.3 56.8 61.9');
        svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
        svg.setAttribute('aria-hidden', 'true');
        svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;overflow:visible';
        /* icon.svg draws its blades inside translate(5 5) scale(0.9); without that group the same
           path data sits 11% larger than the file it was copied from and paints outside the viewBox.
           The hub (50,50) is the one point the group maps to itself, so blade pivots are unaffected. */
        var outer = document.createElementNS(NS, 'g');
        outer.setAttribute('transform', 'translate(5 5) scale(0.9)');
        grp = document.createElementNS(NS, 'g');
        for (var bi = 0; bi < 3; bi++) {
          var g1 = document.createElementNS(NS, 'g');
          var pa = document.createElementNS(NS, 'path');
          pa.setAttribute('d', BLADES[bi]);
          pa.setAttribute('fill', FILLS[bi]);
          g1.appendChild(pa);
          grp.appendChild(g1);
          bg1.push(g1);
        }
        outer.appendChild(grp);
        svg.appendChild(outer);
        box.appendChild(svg);
      } catch (e) { svg = null; }
      var haveBlades = !!(svg && bg1.length === 3);

      root.appendChild(glow);
      root.appendChild(box);
      (document.body || document.documentElement).appendChild(root);
      /* Hand-over signal for a native wrapper. From this line the cover is in the document and no paint
         has happened yet, so the first frame the page draws already carries the mark on the flat fill - the
         same picture the Android launch drawable shows. A wrapper that releases its platform splash on this
         signal cannot uncover a blank frame, which is what releasing on a timer or on "page loaded" risks.
         data-cortex-cover moves ready -> animated (the first motion frame is drawn) -> done (overlay gone);
         window.CORTEXOpen.coverReady is the same fact for script. */
      try {
        document.documentElement.setAttribute('data-cortex-cover', 'ready');
        window.CORTEXOpen = window.CORTEXOpen || {};
        window.CORTEXOpen.coverReady = true;
      } catch (e) {}
      /* The static layer from index.html has done its job the moment this one is in the document:
         same background, same mark, so the handover is invisible and the animated overlay owns the
         screen from here. Removing it keeps one opening screen, not two. */
      /* Nothing inside the cover may sit on its own compositor layer: while the main thread is busy the
         compositor would paint the fill without the mark, which reads as a blank dark screen. The fill
         and the mark stay one painted layer; the cover root keeps its own single promotion so its fade
         and hide still run during a stall, and any opacity transition that would fight the CSS
         animation is removed. */
      try {
        var pre = document.getElementById('cortexboot'); if (pre && pre.parentNode) pre.parentNode.removeChild(pre);
        var flat = root.querySelectorAll('*');
        for (var fi = 0; fi < flat.length; fi++) {
          var fs = flat[fi].style;
          fs.willChange = 'auto'; fs.perspective = 'none'; fs.transformStyle = 'flat'; fs.transition = 'none';
        }
        root.style.transition = 'none';
        root.style.willChange = 'opacity';
      } catch (e) {}

      try {
        var full = new Image();
        full.onload = function () { try { mk.style.backgroundImage = 'url(' + mark + ')'; } catch (e) {} };
        full.src = mark;
      } catch (e) {}

      /* The app's own chrome, on screen: #root is unhidden by app.js only when it is ready to render,
         and #screen then holds the home grid. One painted frame after that is the earliest moment the
         opening screen can leave without showing a dark window. */
      /* A desk shell renders into #deskroot, beside #screen, and hides the only view #screen holds.
         Measured 2027-01-02 on cortex-datum: in desk mode the shell was on screen and this check read the
         page as empty, so the cover declared a working app dead. A visible desk is the app being up. */
      function deskUp() {
        try {
          var d = document.getElementById('deskroot');
          if (!d) return false;
          var b = d.getBoundingClientRect();
          return b.width > 0 && b.height > 0;
        } catch (e) { return false; }
      }

      function chromeUp() {
        try {
          var r = document.getElementById('root');
          if (!r || r.hidden) return false;
          if (deskUp()) return true;
          var sc = document.getElementById('screen');
          if (!sc) return false;
          for (var i = 0; i < sc.children.length; i++) {
            var b = sc.children[i].getBoundingClientRect();
            if (b.width > 0 && b.height > 0) return true;
          }
        } catch (e) {}
        return false;
      }

      var painted = false, ceil = 0, mo = null, poll = 0, frames = 0;

      function markPainted() {
        if (painted || done) return;
        painted = true;
        /* the app's own report instant: this is the moment the opening screen decides the app is up.
           A probe must read THIS, not the page's first paint - the overlay's own fill satisfies that. */
        try { console.log('[cortex] open up now=' + Math.round(performance.now()) + ' chrome=' + (chromeUp() ? 1 : 0) + ' frames=' + frames); } catch (e) {}
        /* Take the backstop's sentence back when the app arrives after it spoke. It said the app had not
           shown itself; it has now. Measured 2027-01-02: a slow desk launch kept a sentence on screen that
           told the person to reinstall a working app. */
        try {
          var said = document.getElementById('cortexopen-failed');
          if (said && said.parentNode) said.parentNode.removeChild(said);
        } catch (e) {}
        /* the app is up; leave as soon as the floor allows, never before it */
        var el = (((window.performance && performance.now) ? performance.now() : Date.now()) - created) / 1000;
        var start = Math.max(0, FLOOR - el);
        /* Past the floor, the report has only just arrived: the app's first frame is on screen but its
           chrome finishes painting a beat later. Without this the fade can be gone before that last
           paint lands, which is an empty page under a fading mark. So a slow launch gets a settle. */
        if (start === 0) start = SETTLE;
        try { root.style.animation = 'cortexopen-out ' + FADE + 's ease ' + start.toFixed(2) + 's forwards'; } catch (e) {}
        clearTimeout(ceil);
        setTimeout(finish, Math.round((start + FADE) * 1000) + 80);
      }

      function watchChrome() {
        var fire = function () {
          try { if (mo) mo.disconnect(); } catch (e) {}
          try { if (poll) { clearInterval(poll); poll = 0; } } catch (e) {}
          /* No frame is asked for here on purpose: rAF can be starved during the launch hand-off on
             Android, and a hide path that waits for frames stalls until the backstop. The timer is the
             second path, so a missed mutation still hides. Frames are counted for the log, and decide
             nothing. */
          markPainted();
        };
        if (chromeUp()) { fire(); return; }
        try {
          mo = new MutationObserver(function () { if (chromeUp()) fire(); });
          mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
        } catch (e) {}
        try { poll = setInterval(function () { if (!done && chromeUp()) fire(); }, 80); } catch (e) {}
      }

      /* What a person sees when the opening screen falls over a page that never painted. English only on
         purpose: the app's own dictionaries are loaded by app.js, and app.js failing to arrive is exactly
         the case this sentence exists for, so it cannot depend on the thing that did not load.
         IT NAMES WHAT WAS MEASURED AND NOTHING ELSE. It used to say a file had not loaded, which is a cause
         this code never checked: measured 2027-01-02 on cortex-datum, the desk had painted and the page
         still told the person a file was missing, which sends them hunting a build fault that is not
         there. What this knows is that the app has not shown itself. */
      function sayIt() {
        try {
          if (document.getElementById('cortexopen-failed')) return;
          var d = document.createElement('div');
          d.id = 'cortexopen-failed';
          d.setAttribute('role', 'alert');
          /* Direction is stated, not inherited: the app sets dir on <html> from the chosen language, and in a
             right-to-left UI this one English sentence rendered with its full stop at the front and its last
             word off the edge - measured on the same run, before this line was added. */
          d.dir = 'ltr';
          d.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:2147483001;padding:18px 22px;' +
            'background:#04100b;color:#e8f5ee;border-top:1px solid rgba(255,255,255,.16);text-align:center;' +
            'direction:ltr;unicode-bidi:isolate;white-space:normal;overflow-wrap:anywhere;' +
            'font:500 15px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif';
          d.textContent = 'CORTEX has not shown itself: this page stayed empty for eight seconds. '
            + 'Reinstall the app, or run it from a complete copy of it.';
          document.body.appendChild(d);
        } catch (e) {}
      }

      function finish() {
        /* the visual end is the CSS animation's job; this only cleans the node up */
        if (done) return;
        done = true;
        try { document.documentElement.setAttribute('data-cortex-cover', 'done'); } catch (e) {}
        try { if (poll) { clearInterval(poll); poll = 0; } } catch (e) {}
        cancelAnimationFrame(raf);
        try {
          setTimeout(function () {
            try { root.remove(); } catch (e) {}
            if (o.onDone) o.onDone();
          }, 1300);
        } catch (e) { if (o.onDone) o.onDone(); }
      }

      var frame = function (now) {
        if (done) return;
        frames++;
        if (frames === 1) { try { document.documentElement.setAttribute('data-cortex-cover', 'animated'); } catch (e) {} }
        if (!t0) t0 = now;
        var t = (now - t0) / 1000;
        var grow = eio(sg(t, 0.18, 1.10));
        var S = S0 + (S1 - S0) * grow;
        var half = S / 2;

        box.style.width = S + 'px';
        box.style.height = S + 'px';
        box.style.margin = (-half) + 'px 0 0 ' + (-half) + 'px';

        /* The four motions, in the order he numbered them. Blade index: 0 emerald (up-right),
           1 gold (down-right), 2 deep green (left). Each one starts and ends on the settled still,
           so the first frame and the last frame are the launch drawable. */
        var T = calm ? t * 1.7 : t;   /* reduced motion: the same four motions, run faster */
        if (haveBlades) {
          /* the embedded webp holds the first frame; the moment the blades are the thing on screen
             it goes, so nothing double-draws under a moving blade */
          if (mk.style.opacity !== '0') mk.style.opacity = String(1 - sg(t, 0.06, 0.20));
          if (idx === 0) {
            /* 1 - the three blades turn together: one sweep of the whole trefoil, easing out */
            var p0 = eio(sg(T, 0.14, 1.30));
            var k0 = 1 + 0.05 * Math.sin(cl(sg(T, 0.14, 1.40), 0, 1) * Math.PI);
            /* a whole turn, so the last frame is the first frame: the mark must be the launch drawable
               when the screen comes down, not the same mark left at an angle */
            grp.setAttribute('transform', 'rotate(' + (p0 * 360).toFixed(2) + ' 50 50) translate(50 50) scale(' + k0.toFixed(3) + ') translate(-50 -50)');
          } else if (idx === 1) {
            /* 2 - the blades come out of the core one after another: each tucks to the hub in turn,
               then unfurls back out of it, gold last */
            grp.setAttribute('transform', '');
            /* the tuck is staggered so the three never collapse together: at the tightest moment the
               mark is still a 45% trefoil, never a dot on an empty screen */
            for (var i1 = 0; i1 < 3; i1++) {
              var tk = eio(sg(T, 0.08 + 0.04 * i1, 0.24 + 0.04 * i1));
              var ou = eio(sg(T, 0.30 + 0.14 * i1, 0.78 + 0.14 * i1));
              bg1[i1].setAttribute('transform', bladeT(-55 * (1 - ou) * tk, 1 - 0.38 * tk + 0.38 * ou));
            }
          } else if (idx === 2) {
            /* 3 - open and close like a flower: the blades fan out in turn, then close again */
            grp.setAttribute('transform', '');
            for (var i2 = 0; i2 < 3; i2++) {
              var st = 0.05 * i2;
              var d2 = eio(sg(T, 0.16 + st, 0.80 + st)) - eio(sg(T, 0.90 + st, 1.48 + st));
              bg1[i2].setAttribute('transform', bladeT(20 * (i2 === 1 ? -1 : 1) * d2, 1 + 0.06 * d2));
            }
          } else {
            /* 4 - the gold blade leads a chase: gold goes round first, then emerald, then deep green */
            grp.setAttribute('transform', '');
            var ORDER = [1, 0, 2];
            for (var i3 = 0; i3 < 3; i3++) {
              var pp = eio(sg(T, 0.18 + 0.13 * i3, 1.32 + 0.13 * i3));
              bg1[ORDER[i3]].setAttribute('transform', bladeT(360 * pp, 1 + 0.05 * Math.sin(pp * Math.PI)));
            }
          }
          glow.style.opacity = 0.9 * eo(sg(T, 0.22, 1.10));
        } else {
          /* no vector layer: the embedded still is the opening, and it stays up rather than leaving
             the screen empty. The backstop still brings it down. */
          mk.style.opacity = '1';
          glow.style.opacity = 0.9 * eo(sg(T, 0.22, 1.10));
        }

        /* opacity belongs to the CSS animation only: an inline fade here would hide the mark on a
           timer again, which is the fault this replaces. The mark settles when its motion ends. */
        if (t >= DUR) { return; }
        raf = requestAnimationFrame(frame);
      };

      raf = requestAnimationFrame(frame);
      ceil = setTimeout(function () {
        /* a backstop that fires is a FAILED opening, not a slow one: the mark came down over a page
           that had not painted. It is logged so no probe can read it as a pass - and it is now also
           SAID ON SCREEN. Measured 2026-12-16: a desk copy missing app.js opened its window, printed
           only the CSP warning, and left #04100B under a person's eyes with nothing to act on, which
           reads as "the app is broken" and gives no next step. The mark fades at 8s whatever happens;
           this sentence is what is left behind when the page underneath never arrived. */
        try { console.log('[cortex] open backstop fired now=' + Math.round(performance.now())); } catch (e) {}
        /* Say it only when the page really has nothing on it. A desk shell is the page working, and the
           sentence is not for that page. */
        try { if (!deskUp()) sayIt(); } catch (e) {}
        finish();
      }, 8000);   /* last resort only: a page that never paints cannot hold the mark */
      watchChrome();                     /* and the normal exit is the app's first paint */
    } catch (err) {
      try { if (root && root.parentNode) root.parentNode.removeChild(root); } catch (e) {}
      if (o.onDone) { try { o.onDone(); } catch (e) {} }
    }
  }

  window.CORTEXOpen = Object.assign(window.CORTEXOpen || {}, { play: play, nextStyle: nextStyle });

  /* Auto-start from our own script tag: no inline call, so the page's CSP hashes stay valid. */
  try {
    var cs = document.currentScript;
    if (cs && cs.getAttribute('data-open')) {
      var go = function () {
        play({
          bg: cs.getAttribute('data-bg') || undefined,
          accent: cs.getAttribute('data-accent') || undefined
        });
      };
      /* paint immediately: app.js is deferred and large, so waiting for DOMContentLoaded would let
         the app show for a moment before the opening screen covers it. */
      go();
    }
  } catch (e) {}
})();
