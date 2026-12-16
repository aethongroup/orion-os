/* ORION animated wallpapers.
   Ten wallpapers, ten different motions. Each one draws on its own canvas as the wallpaper
   layer itself - no video, no network, no image files.

   Contract for every design: draw(ctx, w, h, t, p, q, s) where
     w,h  = CSS pixels of the layer
     t    = seconds since the layer started
     p    = palette for the current theme
     q    = quality factor 0.35..1 (reduced automatically if frames get expensive)
     s    = the design's own state, rebuilt on resize by setup()

   The controller owns the things that keep a phone cool:
     - stops entirely while the document is hidden
     - stops when the layer is scrolled out of view
     - drops to a single still frame after 25s without input
     - single still frame under prefers-reduced-motion
     - single still frame in battery saver / low battery / save-data
     - lowers q if the average frame time goes over 24ms
   No network calls. Nothing here writes to storage. */
(function () {
  'use strict';
  var DPR_CAP_MOBILE = 1.5, DPR_CAP_DESKTOP = 2, IDLE_MS = 25000, SLOW_MS = 24;
  /* a wallpaper is soft by nature: rendering it below CSS size and letting the browser scale it
     up costs nothing visible and takes most of the pixel work out of the frame. 30fps is plenty
     for slow motion, and halving the frames leaves the rest of the shell its budget. */
  var SCALE_MOBILE = 0.6, SCALE_DESKTOP = 0.8, FPS_CAP = 30;

  /* ---------- the hue comes from the shell's accent ----------
     The shell sets --ac on the document root (a hex). Every colour below keeps its own lightness and
     saturation and only its hue moves, rotated by the distance between the current accent and the
     accent this palette was drawn for. At that accent the rotation is zero and the palette is byte for
     byte the one that shipped, so the design does not change - only the hue follows a new accent. */
  var ACCENT_REF = 232.67;   /* the hue of #7c8cff, the accent the shipped palette was drawn for */
  function hexToHsl(hex) {
    var h = hex.replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var r = parseInt(h.slice(0, 2), 16) / 255, g = parseInt(h.slice(2, 4), 16) / 255, b = parseInt(h.slice(4, 6), 16) / 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn, hue = 0, sat = 0;
    if (d) {
      sat = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      if (mx === r) hue = ((g - b) / d + (g < b ? 6 : 0));
      else if (mx === g) hue = (b - r) / d + 2;
      else hue = (r - g) / d + 4;
      hue *= 60;
    }
    return [hue, sat * 100, l * 100];
  }
  function hslToHex(h, s, l) {
    h = ((h % 360) + 360) % 360; s = Math.min(100, Math.max(0, s)) / 100; l = Math.min(100, Math.max(0, l)) / 100;
    var c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2, r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; } else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; } else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
    function two(v) { var n = Math.round((v + m) * 255); n = n < 0 ? 0 : n > 255 ? 255 : n; return (n < 16 ? '0' : '') + n.toString(16); }
    return '#' + two(r) + two(g) + two(b);
  }
  function accentHue() {
    try {
      var v = getComputedStyle(document.documentElement).getPropertyValue('--ac').trim();
      if (!/^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(v)) return null;
      return hexToHsl(v)[0];
    } catch (e) { return null; }
  }
  function hueShift() {
    var h = accentHue();
    if (h == null || isNaN(h)) return 0;
    var d = h - ACCENT_REF;
    return ((d % 360) + 360) % 360;
  }
  function followAccent(palette, shift) {
    if (!shift) return palette;
    palette.a = hslToHex(hexToHsl(palette.a)[0] + shift, hexToHsl(palette.a)[1], hexToHsl(palette.a)[2]);
    palette.b = hslToHex(hexToHsl(palette.b)[0] + shift, hexToHsl(palette.b)[1], hexToHsl(palette.b)[2]);
    palette.c = hslToHex(hexToHsl(palette.c)[0] + shift, hexToHsl(palette.c)[1], hexToHsl(palette.c)[2]);
    palette.d = hslToHex(hexToHsl(palette.d)[0] + shift, hexToHsl(palette.d)[1], hexToHsl(palette.d)[2]);
    return palette;
  }
  function pal(theme) {
    var shift = hueShift();
    if (theme === 'light') return followAccent({
      bg: '#e9edf5', a: '#9fb8ff', b: '#ffc9e2', c: '#8fe0d2', d: '#ffe0a8',
      ink: '#1a2130', mode: 'source-over', scrim: 'rgba(246,248,252,'
    }, shift);
    return followAccent({
      bg: '#070a12', a: '#5f7dff', b: '#b071ff', c: '#3ad0c6', d: '#ffb257',
      ink: '#eaf0ff', mode: 'lighter', scrim: 'rgba(4,6,12,'
    }, shift);
  }
  function rgba(hex, a) {
    var n = parseInt(hex.slice(1), 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }
  function sprite(color, size) {
    var c = document.createElement('canvas'); c.width = c.height = size;
    var g = c.getContext('2d');
    var rg = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    rg.addColorStop(0, color);
    rg.addColorStop(0.45, color.replace(/,[^,]*\)$/, ',0.45)'));
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rg; g.fillRect(0, 0, size, size);
    return c;
  }
  /* a 4x64 vertical ramp: transparent, bright, transparent. Stretched per column it draws a curtain. */
  function rampSprite(hex) {
    var c = document.createElement('canvas'); c.width = 4; c.height = 64;
    var g = c.getContext('2d');
    var lg = g.createLinearGradient(0, 0, 0, 64);
    lg.addColorStop(0, rgba(hex, 0)); lg.addColorStop(0.3, rgba(hex, 0.35));
    lg.addColorStop(0.8, rgba(hex, 0.95)); lg.addColorStop(1, rgba(hex, 0));
    g.fillStyle = lg; g.fillRect(0, 0, 4, 64);
    return c;
  }
  /* a 4x64 droplet trail: nothing at the top, wet at the bottom. */
  function dropSprite(hex) {
    var c = document.createElement('canvas'); c.width = 4; c.height = 64;
    var g = c.getContext('2d');
    var lg = g.createLinearGradient(0, 0, 0, 64);
    lg.addColorStop(0, rgba(hex, 0)); lg.addColorStop(0.7, rgba(hex, 0.26)); lg.addColorStop(1, rgba(hex, 0.6));
    g.fillStyle = lg; g.fillRect(0, 0, 4, 64);
    return c;
  }
  function hash(i) { var x = Math.sin(i * 127.1) * 43758.5453; return x - Math.floor(x); }

  /* ---------- the ten ---------- */
  var DESIGNS = [
    { n: 1, id: 'drift', en: 'Drifting gradient', ar: 'تدرّج منجرف',
      note: { en: 'Four soft fields of colour drift on slow ellipses and blend into each other.',
              ar: 'أربعة حقول لونية ناعمة تنجرف في مدارات بيضاوية بطيئة وتتمازج.' },
      setup: function (s, p) {
        s.sp = [sprite(rgba(p.a, .9), 256), sprite(rgba(p.b, .85), 256), sprite(rgba(p.c, .8), 256), sprite(rgba(p.d, .6), 256)];
      },
      draw: function (c, w, h, t, p, q, s) {
        c.fillStyle = p.bg; c.fillRect(0, 0, w, h);
        c.globalCompositeOperation = p.mode;
        var base = Math.max(w, h);
        for (var i = 0; i < s.sp.length; i++) {
          var ph = i * 1.7, r = base * (0.66 - i * 0.06);
          var x = w * (0.5 + 0.34 * Math.cos(t * 0.06 + ph));
          var y = h * (0.5 + 0.3 * Math.sin(t * 0.045 + ph * 1.3));
          c.globalAlpha = 0.6 - i * 0.07;
          c.drawImage(s.sp[i], x - r / 2, y - r / 2, r, r);
        }
        c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
      } },

    { n: 2, id: 'aurora', en: 'Slow aurora curtains', ar: 'ستائر الشفق',
      note: { en: 'Three curtains of light hang from the top of the sky and ripple sideways, brightest along the hem.',
              ar: 'ثلاث ستائر ضوء تتدلى من أعلى السماء وتتموج جانبياً، وأشد ما تكون سطوعاً عند حافتها.' },
      draw: function (c, w, h, t, p, q, s) {
        c.fillStyle = p.bg; c.fillRect(0, 0, w, h);
        c.globalCompositeOperation = p.mode;
        var cols = [{ col: p.c, x: 0.34, sp: 0.10, a: 0.30, hem: 0.52, span: 0.34 },
                    { col: p.a, x: 0.54, sp: -0.07, a: 0.26, hem: 0.62, span: 0.30 },
                    { col: p.b, x: 0.68, sp: 0.05, a: 0.22, hem: 0.44, span: 0.24 }];
        for (var k = 0; k < cols.length; k++) {
          var C = cols[k];
          var cx = w * (C.x + 0.05 * Math.sin(t * C.sp * 2 + k));
          var span = w * C.span, step = Math.max(3, Math.round(w / 140));
          for (var x = cx - span; x <= cx + span; x += step) {
            var u = (x - cx) / span;
            var prof = Math.pow(Math.max(0, 1 - u * u), 1.4);
            if (prof <= 0.01) continue;
            var hem = h * (C.hem + 0.06 * Math.sin(x / w * 9 + t * 1.3 + k) + 0.025 * Math.sin(x / w * 23 - t * 0.9));
            var top = h * (0.04 + 0.02 * Math.sin(x / w * 5 - t * 0.6 + k));
            if (!s.ramp) s.ramp = {};
            var sp2 = s.ramp[C.col];
            if (!sp2) sp2 = s.ramp[C.col] = rampSprite(C.col);
            c.globalAlpha = Math.min(1, C.a * prof * 1.9);
            c.drawImage(sp2, x, top, step + 1, hem - top);
          }
        }
        c.globalAlpha = 1;
        c.globalCompositeOperation = 'source-over';
      } },
    { n: 3, id: 'stars', en: 'Starfield with depth', ar: 'حقل نجوم بعمق',
      note: { en: 'Stars stream toward you out of a vanishing point and brighten as they near.',
              ar: 'نجوم تتدفق نحوك من نقطة تلاشٍ وتزداد سطوعاً كلما اقتربت.' },
      setup: function (s) {
        s.st = [];
        for (var i = 0; i < 340; i++) s.st.push({ x: Math.random() * 2 - 1, y: Math.random() * 2 - 1, z: Math.random(), tw: Math.random() * 6.28 });
      },
      draw: function (c, w, h, t, p, q, s) {
        c.fillStyle = p.bg; c.fillRect(0, 0, w, h);
        var cx = w * 0.5, cy = h * 0.44, f = Math.min(w, h) * 0.95;
        if (!s.glow) s.glow = sprite(rgba(p.a, .5), 256);
        c.globalCompositeOperation = p.mode; c.globalAlpha = 0.28;
        c.drawImage(s.glow, cx - w * 0.55, cy - w * 0.55, w * 1.1, w * 1.1);
        c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
        var n = Math.max(80, Math.round(s.st.length * q));
        for (var i = 0; i < n; i++) {
          var o = s.st[i];
          var z = ((o.z - t * 0.05) % 1 + 1) % 1;
          var k = 0.06 + z * 1.15;
          var x = cx + o.x * f * k, y = cy + o.y * f * k;
          if (x < -10 || x > w + 10 || y < -10 || y > h + 10) continue;
          var a = Math.min(1, (1 - z) * 1.15) * (0.6 + 0.4 * Math.sin(t * 2 + o.tw));
          var r = 0.5 + (1 - z) * 2.2;
          c.fillStyle = rgba(i % 6 === 0 ? p.c : p.ink, Math.max(0.06, a));
          c.fillRect(x, y, r, r);
        }
      } },

    { n: 4, id: 'parallax', en: 'Layered parallax', ar: 'طبقات متوازية',
      note: { en: 'A quiet moon and four ridgelines pan past each other; the near ridge is darkest and moves fastest.',
              ar: 'قمر هادئ وأربعة خطوط تلال تعبر أمام بعضها، وأقربها أغمق وأسرع حركة.' },
      draw: function (c, w, h, t, p, q) {
        c.fillStyle = p.bg; c.fillRect(0, 0, w, h);
        var mx = w * (0.74 + 0.02 * Math.sin(t * 0.04)), my = h * 0.20;
        var g = c.createRadialGradient(mx, my, 0, mx, my, h * 0.22);
        g.addColorStop(0, rgba(p.ink, 0.16)); g.addColorStop(1, rgba(p.ink, 0));
        c.fillStyle = g; c.fillRect(mx - h * 0.22, my - h * 0.22, h * 0.44, h * 0.44);
        var mg = c.createRadialGradient(mx, my, 0, mx, my, h * 0.06);
        mg.addColorStop(0, rgba(p.ink, 0.34)); mg.addColorStop(0.55, rgba(p.ink, 0.18)); mg.addColorStop(1, rgba(p.ink, 0));
        c.fillStyle = mg; c.beginPath(); c.arc(mx, my, h * 0.06, 0, 6.283); c.fill();
        for (var L = 0; L < 4; L++) {
          var depth = (L + 1) / 4;
          var y0 = h * (0.50 + depth * 0.26), amp = h * (0.025 + depth * 0.055);
          var sp = 3 + depth * 18, sh = t * sp;
          c.fillStyle = rgba(L % 2 ? p.b : p.a, 0.05 + depth * 0.13);
          c.beginPath(); c.moveTo(-2, h);
          for (var i = 0; i <= 64; i++) {
            var x = (i / 64) * (w + 4) - 2;
            var u = (x + sh) / w;
            var y = y0 - Math.sin(u * 5.1 + L * 1.9) * amp - Math.sin(u * 11.3 - L * 0.7) * amp * 0.4;
            c.lineTo(x, y);
          }
          c.lineTo(w + 2, h); c.closePath(); c.fill();
        }
      } },

    { n: 5, id: 'particles', en: 'Soft bokeh field', ar: 'حقل بوكيه ناعم',
      note: { en: 'Large out-of-focus lights drift sideways at different depths, with a few sharp motes between them.',
              ar: 'أضواء كبيرة خارج نطاق التركيز تنجرف جانبياً على أعماق مختلفة، وبينها ذرات حادة قليلة.' },
      setup: function (s, p) {
        s.b = []; s.sp = [sprite(rgba(p.a, .85), 128), sprite(rgba(p.c, .85), 128), sprite(rgba(p.b, .85), 128)];
        for (var i = 0; i < 26; i++) s.b.push({ x: Math.random(), y: Math.random(), v: 0.004 + Math.random() * 0.010,
          r: 26 + Math.random() * 54, ph: Math.random() * 6.28, k: i % 3, big: true });
        for (var j = 0; j < 64; j++) s.b.push({ x: Math.random(), y: Math.random(), v: 0.006 + Math.random() * 0.018,
          r: 0.9 + Math.random() * 1.8, ph: Math.random() * 6.28, k: 0, big: false });
      },
      draw: function (c, w, h, t, p, q, s) {
        c.fillStyle = p.bg; c.fillRect(0, 0, w, h);
        c.globalCompositeOperation = p.mode;
        var n = Math.max(18, Math.round(s.b.length * q));
        for (var i = 0; i < n; i++) {
          var o = s.b[i];
          var x = ((o.x + o.v * t) % 1 + 1) % 1;
          var y = o.y + Math.sin(t * 0.22 + o.ph) * 0.02;
          if (o.big) {
            var r = o.r * (1 + 0.05 * Math.sin(t * 0.5 + o.ph));
            c.globalAlpha = 0.26 + 0.10 * Math.sin(t * 0.8 + o.ph);
            c.drawImage(s.sp[o.k], x * w - r, y * h - r, r * 2, r * 2);
          } else {
            c.globalAlpha = 0.45 + 0.35 * Math.sin(t * 1.4 + o.ph);
            c.fillStyle = rgba(p.ink, 0.95);
            c.fillRect(x * w, y * h, o.r, o.r);
          }
        }
        c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
      } },
    { n: 6, id: 'mesh', en: 'Flowing mesh', ar: 'شبكة متدفقة',
      note: { en: 'A grid of points is pushed around by two crossing waves, so the lines between them bend and travel.',
              ar: 'شبكة من النقاط تدفعها موجتان متقاطعتان فتنحني الخطوط بينها وتنتقل.' },
      draw: function (c, w, h, t, p, q) {
        c.fillStyle = p.bg; c.fillRect(0, 0, w, h);
        var cols = Math.max(10, Math.round(16 * q) + 5), rows = Math.max(14, Math.round(24 * q) + 7);
        var dx = w / (cols - 1), dy = h / (rows - 1);
        var pts = [];
        for (var r = 0; r < rows; r++) {
          var row = [];
          for (var k = 0; k < cols; k++) {
            var x = k * dx, y = r * dy;
            x += Math.sin(y / h * 4.4 + t * 0.6) * dx * 1.15 + Math.sin(t * 0.3) * dx * 0.5;
            y += Math.cos(x / w * 3.6 - t * 0.45) * dy * 1.15;
            row.push([x, y]);
          }
          pts.push(row);
        }
        c.strokeStyle = rgba(p.a, 0.42); c.lineWidth = 1;
        c.beginPath();
        for (var a = 0; a < rows; a++) for (var b = 0; b < cols; b++) {
          var pt = pts[a][b];
          if (b < cols - 1) { c.moveTo(pt[0], pt[1]); c.lineTo(pts[a][b + 1][0], pts[a][b + 1][1]); }
          if (a < rows - 1) { c.moveTo(pt[0], pt[1]); c.lineTo(pts[a + 1][b][0], pts[a + 1][b][1]); }
        }
        c.stroke();
        for (var a2 = 0; a2 < rows; a2++) for (var b2 = 0; b2 < cols; b2++) {
          var q2 = pts[a2][b2];
          var glow = 0.35 + 0.5 * Math.max(0, Math.sin((q2[0] / w) * 3.1 + t * 0.8));
          c.fillStyle = rgba(p.c, glow * 0.8);
          c.fillRect(q2[0] - 1.4, q2[1] - 1.4, 2.8, 2.8);
        }
      } },

    { n: 7, id: 'rain', en: 'Rain on glass', ar: 'مطر على الزجاج',
      note: { en: 'Drops gather, slide, leave a wet trail and occasionally splash.',
              ar: 'قطرات تتجمع وتنزلق وتترك أثراً مبللاً وترشّ أحياناً.' },
      setup: function (s) {
        s.d = [];
        for (var i = 0; i < 54; i++) s.d.push({ x: Math.random(), y: Math.random(), v: 0.03 + Math.random() * 0.08, l: 0.05 + Math.random() * 0.13, r: 0.7 + Math.random() * 2.1, w: Math.random() * 6.28 });
      },
      draw: function (c, w, h, t, p, q, s) {
        c.fillStyle = p.bg; c.fillRect(0, 0, w, h);
        var n = Math.max(18, Math.round(s.d.length * q));
        for (var i = 0; i < n; i++) {
          var o = s.d[i];
          var y = ((o.y + o.v * t) % 1.1);
          var x = o.x + Math.sin(t * 0.6 + o.w) * 0.006;
          var px = x * w, py = y * h, len = o.l * h;
          if (!s.drop) s.drop = dropSprite(p.ink);
          c.drawImage(s.drop, px - o.r, py - len, o.r * 2, len);
          c.fillStyle = rgba(p.ink, 0.55);
          c.beginPath(); c.arc(px, py, o.r * 0.95, 0, 6.283); c.fill();
        }
      } },

    { n: 8, id: 'orbit', en: 'Orbiting light', ar: 'ضوء يدور',
      note: { en: 'Five lights circle a quiet centre on different ellipses, each with a glow and a faint track.',
              ar: 'خمسة أضواء تدور حول مركز هادئ في مدارات بيضاوية، لكل منها هالة ومسار خافت.' },
      setup: function (s, p) {
        s.sp = [sprite(rgba(p.a, .95), 128), sprite(rgba(p.b, .9), 128), sprite(rgba(p.c, .9), 128)];
      },
      draw: function (c, w, h, t, p, q, s) {
        c.fillStyle = p.bg; c.fillRect(0, 0, w, h);
        var cx = w * 0.5, cy = h * 0.46, R = Math.min(w, h) * 0.34;
        c.strokeStyle = rgba(p.ink, 0.07); c.lineWidth = 1;
        for (var k = 0; k < 5; k++) {
          c.beginPath();
          var rx = R * (0.55 + k * 0.1), ry = R * 0.62 * (0.55 + k * 0.1);
          if (c.ellipse) c.ellipse(cx, cy, rx, ry, 0, 0, 6.283); else c.arc(cx, cy, rx, 0, 6.283);
          c.stroke();
        }
        c.globalCompositeOperation = p.mode;
        for (var i = 0; i < 5; i++) {
          var sp = 0.16 + i * 0.05, ph = i * 1.26, e = 0.55 + i * 0.1;
          var ang = t * sp + ph;
          var x = cx + Math.cos(ang) * R * e, y = cy + Math.sin(ang) * R * 0.62;
          var spr = s.sp[i % 3], r = 64 + i * 12;
          c.globalAlpha = 0.8;
          c.drawImage(spr, x - r / 2, y - r / 2, r, r);
          c.globalAlpha = 0.95; c.fillStyle = rgba(p.ink, .95);
          c.beginPath(); c.arc(x, y, 1.9 + i * 0.25, 0, 6.283); c.fill();
        }
        c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
      } },

    { n: 9, id: 'waves', en: 'Low rolling water', ar: 'ماء هادئ',
      note: { en: 'Four slow swells roll across the lower half, each with a lit crest.',
              ar: 'أربع موجات بطيئة تتدحرج في النصف السفلي ولكل واحدة حافة مضيئة.' },
      draw: function (c, w, h, t, p, q) {
        c.fillStyle = p.bg; c.fillRect(0, 0, w, h);
        for (var i = 3; i >= 0; i--) {
          var base = h * (0.58 + i * 0.10), amp = h * (0.020 + i * 0.007);
          var sp = 0.12 + i * 0.05, ph = i * 1.4;
          var g = c.createLinearGradient(0, base - amp * 4, 0, h);
          g.addColorStop(0, rgba(i % 2 ? p.c : p.a, 0.26 + i * 0.06));
          g.addColorStop(1, rgba(i % 2 ? p.c : p.a, 0.06));
          c.fillStyle = g; c.beginPath(); c.moveTo(0, h);
          for (var k = 0; k <= 36; k++) {
            var x = w * k / 36;
            var y = base + Math.sin(x / w * 5.2 + t * sp + ph) * amp + Math.sin(x / w * 2.3 - t * sp * 0.7) * amp * 0.7;
            c.lineTo(x, y);
          }
          c.lineTo(w, h); c.closePath(); c.fill();
          c.strokeStyle = rgba(p.ink, 0.30); c.lineWidth = 1.2; c.beginPath();
          for (var k2 = 0; k2 <= 36; k2++) {
            var x2 = w * k2 / 36;
            var y2 = base + Math.sin(x2 / w * 5.2 + t * sp + ph) * amp + Math.sin(x2 / w * 2.3 - t * sp * 0.7) * amp * 0.7;
            if (k2 === 0) c.moveTo(x2, y2); else c.lineTo(x2, y2);
          }
          c.stroke();
        }
      } },
    { n: 10, id: 'react', en: 'Answers your touch', ar: 'يستجيب للمس',
      note: { en: 'A soft light follows your finger, or the phone tilt, and drifts on its own when you leave it alone.',
              ar: 'ضوء ناعم يتبع إصبعك أو ميل الهاتف، وينجرف وحده عندما تتركه.' },
      setup: function (s, p) { s.sp = sprite(rgba(p.a, .95), 256); s.tx = null; s.ty = null; },
      draw: function (c, w, h, t, p, q, s) {
        c.fillStyle = p.bg; c.fillRect(0, 0, w, h);
        var ax = s.tx == null ? 0.5 + 0.22 * Math.cos(t * 0.13) : s.tx;
        var ay = s.ty == null ? 0.45 + 0.18 * Math.sin(t * 0.11) : s.ty;
        s.mx = s.mx == null ? ax : s.mx + (ax - s.mx) * 0.06;
        s.my = s.my == null ? ay : s.my + (ay - s.my) * 0.06;
        c.globalCompositeOperation = p.mode;
        var R = Math.max(w, h) * 0.85;
        c.globalAlpha = 0.6;
        c.drawImage(s.sp, s.mx * w - R / 2, s.my * h - R / 2, R, R);
        c.globalAlpha = 0.5;
        var R2 = R * 0.42;
        c.drawImage(s.sp, (1 - s.mx) * w - R2 / 2, (1 - s.my) * h - R2 / 2, R2, R2);
        c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
        c.strokeStyle = rgba(p.ink, 0.11); c.lineWidth = 1;
        for (var i = 0; i < 3; i++) {
          c.beginPath();
          c.arc(s.mx * w, s.my * h, Math.min(w, h) * (0.15 + i * 0.12) + Math.sin(t * 0.5 + i) * 4, 0, 6.283);
          c.stroke();
        }
      } }
  ];

  /* ---------- controller ---------- */
  function mount(host, n, opts) {
    opts = opts || {};
    var design = null;
    for (var i = 0; i < DESIGNS.length; i++) if (DESIGNS[i].n === n) design = DESIGNS[i];
    if (!design) return null;

    var canvas = document.createElement('canvas');
    canvas.className = 'wm-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    host.appendChild(canvas);
    var c = canvas.getContext('2d', { alpha: false });
    var st = { s: {} };
    var theme = opts.theme || 'dark';
    var p = pal(theme);
    var q = 1, w = 0, h = 0, dpr = 1;
    var raf = 0, t0 = performance.now(), running = false, still = false, cap = FPS_CAP;
    var lastInput = performance.now(), slow = 0, fps = 60, avg = 16.7;
    var visible = true, hidden = false, saver = false;

    function size() {
      var r = host.getBoundingClientRect();
      w = Math.max(1, Math.round(r.width)); h = Math.max(1, Math.round(r.height));
      dpr = Math.min(window.devicePixelRatio || 1, w < 600 ? DPR_CAP_MOBILE : DPR_CAP_DESKTOP) * (w < 600 ? SCALE_MOBILE : SCALE_DESKTOP);
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      st.s = {};
      if (design.setup) design.setup(st.s, p, w, h);
    }
    function scrim() {
      var g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, p.scrim + '0.46)');
      g.addColorStop(0.30, p.scrim + '0.10)');
      g.addColorStop(0.72, p.scrim + '0.14)');
      g.addColorStop(1, p.scrim + '0.50)');
      c.fillStyle = g; c.fillRect(0, 0, w, h);
    }
    function paint(t) {
      if (!w || !h) size();
      if (!st.s || !Object.keys(st.s).length) { st.s = {}; if (design.setup) design.setup(st.s, p, w, h); }
      design.draw(c, w, h, t, p, q, st.s);
      scrim();
    }
    function loop(now) {
      if (!running) return;
      raf = requestAnimationFrame(loop);
      if (now - (st.paintAt || 0) < 1000 / cap - 2) return;
      st.paintAt = now;
      var dt = st.prev ? (now - st.prev) : 16.7; st.prev = now;
      avg = avg * 0.9 + Math.min(dt, 100) * 0.1;
      if (dt > SLOW_MS) slow++; else if (slow > 0) slow--;
      if (slow > 60 && q > 0.36) { q = Math.max(0.35, q * 0.75); slow = 0; }
      if (now - (st.fpsAt || 0) > 500) { fps = Math.round(1000 / Math.max(1, avg)); st.fpsAt = now; }
      var t1 = performance.now();
      paint((now - t0) / 1000);
      var pm = performance.now() - t1;
      st.pm = st.pm == null ? pm : st.pm * 0.9 + pm * 0.1;
      if (st.pm > 9 && cap > 15) cap = Math.max(15, cap - 5);
    }
    function start() { if (running || still) return; running = true; st.prev = 0; raf = requestAnimationFrame(loop); }
    function stop() { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; }
    function drawStill() { stop(); still = true; paint(0.8); }

    function evaluate() {
      var reduced = false;
      try { reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
      if (reduced || saver || !visible || hidden) { drawStill(); return; }
      if (performance.now() - lastInput > IDLE_MS) { drawStill(); return; }
      if (still) { still = false; t0 = performance.now() - 800; }
      start();
    }

    function onInput() { lastInput = performance.now(); if (still) evaluate(); }
    ['pointerdown', 'pointermove', 'keydown', 'touchstart', 'wheel'].forEach(function (ev) {
      window.addEventListener(ev, onInput, { passive: true });
    });
    document.addEventListener('visibilitychange', function () { hidden = document.hidden; evaluate(); });
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es) { visible = es[0].isIntersecting; evaluate(); }, { threshold: 0.01, rootMargin: '220px' }).observe(host);
    }
    try {
      if (navigator.getBattery) navigator.getBattery().then(function (b) {
        function upd() { saver = (b.level < 0.2 && !b.charging) || (b.dischargingTime > 0 && b.dischargingTime < 900); evaluate(); }
        upd(); b.addEventListener('levelchange', upd); b.addEventListener('chargingchange', upd);
      });
    } catch (e) {}
    try { if (navigator.connection && navigator.connection.saveData) saver = true; } catch (e) {}
    try { window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', evaluate); } catch (e) {}

    if (design.id === 'react') {
      host.addEventListener('pointermove', function (e) {
        var r = host.getBoundingClientRect();
        st.s.tx = (e.clientX - r.left) / r.width; st.s.ty = (e.clientY - r.top) / r.height;
      }, { passive: true });
      window.addEventListener('deviceorientation', function (e) {
        if (e.gamma == null || e.beta == null) return;
        st.s.tx = Math.min(1, Math.max(0, 0.5 + e.gamma / 60));
        st.s.ty = Math.min(1, Math.max(0, 0.5 + (e.beta - 45) / 90));
      }, { passive: true });
    }

    var ro = null;
    if ('ResizeObserver' in window) { ro = new ResizeObserver(function () { size(); if (still) paint(0.8); }); ro.observe(host); }
    var mo = null;
    try {
      mo = new MutationObserver(function () {
        var th = document.documentElement.classList.contains('light') ? 'light' : 'dark';
        if (th !== theme) { theme = th; p = pal(th); size(); if (still) paint(0.8); }
      });
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] });
      var lastShift = hueShift();
      mo.accent = setInterval(function () {
        var sh = hueShift();
        if (sh !== lastShift) { lastShift = sh; p = pal(theme); if (still) paint(0.8); }
      }, 500);
    } catch (e) {}
    size();
    evaluate();

    return {
      design: design,
      stop: function () { stop(); if (ro) ro.disconnect(); if (mo) mo.disconnect(); if (mo && mo.accent) clearInterval(mo.accent); },
      refreshPalette: function () { p = pal(theme); if (still) paint(0.8); },
      hueShift: hueShift,
      stats: function () { return { fps: fps, q: q, running: running, still: still, visible: visible, theme: theme, w: w, h: h }; },
      setTheme: function (th) { theme = th; p = pal(th); size(); if (still) paint(0.8); },
      setQuality: function (v) { q = v; },
      /* the shell's own power saver, on the same path as the battery saver this controller already
         honours: a single still frame, and back to motion when the mode goes off */
      setSaver: function (v) { saver = !!v; evaluate(); }
    };
  }

  window.WALLMOTION = { designs: DESIGNS, mount: mount, palette: pal, hueShift: hueShift, accentRef: ACCENT_REF };
})();
