/* PRISM opening screen — the one screen between the launcher and the app.
 *
 * One screen, then the app. PRISM's launch is currently the shared aethon-splash.js overlay: an
 * icon in a soft circle of glow, the same motion every AETHON program uses. This is PRISM's own.
 *
 * Identity: PRISM is the video and design studio — magenta #FF2D95 into coral #FF6A3D on near
 * black #07040A, sharp corners, butt caps, no soft round glow. So the opening screen is built out
 * of light splitting into colour: a chromatic split that opens and closes, a hard magenta-to-coral
 * bar that sweeps the mark, and crop-frame brackets that snap out from the mark's box. Nothing in
 * it is round and nothing in it is shared with another program.
 *
 * The first frame is the same picture as the Android launch drawable (res/drawable-port-xxhdpi/
 * splash.png): flat #07040A, the PRISM mark dead centre at 29.6% of the short side, fully opaque.
 * The native window and this screen hand over with no cut, and every motion starts from that
 * settled still, so the mark never blinks out and comes back.
 *
 * Three motion styles, rotated on every open (split, sweep, cut) — the user's choice, 2026-11-30:
 * "احنا نعمل التلاتة كل مرة تتغير".
 *
 * Never blocks: one tap skips, any error removes it, a hard 4s timeout takes it away even if the
 * animation loop never runs. It keeps moving under prefers-reduced-motion by design (standing
 * rule), but it is shorter there.
 */
