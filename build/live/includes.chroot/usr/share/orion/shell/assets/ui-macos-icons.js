/* ============================================================================
   ORBIT — macOS icon set.

   The faithful interfaces carry the real systems' icon language, and the
   three ORBIT looks keep the family he picked. This file is the macOS half:
   it only ever runs while <html data-face="macos">, and it only touches the
   five programs the shell draws with its own art.

   These are drawn in the macOS language - a rounded squircle, a soft
   vertical gradient, a 1px inner highlight - rather than copied from Apple's
   artwork, which is the one thing that would turn this from a design into a
   problem. No Apple mark, no Apple wordmark.
   ========================================================================= */
(function () {
  'use strict';

  function svg(inner, defs) {
    var s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="96" height="96">' +
      '<defs>' + (defs || '') +
      '<clipPath id="sq"><rect x="0" y="0" width="96" height="96" rx="21.5"/></clipPath></defs>' +
      '<g clip-path="url(#sq)">' + inner + '</g>' +
      '<rect x=".5" y=".5" width="95" height="95" rx="21" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="1"/>' +
      '</svg>';
    return 'data:image/svg+xml,' + encodeURIComponent(s);
  }

  function grad(id, a, b, x2) {
    return '<linearGradient id="' + id + '" x1="0" y1="0" x2="' + (x2 === undefined ? 0 : x2) + '" y2="1">' +
      '<stop offset="0" stop-color="' + a + '"/><stop offset="1" stop-color="' + b + '"/></linearGradient>';
  }

  var ICONS = {};

  /* Files — the blue face of the Mac's file browser, drawn as a folder face */
  ICONS.files = svg(
    '<rect width="96" height="96" fill="url(#g)"/>' +
    '<path d="M14 66c0-4 2-6 6-6h56c4 0 6 2 6 6v6c0 6-4 10-10 10H24c-6 0-10-4-10-10z" fill="rgba(255,255,255,.22)"/>' +
    '<path d="M22 40h20l5 6h27c3 0 5 2 5 5v16c0 3-2 5-5 5H22c-3 0-5-2-5-5V45c0-3 2-5 5-5z" fill="#fff" opacity=".92"/>' +
    '<path d="M48 47c-6 0-11 4-13 9h5c1-3 4-5 8-5s7 2 8 5h5c-2-5-7-9-13-9z" fill="#2f7cf6"/>' +
    '<circle cx="35" cy="61" r="2.2" fill="#2f7cf6"/><circle cx="61" cy="61" r="2.2" fill="#2f7cf6"/>' +
    '<path d="M37 68c3 3 8 5 11 5s8-2 11-5" stroke="#2f7cf6" stroke-width="2.6" fill="none" stroke-linecap="round"/>',
    grad('g', '#4ea1ff', '#1d63e0')
  );

  /* Terminal — a black window with a prompt */
  ICONS.term = svg(
    '<rect width="96" height="96" fill="url(#g)"/>' +
    '<rect x="12" y="18" width="72" height="60" rx="8" fill="#101114" opacity=".92"/>' +
    '<rect x="12" y="18" width="72" height="13" rx="8" fill="rgba(255,255,255,.10)"/>' +
    '<circle cx="21" cy="24.5" r="2.4" fill="#ff5f57"/><circle cx="29" cy="24.5" r="2.4" fill="#febc2e"/><circle cx="37" cy="24.5" r="2.4" fill="#28c840"/>' +
    '<path d="M24 44l10 8-10 8" stroke="#e9f6ff" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<rect x="40" y="56" width="22" height="4" rx="2" fill="#e9f6ff"/>',
    grad('g', '#4a4f57', '#23262b')
  );

  /* Notes — a yellow pad */
  ICONS.notes = svg(
    '<rect width="96" height="96" fill="url(#g)"/>' +
    '<rect x="18" y="16" width="60" height="66" rx="7" fill="#fffdf5"/>' +
    '<rect x="18" y="16" width="60" height="13" rx="7" fill="#f7d774"/>' +
    '<g stroke="#d8d2c2" stroke-width="2.4" stroke-linecap="round">' +
    '<path d="M28 42h40"/><path d="M28 52h40"/><path d="M28 62h26"/></g>',
    grad('g', '#ffd964', '#f2b21c')
  );

  /* Settings — the gear */
  ICONS.set = svg(
    '<rect width="96" height="96" fill="url(#g)"/>' +
    '<g fill="#4a4f57"><path d="M48 30a18 18 0 100 36 18 18 0 000-36zm0 8a10 10 0 110 20 10 10 0 010-20z"/>' +
    '<g>' + Array.from({ length: 8 }).map(function (_, i) {
      var a = i * 45;
      return '<rect x="45" y="16" width="6" height="12" rx="2" transform="rotate(' + a + ' 48 48)"/>';
    }).join('') + '</g></g>' +
    '<circle cx="48" cy="48" r="9" fill="none" stroke="#e9eaee" stroke-width="4"/>',
    grad('g', '#e9eaee', '#b9bdc6')
  );

  /* System Monitor — the heartbeat */
  ICONS.mon = svg(
    '<rect width="96" height="96" fill="url(#g)"/>' +
    '<path d="M14 56h16l7-16 9 32 8-22 5 6h23" stroke="#2f7cf6" stroke-width="4.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<path d="M14 72h68" stroke="rgba(0,0,0,.12)" stroke-width="2"/>',
    grad('g', '#ffffff', '#dfe3ea')
  );

  /* the rest, for programs the shell draws with its own art once they open */
  ICONS.browse = svg(
    '<rect width="96" height="96" fill="url(#g)"/>' +
    '<circle cx="48" cy="48" r="30" fill="#f4f8ff"/>' +
    '<path d="M60 36L44 44l-8 16 16-8z" fill="#1d63e0"/>',
    grad('g', '#5fb2ff', '#1668d8')
  );
  ICONS.calc = svg(
    '<rect width="96" height="96" fill="url(#g)"/>' +
    '<rect x="20" y="16" width="56" height="16" rx="4" fill="#2b2f36"/>' +
    '<g fill="rgba(255,255,255,.85)">' +
    Array.from({ length: 9 }).map(function (_, i) {
      var c = i % 3, r = Math.floor(i / 3);
      return '<rect x="' + (20 + c * 19) + '" y="' + (40 + r * 14) + '" width="15" height="10" rx="3"/>';
    }).join('') + '</g><rect x="58" y="68" width="18" height="10" rx="3" fill="#ff9f0a"/>',
    grad('g', '#4b5057', '#2a2d33')
  );
  ICONS.editor = svg(
    '<rect width="96" height="96" fill="url(#g)"/>' +
    '<rect x="20" y="14" width="56" height="68" rx="6" fill="#fff"/>' +
    '<g stroke="#c9ccd3" stroke-width="2.6" stroke-linecap="round"><path d="M30 34h36"/><path d="M30 44h36"/><path d="M30 54h36"/><path d="M30 64h22"/></g>',
    grad('g', '#ffffff', '#dde1e8')
  );

  var done = {};

  function apply() {
    if (document.documentElement.getAttribute('data-face') !== 'macos') return;
    var imgs = document.querySelectorAll('img[data-app]');
    for (var i = 0; i < imgs.length; i++) {
      var im = imgs[i], id = im.getAttribute('data-app');
      if (!ICONS[id]) continue;
      if (im.getAttribute('data-macicon') === '1') continue;
      im.setAttribute('data-macicon', '1');
      im.setAttribute('src', ICONS[id]);
      im.removeAttribute('srcset');
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(apply, 400); });
  else setTimeout(apply, 400);
  setInterval(apply, 1200);
})();
