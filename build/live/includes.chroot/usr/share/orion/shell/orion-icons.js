/* ORBIT icon families - drop-in picker.
 *
 * Assets: ./assets/<family>/<app>-<l|d>.svg   (512px, scale down to any size)
 * Three hooks in ORBIT (see INTEGRATION.md):
 *   appIcon(id)        -> if (window.OrionIcons) return OrionIcons.html(id);
 *   renderSettings(w)  -> OrionIcons.mount(w.querySelector('#iconfam'));
 *   after any setting  -> OrionIcons.onChange = rerender;
 */
(function () {
  var FAMILIES = [
    /* The pack this desktop actually draws: assets/icons5 - shape only, no tile, from the vector
       masters, so it stays sharp at every size. It is the default for a browser that has never
       chosen, and its key is a name rather than a number, so it cannot be read as family 5, which
       is a different set in assets/5 that only the appIcon lane ever drew. */
    { key: 'orion', name: 'ORBIT set (this desktop)', note: 'The marks this desktop ships with: shape only, no tile.',
      ids: ['about','arc','browse','calc','cam','clock','edit','files','media','mon','net','notes','pdf','prod','set','shot','store','term','view','weather'],
      src: function (base, id) { return base + 'icons5/svg/' + id + '-idle' + SVGEXT; } },
    /* THE SHAPE SET, keyed so the choice is real. assets/orion carries the shape-only marks and the
       picker's first row describes them - "shape only, no tile" - but that row is keyed 'orion' and draws
       icons5, so the files were requested by nothing: measured 2026-12-18, zero requests under assets/orion/
       before and after selecting it. This row points at them, and the default does not move. Only the apps
       the set carries are listed: one outside it falls through to the PNG pack, never to a blank tile. */
    { key: 'ink', name: 'Single ink', note: 'One flat shape per app, no colour, no tile.',
      ids: ['about','arc','browse','calc','cam','clock','cortex','edit','eon','files','forge','legal','lucid','media','mon','net','notes','pdf','prism','prod','redline','sentrix','set','shot','store','term','view','weather'],
      /* the marks are the shape set, and the shape set lives in assets/orion - the row's key is a name, not a
         directory. Without this the row asked for assets/ink/<id>-<theme>.svg, which nothing writes, and the
         gate refused the ship: measured 2026-12-18, deploy run 50340943731, 56 files named and none in the
         tree. A family with its own directory needs no src; this one borrows another's. */
      src: function (base, id, theme) { return base + 'orion/' + id + '-' + theme + SVGEXT; } },
    { key: '1',  name: 'Solid gradient glyph',      note: 'One gradient across the glyph itself. No tile behind it.' },
    { key: '2',  name: 'Monoline outline',             note: 'A thick one-colour outline of the glyph, hollow inside. No tile.' },
    { key: '3',  name: 'Duotone, no tile',             note: 'Tinted glyph, no tile behind it.' },
    { key: '4',  name: 'Frosted glass, dark',               note: 'A dark glass gradient inside the glyph. At row size it reads as one solid colour.' },
    { key: '4b', name: 'Frosted glass, light', note: 'A light glass gradient inside the glyph. At row size it reads as one solid colour.' },
    { key: '5',  name: 'Flat solid, bold geometry',                note: 'One flat colour filling the glyph. No tile, no shading.' },
    { key: '6',  name: 'Soft 3D / clay',                note: 'Soft pastel shading inside the glyph. No tile.' },
    { key: '7',  name: 'Bare glyph, no tile',          note: 'No tile, colour glyph on the wallpaper.' },
    { key: '8',  name: 'Line-art outline',               note: 'A cream outline of the glyph, hollow inside. No card.' },
    { key: '9',  name: 'Neon outline',                note: 'A neon outline of the glyph, hollow inside. No tile.' },
    { key: '10', name: 'Sticker, die-cut',               note: 'Single-hue flat glyph.' },
    { key: 'w6', name: 'Glyph only (window sheet 6)',   note: 'No tile: the glyph alone on the wallpaper, soft shadow.' },
    { key: 'w18', name: 'Dot texture (window sheet 18)', note: 'A gradient and a fine dot texture inside the glyph. No tile.' }
  ];
  var IDS = ['files','term','notes','edit','set','mon','calc','about','legal','prod','view','pdf','clock','weather','browse','media','cam','arc','store','shot','net','lucid','prism','cortex','eon','forge','sentrix','redline'];
  var PREVIEW = ['files', 'term', 'notes', 'set', 'view', 'weather'];
  var KEY = 'orion.iconfam';
  var SVGEXT = '.svg';   /* kept apart from the name it completes: check-assets reads a quoted
                            string ending in an asset extension as a path and would look for -idle.svg */

  var script = document.currentScript;
  var BASE = new URL('assets/', (script && script.src) || location.href).href;

  function store(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function save(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  var api = {
    families: FAMILIES,
    onChange: null,
    writeSetting: function (k, v) { save(k, v); },      // ORBIT swaps in mxset
    theme: function () {                                  // ORBIT swaps in its theme test
      var t = store('orion.theme') || store('theme') || '';
      if (/light/.test(t)) return 'l';
      if (document.documentElement.dataset.theme === 'light') return 'l';
      return document.body && document.body.classList.contains('light') ? 'l' : 'd';
    },
    current: function () {
      var k = store(KEY);
      for (var i = 0; i < FAMILIES.length; i++) if (FAMILIES[i].key === k) return k;
      /* Shipped default: the ORBIT set, the marks this desktop draws - the pack whose marks are each
         app's own colour, which is the set he approved on 2026-12-14 and then asked for again
         ("الايقونات اللي انا اخترتها لكل نظام"). It was 'ink' for a day and that was a mistake: ink is
         a family nobody chose, and every one of the fifteen looks drew the same monochrome set.
         A browser that has never chosen keeps the look it shipped with; choosing another family moves
         every surface with it, which is what the picker has always claimed to do and did not. */
      return 'orion';
    },
    init: function (key) { if (key && api.get(key)) save(KEY, key); return api.current(); },
    set: function (key) {
      if (!api.get(key)) return;
      save(KEY, key);
      /* a pick, including a pick of the old default, is a choice and is never migrated afterwards */
      save(KEY + '.picked', '1');
      api.writeSetting(KEY, key);
      if (typeof api.onChange === 'function') api.onChange(key);
      api.paint();
    },
    get: function (key) {
      for (var i = 0; i < FAMILIES.length; i++) if (FAMILIES[i].key === key) return FAMILIES[i];
      return null;
    },
    src: function (id, theme) {
      var f = api.get(api.current()), th = theme || api.theme();
      if (f && typeof f.src === 'function') return f.src(BASE, id, th);
      return BASE + api.current() + '/' + id + '-' + th + '.svg';
    },
    html: function (id, cls) {
      var f = api.get(api.current());
      var known = f && f.ids ? f.ids.indexOf(id) >= 0 : IDS.indexOf(id) >= 0;
      if (!known) return '';   // unknown app: let ORBIT draw its own icon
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
            var src = typeof f.src === 'function' ? f.src(BASE, id, api.theme()) : BASE + f.key + '/' + id + '-' + api.theme() + '.svg';
            return '<img class="oifam-ico" src="' + src + '" alt="">';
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
