/* Direction, in two rules. Both exist because Arabic and English disagree about which way a line
   runs, and the browser settles that argument badly on its own.

   1. Tracking breaks Arabic joins. letter-spacing puts air between letters that are meant to touch,
      so a tracked Arabic word paints as loose letters. The size does not make it safe, only harder
      to notice: an eyebrow at 1.3px survives because the letters are big, and the next person who
      sets a smaller one inherits the bug. Negative tracking breaks the same join from the other
      side, pulling letters into each other, and the presentation variants set -0.01em to -0.03em
      on headings. So any element whose own text holds an Arabic letter loses its tracking in
      either direction, whatever the size. Latin-only elements keep theirs, because the wordmark
      and the platform tags are spaced on purpose.

   2. A version is one direction-isolated run. "1.8.6-1" inside a right-to-left line paints as
      "1-1.8.6", which is a different version, and someone comparing it against a file will read
      the wrong number. Every version-shaped run is wrapped in <bdi dir="ltr"> so it keeps its own
      direction wherever it lands.

   Both passes run on load, on language change, on clicks and hash changes, and on DOM changes,
   because the language switch and the page overlays rewrite text long after load. Each pass is
   idempotent: a second run finds nothing left to change, which is also what stops the observer
   from feeding itself. */
(function () {
  var AR = /[\u0600-\u06FF]/;
  var VER = /\d+\.\d+(?:\.\d+)*(?:-\d+)?/;
  var SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, OPTION: 1, BDI: 1 };

  function untrack(root) {
    var els = (root || document).querySelectorAll('*');
    for (var i = 0; i < els.length; i++) {
      var e = els[i];
      if (SKIP[e.tagName]) continue;
      /* The text the element renders, not only its own text nodes: a row whose Arabic label sits
         in a child still carries the tracking that loosens it, and a rule written for the row
         would come back the next time someone edits the child. */
      var marked = e.getAttribute('data-ar-ls') !== null;
      if (AR.test(e.textContent || '')) {
        if (marked) continue;
        var ls = getComputedStyle(e).letterSpacing;
        if (ls && ls !== 'normal' && parseFloat(ls) !== 0) {
          /* Important, because a stylesheet rule carrying !important beats a plain inline style
             and the reset would lose without saying so. The inline value that was there is kept
             on the element, so a switch back to English gets exactly that and not a guess. */
          e.setAttribute('data-ar-ls', e.style.letterSpacing || '');
          e.style.setProperty('letter-spacing', 'normal', 'important');
        }
      } else if (marked) {
        /* The text stopped holding Arabic - the language switched in place - so the tracking this
           pass removed goes back. Only for elements this pass marked: an author's own inline
           style is never touched. */
        var prev = e.getAttribute('data-ar-ls');
        if (prev) e.style.setProperty('letter-spacing', prev);
        else e.style.removeProperty('letter-spacing');
        e.removeAttribute('data-ar-ls');
      }
    }
  }

  function isolate(root) {
    var walker = document.createTreeWalker(root || document.body, NodeFilter.SHOW_TEXT, null, false);
    var hits = [], n;
    while ((n = walker.nextNode())) {
      var p = n.parentNode;
      if (!p || SKIP[p.nodeName]) continue;
      if (VER.test(n.nodeValue)) hits.push(n);
    }
    for (var k = 0; k < hits.length; k++) {
      var node = hits[k], parts = node.nodeValue.split(/(\d+\.\d+(?:\.\d+)*(?:-\d+)?)/);
      var frag = document.createDocumentFragment();
      for (var m = 0; m < parts.length; m++) {
        var part = parts[m];
        if (!part) continue;
        if (/^\d+\.\d+/.test(part)) {
          var b = document.createElement('bdi');
          b.setAttribute('dir', 'ltr');
          b.textContent = part;
          frag.appendChild(b);
        } else {
          frag.appendChild(document.createTextNode(part));
        }
      }
      node.parentNode.replaceChild(frag, node);
    }
  }

  function run() { isolate(); untrack(); }
  window.__i18nDir = run;

  var timer = null;
  function soon() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(function () { timer = null; run(); }, 90);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();

  document.addEventListener('click', soon, true);
  document.addEventListener('hashchange', soon);
  addEventListener('load', soon);
  new MutationObserver(soon).observe(document.documentElement, {
    subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['lang', 'dir']
  });
})();
