/* EON launch splash: plays one of the two opening films, alternating on every launch.
   Decorative only. It never gates a tap (pointer-events: none), never delays the app
   (the app renders underneath immediately), and it is skipped entirely under reduced motion.
   The film choice is shared with the first-open screen through eon_open_film. */
(function () {
  var K = 'eon_open_film';
  function reduced() { try { return !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; } }
  function light() { try { return (localStorage.getItem('eon_theme') || 'dark') === 'light'; } catch (e) { return false; } }
  var memo = null;
  // one film per launch: read the last one, store the other, remember it for this page load
  function film() {
    if (memo) return memo;
    var last = ''; try { last = localStorage.getItem(K) || ''; } catch (e) {}
    var f = last === 'a' ? 'b' : 'a';
    try { localStorage.setItem(K, f); } catch (e) {}
    memo = f; return f;
  }
  function play(o) {
    o = o || {};
    try {
      if (reduced()) return;                        // no motion: the app is already usable
      var f = film(), pale = light();
      var root = document.createElement('div');
      root.setAttribute('aria-hidden', 'true');
      root.style.cssText = 'position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;' +
        'pointer-events:none;background:' + (pale ? '#eef8fc' : (o.bg || '#030c1b')) + ';transition:opacity .45s ease';
      var s = Math.round(Math.min(window.innerWidth, window.innerHeight) * 0.46);
      var box = document.createElement('div');
      box.style.cssText = 'width:' + s + 'px;height:' + s + 'px;position:relative;pointer-events:none';
      if (pale) {
        // light theme keeps the still mark, never the light-on-black film
        box.style.background = 'url(' + (o.icon || 'arcs-512.png') + ') center/contain no-repeat';
      } else {
        box.style.background = 'url(' + (o.icon || 'arcs-512.png') + ') center/contain no-repeat';
        var v = document.createElement('video');
        v.muted = true; v.defaultMuted = true; v.playsInline = true; v.loop = true; v.preload = 'auto';
        v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.setAttribute('autoplay', '');
        v.poster = o.icon || 'arcs-512.png';
        v.style.cssText = 'width:100%;height:100%;object-fit:contain;display:block;mix-blend-mode:screen;' +
          '-webkit-mask-image:radial-gradient(circle at 50% 50%,#000 56%,transparent 74%);' +
          'mask-image:radial-gradient(circle at 50% 50%,#000 56%,transparent 74%)';
        var so = document.createElement('source');
        so.src = 'film-' + f + '-' + (window.innerWidth <= 600 ? '360' : '512') + '.mp4';
        so.type = 'video/mp4';
        v.appendChild(so); box.appendChild(v);
      }
      root.appendChild(box);
      document.body.appendChild(root);
      var vid = box.querySelector('video');
      if (vid) { try { var pr = vid.play(); if (pr && pr.catch) pr.catch(function () {}); } catch (e) {} }
      var done = false;
      function end() {
        if (done) return; done = true;
        try { root.style.opacity = '0'; setTimeout(function () { try { root.remove(); } catch (e) {} }, 470); } catch (e) {}
      }
      setTimeout(end, o.ms || 2300);
      window.addEventListener('load', function () { setTimeout(end, 1500); }, { once: true });
    } catch (e) { /* a splash must never break the app */ }
  }
  window.EONSplash = { play: play, film: film, reduced: reduced };
})();
