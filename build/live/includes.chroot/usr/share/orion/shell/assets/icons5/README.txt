ORBIT app icons - one language (solid mass, one cut, chunky body)
Generated from orion-appset-gen.py. Do not hand-draw copies: edit the generator and re-export.

Folders
  svg/  <app>-idle.svg, <app>-hover.svg, <app>-running.svg  - 24x24 viewBox vector masters. Source of truth.
  png/  <app>-<size>.png            idle, exact pixel size (no scaling done afterwards)
        <app>-hover<size>.png       hover at 32, 40, 48, 64
        <app>-running<size>.png     running at 32, 40, 48, 64

Sizes
  96  About / hero
  64  desktop icon (older shell)
  58  launcher tile (.lapp .ico is 58px in the shell)
  48  dock (dsize default 48)
  40  desktop tile (the shell draws desktop tiles at 40px - use this, do not scale 64 down)
  32  small chrome
  24  taskbar
  16  window title / tray

One size cannot be a master: the dock tile is styled clamp(18px, 2.6vw, 30px), so it
draws the vector at a fractional pixel size. That is fine for svg/ (it is resolution
independent). It is not fine for a raster: there is no 26.4px png, and scaling one down
blurs it. Any surface that ends up taking a raster at a fractional size should round to
the nearest master (24 or 32) or use the svg.

States
  idle    the body at rest
  hover   the same body, 9% bigger and the face one step brighter
  running the body lifted onto a solid bar in the lightest tone of its own hue
          (a shape, so it reads with colour removed and on any surface)

Rules held everywhere
  opaque only - no transparency, no glass, no outline, no gradient
  one hue per app, three values: light edge, face, shaded side
  the cut is negative space; nothing is drawn with a line

Apps (id - name)
  files Files / term Terminal / notes Notes / set Settings / mon System Monitor
  calc Calculator / about About ORBIT / edit Text Editor / arc Archive / browse Browser
  cam Camera / clock Clock / media Media player / net Network / pdf PDF viewer
  prod Product / shot Screenshot / store Store / view Image viewer / weather Weather
