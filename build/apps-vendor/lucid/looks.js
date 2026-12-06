/* LUCID look switcher (v35 preview). Additive: the app keeps working with no look set. */
(function () {
  var LOOKS = [
    { id: 'aurora', ar: 'شفق', en: 'Aurora' },
    { id: 'neon', ar: 'نيون', en: 'Neon' },
    { id: 'slate', ar: 'سليت', en: 'Slate' }
  ];
  var KEY = 'lucid.look';
  var qs = new URLSearchParams(location.search);
  var fromUrl = qs.get('look');
  var saved = null;
  try { saved = localStorage.getItem(KEY); } catch (e) {}
  var look = (fromUrl && LOOKS.some(function (l) { return l.id === fromUrl; })) ? fromUrl : (saved || null);

  function apply(id) {
    look = id;
    document.documentElement.setAttribute('data-look', id);
    try { localStorage.setItem(KEY, id); } catch (e) {}
    var bar = document.querySelector('.lookbar .lb');
    if (bar) {
      Array.prototype.forEach.call(bar.querySelectorAll('button[data-look]'), function (b) {
        b.classList.toggle('on', b.getAttribute('data-look') === id);
      });
    }
  }
  if (look) apply(look);

  function buildBar() {
    if (document.querySelector('.lookbar')) return;
    var wrap = document.createElement('div');
    wrap.className = 'lookbar';
    var box = document.createElement('div');
    box.className = 'lb';
    var lab = document.createElement('b');
    lab.textContent = 'الشكل';
    box.appendChild(lab);
    LOOKS.forEach(function (l) {
      var b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('data-look', l.id);
      b.textContent = l.ar + ' ' + l.en;
      b.onclick = function () { apply(l.id); };
      box.appendChild(b);
    });
    wrap.appendChild(box);
    document.body.appendChild(wrap);
  }

  if (qs.get('looks') === '1') {
    if (document.body) buildBar();
    else document.addEventListener('DOMContentLoaded', buildBar);
  }

  // a proper picker inside Settings > الشكل (no lookbar needed in production)
  function buildPicker() {
    var panel = document.querySelector('[data-panel="appearance"]');
    if (!panel || panel.querySelector('.look-pick')) return;
    var row = document.createElement('label');
    row.className = 'row col';
    var lab = document.createElement('span');
    lab.textContent = 'الشكل العام';
    var pick = document.createElement('div');
    pick.className = 'look-pick';
    LOOKS.forEach(function (l) {
      var b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('data-look', l.id);
      b.textContent = l.ar + ' · ' + l.en;
      if (l.id === look) b.className = 'on';
      b.onclick = function () {
        apply(l.id);
        Array.prototype.forEach.call(pick.querySelectorAll('button'), function (x) { x.classList.remove('on'); });
        b.classList.add('on');
      };
      pick.appendChild(b);
    });
    row.appendChild(lab);
    row.appendChild(pick);
    panel.appendChild(row);
  }
  document.addEventListener('DOMContentLoaded', buildPicker);
  document.addEventListener('click', function (e) {
    if (e.target && e.target.id === 'settingsBtn') setTimeout(buildPicker, 120);
  });

  window.LUCID_LOOKS = { set: apply, list: LOOKS, current: function () { return look || 'aurora'; } };
})();
