/* ============================================================================
   ORBIT — GNOME interface behaviour.

   Only ever runs while <html data-ui="linux">. Two things a sheet cannot do:
   the clock GNOME writes ("Oct 29 11:10 AM"), and the workspace strip above
   the overview's app grid.

   The strip is the real workspace state, not a picture of one: each tile
   carries the desktop's own wallpaper and a block for every window that is
   actually open in that workspace, scaled from the window's own rectangle,
   and clicking a tile switches to it. A workspace with no windows shows a
   bare wallpaper, because that is what it is.
   ========================================================================= */
(function () {
  'use strict';
  var W = window;
  function linux() { return document.documentElement.getAttribute('data-ui') === 'linux'; }
  function $(s, r) { return (r || document).querySelector(s); }
  function rtl() { return document.documentElement.getAttribute('dir') === 'rtl'; }

  /* ---------------------------------------------------------------- clock */
  /* GNOME writes "Oct 29 11:10 AM": month, day, then the time, and the time
     follows the region's clock setting. */
  function clockText(d) {
    var loc = rtl() ? 'ar-EG' : (document.documentElement.getAttribute('lang') || 'en');
    try {
      var dm = new Intl.DateTimeFormat(loc, { month: 'short', day: 'numeric' }).format(d);
      var t = new Intl.DateTimeFormat(loc, { hour: 'numeric', minute: '2-digit' }).format(d);
      return dm + ' ' + t;
    } catch (e) { return d.toDateString(); }
  }
  function paintClock() {
    if (!linux()) return;
    var c = document.getElementById('tclk');
    if (!c) return;
    var want = clockText(new Date());
    if (c.textContent !== want) c.textContent = want;
  }

  /* ------------------------------------------------------- workspace strip */
  function wallpaper() {
    var d = document.getElementById('desktop');
    if (!d) return 'none';
    var bg = getComputedStyle(d).backgroundImage;
    if (bg && bg !== 'none') return bg;
    var w = $('.wall', d);
    return w ? getComputedStyle(w).backgroundImage : 'none';
  }
  function openWindows() {
    var out = [];
    var wins = document.querySelectorAll('#wins .win');
    for (var i = 0; i < wins.length; i++) {
      var r = wins[i].getBoundingClientRect();
      if (r.width > 40 && r.height > 40) out.push({ x: r.left, y: r.top, w: r.width, h: r.height });
    }
    return out;
  }
  function buildStrip() {
    if (!linux()) return;
    var l = document.getElementById('launcher');
    if (!l) { return; }
    var body = $('.smbody', l);
    if (!body) return;
    var strip = $('.gnws', l);
    if (!strip) {
      strip = document.createElement('div');
      strip.className = 'gnws';
      body.insertBefore(strip, body.firstChild);
    }
    var n = (typeof W.nWs === 'number' && W.nWs) || 1;
    var cur = (typeof W.curWs === 'number') ? W.curWs : 0;
    if (strip.children.length !== n) {
      strip.innerHTML = '';
      for (var i = 0; i < n; i++) {
        var b = document.createElement('button');
        b.className = 'gnwst';
        b.setAttribute('data-ws', String(i));
        b.innerHTML = '<i class="gnwsbg"></i><span class="gnwsw"></span>';
        b.onclick = function () {
          var k = parseInt(this.getAttribute('data-ws'), 10);
          try { if (typeof W.gotoWs === 'function') W.gotoWs(k); } catch (e) { }
        };
        strip.appendChild(b);
      }
    }
    var wall = wallpaper();
    var dw = (document.getElementById('desktop') || document.body).clientWidth || innerWidth;
    var dh = (document.getElementById('desktop') || document.body).clientHeight || innerHeight;
    var wins = openWindows();
    for (var j = 0; j < strip.children.length; j++) {
      var t = strip.children[j];
      t.classList.toggle('on', j === cur);
      var bg = $('.gnwsbg', t);
      if (bg && bg.style.backgroundImage !== wall) bg.style.backgroundImage = wall;
      var layer = $('.gnwsw', t);
      /* only the workspace in front has measurable windows; the others show
         their bare wallpaper, which is the truth about them */
      var sig = (j === cur) ? wins.map(function (r) { return [Math.round(r.x), Math.round(r.y), Math.round(r.w), Math.round(r.h)].join(','); }).join(';') : '';
      if (layer.dataset.sig === sig) continue;
      layer.dataset.sig = sig;
      layer.innerHTML = '';
      if (j !== cur) continue;
      wins.forEach(function (r) {
        var d = document.createElement('b');
        d.style.left = (r.x / dw * 100) + '%';
        d.style.top = (r.y / dh * 100) + '%';
        d.style.width = (r.w / dw * 100) + '%';
        d.style.height = (r.h / dh * 100) + '%';
        layer.appendChild(d);
      });
    }
  }

  /* ------------------------------------------------------------ activities */
  /* GNOME reaches everything through Activities, and the word is the control: a logo or a glyph in that
     slot is not GNOME, it is ORBIT's own button wearing a Linux bar. The label goes through t() so a
     translated pack can carry it; until the key exists in the packs, the platform's own word is the
     fallback rather than a shape that means nothing to a reader. The key itself belongs to the language
     lane, not to this file. */
  function activities() {
    if (!linux()) return;
    var bar = $('#tbar');
    if (!bar) return;
    if ($('#gnacts', bar)) return;
    var host = $('.l', bar) || bar;
    var b = document.createElement('button');
    b.id = 'gnacts';
    b.className = 'tbtn gnacts';
    b.type = 'button';
    /* t() answers a missing key with its own placeholder ('[[key]]'), which would put brackets on the
       bar - a fallback that fires only on an empty string never fires at all. */
    var label = (typeof t === 'function') ? String(t('activities') || '') : '';
    if (!label || /^\[\[.*\]\]$/.test(label)) label = 'Activities';
    b.textContent = label;
    b.setAttribute('aria-label', label);
    b.onclick = function () {
      try { if (typeof openOverview === 'function') openOverview(); } catch (e) {}
    };
    host.insertBefore(b, host.firstChild);
  }

  function tick() {
    if (!linux()) return;
    paintClock();
    buildStrip();
    activities();
  }
  setInterval(tick, 600);
  document.addEventListener('DOMContentLoaded', tick);
  tick();
})();
