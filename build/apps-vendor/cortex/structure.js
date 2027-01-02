/* The one thing CSS cannot do by itself: give the dock's icons their names.
 *
 * Measured 2026-12-22: the dock carried .app-icon buttons with no text of any kind, so "a name under each icon"
 * needed the name to exist. The text that reads like a stray "Settings" heading over the Settings screen is the
 * app-opening overture (src/overture.js, .overture > .ov-name): it is deliberate, and it removes itself after
 * 1.4s plus a 0.42s fade, so a frame taken at 1.4s catches it over the window. Nothing here touches it.
 */
(() => {
  const NAME = (el) => (el.getAttribute('aria-label') || el.getAttribute('title') || '').trim();

  const labelDock = () => {
    document.querySelectorAll('.os-dock .app-icon').forEach((icon) => {
      if (icon.querySelector('.ai-name')) return;
      const name = NAME(icon) || (icon.dataset.app || '');
      if (!name) return;
      const span = document.createElement('span');
      span.className = 'ai-name';
      span.textContent = name;
      icon.appendChild(span);
    });
  };

  const boot = () => { labelDock(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
  setInterval(labelDock, 1500);
})();
