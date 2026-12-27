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

  /* THE DESKTOP COLUMN CARRIES BARE MARKS. His rule, 2026-12-18: no backdrop behind a desktop icon -
     the mark sits on the wallpaper. The dock keeps its tiles, because that is his own dock. So each app
     is kept as its parts here and drawn twice: a tile for the dock, and the same glyph with the tile's
     own colour as the stroke for the desktop. */
  function bare(bg, glyph) {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48">' +
      '<g fill="none" stroke="' + bg + '" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">' +
      glyph + '</g></svg>';
  }

  var APPS = {
    /* Files: the Windows folder */
    files: { bg: '#0f6cbd', fg: '#ffffff',
      glyph: '<path d="M12 17.5h8l2.6 3H36v14.5H12z"/>' },
    /* Terminal: a prompt in a pane */
    term: { bg: '#1b1b1b', fg: '#f2f2f2', ring: 'rgba(255,255,255,.16)',
      glyph: '<rect x="12" y="13" width="24" height="22" rx="2.5"/><path d="M17 20l4 3.4-4 3.4"/><path d="M24 27.5h6"/>' },
    /* Notes: a sheet with lines */
    notes: { bg: '#f5c33b', fg: '#3a2b06',
      glyph: '<path d="M16 12.5h13l4 4v19H16z"/><path d="M20.5 21h9M20.5 26h9M20.5 31h6"/>' },
    /* Settings: a gear */
    set: { bg: '#5c5c5c', fg: '#ffffff',
      glyph: '<circle cx="24" cy="24" r="4.4"/><path d="M24 13.5v4M24 30.5v4M13.5 24h4M30.5 24h4M17.4 17.4l2.8 2.8M27.8 27.8l2.8 2.8M30.6 17.4l-2.8 2.8M20.2 27.8l-2.8 2.8"/>' },
    /* System Monitor: a pulse */
    mon: { bg: '#107c10', fg: '#ffffff',
      glyph: '<path d="M12 25h5l3.4-7 4.2 13 3.2-6h8"/>' }
  };

  var ICO = {}, BARE = {};
  for (var a in APPS) {
    ICO[a] = tile(APPS[a].bg, APPS[a].fg, APPS[a].glyph, APPS[a].ring);
    BARE[a] = bare(APPS[a].bg, APPS[a].glyph);
  }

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
      if (!id) continue;
      /* the desktop column is bare; everything else - the dock above all - keeps its tile */
      var onDesk = !!(el.closest && el.closest('.homegrid'));
      var want = onDesk ? id + ':bare' : id;
      if (el.getAttribute('data-wico') === want) continue;
      el.setAttribute('data-wico', want);
      el.src = uri(onDesk ? BARE[id] : ICO[id]);
      el.removeAttribute('srcset');
      el.style.objectFit = 'contain';
      el.style.filter = onDesk ? 'drop-shadow(0 1px 2px rgba(0,0,0,.55))' : '';
    }
  }

  setInterval(paint, 900);
  document.addEventListener('DOMContentLoaded', paint);
  paint();
})();
