/* LUCID click probe.
   The gate has to know which control a tap reached, and until now it could not: the shipped app installs no
   WebChromeClient, so console.log never reaches logcat, and every tap in the device gate printed "reached
   NOTHING". The one channel that does reach logcat is the shell's own probe bridge (window.LucidAndroid.probe),
   which is how the keyboard and direction lines already arrive. This writes a click through that same bridge.

   Why it matters beyond bookkeeping: at 360 CSS px the microphone and the send control are both accent-filled
   and lit to within 0.05 of each other, so the gate cannot tell them apart from pixels and reports
   COULD-NOT-RUN over a control whose id it already knows. A tap the page can name is a tap the gate can
   believe.

   The line's shape is fixed because the gate greps it:
     probe=click tag=<tagname> id=<element id or ->

   Nothing here changes what a click does. It listens in the capture phase, never stops propagation, and a
   failure to report is swallowed: a probe that breaks the page it is measuring is worse than no probe. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  root.__lucidClickProbe = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* The element a person would say they pressed: the nearest thing that carries an identity, else the target
     itself. A tap on the send button's icon reports the button, not the <svg>. */
  function identify(el) {
    if (!el) return null;
    /* THE CONTROL BEFORE THE ID. Measured 2026-12-23 (run 51259243717): the gate tapped the point the page
       itself gave for its send control, and the tap reached "probe=click tag=span id=sendIco" - the icon
       inside the button. This walked to the nearest ancestor carrying an id, and the icon has an id of its
       own, so it stopped at the icon and the gate refused a tap that had landed exactly where it aimed: it
       looks for the control, and "sendIco" is not the control. A person pressing the icon is pressing the
       button, so the button is named first and an id is the fallback for the things that have no button
       around them (the composer's own textarea#input, which is how that tap was always named correctly). */
    var control = el.closest ? el.closest('button,a,[data-act]') : null;
    var named = control || (el.closest ? el.closest('[id],button,a,[data-act],[data-copy-msg],[data-regen]') : null);
    var e = named || el;
    var tag = (e.tagName || '').toLowerCase();
    /* A CLICK THAT CANNOT NAME ITS TARGET STILL HAS TO SAY SOMETHING. This used to return null - and the line
       was dropped in silence - when the target was the document or a node with no tagName, which is one of the
       two ways run 51244828357 saw no click line at all for a tap that demonstrably worked. A probe whose
       report depends on the target being an element is a probe that goes quiet exactly when the tap is odd. */
    if (!tag) return { tag: 'unknown', id: '-' };
    return { tag: tag, id: e.id || '-' };
  }

  function format(el, phase) {
    var f = identify(el);
    if (!f) return '';
    /* BOTH FACTS ON ONE LINE, BECAUSE THEY ARE DIFFERENT FACTS. tag/id is the control that would receive the
       click; at= is the element the finger actually landed on. Run 51259243717 refused a tap that had landed
       exactly where the page aimed, because the line named only one of the two and it was the wrong one of
       the two: the icon inside the button. A reader can now see the control AND what was under the finger,
       and the gate can require a control without having to guess which word means which. */
    var hit = (el && el.tagName) ? (el.tagName || '').toLowerCase() : 'unknown';
    var hitId = (el && el.id) ? el.id : '-';
    return 'probe=click tag=' + f.tag + ' id=' + f.id + ' at=' + hit + '#' + hitId + (phase ? ' ev=' + phase : '');
  }

  function bind(win, doc) {
    if (!win || !doc || !doc.addEventListener) return null;
    /* TWO CHANNELS, AND THE SECOND ONE DOES NOT DEPEND ON THE FIRST. LucidAndroid.probe is declared on
       MainActivity itself rather than on the NativeBridge object the WebView is handed, so in the shipped app
       it is NOT on the injected interface and that call is a silent no-op; console.log is what reaches logcat,
       through Capacitor's console forwarding, which is the channel probe=kb has always arrived on. */
    function report(line) {
      if (!line) return;
      var sent = false;
      try {
        if (win.LucidAndroid && typeof win.LucidAndroid.probe === 'function') { win.LucidAndroid.probe(line); sent = true; }
      } catch (e) { /* the bridge is not the only way out */ }
      try {
        if (win.console && win.console.log) { win.console.log(line); sent = true; }
      } catch (e) { /* same */ }
      return sent;
    }
    /* A TAP IS NOT ALWAYS A CLICK. An input tap on a WebView produces pointer and touch events before any
       click, and a target the browser does not consider clickable produces none at all - which is the other
       way a working tap reported nothing. So the probe reports on the way down, on the way up and on the
       click, each with the phase it came from, and the gate can see which one the tap produced. Capture phase
       and no preventDefault: the page's own handlers run exactly as they did before. */
    function onEvent(phase) {
      return function (e) {
        try { report(format(e && e.target, phase)); } catch (err) { /* never let the probe raise into the page */ }
      };
    }
    var types = [['pointerdown', 'down'], ['touchend', 'up'], ['click', 'click']];
    for (var i = 0; i < types.length; i++) doc.addEventListener(types[i][0], onEvent(types[i][1]), true);

    /* WHERE THE CONTROLS ARE, SAID BY THE PAGE, BECAUSE THE GATE'S OWN COPY OF THAT IS A CLAIM.
       The gate kept the send button's centre in a file (composer-rect.json) and, for a right-to-left layout,
       mirrored its x: width minus x. Measured 2026-12-23 (run 51253478996), that mirror put the tap at CSS 89
       of 411 while the control was not there at all - the page named the tap's target as div id=app, the app's
       root, at both widths. A recorded rect taken from a live right-to-left session is already in the layout it
       will be tapped in, so mirroring it moves a correct coordinate to an empty one.
       The page cannot be wrong about its own geometry, so it says it: the two controls' boxes in CSS pixels and
       the viewport they were read in. It re-sends the line whenever that can have changed - a resize, the
       keyboard appearing or going away (visualViewport), typing that grows the textarea - and on a slow tick
       that only speaks when the numbers actually moved, so a still page stays quiet in the log.
       The shape is fixed because the gate greps it:
         probe=rect send=<l>,<t>,<r>,<b>|none composer=<l>,<t>,<r>,<b>|none vw=<n> vh=<n> */
    var lastRects = '';
    function box(el) {
      if (!el || typeof el.getBoundingClientRect !== 'function') return null;
      var r = el.getBoundingClientRect();
      if (!r || !r.width || !r.height) return null;
      return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)].join(',');
    }
    function rectsLine() {
      var byId = function (id) { try { return doc.getElementById ? doc.getElementById(id) : null; } catch (e) { return null; } };
      var vv = win.visualViewport || null;
      var vw = Math.round((vv && vv.width) || win.innerWidth || 0);
      var vh = Math.round((vv && vv.height) || win.innerHeight || 0);
      return 'probe=rect send=' + (box(byId('sendBtn')) || 'none') +
             ' composer=' + (box(byId('composer')) || 'none') +
             ' vw=' + vw + ' vh=' + vh;
    }
    function reportRects() {
      try {
        var line = rectsLine();
        if (line === lastRects) return;
        lastRects = line;
        report(line);
      } catch (e) { /* a probe that breaks the page is worse than no probe */ }
    }
    /* HOW MANY MESSAGES THE PAGE HOLDS, AND WHAT THE LAST ONE SAYS - the direct question, asked instead of
       inferred. Measured 2026-12-23 (run 51264045717): at 360 the send worked - the frames show the composer
       emptied and a second message with its reply - and the gate called it "no message went out" because the
       screen changed by 2.7% against a 3% bar. That check was not lying; it was measuring a proxy for "a
       message appeared", and 2.7 against 3.0 is the region where the threshold decides the verdict and the app
       does not. When a proxy and the thing it stands for can both be measured, measure the thing: the count and
       the last message's own words. The pixel diff stays in the gate as a second line, because a bubble that
       renders blank is a real failure a count cannot see. */
    function countLine() {
      var box = null;
      try { box = doc.getElementById ? doc.getElementById('messages') : null; } catch (e) { box = null; }
      if (!box || !box.querySelectorAll) return 'probe=count msgs=- last=-';
      var nodes = box.querySelectorAll('.msg');
      var n = nodes.length;
      var last = '-';
      if (n) {
        var text = (nodes[n - 1].textContent || '').replace(/\s+/g, ' ').trim();
        last = text ? text.slice(0, 80) : '-';
      }
      return 'probe=count msgs=' + n + ' last=' + last;
    }
    /* NO DEDUPE HERE, AND THAT IS THE POINT. The rect line is deduped because it is long and would flood a
       still page; the count is not, because the gate CLEARS THE LOGCAT BUFFER before each tap. Measured
       2026-12-23 (run 51270984128): the page reported probe=count msgs=2 and msgs=4 into a buffer the gate had
       just cleared, and the gate's "before" read found nothing - it asked for a value the page had no reason to
       repeat. One short line a second is cheap; a before-value that exists after any clear is not. */
    function reportCount() {
      try {
        report(countLine());
      } catch (e) { /* same */ }
    }
    var pending = null;
    function scheduleRects() {
      try {
        if (typeof win.setTimeout !== 'function') { reportRects(); return; }
        if (pending !== null) return;
        pending = win.setTimeout(function () { pending = null; reportRects(); }, 120);
      } catch (e) { /* same */ }
    }
    var watched = ['resize', 'orientationchange'];
    for (var j = 0; j < watched.length && typeof win.addEventListener === 'function'; j++) win.addEventListener(watched[j], scheduleRects);
    if (win.visualViewport && win.visualViewport.addEventListener) {
      win.visualViewport.addEventListener('resize', scheduleRects);
      win.visualViewport.addEventListener('scroll', scheduleRects);
    }
    var typing = ['input', 'focusin', 'focusout', 'keyup'];
    for (var k = 0; k < typing.length; k++) doc.addEventListener(typing[k], scheduleRects, true);
    try { if (typeof win.setInterval === 'function') win.setInterval(function () { reportRects(); reportCount(); }, 1000); } catch (e) { /* same */ }
    /* A MESSAGE ARRIVING IS A DOM EVENT, SO THE COUNT IS REPORTED WHEN IT HAPPENS rather than at the next tick:
       the gate reads the newest line after its tap and the wait can be a second instead of a guess. */
    try {
      var msgs = doc.getElementById ? doc.getElementById('messages') : null;
      if (msgs && win.MutationObserver) {
        new win.MutationObserver(reportCount).observe(msgs, { childList: true, subtree: true, characterData: true });
      }
    } catch (e) { /* the tick still reports it */ }
    scheduleRects();
    /* IT SAYS THAT IT STARTED, ONCE, IN THE SAME CHANNEL. Without this line, "no click line" cannot be told
       apart from "this module never initialised in that WebView", and those are two different fixes: run
       51249378210 proved the page's console reaches logcat (one console line during the composer tap) while no
       click line appeared, which left both explanations standing. One line settles it. */
    report('probe=clickprobe bound ' + types.length);
    /* The count comes after the line that says the module started, so the first thing in the log is still the
       probe announcing itself - the order the earlier test asserts and the order a reader expects. */
    reportCount();
    return { format: format, report: report, rects: rectsLine, reportRects: reportRects, count: countLine, reportCount: reportCount };
  }

  return { identify: identify, format: format, bind: bind };
});
