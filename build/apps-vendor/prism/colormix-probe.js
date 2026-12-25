/* Does this engine compute color-mix?
 *
 * A value an engine cannot compute takes no value at all, so a surface whose only fill is a color-mix ends up
 * transparent - and neither a plain declaration before the mix nor an @supports test rescues it, because the
 * tokens parse either way. Measured on a phone WebView and in Chromium; the numbers are in
 * tools/release/css-color-mix.md. This reads one value back before the first paint and marks the document when
 * it comes back empty; the plain values that answer to html.no-colormix are in styles.css. */
(function () {
  try {
    var probe = document.createElement('div');
    probe.style.cssText = 'position:absolute;width:0;height:0;background:color-mix(in srgb,#ffffff 9%,#0b1220)';
    document.documentElement.appendChild(probe);
    var got = getComputedStyle(probe).backgroundColor;
    probe.remove();
    if (!got || got === 'rgba(0, 0, 0, 0)' || got === 'transparent') {
      document.documentElement.classList.add('no-colormix');
    }
  } catch (e) {
    document.documentElement.classList.add('no-colormix');
  }
})();
