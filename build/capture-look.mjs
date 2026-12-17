// One frame of the settled desktop at a named palette and a pinned size, for comparing a render change
// against itself. This is not a check: it produces the two pictures that a person then compares, because a
// pixel diff between two things neither of which is the size you asked for is not a diff of anything.
//
// The two facts a frame has to carry, learned the hard way on 17 December:
//   1. It must be the SETTLED desktop, not the first thing that painted. The opening screen satisfies every
//      naive wait - images loaded, a canvas mounted, WALLMOTION present - so the wait lives in
//      check-render.mjs's readPage and is shared from there. A frame of the opening screen proves nothing
//      about the desktop, and a proof taken on the wrong artifact is worse than no proof.
//   2. It must be the size that was asked for. A requested viewport and a rendered viewport are two
//      different facts, and the frame records the second: an attempt at 1440x900 came back 1356x847. So the
//      size is pinned with Emulation.setDeviceMetricsOverride AND asserted against the PNG that comes back.
//
//   ORION_LOOK_INDEX=2 ORION_LOOK_OUT=/tmp/look.png node build/capture-look.mjs
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { cpSync, mkdirSync } from "node:fs";
import { dirname, extname } from "node:path";

const here = dirname(new URL(import.meta.url).pathname);
const chroot = join(here, "live/includes.chroot");
const palettes = JSON.parse(readFileSync(join(chroot, "usr/share/orion/palette/palettes.json"), "utf8")).palettes;
const shell = join(chroot, "usr/share/orion/shell");
const engine = join(chroot, "usr/local/bin/orion-palette");
const palDir = join(chroot, "usr/share/orion/palette");
const chromeBin = process.env.ORION_CHROME || "google-chrome";
const WIDTH = Number(process.env.ORION_LOOK_W || 1440);
const HEIGHT = Number(process.env.ORION_LOOK_H || 900);

function page(index, home) {
  const dir = mkdtempSync(join(tmpdir(), "orion-look-"));
  cpSync(shell, dir, { recursive: true });
  const state = join(home, ".config/orion");
  mkdirSync(state, { recursive: true });
  const boot = readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
  writeFileSync(join(state, "palette.json"), JSON.stringify({ index, boot, mode: "dark" }));
  const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, ".config"), ORION_PALETTE_DIR: palDir };
  const seed = spawnSync(engine, ["bootstrap"], { env, encoding: "utf8" });
  const css = spawnSync(engine, ["css"], { env, encoding: "utf8" });
  if (seed.status !== 0 || css.status !== 0) throw new Error(`orion-palette failed: ${seed.stderr || css.stderr}`);
  writeFileSync(join(dir, "orion-palette.css"), css.stdout);
  const indexPath = join(dir, "index.html");
  let html = readFileSync(indexPath, "utf8");
  const at = html.toLowerCase().indexOf(">", html.toLowerCase().indexOf("<head")) + 1;
  html = html.slice(0, at) + seed.stdout + html.slice(at);
  const end = html.toLowerCase().lastIndexOf("</head>");
  html = html.slice(0, end) + '<link rel="stylesheet" href="/orion-palette.css">' + html.slice(end);
  writeFileSync(indexPath, html);
  return { dir, seed: seed.stdout };
}

function serve(dir) {
  const types = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2" };
  const srv = createServer((req, res) => {
    const rel = decodeURIComponent(req.url.split("?")[0]).replace(/^\/+/, "") || "index.html";
    try {
      const body = readFileSync(join(dir, rel));
      res.writeHead(200, { "content-type": types[extname(rel)] || "application/octet-stream" });
      res.end(body);
    } catch {
      res.writeHead(404).end("not found");
    }
  });
  return new Promise((ok) => srv.listen(0, "127.0.0.1", () => ok(srv)));
}

