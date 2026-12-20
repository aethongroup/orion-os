// The launcher command, run against the deployed page in a real browser.
//
// The row this serves says: a line in the control fifo presses the launcher and the shell says so.
// On the live machine it answered "dispatched=yes" and then nothing at all, twice, and the VM cost
// half an hour a look. This runs the same script against the same page in Chrome and reports what
// the page answers, so "the page's own click path is fine" and "the page is fine and the machine is
// not" stop being guesses.
//
// It also plants a defect - the same command against a control that does not exist - because a
// check that cannot fail proves nothing.
//
//   node build/check-launcher-command.mjs
import { BrowserDown, browserVersion, launchChrome } from "./lib/headless-chrome.mjs";
import { cpSync, mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const here = dirname(new URL(import.meta.url).pathname);
const shell = join(here, "live/includes.chroot/usr/share/orion/shell");
const chromeBin = process.env.ORION_CHROME || "google-chrome";

// the script the shell host runs, copied from orion-shell.py so this measures the same text
const LAUNCHER_CMD = (id) =>
  "(function(){var t=document.getElementById('" + id + "');if(!t){return 'no:#" + id + "';}" +
  "if(document.getElementById('launcher')){return 'already-open';}t.click();" +
  "return document.getElementById('launcher')?'opened':'no:#launcher';})()";
const STATE =
  "(()=>{var d=document.getElementById('desktop');return JSON.stringify({desk:!!d," +
  "built:(typeof deskBuilt==='undefined')?null:!!deskBuilt,tl:!!document.getElementById('tl')," +
  "launcher:!!document.getElementById('launcher')," +
  "buildLauncher:typeof window.buildLauncher,openLauncher:typeof window.openLauncher,"
    .replace(/,$/, "") + "})})()";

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
      // the host bridge is not here: /api answers "nothing", which is what the page sees on a
      // machine with no host, and is enough to see whether the click path returns at all
      res.writeHead(404).end("not found");
    }
  });
  return new Promise((ok) => srv.listen(0, "127.0.0.1", () => ok(srv)));
}

const dir = mkdtempSync(join(tmpdir(), "orion-launcher-"));
cpSync(shell, dir, { recursive: true });
const srv = await serve(dir);
const url = `http://127.0.0.1:${srv.address().port}/index.html`;
console.log(`launcher browser: ${chromeBin} (${browserVersion(chromeBin)}); Node ${process.version}`);
console.log(`launcher page: ${url}`);

let bad = 0;
const say = (ok, name, detail) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? `\n     ${detail}` : ""}`);
  if (!ok) bad = 1;
};

const { target, stop } = await launchChrome(chromeBin, ["--window-size=1440,900"]);
try {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  const events = [];
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg.result); pending.delete(msg.id); }
    else if (msg.method) events.push(msg);
  };
  const send = (method, params = {}) => new Promise((res) => {
    const n = ++id; pending.set(n, res); ws.send(JSON.stringify({ id: n, method, params }));
  });
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Page.navigate", { url });
  for (let i = 0; i < 150 && !events.some((e) => e.method === "Page.loadEventFired"); i++) await sleep(200);
  await sleep(3000);

  const evaluate = async (expression, ms = 8000) => {
    const call = send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    const got = await Promise.race([call, sleep(ms).then(() => ({ timeout: true }))]);
    if (got && got.timeout) return { timeout: true };
    if (got && got.exceptionDetails) {
      return { error: got.exceptionDetails.exception?.description || got.exceptionDetails.text };
    }
    return { value: got?.result?.value };
  };

  const before = await evaluate(STATE);
  say(!before.timeout && !before.error && JSON.parse(before.value || "{}").desk,
    "the page built a desktop", JSON.stringify(before));

  const cmd = await evaluate(LAUNCHER_CMD("tl"));
  say(!cmd.timeout, "the launcher command answers instead of hanging",
    cmd.timeout ? "no answer in 8s" : JSON.stringify(cmd));
  const after = await evaluate(STATE);
  const state = after.timeout ? {} : JSON.parse(after.value || "{}");
  say(state.launcher === true || cmd.value === "opened",
    "the launcher command opens the launcher", `command=${JSON.stringify(cmd)} state=${JSON.stringify(state)}`);

  // the planted defect: the same command against a control that is not on the page
  const planted = await evaluate(LAUNCHER_CMD("no-such-control"));
  say(planted.value === "no:#no-such-control",
    "a command aimed at a control that does not exist is refused, not reported as opened",
    JSON.stringify(planted));

  const errors = events.filter((e) => e.method === "Runtime.exceptionThrown")
    .map((e) => e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text);
  say(errors.length === 0, "the page raised no exception while the command ran",
    errors.length ? JSON.stringify(errors.slice(0, 3)) : "none");
  ws.close();
} catch (err) {
  if (err instanceof BrowserDown) { console.log(`COULD NOT RUN: ${err.message}`); bad = 3; }
  else throw err;
} finally {
  await stop();
  srv.close();
}
process.exit(bad);