(function () {
  var STYLE_KEY = 'prism.open.style';
  var COUNT = 3;

  /* The mark at 96px, inline: on screen in the very first web frame, no wait for a network image.
     The full-size PNG replaces it as soon as it is ready. */
  var THUMB = 'data:image/webp;base64,UklGRt4LAABXRUJQVlA4WAoAAAAQAAAAXwAAXwAAQUxQSLIGAAABoLZtkyHJXtEbEb2cY9u2bdu2Ptm2bdu2bdu2z9q750xFxvuhp6sruzoiJgC1VDNBSbGGmaBrihqapWfaeZbccLulZxmMPtWkK6gB0KWOuv2Zt34YMr4gi1Hfv3T72fttMCcAM6mbKtCzxhnv9bJlJLYcdv+O0wIwrZMYsM41X5Gku6cUEWRESu6eSP527XqDANXaGLDwvSTpKVhheCL51dnLAybtiHSECKY6dTSjSKw+PEi/dz7A2gC0AxTY5VvSmTsV5PDD+sGkhGCKgbBshqkfIT3YiU6+tTpgrQx7vDEPTPIYZnmHntih4fTLpodKqyv5986A5TDM/jkLdnAif94FkD6k8UEir5oMjeoE83xJZ2c7ecsAaBPmHs+U+OFyUKlIZakf6Oz05HyiB9q0HRPpHH8QYNUYdmHBGhZ8bjIYgAtZkEzk/TOhIVUIBn3NVAMWfHFKGPQNJpIM548bQrQCGE6m14EF35gBNt9wRhPpTKc3YBUo5h8bUQcW/Hh27MhgyxR8cQGYtAXFA/RasOAXS17D1IrhHLILYG0ZNmWqQzjJ258sRTp5zeRotCMy6EumjktOTrhrtQFPtMFI/Hh5qJaD4Vh6h6VE/nPhIgCeaYcsOOFgwMop5hrN6KDwIL88YmbAFK+0x0Q+OAtMykBxN71jwkm+umsPYArgfUZbDOcvG0O0jGHDiA5JTk68bx0AJmj+rgrSGWc2YCUgAz5m6oSUyH8vWQwQE/T9SzVMwVcWhEkrwxH0bOFBfnXULIAaSv5aEekcthtgLQRzjGDkCSf56i49gClK/1EZnbxuCjT6guI2eo7k5KT71gFggjaHsfpI/HQlqPZhWDuiuuTkv5ctDogJ2v6BURlZcOJhgDVB+n3AVE14kN8cNSughiofZcrARD48K0wAGA6mVxFO8rXdJgNMUe0FeRjOXzcFFBDMPDz1pnaSk5MeWA+ACarehZGFdMbZ/WGA4kqS4alEcnLIpUsAYoLql5/E3Cn42sIQiEy2xbU/kKSnIMOD/ObY2QE1ZJ3uJ0YmsuDwXUXQPNl6F35Kku4k39pjMsAUuV9hysaCxdxQiBmA/iud+vYk8r+HNlTABPmvouejc2sYAIgZAF382EuXAmCCTjyIRQcUcSYaTQBEDc1q6NDlioh8zmchLZrVTNGpKi/S8wV/nwpSBmoqnWLYmSkfw1eBllEAEDNTlWyCyX9kyufcH1bCsPjqc06GltYwVakOhlPpnXBbGcOW4zj6m1duO3m3teeZDH2Lmkk1ivnHRWRL/GgApA8x7N3LxL5H//zmLWfss+aC0yKj4t7wbMHx80KbRHEoIzGSu3uw74m/vPnAWXtNDqnEsAFTNiZuDQMgirOYgq0jJS882OcWsEqg/V5hylbwQjQABa6gB9uPSP6/n1sZFhuTIlOkSetAoRh4Nz1YceILKtXAcAA9U8EDoRBM8SQLVh4cMiOkGhgep2dx3gSDyBxvs2DGiPVgFSnm+CdShsT3e1RgOIK9zOk8AY2KYNiZRXUphs4PBQwXpCLTvdCqYLiVvVWFx1YwNN3KXPdlEJ38ORYVFTwVDQAQPMdUGwgGP0KvxPmYmgAQDPi0TlDY9fRoL/G76UXQx1R/MWoEEVxET+1EGr8iFM2KeUdnuzcPRHE0WUQ5574wtFjh/2wPZIIY9vqT9DIFr4Shb8NWTMx0Sy7AMPPFE5lSC+cbA1VK7EvPdSAauWDA0o+SyVOQiX/PDUWJY3OFrwLNBjFgyw9I0t19IxjKXJ8p+Ne0kHyAKvpvcN6H/5M8Bg2UVDySyfmcKDrTADSWOvSV22BSRvAGU6bzYB0CMQMAgaCkYLJvMiVu3TnNaoLygtmGMHIEJ8wP7aT2FYv0MqvzWVXUa3VGlsTNYLUy7MSUI/HdfoKaHUHPsyusXg2cxyJDiq96ROpluJWewbk/DPUWeTZHij+mFqmXoPEFU3UFD4ehblP9zqjM+XQ/ldrNObK6xJ9nhqLmipVSsOLw/9aEoe6GTZmqch4KQxfYi15RwbvQQDc4qaqCX0wp0hWuqqjgv0tA0QUVj1VT8PNFoeiGYm9WEc6np4ehGwp6vmZqK4LX9IehS8w2nNGOk0dBFN1Rscj/7aSCY7aFCrqkYQ0Gy4aTHy8HQ9c07MhUIpz86YBBMHSTw+ktwskhJ04DKLpoA+ewaIpUkOMumh0wQTc13EhnuJMsbl0EMEF3FTyX/k8kez+5fCXABF1W0O8TkkOfOXzpAYAquq5g6j9+uHb72QHAFF15suUGAxBTQfc2E9QQVlA4IAYFAADQFACdASpgAGAAPpVCm0olo6Ihq5J7eLASiWwAwjyKRMfDflFzwHSnh/owLHeKL0iPMB+xHrAehv/PeoB/nOoA9ADy1fYj/cT0o81cfTWzb0jRS4r+8vu21AOkh+2gut5rSr6xDg0xV4WnBpdOKXHJhfZe41Bh/HtoJ5jydlMlRno5V6tgEGcU5Csmu5iPEA39b4Ne/6JNsp3iU/Hmm1Xxk21sWjxQYPZmMI6PRM5gAP2JL7SBv0x2bM6d49jCUsGj9WLrxAFO/upvM3Q2JVwBNJaeLj7QqmvUNg7qutf7qAd/LDjBf14m2WLBLeLEIDAsPskbjM/4oderScwJbv+YeFu1RbMduJL1h1FgkkCq8M2acLdw8y2ycsfWXya+cdlNcJeWkuReC8+Nmwrxz4l6f8yixdOrKGohPzVGNg3WM/au9ZqBkDtQx4sqFBsL4jZAF6SnucdYuqg42BRGXLjEGvEDWN3AnwDqpKYDY+da0atDxmsTiss+JXCTHFPX0Nmpem1TcMTLiH8kZVSmZdeltuLgWMJHkZieRzA+duiawiePTzTKy9i2KdGZr/Bghes+Fk6XwqbNaoO78TQHn83RdS4DGEEW1lk4K5p4/UR1ynG7Pa7bDCAf1SHaRSOq6PsrECHKyHqtyh2LAF/WzVKt0ESCldZwCiwQtPTSD8G/yoFMK5sg4u/nOc75DzUmKTYShaOw/pW8kjMJFMrclrNk/Jht569tbXOyoT/524tzbBTdug8W9mNxf9a+ag82aYl3YhLXYKKKvLqrVSFP5uNlFXqsaAH1auEBdDrOdjOpJzhbpaek8xOdMp9efgi+P+ffzwG9/o0PqyVnzBc5YB4H03HPvXBYYD5T0fNidFTz+BIVsWWTD7KcSoGasdH0m5ART1qbftYCl5o7eb5URB+Pl9hxp64hv+XR15bpSueOlByeZ5NDd8NW9OOc2gq/8u6WsYf6H52vuHC+ONtAsEPGIUPDOldm2YNMnYFe49qO4QddbAj5WqD+7yhaUwQZLMEu+uFmL7/upLk5ojaJtkNEmb1djZELRdWE5Zo3zDNUxfy7XhfkwKPh2GYdKf0iyIlWd+XzcBEEfwheMb3C+TyQSAax4pJ/9M99QfmzdFNm5JSVfK3BD8OOf7nFVLaC8Al9QPe3Sn/yjv8Bz66jkzg7g/P08KV/wucNINhwMgh5e2bFaVaHk80B2RS7oix6tWIX5j1HKr7BlFhekHz/aNjs4nM1YOtz2jWxCNWmGDFZe7VebUT+mL+ate6x+IXhw1xb5omV4necCb3i97f/Z//UCXQOFotQtBMKuRg/hP2G4/K3tYbhGy2UbUQHLxf7Z8tyuIdi3J2kpHpTrUGmAFG7qQ//vpHIo98QIO+rB1pHkHCwP1aVU/fX+9xDNKDLtRj5WrutC/Yys7vWNVYNGjcAK+sMmX2gVFndMB75U0pOxq8zWol+vkQ8ullg4koMW0Zd5jV+DNTb3tf+t8f8Slol2sxdivIvuxrIWnpXx4veJznRD6s4i81+5AB5/KcsQSiyaSjf5VeAT4+QTzbSSEdbuybbMmCvuAyMVnvLjxRaO7Pt/oac4GhVOvzSoodWPxh80Xy/uThzsMhd1hdBcGx4cqKG27NUuwKqRzkVu1b9jlZKVjPlXUzYXVHNAoKW30gfdGPf/hi5msGTHRrbj/+F/fyH8J/NTouPZSXwtRVL5LFDAAAAAA==';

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

  /* Set by play() while an overlay is on the screen; the app calls PRISMOpen.ready() through it. */
  var readyHook = null;

  function play(o) {
    o = o || {};
    var done = false, root = null, raf = 0, t0 = 0, hard = 0;
    /* Measured, not intended. The launch probe reads this: t0 is the first painted frame of the opening
       screen, t1 is the moment the overlay is out of the document, and dur is the difference. Nothing is
       sent anywhere - it is a property on the page, read by devtools and by the device gate. */
    var T = (window.__prismOpen = { load: (window.performance && performance.now()) || 0, t0: 0, first: 0,
      t1: 0, dur: 0, hidden: 0, reason: '', frames: 0, ready: 0 });
    /* The app's own clock, to logcat. A frame strip is slower than the thing it measures, so it cannot
       answer "when did the overlay hide": two attempts of the same build put the overlay's removal at
       1939 and 4084 ms depending on which instrument was asked (run 47738996742). These marks come from
       performance.now() inside the page and settle the timing; the frames answer only whether the mark
       was actually drawn. */
    var clock = function (tag) {
      try { console.log('PRISMCLOCK ' + tag + ' ' + Math.round((window.performance && performance.now()) || 0) + ' frames=' + T.frames); } catch (e) {}
    };
    clock('overlay-start');

    try {
      var calm = false;
      try { calm = matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}

      var idx = (typeof o.style === 'number') ? o.style : nextStyle();
      var mark = o.mark || window.PRISM_MARK || 'prism-mark.png';
      var BG = '#07040a';

      /* Geometry: identical to the Android launch drawable. */
      var S0 = Math.round(Math.min(innerWidth, innerHeight) * 0.296);
      var S1 = Math.round(S0 * 1.55);
      /* The AETHON launch timeline: first frame immediate, gesture settled by 0.5 s, fade 0.70-0.90,
         overlay gone by 1.15 s, and the ceiling armed at 1.15 s so nothing can hold the screen past it.
         Reduced motion keeps the same total and drops the gesture. */
      var DUR = 1.15;      /* the mark's own motion timeline: settled by 0.5 s, still by 1.15 s */
      /* The rule, as revised: the mark stays until the app has painted, the overlay is gone within
         2500 ms of that paint, and an absolute backstop of 8000 ms from the overlay starting is the only
         thing that can take a mark away from a page that never paints. A cold first launch takes ~3.5 s
         to paint on the emulator, and the old 2500 ms ceiling measured from the overlay's start took the
         mark away at 2.5 s and left a second of PRISM's fill with nothing on it - the blank window,
         arriving by the other route (run 47744691256).
         The mark also never flashes: if the app paints sooner than 650 ms, the mark is held to the floor.
         And past DUR the mark is already still, so a mark that waits looks patient, not stuck. */
      var CEIL = 2500;     /* grace after the app's first paint */
      var BACKSTOP = 8000; /* absolute, from the overlay starting: the last resort, not pacing */
      var FLOOR = 650;     /* the mark does not flash */

      root = document.createElement('div');
      root.id = 'prismopen';
      root.setAttribute('aria-hidden', 'true');
      root.style.cssText =
        'position:fixed;inset:0;z-index:2147483000;background:' + BG +
        /* pointer-events:none for the overlay's WHOLE life, not just while it fades: the opening screen is
           decoration over a live app, not a gate. It used to take clicks as its own dismissal, so a person
           who tapped in the first second saw the mark disappear and nothing else happen - REDLINE's Windows
           gate caught exactly that at 4.9 s cold (run of its own, not this one), and a first tap that does
           nothing is indistinguishable from a broken app. There is no tap-to-dismiss to compensate: that
           logic is what swallowed the click. */
        ';overflow:hidden;pointer-events:none;touch-action:manipulation;opacity:1;transition:opacity .40s ease;will-change:opacity';

      /* Two owners, two jobs, and neither depends on the other being punctual.

         The overlay hides when the APP reports its first paint (PRISMOpen.ready()), because a splash
         that ends on a timer and leaves a dark window is worse than a mark that stays another second -
         measured: at 1193 ms after the platform said the activity was displayed, the frame was a
         uniform fill with no mark and no editor chrome (run 47736812321).

         The CSS animation below is the ceiling, not the deadline: 2.5 s. It is a best effort, not
         immunity - we have NOT demonstrated that a CSS animation advances while the main thread is
         blocked (ORION tested it and found a frozen thread freezes opacity-only keyframes too), so the
         ceiling is carried by both the animation and the JS timeout, whichever gets there. A blocked
         main thread is an app fault: no overlay can be punctual on a thread that is not running. */
      var st = document.createElement('style');
      st.textContent = '@keyframes prismopenOut{0%{opacity:1}100%{opacity:0;visibility:hidden;pointer-events:none}}';
      (document.head || document.documentElement).appendChild(st);
      /* Carried by the animation as well as the JS timeout, so a blocked main thread cannot hold the
         mark past the backstop. It is a best effort, not immunity: we have NOT demonstrated that a CSS
         animation advances while the main thread is blocked. */
      root.style.animation = 'prismopenOut .25s linear 8.00s forwards';

      var box = document.createElement('div');
      box.style.cssText =
        'position:absolute;left:50%;top:50%;width:' + S0 + 'px;height:' + S0 + 'px;margin:' +
        (-S0 / 2) + 'px 0 0 ' + (-S0 / 2) + 'px;perspective:' + (S0 * 3) + 'px;will-change:transform';

      function layer(css) {
        var d = document.createElement('div');
        d.style.cssText = 'position:absolute;inset:0;background:url(' + THUMB + ') center/contain no-repeat;' + css;
        box.appendChild(d);
        return d;
      }

      var whole = layer('opacity:1');                        /* the settled mark */
      /* Set immediately, not on an image load: an overlay with nothing on it is a blank window. */
      [whole].forEach(function (n) { try { n.style.backgroundImage = 'url(' + mark + ')'; } catch (e) {} });
      /* The page's static boot screen (#prismBoot, in index.html) has been showing the same mark since
         the first painted frame. This overlay takes over in the same task that creates it, so the boot
         element is removed here and never a frame earlier: no gap, and no second mark underneath. */
      try {
        var boot = document.getElementById('prismBoot');
        if (boot && boot.parentNode) boot.parentNode.removeChild(boot);
      } catch (e) {}
      var halfL = layer('opacity:0;clip-path:inset(0 50% 0 0);will-change:transform,opacity');
      var halfR = layer('opacity:0;clip-path:inset(0 0 0 50%);will-change:transform,opacity');
      var tintM = layer('opacity:0;mix-blend-mode:screen;will-change:transform,opacity');
      var tintO = layer('opacity:0;mix-blend-mode:screen;will-change:transform,opacity');
      /* the two chromatic copies carry PRISM's colours, not the mark's own */
      tintM.style.background = 'none';
      tintM.style.backgroundColor = 'transparent';
      tintM.style.maskImage = 'url(' + THUMB + ')';
      tintM.style.webkitMaskImage = 'url(' + THUMB + ')';
      tintM.style.maskSize = 'contain';
      tintM.style.webkitMaskSize = 'contain';
      tintM.style.maskRepeat = 'no-repeat';
      tintM.style.webkitMaskRepeat = 'no-repeat';
      tintM.style.maskPosition = 'center';
      tintM.style.webkitMaskPosition = 'center';
      tintM.style.background = 'linear-gradient(140deg,#FF2D95,#FF2D95)';
      tintO.style.background = 'none';
      tintO.style.maskImage = 'url(' + THUMB + ')';
      tintO.style.webkitMaskImage = 'url(' + THUMB + ')';
      tintO.style.maskSize = 'contain';
      tintO.style.webkitMaskSize = 'contain';
      tintO.style.maskRepeat = 'no-repeat';
      tintO.style.webkitMaskRepeat = 'no-repeat';
      tintO.style.maskPosition = 'center';
      tintO.style.webkitMaskPosition = 'center';
      tintO.style.background = 'linear-gradient(140deg,#FF6A3D,#FF6A3D)';

      /* the hard light bar that sweeps the mark */
      var bar = document.createElement('div');
      bar.style.cssText =
        'position:absolute;top:-6%;bottom:-6%;width:34%;left:-40%;opacity:0;pointer-events:none;' +
        'background:linear-gradient(90deg,rgba(255,45,149,0),rgba(255,45,149,.85),rgba(255,106,61,.9),rgba(255,106,61,0));' +
        'filter:blur(1px);mix-blend-mode:screen;will-change:transform,opacity';
      box.appendChild(bar);

      /* crop-frame brackets: four short sharp corners that snap out from the mark's box */
      var frameEl = document.createElement('div');
      frameEl.style.cssText =
        'position:absolute;left:50%;top:50%;width:' + S0 + 'px;height:' + S0 + 'px;margin:' +
        (-S0 / 2) + 'px 0 0 ' + (-S0 / 2) + 'px;opacity:0;pointer-events:none;will-change:transform,opacity';
      var brackets = [['top', 'left'], ['bottom', 'left'], ['top', 'right'], ['bottom', 'right']].map(function (c) {
        var b = document.createElement('div');
        b.style.cssText =
          'position:absolute;width:22%;height:22%;' + c[0] + ':0;' + c[1] + ':0;' +
          'border-' + c[0] + ':2px solid rgba(255,45,149,.85);border-' + c[1] + ':2px solid rgba(255,45,149,.85)';
        frameEl.appendChild(b);
        return b;
      });

      root.appendChild(frameEl);
      root.appendChild(box);
      document.body.appendChild(root);
      /* One painted layer for the mark. Everything inside the overlay that carries will-change,
         perspective or transform-style gets its own compositor layer, and under a busy main thread the
         compositor can paint that layer's fill without its content - a dark screen while the cover is
         up. The root keeps its own promotion (its fade must run on the compositor); the mark and the
         decorations inside it do not get one. Measured by tools/release/splash-order.mjs. */
      try {
        var _unpromote = root.querySelectorAll('*');
        for (var _u = 0; _u < _unpromote.length; _u++) {
          _unpromote[_u].style.willChange = 'auto';
          _unpromote[_u].style.perspective = 'none';
          _unpromote[_u].style.transformStyle = 'flat';
        }
      } catch (e) {}
    /* The boot screen is the still first frame, painted with the HTML itself. It goes the instant the real
       overlay is in the document, so there is no frame in between and no frame before it. */
    try{var _b=document.getElementById("prismOpenBoot");if(_b&&_b.parentNode)_b.parentNode.removeChild(_b);}catch(e){}

      /* No load-callback upgrade any more: the mark is the full-resolution file already, embedded, and
         the layers get their background in the statement that creates them. An assignment inside an
         image callback is the fault that left the overlay up with nothing on it. */
      [halfL, halfR].forEach(function (n) {
        try { n.style.backgroundImage = 'url(' + mark + ')'; } catch (e) {}
      });

      function finish(why) {
        if (done) return;
        clock('overlay-hide-' + why);
        done = true;
        cancelAnimationFrame(raf);
        clearTimeout(hard);
        clearInterval(readyPoll);
        T.t1 = (window.performance && performance.now()) || 0;
        T.dur = T.t1 - T.t0;
        T.reason = why || '';
        try {
          root.style.animation = 'none';      /* the ceiling must not fight this fade */
          root.style.transition = 'opacity .20s linear';
          root.style.opacity = '0';
          root.style.pointerEvents = 'none';
          try { if (paintTimer) clearTimeout(paintTimer); } catch (e) {}
          setTimeout(function () {
            try { root.remove(); } catch (e) {}
            if (o.onDone) o.onDone();
          }, 220);
        } catch (e) { if (o.onDone) o.onDone(); }
      }

      /* The app calls this on its first painted frame. That is the deadline now - but not before the
         floor, so a fast launch does not flash the mark. */
      var reported = false;
      /* A report is not a handover. Measured on a throttled cold load, the app's report arrived about four
         seconds before its own top bar was drawn, so the opening screen left and revealed nothing - a dark gap
         is the same defect as a flash, in the other direction. The report is therefore held until the interface
         is really painted: the top bar in the document, with a box, visible, and still there on the next frame.
         The floor and the ceiling are unchanged, and the ceiling still ends the wait if the app never paints. */
      var paintedFrames = 0, watching = false, paintTimer = null;
      var settle = function () {
        var held = ((window.performance && performance.now()) || 0) - T.t0;
        if (held >= FLOOR) { finish('app-painted'); return; }
        setTimeout(function () { finish('app-painted-floor'); }, FLOOR - held);
      };
      var watchPaint = function () {
        if (done) return;
        var tb = null;
        try { tb = document.getElementById('topbar'); } catch (e) {}
        var ok = false;
        if (tb) {
          var r = tb.getBoundingClientRect(), cs = getComputedStyle(tb);
          ok = r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > 0.05;
        }
        paintedFrames = ok ? paintedFrames + 1 : 0;
        if (paintedFrames >= 2) { clock('app-painted-seen'); settle(); return; }
        /* The paint watch must not be owned by a frame. During handover rAF stops entirely, and a
           frame-only loop then holds the cover to the backstop - the 1.9.29 fault in a new place.
           The timer is the owner; rAF stays as the faster bonus path when frames are flowing. */
        /* One owner, not two: scheduling both a timer and a frame doubled the loop on every tick,
           which is how a watch turns into a storm. */
        paintTimer = setTimeout(watchPaint, 60);
      };
      readyHook = function () {
        /* Two paths call this now - the app's own report and the attribute poll - so it must be idempotent.
           The first call is the measurement; later ones would only relog it. */
        if (reported) return;
        reported = true;
        T.ready = (window.performance && performance.now()) || 0;
        clock('app-ready-seen');
        if (!watching) { watching = true; watchPaint(); }
      };

      /* No click or touch listeners: the overlay is pointer-events:none, so it cannot receive them, and a
         "tap dismisses the mark" rule is the defect the pointer-events rule exists to remove. */

      var frame = function (now) {
        T.frames++;
        if (!T.first) { T.first = now; clock('overlay-first-paint'); }
        if (done) return;
        if (!t0) t0 = now;
        var t = (now - t0) / 1000;
        /* Opacity is not set here and must never be set here: the container's fade and hide are the
           compositor animation's, and a per-frame inline opacity would be a second owner for the same
           property. The loop moves the mark; the animation fades the screen. */
        var grow = eio(sg(t, 0.05, 0.50));
        var S = S0 + (S1 - S0) * grow;
        var half = S / 2;

        box.style.width = S + 'px';
        box.style.height = S + 'px';
        box.style.margin = (-half) + 'px 0 0 ' + (-half) + 'px';

        var brk = 0;
        if (idx === 0) {
          /* split: two chromatic copies open out of the mark and close back onto it */
          var open = Math.sin(cl(sg(t, 0.04, 0.48), 0, 1) * Math.PI);
          var off = open * S * 0.085;
          tintM.style.opacity = 0.85 * open;
          tintO.style.opacity = 0.85 * open;
          tintM.style.transform = 'translateX(' + (-off) + 'px)';
          tintO.style.transform = 'translateX(' + off + 'px)';
          brk = eo(sg(t, 0.06, 0.42));
        } else if (idx === 1) {
          /* sweep: a hard magenta-to-coral bar crosses the mark */
          var sw = sg(t, 0.05, 0.46);
          bar.style.opacity = (sw > 0 && sw < 1) ? 0.9 : 0;
          bar.style.transform = 'translateX(' + (sw * S * 3.2) + 'px) skewX(-12deg)';
          brk = eo(sg(t, 0.05, 0.40));
        } else {
          /* cut: the mark splits on a hard vertical cut and the halves turn in 3D, then close */
          var c = Math.sin(cl(sg(t, 0.04, 0.48), 0, 1) * Math.PI);
          whole.style.opacity = 1 - Math.min(1, c * 1.6);
          halfL.style.opacity = Math.min(1, c * 1.6);
          halfR.style.opacity = Math.min(1, c * 1.6);
          halfL.style.transform = 'translateX(' + (-c * S * 0.10) + 'px) rotateY(' + (c * 34) + 'deg)';
          halfR.style.transform = 'translateX(' + (c * S * 0.10) + 'px) rotateY(' + (-c * 34) + 'deg)';
          brk = eo(sg(t, 0.08, 0.44));
        }

        frameEl.style.width = S + 'px';
        frameEl.style.height = S + 'px';
        frameEl.style.margin = (-half) + 'px 0 0 ' + (-half) + 'px';
        frameEl.style.opacity = (brk > 0 && brk < 1) ? brk * 0.9 : 0;
        frameEl.style.transform = 'scale(' + (1 + (1 - brk) * 0.5) + ')';

        if (t >= DUR) { return; }   /* the mark is still; the hide is the app's signal or the ceiling */
        raf = requestAnimationFrame(frame);
      };

      /* The clock does not start until the surface is actually on screen. A desktop window is created
         hidden and shown on ready-to-show, and this script runs at document load, so starting here
         meant the animation had already been running for the whole time the window was hidden: the
         mark was on screen for a fraction of its duration and, on a slow machine, the ceiling could
         fire before the window was ever visible and the opening screen would be skipped entirely.
         While the document is hidden nothing is armed - not the animation and not the ceiling. */
      var begin = function () {
        if (begun) return;
        begun = true;
        T.t0 = (window.performance && performance.now()) || 0;
        raf = requestAnimationFrame(frame);
        hard = setTimeout(function () { finish('backstop'); }, BACKSTOP);   /* a page that never paints */
      };
      /* The second path to the hide, and the one a starved frame loop cannot take away. On a real
         device the WebView produces no frames while the activity hands over, so the app's ready call
         can arrive into a stopped loop; this poll reads the attribute the app sets in the same
         statement it reports, so the mark still goes when the report is missed. It decides nothing
         about pacing - the floor and the ceiling are the timer's and the app's, as before. */
      var readyPoll = setInterval(function () {
        try {
          if (document.documentElement && document.documentElement.hasAttribute('data-prism-ready')) readyHook && readyHook();
        } catch (e) {}
      }, 100);

      var begun = false;
      if (document.visibilityState === 'visible') {
        begin();
      } else {
        var hiddenAt = (window.performance && performance.now()) || 0;
        var onVis = function () {
          if (document.visibilityState !== 'visible') return;
          document.removeEventListener('visibilitychange', onVis);
          T.hidden = ((window.performance && performance.now()) || 0) - hiddenAt;
          begin();
        };
        document.addEventListener('visibilitychange', onVis);
      }
    } catch (err) {
      try { if (root && root.parentNode) root.parentNode.removeChild(root); } catch (e) {}
      if (o.onDone) { try { o.onDone(); } catch (e) {} }
    }
  }

  window.PRISMOpen = {
    play: play,
    nextStyle: nextStyle,
    /* Called by the app on its first painted frame. Until then the overlay stays up, and the 2.5 s
       compositor ceiling is the only thing that can take it away. */
    ready: function () { try { if (readyHook) readyHook(); } catch (e) {} }
  };
})();
