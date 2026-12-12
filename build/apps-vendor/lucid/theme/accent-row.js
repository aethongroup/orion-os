/* The colour row: six palettes plus the product's own, saved on the device and restored on the next launch.
 *
 * Everything product-specific is an attribute rather than a constant in this file, because the same file
 * is meant to serve the next product: data-key names the storage entry, data-default and data-default-on
 * are the product's own accent in night and day, data-palettes is the list, and data-row is where it
 * mounts. A copy written against another product's key would appear to work while saving nothing, which is
 * the failure this parameterisation exists to make impossible.
 *
 * The row never touches the app's state: it writes its own key and sets data-pal on <html>, which is what
 * the palettes stylesheet reads. With no choice saved, nothing is set and the look is the look that shipped.
 */
(function () {
  'use strict';
  var s = document.currentScript;
  if (!s) return;
  var KEY = s.getAttribute('data-key') || 'accent.palette';
  var DEF = s.getAttribute('data-default') || '';
  var DEF_ON = s.getAttribute('data-default-on') || DEF;
  var ROW = s.getAttribute('data-row') || '[data-accent-row]';
  var NAMES = (s.getAttribute('data-palettes') || 'violet,silver,emerald,amber,rose,ocean').split(',');

  /* Swatch names are read aloud, so they have to be in the language the page is in. data-labels carries
     them per language - {"en":{...},"ar":{...}} - and the Arabic is written by hand, not transliterated.
     A product that passes no labels falls back to the palette key, which is at least a word. */
  var LABELS = {};
  try {
    var raw = JSON.parse(s.getAttribute('data-labels') || '{}');
    var lang = (document.documentElement.lang || 'en').split('-')[0].toLowerCase();
    LABELS = raw[lang] || raw.en || {};
  } catch (e) { LABELS = {}; }
  function labelFor(pal) {
    var key = pal || 'current';
    return LABELS[key] || key;
  }

  function read() { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } }
  function write(v) { try { if (v) localStorage.setItem(KEY, v); else localStorage.removeItem(KEY); } catch (e) {} }

  function apply(pal) {
    var root = document.documentElement;
    if (!pal) {
      root.removeAttribute('data-pal');
      /* Choosing "current" hands the accent back to the app, which is what a product's own default means:
         if that default is ever tuned, this row follows it instead of pinning yesterday's value. */
      root.style.removeProperty('--accent');
      root.style.removeProperty('--accent2');
      return;
    }
    root.setAttribute('data-pal', pal);
    /* The accent is written inline and important on purpose. The app sets --accent inline from its own
       saved setting on every apply, so a stylesheet rule alone loses to it and the swatch would appear to
       work while the app painted its old colour - the failure mode this whole file is written to avoid.
       Reading the colour out of the palette's own rule keeps one definition of each palette. */
    var probe = document.createElement('div');
    probe.setAttribute('data-pal', pal);
    probe.style.cssText = 'position:fixed;left:-9999px;top:0';
    document.body.appendChild(probe);
    var cs = getComputedStyle(probe);
    var a = cs.getPropertyValue('--accent').trim();
    var a2 = cs.getPropertyValue('--accent2').trim();
    document.body.removeChild(probe);
    if (a) root.style.setProperty('--accent', a, 'important');
    if (a2) root.style.setProperty('--accent2', a2, 'important');
  }

  function swatchColour(pal, row) {
    /* Read from the stylesheet rather than duplicated here: one definition of a palette's colour, in the
       file that defines the palette. A copy in this file would drift the first time a colour was tuned. */
    var probe = document.createElement('div');
    probe.setAttribute('data-pal', pal || 'violet');
    probe.style.display = 'none';
    row.appendChild(probe);
    var c = getComputedStyle(probe).getPropertyValue('--accent').trim();
    row.removeChild(probe);
    return c;
  }

  function mount() {
    var row = document.querySelector(ROW);
    if (!row || row.dataset.mounted === '1') return !!row;
    row.dataset.mounted = '1';
    row.className = 'accent-row';

    function paint() {
      var cur = read();
      row.innerHTML = '';
      /* "Current" is the product's own accent: choosing it clears the palette rather than pinning one, so
         the app follows its own default if that default is ever tuned. */
      [''].concat(NAMES).forEach(function (pal) {
        var hit = document.createElement('button');
        hit.type = 'button';
        hit.className = 'accent-hit';
        var dot = document.createElement('span');
        dot.className = 'accent-swatch' + ((cur || '') === pal ? ' cur' : '');
        var colour = pal ? swatchColour(pal, row) : DEF;
        if (!colour) colour = DEF;
        dot.style.setProperty('--c', colour);
        hit.appendChild(dot);
        hit.setAttribute('aria-label', labelFor(pal));
        hit.title = labelFor(pal);
        hit.dataset.pal = pal;
        hit.addEventListener('click', function () {
          write(pal);
          apply(pal);
          paint();
          try { document.dispatchEvent(new CustomEvent('accent-row:change', { detail: { palette: pal } })); } catch (e) {}
        });
        row.appendChild(hit);
      });
    }
    paint();
    return true;
  }

  apply(read());
  /* The appearance sheet is rebuilt on every open, so the row is re-mounted whenever it appears. */
  if (!mount()) {
    var mo = new MutationObserver(function () { mount(); });
    mo.observe(document.documentElement, { childList: true, subtree: true });
  }
})();
