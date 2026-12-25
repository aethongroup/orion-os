/* FORGE look picker - lands with looks.css. Applies the saved look on boot and adds
   the Look row to the Settings sheet every time the sheet is opened (the sheet is rebuilt). */
(function () {
  var LOOKS = [
    ['glass', 'Liquid Glass'], ['clay', 'Soft Clay'], ['workshop', 'Warm Workshop'],
    ['chrome', 'Liquid Chrome'], ['midcentury', 'Mid-Century'], ['forge08', '08 \u00b7 colour 01']
  ];
  var KEY = 'forge.look', DEF = '';  /* nothing is applied until the user picks */
  /* Hidden by default: the picker row only appears when a build turns it on (window.FORGE_SHOW_LOOK_PICKER)
     or the page is opened with ?lookpicker=1. Nothing a person sees first changes until he says so. */
  var SHOW = (typeof window.FORGE_SHOW_LOOK_PICKER === 'boolean') ? window.FORGE_SHOW_LOOK_PICKER
    : /[?&]lookpicker=1/.test(location.search);
  function get() { try { return localStorage.getItem(KEY) || '' } catch (e) { return '' } }
  function set(k) { try { localStorage.setItem(KEY, k) } catch (e) {} }
  function paintSend() {
    var s = document.getElementById('cxsend');
    if (!s) return;
    s.style.setProperty('background-image', 'var(--lk-lit)', 'important');
    s.style.setProperty('background-color', 'transparent', 'important');
  }
  function apply(k) {
    if (!k) return;
    document.documentElement.setAttribute('data-forgelook', k);
    var row = document.querySelector('#lkpick .lkpr');
    paintSend();
    if (row) [].forEach.call(row.children, function (c) { c.classList.toggle('on', c.dataset.k === k) });
  }
  function build() {
    if (!SHOW) return 'hidden';
    if (document.getElementById('lkpick')) return 'exists';
    var lab = [].filter.call(document.querySelectorAll('div,span,b,strong,p'), function (e) {
      return e.children.length === 0 && e.textContent.trim() === 'Publish server';
    }).pop();
    var card = lab && (lab.closest('div') || lab.parentElement);
    if (!card || !card.parentElement) return 'no host';
    var box = document.createElement('div');
    box.id = 'lkpick';
    if (card.className) box.className = card.className;
    box.innerHTML = '<div class="lkpt">Look</div><div class="lkpr"></div>';
    var row = box.querySelector('.lkpr');
    LOOKS.forEach(function (p) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'lkpb'; b.dataset.k = p[0]; b.textContent = p[1];
      b.onclick = function () { set(p[0]); apply(p[0]); };
      row.appendChild(b);
    });
    card.parentNode.insertBefore(box, card.nextSibling);
    apply(get() || document.documentElement.getAttribute('data-forgelook') || '');
    return 'ok';
  }
  window.FORGE_LOOK = { list: LOOKS.map(function (p) { return p[0] }), get: get, set: function (k) { set(k); apply(k) } };
  apply(get());
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (t && t.closest && t.closest('#cxset')) setTimeout(build, 60);
  }, true);
  if (document.readyState !== 'loading') setTimeout(build, 400);
  else document.addEventListener('DOMContentLoaded', function () { setTimeout(build, 400) });
})();
