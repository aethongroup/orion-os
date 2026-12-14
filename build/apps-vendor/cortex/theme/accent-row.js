/* The colour row for the personalisation panel, above the wallpaper chips.
 *
 * He asked for colours to choose from, and CORTEX already had the machinery and no way to reach it:
 * sixteen themes each carry a default accent, `omni.accent` overrides it, and `ya()` applies that
 * override to --accent on every boot. There was simply no control that wrote the override. This is that
 * control: six colours plus the theme's own, written into the same storage key the app already reads and
 * announced on the same event the app already listens for, so nothing about the theme system changes and
 * no minified code is touched.
 *
 * Mounted by watching for the panel rather than by being called from it: the panel is rebuilt on every
 * render, so the row has to survive that, and it must not exist at all if nobody opens the panel.
 */
(function () {
  'use strict';
  var KEY = 'omni.accent';
  var PALETTE = [
    ['#10b981', 'Emerald'],
    ['#5b8cff', 'Glass'],
    ['#c04bff', 'Neon'],
    ['#3b6bff', 'Frost'],
    ['#ff7a45', 'Sunset'],
    ['#ffcf4d', 'Gold'],
    ['#ff6fa8', 'Sakura']
  ];

  function stored() {
    try {
      var v = localStorage.getItem(KEY);
      if (v == null) return '';
      var parsed = JSON.parse(v);
      return typeof parsed === 'string' ? parsed.toLowerCase() : '';
    } catch (e) { return ''; }
  }

  // What the window is actually wearing right now, so the row shows the theme's own accent as selected
  // when no override has been chosen - the state the app is in on first run.
  function applied() {
    var v = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim().toLowerCase();
    return v || '';
  }

  function mark(row) {
    var want = stored() || applied();
    var buttons = row.querySelectorAll('.accent-swatch');
    for (var i = 0; i < buttons.length; i++) {
      var b = buttons[i];
      var on = b.getAttribute('data-accent') === want;
      b.classList.toggle('cur', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  function choose(row, hex) {
    try {
      if (hex) localStorage.setItem(KEY, JSON.stringify(hex));
      else localStorage.removeItem(KEY);
    } catch (e) { /* storage refused: the click still applies for this session below */ }
    // The app's own listener: it re-reads omni.accent and sets --accent. Set it here as well so the
    // change is visible even if the app has not registered its listener yet.
    document.documentElement.style.setProperty('--accent', hex || applied());
    document.dispatchEvent(new CustomEvent('omni:accent'));
    mark(row);
  }

  function build() {
    var row = document.createElement('div');
    row.className = 'accent-row';
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', 'Accent colour');
    for (var i = 0; i < PALETTE.length; i++) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'accent-swatch';
      b.setAttribute('data-accent', PALETTE[i][0]);
      b.setAttribute('aria-label', PALETTE[i][1]);
      b.title = PALETTE[i][1];
      b.style.background = PALETTE[i][0];
      b.onclick = (function (hex) { return function () { choose(row, hex); }; })(PALETTE[i][0]);
      row.appendChild(b);
    }
    return row;
  }

  // Where the row belongs: directly under the style chips, which is the row of looks the app already
  // offers. The colour choice is the same decision as the style - what the shell looks like - and it read
  // as part of the wallpaper controls when it sat above #ph-chips, which is inside "My photos as
  // wallpaper". #ph-chips stays as the fallback for a build whose style row is not on screen.
  function anchor() {
    var style = document.querySelector('.theme-row');
    if (style && style.parentNode) return { node: style, after: true };
    var chips = document.querySelector('#ph-chips');
    if (chips && chips.parentNode) return { node: chips, after: false };
    return null;
  }

  function mount() {
    var at = anchor();
    if (!at) return;
    var existing = document.querySelector('.accent-row');
    var placed = existing && (at.after ? existing.previousSibling === at.node : existing.nextSibling === at.node);
    if (placed) { mark(existing); return; }
    if (existing) existing.remove();
    var row = build();
    if (at.after) at.node.parentNode.insertBefore(row, at.node.nextSibling);
    else at.node.parentNode.insertBefore(row, at.node);
    mark(row);
  }

  // The panel is rebuilt whenever it re-renders, so watch rather than mount once. Debounced: one pass
  // per frame at most, and the pass is a single querySelector when the row is already in place.
  var queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    (window.requestAnimationFrame || setTimeout)(function () { queued = false; mount(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', schedule);
  else schedule();
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('omni:theme', schedule);
})();
