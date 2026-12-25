/* ============================================================================
   ORBIT — Material icon language.

   The Android face carries Material's idiom: a saturated solid shape with no
   bevel, a 24% corner radius, and glyphs that read at 24dp because Material
   draws them to be tapped, not admired. No glass, no rim, no two-tone shading -
   those belong to the ORBIT pack and to the desktop faces.

   The apps are ours; the drawing is Android's, the way every program on a phone
   is drawn in the platform's language rather than the vendor's.

   Only ever runs while <html data-face="android">.
   ========================================================================= */
(function () {
  'use strict';

  function android() {
    return document.documentElement.getAttribute('data-face') === 'android';
  }

  /* Material 3's baseline palette, which is what an Android home screen is drawn with. */
  var PRIMARY = '#6750a4', SECONDARY = '#625b71', TERTIARY = '#7d5260',
      BLUE = '#0b57d0', GREEN = '#146c2e', YELLOW = '#f9ab00', ON = '#ffffff';

  function shape(fill, inner) {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48">' +
      '<rect x="2" y="2" width="44" height="44" rx="12" fill="' + fill + '"/>' +
      '<g fill="none" stroke="' + ON + '" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">' +
      inner + '</g></svg>';
  }

  var ICO = {
    /* Files — Material's folder, filled */
    files: shape(BLUE,
      '<path d="M11 16h9l3 3.5h14V34H11z" fill="#ffffff" stroke="none"/>'),
    /* Terminal — a prompt, Material weight */
    term: shape('#1f1f1f',
      '<path d="M15 19l5 4.5-5 4.5" stroke="#8ab4f8" stroke-width="3"/>' +
      '<path d="M23 28.5h9" stroke="#8ab4f8" stroke-width="3"/>'),
    /* Notes — a sheet with rules */
    notes: shape(YELLOW,
      '<rect x="14" y="12" width="20" height="24" rx="2" fill="#ffffff" stroke="none"/>' +
      '<path d="M18 20h12M18 25h12M18 30h8" stroke="#8a6d00" stroke-width="2"/>'),
    /* Settings — Material's gear, solid */
    set: shape(SECONDARY,
      '<circle cx="24" cy="24" r="4.6" fill="#ffffff" stroke="none"/>' +
      '<path d="M24 12.5v3.4M24 32.1v3.4M12.5 24h3.4M32.1 24h3.4M16.2 16.2l2.4 2.4M29.4 29.4l2.4 2.4M31.8 16.2l-2.4 2.4M18.6 29.4l-2.4 2.4"/>'),
    /* System Monitor — a rising trace, the Material way */
    mon: shape(GREEN,
      '<path d="M12 31l6-8 5 5 6-11 7 14"/>'),
    /* Calculator — a keypad, drawn here so the tile never borrows another product's mark */
    calc: shape(TERTIARY,
      '<rect x="15" y="12" width="18" height="24" rx="2.5" fill="#ffffff" stroke="none"/>' +
      '<path d="M19 19h10M19 25h4M27 25h2M19 30h4M27 30h2" stroke="#7d5260" stroke-width="2.2"/>'),
    /* About — the information mark */
    about: shape(PRIMARY,
      '<circle cx="24" cy="24" r="9.4" stroke-width="2.4"/>' +
      '<path d="M24 22.6v8.4" stroke-width="2.6"/>' +
      '<circle cx="24" cy="18.2" r="1.7" fill="#ffffff" stroke="none"/>'),
    /* Text Editor — a page and a nib, never a mail envelope */
    edit: shape('#2f6df6',
      '<path d="M16 33.5h16" stroke-width="2.4"/>' +
      '<path d="M18 29.5l11.4-11.4 3.9 3.9L21.9 33.4z" fill="#ffffff" stroke="none"/>' +
      '<path d="M29.4 18.1l2.2-2.2 3.9 3.9-2.2 2.2z" fill="#dbe7ff" stroke="none"/>'),
    /* Security — a shield */
    sec: shape('#b3261e',
      '<path d="M24 12.5l9.6 3.8v8.2c0 6.2-4 10.6-9.6 12.5-5.6-1.9-9.6-6.3-9.6-12.5v-8.2z" stroke-width="2.4"/>')
  };

  /* A TILE WITH NO MARK OF ITS OWN SHOWS A QUESTION, NOT SOMEBODY ELSE'S ARTWORK. A borrowed mark looks
     finished and is not; a visible gap is a fix waiting to happen. */
  var PLACEHOLDER = shape('#5f6368',
    '<path d="M19.6 20.4a4.6 4.6 0 1 1 6.6 4.2c-1.4.7-1.9 1.4-1.9 2.9" stroke-width="2.6"/>' +
    '<circle cx="24.3" cy="32.4" r="1.7" fill="#ffffff" stroke="none"/>');

  var MAP = {
    files: 'files', file: 'files', finder: 'files', explorer: 'files', archive: 'files',
    term: 'term', terminal: 'term', shell: 'term',
    notes: 'notes', note: 'notes',
    set: 'set', settings: 'set', sys: 'set',
    mon: 'mon', monitor: 'mon', sysmon: 'mon',
    calc: 'calc', calculator: 'calc',
    about: 'about', info: 'about',
    edit: 'edit', textedit: 'edit', editor: 'edit', text: 'edit',
    sec: 'sec', security: 'sec', shield: 'sec'
  };

  function uri(svg) {
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  function paint() {
    if (!android()) return;
    var imgs = document.querySelectorAll('img[data-app]');
    for (var i = 0; i < imgs.length; i++) {
      var el = imgs[i];
      var key = String(el.getAttribute('data-app') || '').toLowerCase();
      var id = MAP[key];
      if (!id || el.getAttribute('data-aico') === id) continue;
      el.setAttribute('data-aico', id);
      el.src = uri(ICO[id]);
      el.removeAttribute('srcset');
      el.style.objectFit = 'contain';
    }
  }

  /* THE HOME GRID IS PAINTED BY APP ID, NOT BY POSITION. Its tiles carry data-a, and every one of them is
     looked up here: a tile whose app has a mark gets that mark, and a tile whose app has none gets the
     placeholder. Nothing falls through to whatever artwork the pack happened to hold - that is how a
     borrowed mark ended up on Text Editor. */
  function paintGrid() {
    if (!android()) return;
    var tiles = document.querySelectorAll('.hg[data-a]');
    for (var i = 0; i < tiles.length; i++) {
      var t = tiles[i];
      var id = String(t.getAttribute('data-a') || '').toLowerCase();
      var key = MAP[id] || '';
      if (t.getAttribute('data-aico') === (key || '__none')) continue;
      t.setAttribute('data-aico', key || '__none');
      var img = document.createElement('img');
      img.src = uri(key ? ICO[key] : PLACEHOLDER);
      img.setAttribute('alt', '');
      img.style.width = '40px';
      img.style.height = '40px';
      img.style.display = 'block';
      var first = t.firstElementChild;
      if (first && first.tagName === 'SPAN' && !first.classList.contains('dicon')) first = null;
      if (first) first.parentNode.replaceChild(img, first);
      else t.insertBefore(img, t.firstChild);
    }
  }

  function all() { paint(); paintGrid(); }

  setInterval(all, 900);
  document.addEventListener('DOMContentLoaded', all);
  all();
})();
