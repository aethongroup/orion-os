// Every palette has to render a desktop with its icons, its accent and a wallpaper
// that actually follows that accent.
//
// This exists because of a real near-miss and a real miss. The near-miss: a
// launcher drew every label with no icon above it, and the contrast floors said the
// palette was fine. The miss: three palettes rendered one identical wallpaper,
// because the seed never reached the shell and the wallpaper was static artwork.
//
// So the check does what the machine does - runs orion-palette for each palette,
// injects the seed and the stylesheet the way the shell host does, serves the tree
// over http - and then reads back what the page itself computed: the accent on the
// root element, the rotation the wallpaper engine applied, whether a wallpaper
// canvas is mounted, and whether every icon finished loading.
//
//   node build/check-render.mjs              # every palette
//   ORION_CHROME=/usr/bin/chromium node build/check-render.mjs
import { spawn, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const here = dirname(new URL(import.meta.url).pathname);
const chroot = join(here, "live/includes.chroot");
const palettes = JSON.parse(
  readFileSync(join(chroot, "usr/share/orion/palette/palettes.json"), "utf8")).palettes;
const shell = join(chroot, "usr/share/orion/shell");
const engine = join(chroot, "usr/local/bin/orion-palette");
const palDir = join(chroot, "usr/share/orion/palette");
const chromeBin = process.env.ORION_CHROME || "google-chrome";
const REF = 232.67; // the hue of #7c8cff, the accent the shipped wallpaper was drawn for

function hue(hex) {
  const h = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (!d) return 0;
  let x;
  if (mx === r) x = ((g - b) / d + (g < b ? 6 : 0));
  else if (mx === g) x = (b - r) / d + 2;
  else x = (r - g) / d + 4;
  return x * 60;
}
const wrap = (d) => ((d % 360) + 360) % 360;
const near = (a, b, tol) => Math.abs(((a - b + 180) % 360) - 180) <= tol;

// the page the shell host would serve, built here with the same two pieces
function page(index, home) {
  const dir = mkdtempSync(join(tmpdir(), "orion-render-"));
  cpSync(shell, dir, { recursive: true });
  const state = join(home, ".config/orion");
  mkdirSync(state, { recursive: true });
  const boot = readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
  writeFileSync(join(state, "palette.json"),
    JSON.stringify({ index, boot, mode: "dark" }));
  // XDG_CONFIG_HOME wins over HOME in the palette engine, so a runner that sets it
  // makes all eight palettes read one shared state file: every palette then reports
  // the same accent, and the one palette that happens to own that state passes. That
  // is exactly the CI failure - reproduced here by setting XDG_CONFIG_HOME and
  // watching all eight read one palette. Both are pinned per palette now.
  const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, ".config"), ORION_PALETTE_DIR: palDir };
  const seed = spawnSync(engine, ["bootstrap"], { env, encoding: "utf8" });
  const css = spawnSync(engine, ["css"], { env, encoding: "utf8" });
  if (seed.status !== 0 || css.status !== 0) {
    throw new Error(`orion-palette failed: ${seed.stderr || css.stderr}`);
  }
  writeFileSync(join(dir, "orion-palette.css"), css.stdout);
  const indexPath = join(dir, "index.html");
  let html = readFileSync(indexPath, "utf8");
  const at = html.toLowerCase().indexOf(">", html.toLowerCase().indexOf("<head")) + 1;
  html = html.slice(0, at) + seed.stdout + html.slice(at);
  const end = html.toLowerCase().lastIndexOf("</head>");
  html = html.slice(0, end) + '<link rel="stylesheet" href="/orion-palette.css">' + html.slice(end);
  writeFileSync(indexPath, html);
  // hand the seed back as well as the tree: when a palette fails, the next question is
  // whether the page was served the wrong seed or the read came back from somewhere
  // else, and only the seed itself can tell those apart
  return { dir, seed: seed.stdout };
}

function serve(dir) {
  const types = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css",
    ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml",
    ".webmanifest": "application/manifest+json", ".woff2": "font/woff2" };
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

async function freePort() {
  // Ask the OS for a port nobody is on, instead of picking one out of a hat. The
  // random 9400-9799 range was a guess: if another browser (an earlier step's, a
  // leftover) already owns the number, chrome fails to bind and the check talks to
  // that browser instead of its own - and reads whatever page it happens to show.
  // That is the shape of the CI failure where all eight palettes read one accent.
  const srv = createServer();
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  const p = srv.address().port;
  await new Promise((ok) => srv.close(ok));
  return p;
}

