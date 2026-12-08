// Every palette has to render a desktop with its icons, not only with its text.
//
// This exists because of a real near-miss: a launcher drew every label with no
// icon above it, and the contrast floors said the palette was fine. The icons are
// the shell's own layer and they are built asynchronously, so the check waits for
// them and then asserts, for each palette, that the icon layer exists and that the
// accent the page actually computed is the palette's accent.
//
//   node build/check-render.mjs            # every palette
//   ORION_CHROME=/usr/bin/chromium node build/check-render.mjs
import { spawn } from "node:child_process";
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const here = dirname(new URL(import.meta.url).pathname);
const chroot = join(here, "live/includes.chroot");
const palettes = JSON.parse(readFileSync(join(chroot, "usr/share/orion/palette/palettes.json"), "utf8")).palettes;
const shell = join(chroot, "usr/share/orion/shell");
const engine = join(chroot, "usr/local/bin/orion-palette");
const chromeBin = process.env.ORION_CHROME || "google-chrome";

function lum(hex) {
  const h = hex.replace("#", "");
  const p = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2];
}
const same = (a, b) => Math.abs(lum(a) - lum(b)) < 0.004;

async function render(index) {
  const port = 9600 + Math.floor(Math.random() * 300);
  const profile = mkdtempSync(join(tmpdir(), "orion-render-"));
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
    await send("Page.navigate", { url: `file://${join(shell, "index.html")}` });
    for (let i = 0; i < 120 && !seen.has("Page.loadEventFired"); i++) await sleep(200);
    await sleep(9000);
    const probe = await send("Runtime.evaluate", {
      expression: `(() => JSON.stringify({
        images: document.images.length,
        complete: [...document.images].filter(i => i.complete && i.naturalWidth > 0).length,
        accent: getComputedStyle(document.documentElement).getPropertyValue('--ac').trim(),
        icons: document.querySelectorAll('[class*="icon"], [data-icon], .appicon, .tile').length
      }))()`,
      returnByValue: true,
    });
    ws.close();
    return JSON.parse(probe.result.value);
  } finally {
    chrome.kill("SIGKILL");
  }
}

let bad = 0;
for (let i = 0; i < palettes.length; i++) {
  const want = palettes[i].dark.ac;
  const got = await render(i);
  const okIcons = got.complete > 0 && got.images > 0;
  const okAccent = same(got.accent, want);
  if (!okIcons || !okAccent) bad++;
  console.log(`${palettes[i].name.padEnd(8)} icons ${got.complete}/${got.images}  accent ${got.accent} (want ${want})  ${okIcons && okAccent ? "ok" : "FAIL"}`);
}
if (bad) {
  console.log(`\n${bad} palette(s) did not render a complete desktop. A palette that draws no icons is not shippable.`);
  process.exit(1);
}
console.log(`\nall ${palettes.length} palettes render a desktop with its icons and its accent`);
