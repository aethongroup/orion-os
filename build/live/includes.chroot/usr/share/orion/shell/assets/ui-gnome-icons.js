/* ============================================================================
   ORBIT — GNOME icon language.

   The Linux face carries the icon language of a Linux desktop, not ours: flat
   shapes, a single accent per program, soft 12% corner rounding, and a drawing
   that reads at 24px because GNOME's own set is drawn to be legible small. What
   it does not carry is the glass, the rim and the two-tone bevel of the ORBIT
   pack - a Windows-style tile on a GNOME bar is our desktop wearing someone
   else's clothes, which is the same criticism the user made about the C: drive.

   The apps are still ours - Files, Terminal, Notes, Settings, System Monitor are
   ORBIT's programs - drawn in that system's idiom rather than in our own.

   Only ever runs while <html data-face="linux">.
   ========================================================================= */
(function () {
  'use strict';

  function linux() {
    return document.documentElement.getAttribute('data-face') === 'linux';
  }

  /* Adwaita's palette, which is what a GNOME desktop actually draws with. */
  var INK = '#241f31', BG = '#f6f5f4', BLUE = '#3584e4', ORANGE = '#ff7800',
      YELLOW = '#f6d32d', GREY = '#9a9996', TEAL = '#26a269';

  function plate(fill, inner) {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48">' +
      '<rect x="3" y="3" width="42" height="42" rx="9" fill="' + fill + '"/>' +
      '<g fill="none" stroke="' + INK + '" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
      inner + '</g></svg>';
  }

  var ICO = {
    /* Files — the plain two-lobe folder Adwaita draws, no gloss */
    files: plate('#eef1f5',
      '<path d="M11 17h8.5l3 3.5H37v17.5H11z" fill="#99c1f1" stroke="#1c71d8"/>'),
    /* Terminal — a prompt in a dark pane */
    term: plate('#2d2d33',
      '<rect x="12" y="14" width="24" height="20" rx="2.5" fill="#1b1b20" stroke="none"/>' +
      '<path d="M17 20l4.5 3.6L17 27.2" stroke="#f2f2f2"/><path d="M24 27.4h6.5" stroke="#f2f2f2"/>'),
    /* Notes — a sheet with a folded corner and rules */
    notes: plate('#fdf6d8',
      '<path d="M15 12h13l5 5v19H15z" fill="#ffffff"/>' +
      '<path d="M28 12v5h5"/><path d="M19 23h10M19 28h10M19 33h6"/>'),
    /* Settings — the gear, single weight */
    set: plate('#deddda',
      '<circle cx="24" cy="24" r="4.2" fill="#deddda"/>' +
      '<path d="M24 12.5v3.6M24 31.9v3.6M12.5 24h3.6M31.9 24h3.6M16 16l2.6 2.6M29.4 29.4L32 32M32 16l-2.6 2.6M18.6 29.4L16 32"/>'),
    /* System Monitor — GNOME's own metaphor: a live line on a grid */
    mon: plate('#eef1f5',
      '<rect x="11" y="13" width="26" height="22" rx="2" fill="#ffffff"/>' +
      '<path d="M14 29l4.5-6 4 4 4.5-8 4 10" stroke="#1c71d8"/>')
  };

  var MAP = {
    files: 'files', file: 'files', finder: 'files', explorer: 'files', archive: 'files',
    term: 'term', terminal: 'term', shell: 'term',
    notes: 'notes', note: 'notes',
    set: 'set', settings: 'set', sys: 'set',
    mon: 'mon', monitor: 'mon', sysmon: 'mon'
  };

  function uri(svg) {
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  function paint() {
    if (!linux()) return;
    var imgs = document.querySelectorAll('img[data-app]');
    for (var i = 0; i < imgs.length; i++) {
      var el = imgs[i];
      var key = String(el.getAttribute('data-app') || '').toLowerCase();
      var id = MAP[key];
      if (!id || el.getAttribute('data-gico') === id) continue;
      el.setAttribute('data-gico', id);
      el.src = uri(ICO[id]);
      el.removeAttribute('srcset');
      el.style.objectFit = 'contain';
    }
  }

  setInterval(paint, 900);
  document.addEventListener('DOMContentLoaded', paint);
  paint();
})();
