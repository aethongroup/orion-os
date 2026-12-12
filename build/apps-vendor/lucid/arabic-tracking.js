/* Arabic tracking reset.
 *
 * Arabic letters join. letter-spacing puts air between letters that are meant to touch, so a tracked
 * Arabic word paints as separated letters; a negative value breaks the same join from the other side,
 * pulling letters into each other. Size does not make it safe, only harder to notice.
 *
 * Written from tools/arabic-tracking.md in aethongroup/datumhq at 59fdb01a. The rule is that file's:
 * any element whose text holds an Arabic letter gets letter-spacing normal, inline, in both
 * directions; the pass re-runs on load, on click, on hashchange and through an observer on DOM
 * changes; and it hands the value back when the text stops being Arabic, because this app switches
 * language in place and a pass that only ever sets normal leaves the English a new defect.
 *
 * Three things are this tree's, not the reference's:
 *   - the reset is set with !important, because styles.css carries
 *     `html[dir="rtl"] .brand-txt b{letter-spacing:.14em!important}` and an important stylesheet rule
 *     beats a plain inline one. The stylesheet is not edited: the pass overrides it, so a later edit to
 *     a CSS rule cannot bring the defect back.
 *   - the Arabic test includes the supplement and presentation-form blocks as well as 0600-06FF,
 *     because a rendered Arabic glyph can arrive as a presentation form. It can only catch more
 *     Arabic, never less.
 *   - the marker holds the inline value that was there before, as the reference's does, so handing
 *     back restores an author's own inline tracking instead of dropping it.
 */
(function () {
  'use strict';
  if (window.__lucidArabicTracking) return;
  window.__lucidArabicTracking = true;

  var AR = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
  var SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, OPTION: 1, BDI: 1 };
  var MARK = 'data-ar-ls';

  function untrack() {
    var els = document.querySelectorAll('*');
    for (var i = 0; i < els.length; i++) {
      var e = els[i];
      if (SKIP[e.tagName]) continue;
      var marked = e.getAttribute(MARK) !== null;
      if (AR.test(e.textContent || '')) {
        if (marked) continue;
        var ls;
        try { ls = getComputedStyle(e).letterSpacing; } catch (err) { continue; }
        /* Both signs, and 'normal' is not a number: parseFloat alone would treat it as NaN and a NaN
           test as a change. Idempotent, which is also what keeps the observer from feeding itself. */
        if (!ls || ls === 'normal' || isNaN(parseFloat(ls)) || parseFloat(ls) === 0) continue;
        e.setAttribute(MARK, e.style.letterSpacing || '');
        try { e.style.setProperty('letter-spacing', 'normal', 'important'); }
        catch (err) { e.style.letterSpacing = 'normal'; }
      } else if (marked) {
        /* The text was Arabic and is not any more: give back what was there, or nothing. */
        var prev = e.getAttribute(MARK);
        if (prev) { try { e.style.setProperty('letter-spacing', prev); } catch (err) { e.style.letterSpacing = prev; } }
        else e.style.removeProperty('letter-spacing');
        e.removeAttribute(MARK);
      }
    }
  }

  /* Applied synchronously, not on a frame. A reset that waits for requestAnimationFrame is a reset
     that does not happen where frames are not being produced - a headless render, a background tab, a
     WebView before its first frame - and the text is already on screen by then. Measured, not assumed:
     the first version deferred to rAF and did nothing at all in a headless Chrome. */
  function soon() { try { untrack(); } catch (e) { } }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', untrack);
  else untrack();
  document.addEventListener('click', soon, true);
  document.addEventListener('hashchange', soon);
  addEventListener('load', soon);
  if (window.MutationObserver) {
    new MutationObserver(soon).observe(document.documentElement, {
      subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['lang', 'dir']
    });
  }
})();
