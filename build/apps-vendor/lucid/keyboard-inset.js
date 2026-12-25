/* LUCID keyboard inset.
   The page keeps its own measurement of the keyboard, because two other sources were measured and
   both were wrong on a real device:
   - env(safe-area-inset-*) knows nothing about the keyboard at all.
   - the Android shell's --ime arrived as 299px while the keyboard on screen was about 860px of the
     phone's 1920, and then as 0 with the keyboard still up (run 51042568196, logcat "insets ...
     ime=299" then "ime=0"). A window inset is measured against a window that is itself being
     resized, so it cannot be trusted alone either.
   What a WebView does report honestly is the visual viewport: when the keyboard opens, the visual
   viewport shrinks and the layout viewport does not. innerHeight - visualViewport.height is the
   keyboard, measured in the same pixels the CSS uses.
   The page writes the answer as --kb and the CSS takes the largest of the three sources, so a source
   that lies low cannot shrink the lift and one that lies high cannot stretch it. Nothing here
   replaces --ime; it is kept as the shell's own claim, and max() decides.
   Loaded before app.js so the first focus already has a listener. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  root.__lucidKeyboardInset = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* A keyboard is at least this much of the window, and never this much: below the floor it is a few
     pixels of viewport jitter or an autocomplete strip, above the ceiling it is not a keyboard but a
     number that arrived from the wrong place. */
  var FLOOR_RATIO = 0.12;
  var CEIL_RATIO = 0.85;
  /* How much shorter than its resting height a window has to be before it counts as resized by the
     keyboard rather than as a normal viewport change. 0.92 leaves room for a URL bar or a rotated
     phone and is nowhere near a keyboard, which is at least a quarter of the window. */
  var SHRINK_RATIO = 0.92;
  /* The most of the layout box a keyboard may take from the composer. Beyond this the lift is a number from
     the wrong place rather than a keyboard. */
  var MAX_LIFT_RATIO = 0.72;

  function num(v) {
    v = typeof v === 'number' ? v : parseFloat(v);
    return isFinite(v) && v > 0 ? v : 0;
  }

  function compute(o) {
    o = o || {};
    /* THE HEIGHT THE CSS ACTUALLY LAYS OUT AGAINST, not the window's. Measured on the phone: at 360 CSS px
       the window and the layout box agree and the composer sat correctly on the keyboard; at 411 the shell
       resizes the WebView window, innerHeight drops to the keyboard's top edge, and the page's layout box
       stays the full screen - so the composer was laid out at the bottom of a 1920-tall box and sat behind
       the keys, while every other number looked right. documentElement.clientHeight is the box the CSS uses,
       and comparing the visual viewport against IT is correct in both shapes: when the box shrinks with the
       window the difference is already zero, and when it does not the lift is still needed. */
    var layout = num(o.layoutHeight) || num(o.innerHeight);
    if (!layout) return 0;
    var floor = layout * (o.minRatio == null ? FLOOR_RATIO : o.minRatio);
    var ceil = layout * (o.maxRatio == null ? CEIL_RATIO : o.maxRatio);

    var vvHeight = num(o.vvHeight);
    var vvTop = num(o.vvOffsetTop);
    var lift = vvHeight > 0 ? Math.max(0, layout - vvHeight - vvTop) : 0;

    /* The shell's claim is used only when the viewport says nothing, and a value above the ceiling is
       discarded rather than clamped: clamping 268079 to 680 would lift the composer by a number nobody
       measured. */
    var shell = num(o.shellIme);
    if (lift === 0 && shell > 0 && shell <= ceil) lift = shell;

    if (lift < floor) return 0;
    if (lift > ceil) lift = ceil;
    /* NEVER ABOVE THE POINT WHERE THE CHAT HAS NO ROOM. Two sources that disagree by a lot must not push the
       composer into the middle of the screen: the lift is capped at MAX_LIFT_RATIO of the box the page lays
       out against, which leaves the conversation the majority of it. A named case, not a magic number. */
    var maxLift = Math.round(layout * MAX_LIFT_RATIO);
    if (lift > maxLift) lift = maxLift;
    return Math.round(lift);
  }

  function bind(win, doc) {
    if (!win || !doc || !doc.documentElement) return null;
    var root = doc.documentElement;
    var last = null;
    var timer = null;
    var focused = false;

    /* A REMEMBERED NUMBER IS NOT A MEASUREMENT. The shell's --ime is only used while the shell has spoken
       recently: measured 2026-12-25 on two builds (gate runs 51677766260 and 51684031193), at 411 CSS px the
       shell's inset listener never fired, the page kept the 299 it had from the previous width, and the
       composer floated 63 dp above a keyboard nothing had measured. STALE_MS is generous next to the shell's
       own poll (250 ms) and short next to a person opening a keyboard. */
    var STALE_MS = 1500;
    function shellIme() {
      try {
        var at = win.__lucidInsetsAt;
        if (typeof at !== 'number' || !isFinite(at) || (Date.now() - at) > STALE_MS) return 0;
        return parseFloat(win.getComputedStyle(root).getPropertyValue('--ime')) || 0;
      } catch (e) { return 0; }
    }

    function apply() {
      var vv = win.visualViewport;
      var lift = compute({
        layoutHeight: root.clientHeight,
        innerHeight: win.innerHeight,
        vvHeight: vv ? vv.height : 0,
        vvOffsetTop: vv ? vv.offsetTop : 0,
        shellIme: shellIme()
      });
      if (lift !== last) {
        last = lift;
        root.style.setProperty('--kb', lift + 'px');
        /* THE KEYBOARD COVERS THE SAFE AREA, SO IT MUST NOT BE PADDED FOR TWICE. --kbl is max(--sab, --kb)
           in the stylesheet; with the keyboard up that max is the keyboard, but the composer then adds the
           safe area again on top and the gate measured the result - run 51188959207, the composer 165 px
           (63 CSS px) above the keyboard's top edge at 411 while the shell's numbers said the keyboard was
           872 px and the visible frame ended at 1048. So while a keyboard is up, --kbl is the keyboard and
           nothing else; with none it is cleared and the stylesheet's max() takes over. */
        try {
          if (lift > 0) root.style.setProperty('--kbl', lift + 'px');
          else root.style.removeProperty('--kbl');
        } catch (e) { /* a failed override must not break the layout */ }
        /* The numbers the geometry is decided from, reported so a gate can read them instead of inferring
           them from a screenshot. Measured 2026-12-22: at 411 CSS px the composer sat behind the keyboard
           and two successive explanations were guesses, because nothing on the device said what innerHeight,
           the layout box and the visual viewport actually were at that moment. */
        try {
          var probe = 'probe=kb inner=' + win.innerHeight + ' client=' + root.clientHeight
            + ' vv=' + Math.round(vv ? vv.height : -1) + ' lift=' + lift
            + ' source=' + (lift > 0 ? 'measured' : 'none-reported')
            + ' composer=' + (function () {
              try {
                var el = doc.querySelector('#composer') || doc.querySelector('.composer');
                return el ? Math.round(el.getBoundingClientRect().bottom) : -1;
              } catch (e) { return -1; }
            })();
          if (win.console && win.console.log) win.console.log(probe);
          if (win.LucidAndroid && win.LucidAndroid.probe) win.LucidAndroid.probe(probe);
        } catch (e) { /* a probe that fails must not break the layout */ }
      }
      return lift;
    }

    /* The shell pushes --ime from its own thread and can arrive after the visual viewport has already
       settled, so while a field is focused the answer is re-read a few times a second. It stops on
       blur, and it writes nothing when nothing changed. */
    function poll(on) {
      if (on) {
        if (timer) return;
        timer = win.setInterval(apply, 250);
      } else if (timer) {
        win.clearInterval(timer);
        timer = null;
      }
    }

    apply();
    if (win.visualViewport && win.visualViewport.addEventListener) {
      win.visualViewport.addEventListener('resize', apply);
      win.visualViewport.addEventListener('scroll', apply);
    }
    win.addEventListener('resize', apply);
    win.addEventListener('orientationchange', apply);
    doc.addEventListener('focusin', function () { focused = true; apply(); poll(true); });
    doc.addEventListener('focusout', function () { focused = false; poll(false); win.setTimeout(apply, 60); });

    return { apply: apply, compute: compute };
  }

  return { compute: compute, bind: bind };
});
