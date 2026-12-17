# ORION web

The browser layer of ORION: a static desktop shell - one `index.html`, its language packs in `lang/`, the
wallpapers, icons and `sw.js` - served by the Cloudflare Pages project `orion` at
https://orion-2t5.pages.dev. There is no compile step: the tree is uploaded as it stands, and
`version.json` carries the version and build id the deployed site serves.

`tools/ship.sh` is the only way it ships. It stamps the build id, runs the pre-deploy gates in `tools/`
(the tree, the language packs, the framing, the API handlers, the wallpapers), deploys with
`npx wrangler pages deploy . --project-name=orion`, then reads the live site back and fails if the
deployment did not land.

To run it locally, serve this directory with any static server, or `npx wrangler pages dev .` to include
`functions/probe.js`. The gates run without deploying: `node tools/check-tree.mjs` and its neighbours.

## Looking at a window without a desktop

`index.html?app=<id>` opens a named app on load - `?app=settings` for Settings, any other app id for the
rest - after the boot's own registration timers have run. Add `&lang=ar` for Arabic, `&lang=fr` for
French, and the same page renders in that language. It exists because a shell window could otherwise
only be seen inside a rebuilt ISO: on 2026-12-17 the Settings panel's layout defects took an hour per
look through the ISO's QEMU capture, and one query parameter turned that loop into a screenshot.

Open it from `file://` and most of the desktop still works - the wallpapers and icons load from the
tree. What does not: the app registry's boot timers need the real asset paths, so an app that does not
open names itself in the document title (`ORION: ?app=<id> did not open`) rather than leaving a blank
desktop that looks like a rendering fault. A theme's glass surface is the other thing a local frame
cannot judge: with no wallpaper behind it there is nothing to see through, so that has to be confirmed
on the booted system.