async function readPage(url) {
  const port = await freePort();
  const profile = mkdtempSync(join(tmpdir(), "orion-chrome-"));
  const chrome = spawn(chromeBin, [
    "--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-sandbox",
    `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    "--window-size=1600,1000", "about:blank",
  ], { stdio: "ignore" });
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
    await send("Page.navigate", { url });
    for (let i = 0; i < 150 && !seen.has("Page.loadEventFired"); i++) await sleep(200);
    // Wait for the page to finish rather than for a fixed number of seconds. A fixed
    // sleep read a desktop that was still loading its icons on a slower runner, and the
    // failure looked like a broken palette when it was only a slow one. The deadline is
    // generous; what the check then asserts is unchanged, and at the deadline the message
    // still says exactly how many icons had loaded.
    const read = async () => {
      const probe = await send("Runtime.evaluate", {
      expression: `(() => {
        const root = getComputedStyle(document.documentElement);
        const w = window.WALLMOTION || {};
        let st = {}; try { st = JSON.parse(localStorage.getItem('orion.v1') || '{}').settings || {}; } catch (e) {}
        return JSON.stringify({
          accent: root.getPropertyValue('--ac').trim(),
          href: location.href,
          sessionAccent: (() => { try { return sessionStorage.getItem('orion.accent'); } catch (e) { return null; } })(),
          hueShift: typeof w.hueShift === 'function' ? w.hueShift() : null,
          canvas: document.querySelectorAll('canvas').length,
          wall: st.wall,
          images: document.images.length,
          desktop: (() => { const d = document.querySelector('#desktop'); return !!d && getComputedStyle(d).display !== 'none' && d.getBoundingClientRect().height > 100; })(),
          opening: (() => { const o = document.querySelector('#orionopen'); return !!o && getComputedStyle(o).display !== 'none' && o.getBoundingClientRect().height > 100; })(),
          loaded: [...document.images].filter(i => i.complete && i.naturalWidth > 0).length,
        });
      })()`,
      returnByValue: true,
    });
      return JSON.parse(probe.result.value);
    };
    let got = await read();
    // A browser that answers on our port but is showing something else is not our
    // page, and its accent means nothing about our palette. Say that plainly.
    if (got.href && !got.href.startsWith(url.split('?')[0])) {
      throw new Error(`the browser on port ${port} was showing ${got.href}, not ${url}`);
    }
    for (let i = 0; i < 100; i++) {
      // The settled condition, named once. The opening screen - four orbs on a dark field - satisfies every
      // other wait this harness had: it has images, a canvas and a WALLMOTION object. So a check that waited
      // on those was reading the first thing that painted, not the thing that settles, and a screenshot taken
      // then is a picture of the opening screen that proves nothing about the desktop. The desktop is up when
      // #desktop is laid out and the opening screen is not.
      const ready = got.images > 0 && got.loaded === got.images && got.canvas >= 1
        && typeof got.hueShift === "number" && got.desktop && !got.opening;
      if (ready) break;
      await sleep(300);
      got = await read();
    }
    ws.close();
    return got;
  } finally {
    chrome.kill("SIGKILL");
  }
}

let bad = 0;
for (let i = 0; i < palettes.length; i++) {
  const want = palettes[i].dark.ac;
  const home = mkdtempSync(join(tmpdir(), "orion-home-"));
  const { dir, seed } = page(i, home);
  const seedAccent = (seed.match(/a="(#[0-9a-fA-F]{6})"/) || [])[1] || "not in the seed";
  const srv = await serve(dir);
  const url = `http://127.0.0.1:${srv.address().port}/index.html`;
  let got;
  try {
    got = await readPage(url);
  } finally {
    srv.close();
  }
  const problems = [];
  if (got.accent.toLowerCase() !== want.toLowerCase()) {
    problems.push(`accent ${got.accent} (want ${want})`);
  }
  // The outcome, not the sources: what the seed wrote is what must be painted. This is the check that replaces
  // comparing the seed against the vendored [data-pal] table - that table is a second author of the same colour
  // and it lives in another repository, so a gate against it could not go green here. The property it was
  // protecting is this one: after apply(), the accent on the document is the accent the seed carried.
  if (got.accent.toLowerCase() !== seedAccent.toLowerCase()) {
    problems.push(`painted ${got.accent} but the seed wrote ${seedAccent}`);
  }
  if (got.sessionAccent && got.sessionAccent.toLowerCase() !== want.toLowerCase()) {
    problems.push(`session accent ${got.sessionAccent}`);
  }
  if (!got.images || got.loaded !== got.images) {
    problems.push(`icons ${got.loaded}/${got.images}`);
  }
  if (got.canvas < 1) problems.push("no wallpaper canvas");
  // 302..311: measured at the bottom (301 stored 0 and mounted no canvas), derived at the top from ten
  // designs starting at 302.
  //
  // This range was 301..310 when the bug was found, and that is the part worth keeping. The engine emitted
  // 301 + (idx % 10), the shell's first real motion wallpaper is 302, and this check accepted 301 - so the
  // check agreed with the bug, certified the first palette's missing wallpaper as a pass, and would have
  // rejected the tenth design as a failure. A range that starts where the bug lives cannot catch the bug: it
  // is not a missing value or a wrong value, it is a bound drawn by the same hand that drew the defect.
  if (!(got.wall >= 302 && got.wall <= 311)) problems.push(`wall ${got.wall} is not a motion wallpaper`);
  const wantShift = wrap(hue(want) - REF);
  if (typeof got.hueShift !== "number" || !near(got.hueShift, wantShift, 2)) {
    problems.push(`wallpaper rotation ${got.hueShift} deg (want ${wantShift.toFixed(0)})`);
  }
  if (problems.length) bad++;
  console.log(`${palettes[i].name.padEnd(8)} ${problems.length ? "FAIL " + problems.join(", ") + ` (the seed it was served said ${seedAccent})`
    : `ok  icons ${got.loaded}/${got.images}  accent ${got.accent}  wallpaper +${got.hueShift.toFixed(0)} deg`}`);
}
if (bad) {
  console.log(`\n${bad} palette(s) did not render the desktop the palette asks for.`);
  process.exit(1);
}
console.log(`\nall ${palettes.length} palettes render their icons, their accent and a wallpaper that follows it`);
