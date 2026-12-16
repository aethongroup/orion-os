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