function pngSize(buf) {
  // IHDR is the first chunk: 8 bytes of signature, 4 length, 4 type, then width and height.
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

const index = Number(process.env.ORION_LOOK_INDEX || 0);
const out = process.env.ORION_LOOK_OUT || "/tmp/look.png";
const home = mkdtempSync(join(tmpdir(), "orion-home-"));
const { dir, seed } = page(index, home);
const srv = await serve(dir);
const url = `http://127.0.0.1:${srv.address().port}/index.html`;
const port = await freePort();
const profile = mkdtempSync(join(tmpdir(), "orion-chrome-"));
const chrome = spawn(chromeBin, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-sandbox",
  `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, `--window-size=${WIDTH},${HEIGHT}`, "about:blank"], { stdio: "ignore" });

async function freePort() {
  const s = createServer();
  await new Promise((ok) => s.listen(0, "127.0.0.1", ok));
  const p = s.address().port;
  await new Promise((ok) => s.close(ok));
  return p;
}

let exitCode = 0;
try {
  let target = null;
  for (let i = 0; i < 80 && !target; i++) {
    await sleep(200);
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      target = list.find((t) => t.type === "page");
    } catch {}
  }
  if (!target) throw new Error("no devtools target");
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  const seen = new Set();
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg.result); pending.delete(msg.id); }
    else if (msg.method) seen.add(msg.method);
  };
  const send = (method, params = {}) => new Promise((res) => {
    const n = ++id; pending.set(n, res); ws.send(JSON.stringify({ id: n, method, params }));
  });
  await send("Page.enable");
  // A still frame, or the diff is not a diff of the render path. The wallpaper is a motion wallpaper, and two
  // captures of the same palette a second apart differed by 11.6% of pixels with a channel delta of 237 - the
  // animation, not the code. The shell honours prefers-reduced-motion, so the capture asks for that and the
  // wallpaper holds still; without it a pixel comparison measures the phase of an animation.
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url });
  for (let i = 0; i < 150 && !seen.has("Page.loadEventFired"); i++) await sleep(200);

  const read = async () => {
    const probe = await send("Runtime.evaluate", {
      expression: `(() => {
        const root = getComputedStyle(document.documentElement);
        const w = window.WALLMOTION || {};
        const d = document.querySelector('#desktop');
        const o = document.querySelector('#orionopen');
        return JSON.stringify({
          accent: root.getPropertyValue('--ac').trim(),
          desktop: !!d && getComputedStyle(d).display !== 'none' && d.getBoundingClientRect().height > 100,
          opening: !!o && getComputedStyle(o).display !== 'none' && o.getBoundingClientRect().height > 100,
          canvas: document.querySelectorAll('canvas').length,
          images: document.images.length,
          loaded: [...document.images].filter(i => i.complete && i.naturalWidth > 0).length,
          hueShift: typeof w.hueShift === 'function' ? w.hueShift() : null,
        });
      })()`,
      returnByValue: true,
    });
    return JSON.parse(probe.result.value);
  };
  let got = await read();
  for (let i = 0; i < 120; i++) {
    const ready = got.desktop && !got.opening && got.canvas >= 1 && got.images > 0 && got.loaded === got.images;
    if (ready) break;
    await sleep(300);
    got = await read();
  }
  if (!got.desktop || got.opening || got.canvas < 1) {
    throw new Error(`the desktop never settled: desktop=${got.desktop} opening=${got.opening} canvas=${got.canvas} images=${got.loaded}/${got.images}`);
  }
  const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
  const buf = Buffer.from(shot.data, "base64");
  const size = pngSize(buf);
  if (size.w !== WIDTH || size.h !== HEIGHT) {
    throw new Error(`asked for ${WIDTH}x${HEIGHT} and the frame came back ${size.w}x${size.h}; a diff against it would be a diff of nothing`);
  }
  writeFileSync(out, buf);
  console.log(`captured ${out}: ${size.w}x${size.h}, palette ${index} (${palettes[index].name}), accent ${got.accent}, ${got.loaded}/${got.images} icons, ${got.canvas} canvas`);
} catch (err) {
  console.error(`COULD-NOT-CAPTURE: ${err.message}`);
  exitCode = 3;
} finally {
  chrome.kill("SIGKILL");
  srv.close();
}
process.exit(exitCode);
