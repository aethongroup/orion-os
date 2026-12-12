/* Arabic tracking: any element whose text contains an Arabic letter gets its letter-spacing reset to
 * normal, in both directions, inline and important, and the pass re-runs whenever the DOM changes.
 *
 * Arabic letters join. letter-spacing puts air between letters that must touch, and negative tracking
 * pulls them into each other; both are wrong, and neither looks broken enough for anyone to report.
 * The test is the Unicode block, not lang or dir: lang="ar" misses an Arabic name inside an English
 * document, and dir=rtl includes Hebrew, which is right-to-left but does not join.
 *
 * Three things this does that the obvious version does not, and each of them was a defect first:
 *   - it sets the value with !important, because a stylesheet rule marked !important beats a plain
 *     inline style, and the reset would lose silently;
 *   - it marks only what it changed, in the same branch that changes it, and the mark holds the
 *     inline value that was there before (empty when there was none). An element the stylesheet had
 *     already made normal is never marked, so the hand-back cannot restore a value this pass
 *     invented; a marked element is skipped, which is where idempotence comes from;
 *   - it hands the value back when the text stops containing Arabic, because a language switched in
 *     place rewrites the same nodes and would otherwise keep the Arabic reset in English.
 *
 * It runs synchronously: first paint, click, hashchange, load, and the observer. A pass deferred to
 * requestAnimationFrame never runs in a headless render, and a check that silently does nothing
 * looks exactly like a check that passed.
 *
 * Rule and acceptance checks: aethongroup/datumhq tools/arabic-tracking.md
 */
(function () {
  var AR = /[\u0600-\u06FF]/;
  var SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, OPTION: 1, BDI: 1 };
  function untrack() {
    var els = document.querySelectorAll('*');
    for (var i = 0; i < els.length; i++) {
      var e = els[i];
      if (SKIP[e.tagName]) continue;
      var marked = e.getAttribute('data-ar-ls') !== null;
      if (AR.test(e.textContent || '')) {
        if (marked) continue;
        var ls = getComputedStyle(e).letterSpacing;
        if (ls && ls !== 'normal' && parseFloat(ls) !== 0) {
          e.setAttribute('data-ar-ls', e.style.letterSpacing || '');
          e.style.setProperty('letter-spacing', 'normal', 'important');
        }
      } else if (marked) {
        var prev = e.getAttribute('data-ar-ls');
        if (prev) e.style.setProperty('letter-spacing', prev);
        else e.style.removeProperty('letter-spacing');
        e.removeAttribute('data-ar-ls');
      }
    }
  }
  function soon() { untrack(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', untrack); else untrack();
  document.addEventListener('click', soon, true);
  document.addEventListener('hashchange', soon);
  addEventListener('load', soon);
  new MutationObserver(soon).observe(document.documentElement, {
    subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['lang', 'dir']
  });
})();
