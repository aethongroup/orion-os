/* ORION icon families - drop-in picker.
 *
 * Assets: ./assets/<family>/<app>-<l|d>.svg   (512px, scale down to any size)
 * Three hooks in ORION (see INTEGRATION.md):
 *   appIcon(id)        -> if (window.OrionIcons) return OrionIcons.html(id);
 *   renderSettings(w)  -> OrionIcons.mount(w.querySelector('#iconfam'));
 *   after any setting  -> OrionIcons.onChange = rerender;
 */
(function () {
  var FAMILIES = [
    { key: '1',  name: 'Solid on a gradient tile',      note: 'Glossy gradient tile, white glyph.' },
    { key: '2',  name: 'Monoline outline',             note: 'Pale tile, drawn line glyph.' },
    { key: '3',  name: 'Duotone, no tile',             note: 'Tinted disc, no tile.' },
    { key: '4',  name: 'Frosted glass, dark plate',               note: 'Dark glass, solid inner plate, white glyph.' },
    { key: '4b', name: 'Frosted glass, light plate', note: '4 glass, family 1 silhouette inside.' },
    { key: '5',  name: 'Flat solid, bold geometry',                note: 'Flat colour tile, no shading.' },
    { key: '6',  name: 'Soft 3D / clay',                note: 'Low-contrast pastel tile.' },
    { key: '7',  name: 'Bare glyph, no tile',          note: 'No tile, colour glyph on the wallpaper.' },
    { key: '8',  name: 'Line-art on card',               note: 'Cream tile, black line glyph.' },
    { key: '9',  name: 'Dark tile, neon accent',                note: 'Black tile, neon line glyph.' },
    { key: '10', name: 'Sticker, die-cut',               note: 'Single-hue flat glyph.' },
    { key: 'w6', name: 'Glyph only (window sheet 6)',   note: 'No tile: the glyph alone on the wallpaper, soft shadow.' },
    { key: 'w18', name: 'Dot texture (window sheet 18)', note: 'Gradient tile under a fine dot texture, white glyph.' }
  ];
  var IDS = ['files','term','notes','edit','set','mon','calc','about','legal','prod','view','pdf','clock','weather','browse','media','cam','arc','store','shot','net','lucid','prism','cortex','eon','forge','sentrix','redline'];
  var PREVIEW = ['files', 'term', 'notes', 'set', 'view', 'weather'];
  var KEY = 'orion.iconfam';

  var script = document.currentScript;
  var BASE = new URL('assets/', (script && script.src) || location.href).href;

  function store(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function save(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  var api = {
    families: FAMILIES,
    onChange: null,
    writeSetting: function (k, v) { save(k, v); },      // ORION swaps in mxset
    theme: function () {                                  // ORION swaps in its theme test
      var t = store('orion.theme') || store('theme') || '';
      if (/light/.test(t)) return 'l';
      if (document.documentElement.dataset.theme === 'light') return 'l';
      return document.body && document.body.classList.contains('light') ? 'l' : 'd';
    },
    current: function () {
      var k = store(KEY);
      for (var i = 0; i < FAMILIES.length; i++) if (FAMILIES[i].key === k) return k;
      /* Shipped default: flat solid tiles. At 20px in both themes a flat saturated tile keeps a crisp
         silhouette and a white glyph, where gradient, clay and textured tiles smear at that size. */
      return '5';
    },
    init: function (key) { if (key && api.get(key)) save(KEY, key); return api.current(); },
    set: function (key) {
      if (!api.get(key)) return;
      save(KEY, key);
      api.writeSetting(KEY, key);
      if (typeof api.onChange === 'function') api.onChange(key);
      api.paint();
    },
    get: function (key) {
      for (var i = 0; i < FAMILIES.length; i++) if (FAMILIES[i].key === key) return FAMILIES[i];
      return null;
    },
    src: function (id, theme) {
      return BASE + api.current() + '/' + id + '-' + (theme || api.theme()) + '.svg';
    },
    html: function (id, cls) {
      if (IDS.indexOf(id) < 0) return '';   // unknown app: let ORION draw its own icon
      return '<img class="' + (cls || 'ico oi') + '" data-app="' + id + '" src="' + api.src(id) + '" alt="" draggable="false">';
    },
    mount: function (host) {
      if (!host) return;
      host.innerHTML = '';
      var wrap = document.createElement('div');
      wrap.className = 'oifam-wrap';
      var grid = document.createElement('div');
      grid.className = 'oifam-grid';
      FAMILIES.forEach(function (f) {
        var card = document.createElement('button');
        card.type = 'button';
        card.className = 'oifam-card' + (f.key === api.current() ? ' on' : '');
        card.dataset.key = f.key;
        card.innerHTML =
          '<div class="oifam-row">' +
          PREVIEW.map(function (id) {
            return '<img class="oifam-ico" src="' + BASE + f.key + '/' + id + '-' + api.theme() + '.svg" alt="">';
          }).join('') +
          '</div><div class="oifam-name">' + f.key + ' &middot; ' + f.name + '</div><div class="oifam-note">' + f.note + '</div>';
        card.addEventListener('click', function () { api.set(f.key); });
        grid.appendChild(card);
      });
      wrap.appendChild(grid);
      var foot = document.createElement('p');
      foot.className = 'oifam-foot';
      foot.textContent = 'Applies to the dock, app grid, taskbar and store rows. Icons are 512px drawings, so they stay sharp at any size.';
      wrap.appendChild(foot);
      host.appendChild(wrap);
      api.paint();
    },
    paint: function () {
      var cur = api.current();
      Array.prototype.forEach.call(document.querySelectorAll('.oifam-card'), function (c) {
        c.classList.toggle('on', c.dataset.key === cur);
      });
      Array.prototype.forEach.call(document.querySelectorAll('img.oi'), function (im) {
        var id = im.getAttribute('data-app');
        if (id) im.src = api.src(id);
      });
    }
  };

  var css = document.createElement('style');
  css.textContent =
    'img.oi{object-fit:contain;display:block;pointer-events:none;border-radius:0!important}' +
    '.oifam-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}' +
    '.oifam-card{background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.12);border-radius:14px;padding:10px;text-align:left;cursor:pointer;color:inherit;font:inherit}' +
    '.oifam-card.on{border-color:#2F5BE0;box-shadow:0 0 0 2px rgba(47,91,224,.45)}' +
    '.oifam-row{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:4px;margin-bottom:8px}' +
    '.oifam-ico{width:100%;height:auto;aspect-ratio:1;object-fit:contain}' +
    '.oifam-name{font-size:12.5px;font-weight:600;line-height:1.3}' +
    '.oifam-note{font-size:11px;opacity:.65;line-height:1.35;margin-top:2px}' +
    '.oifam-foot{font-size:11.5px;opacity:.6;margin:10px 0 0}';
  document.head.appendChild(css);

  window.OrionIcons = api;
})();
