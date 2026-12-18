/* ============================================================================
   ORBIT — Windows icon language.

   The faithful Windows face carries Windows' tile language: a rounded square
   with a flat two-tone fill and a single-weight glyph inside it. The apps are
   still ours - Files, Notes, Terminal, Settings and System Monitor are ORBIT's
   programs and keep their own identity - but they are drawn in that language
   here rather than in the macOS or ORBIT pack.

   Only ever runs while <html data-face="windows">.
   ========================================================================= */
(function () {
  'use strict';

  function win() {
    return document.documentElement.getAttribute('data-face') === 'windows';
  }

  /* a tile: rounded square, flat fill, one glyph */
  function tile(bg, fg, glyph, ring) {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48">' +
      '<rect x="2" y="2" width="44" height="44" rx="10" fill="' + bg + '"/>' +
      (ring ? '<rect x="2.75" y="2.75" width="42.5" height="42.5" rx="9.25" fill="none" stroke="' + ring + '" stroke-width="1.5"/>' : '') +
      '<g fill="none" stroke="' + fg + '" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">' +
      glyph + '</g></svg>';
  }

  var ICO = {
    /* Files: the Windows folder, on a tile so it sits with the others */
    files: tile('#0f6cbd', '#ffffff',
      '<path d="M12 17.5h8l2.6 3H36v14.5H12z"/>'),
    /* Terminal: a prompt in a pane */
    term: tile('#1b1b1b', '#f2f2f2',
      '<rect x="12" y="13" width="24" height="22" rx="2.5"/><path d="M17 20l4 3.4-4 3.4"/><path d="M24 27.5h6"/>', 'rgba(255,255,255,.16)'),
    /* Notes: a sheet with lines */
    notes: tile('#f5c33b', '#3a2b06',
      '<path d="M16 12.5h13l4 4v19H16z"/><path d="M20.5 21h9M20.5 26h9M20.5 31h6"/>'),
    /* Settings: a gear */
    set: tile('#5c5c5c', '#ffffff',
      '<circle cx="24" cy="24" r="4.4"/><path d="M24 13.5v4M24 30.5v4M13.5 24h4M30.5 24h4M17.4 17.4l2.8 2.8M27.8 27.8l2.8 2.8M30.6 17.4l-2.8 2.8M20.2 27.8l-2.8 2.8"/>'),
    /* System Monitor: a pulse */
    mon: tile('#107c10', '#ffffff',
      '<path d="M12 25h5l3.4-7 4.2 13 3.2-6h8"/>')
  };

  var MAP = {
    files: 'files', file: 'files', finder: 'files', explorer: 'files',
    term: 'term', terminal: 'term', shell: 'term',
    notes: 'notes', note: 'notes',
    set: 'set', settings: 'set', sys: 'set',
    mon: 'mon', monitor: 'mon', sysmon: 'mon'
  };

  function uri(svg) {
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  function paint() {
    if (!win()) return;
    var imgs = document.querySelectorAll('img[data-app]');
    for (var i = 0; i < imgs.length; i++) {
      var el = imgs[i];
      var key = String(el.getAttribute('data-app') || '').toLowerCase();
      var id = MAP[key];
      if (!id || el.getAttribute('data-wico') === id) continue;
      el.setAttribute('data-wico', id);
      el.src = uri(ICO[id]);
      el.removeAttribute('srcset');
      el.style.objectFit = 'contain';
    }
  }

  setInterval(paint, 900);
  document.addEventListener('DOMContentLoaded', paint);
  paint();
})();
