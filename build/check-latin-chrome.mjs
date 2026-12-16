// Every string that reaches the screen in a non-English session has to come from the
// translation map. This runs the vendored shell in a real browser, in the locale it is
// asked for, and reads back two things: the keys the shell can render in English but not
// in that language, and the text that is actually on screen. Latin text outside product
// names is a defect - "Search apps and files", "Uptime" and "Space used by files" were
// three of them in an Arabic session.
//
// This is a gate, not a report: it exits non-zero when it finds any. It never edits the
// tree. The shell is the shell agent's, so a finding here is routed, not patched.
//
//   node build/check-latin-chrome.mjs              # Arabic, the language the machine starts in
//   node build/check-latin-chrome.mjs ar fr        # and any other locale the shell carries
//   ORION_CHROME=/usr/bin/chromium node build/check-latin-chrome.mjs
import { spawn } from "node:child_process";
import { closeSync, cpSync, mkdirSync, mkdtempSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const here = dirname(new URL(import.meta.url).pathname);
// ORION_SHELL_DIR points the check at another copy of the tree, which is how the gate is
// proved to fail: plant a string in a copy, run against the copy, watch it go red.
const shell = process.env.ORION_SHELL_DIR || join(here, "live/includes.chroot/usr/share/orion/shell");
// The frozen list: every string that is English today, with the file it lives in. The
// gate is red for anything not on it. This list only shrinks: green means no new defect, never that the work is finished.
const baselinePath = process.env.ORION_LATIN_BASELINE || join(here, "latin-baseline.json");
// The other half of the same ledger: the digits rule. Readouts stay Latin, prose goes
// Arabic-Indic, and the two are told apart per leaf text node - a date or a sentence that
// counts files is prose, a size, a percentage, a version, a clock, a path or a resolution
// is a readout. Both directions are defects: a readout in Arabic-Indic digits and prose in
// Latin digits.
const digitsBaselinePath = process.env.ORION_DIGITS_BASELINE || join(here, "arabic-digits-baseline.json");
const jsonOut = (process.argv.find((a) => a.startsWith("--json=")) || "").split("=")[1] || "";
// --write-baseline records what this run saw. It is how the frozen list shrinks: run it once
// the rows a pack fix covered are gone, and the list carries only what is still English.
const writeBaseline = process.argv.includes("--write-baseline");
const chromeBin = process.env.ORION_CHROME || "google-chrome";
const args = process.argv.slice(2).filter((a) => !a.startsWith("-"));
const langs = args.length ? args : ["ar"];

// Names that are allowed to stay Latin: they are the products, and renaming them would be
// a different kind of wrong. Everything else on this list is not a word but a unit or a
// key cap - MB, GB, Ctrl, Super - which no language translates.
const ALLOW = [
  "ORION", "DATUM", "EON", "FORGE", "PRISM", "REDLINE", "CORTEX", "LUCID", "SENTRIX",
  "VSCodium", "Chromium", "Chrome", "Firefox", "GIMP", "Inkscape", "Krita", "Blender",
  "LibreOffice", "Node.js", "Node", "Java", "OpenJDK", "NetBeans", "Android Studio",
  "Claude", "Copilot", "Kiro", "Parsec", "Figma", "Notion", "CapCut", "Lovable",
  "Adobe", "Photoshop", "Office", "7-Zip", "WinRAR", "DaVinci", "Resolve", "Flutter",
  "Electron", "Fiddle", "GitHub", "Git", "Python", "Terminal", "AppImage", "Debian",
  "Linux", "Windows", "PDF", "USB", "SSD", "CPU", "GPU", "RAM", "JS", "CSS", "HTML",
  "Wi-Fi", "WiFi", "Uptime", "Super", "Ctrl", "Alt", "Shift", "Tab", "Esc", "Enter",
  "Space", "Backspace", "Delete", "Home", "End", "PageUp", "PageDown", "MB", "GB", "KB",
  "TB", "GHz", "MHz", "AM", "PM", "OK", "ORION-OS",
  // a person's name is not a string to translate; the seeded user is his
  "Abdelrhman", "Kotb",
];
const allowExact = new Set(ALLOW.map((s) => s.toLowerCase()));

function latinWords(text) {
  // words made of Latin letters, numbers and the punctuation names carry
  return (text.match(/[A-Za-z][A-Za-z0-9.+#_-]*/g) || []).filter((w) => w.length > 1);
}

function allowed(text) {
  const words = latinWords(text);
  return words.every((w) => allowExact.has(w.toLowerCase()) || /^v\d+$/.test(w) ||
    /^\d+[a-z]{1,3}$/.test(w) ||                       // a unit or a version suffix
    /^orion[-.][a-z0-9.-]+$/i.test(w) ||                // an id, not a sentence
    /^[A-Z]{2,3}$/.test(w));                            // initials and acronyms
}

// A file name is the user's data, not chrome. The desktop seeds "Reading list.txt" and the
// folder draws its label, so a French session showed an English "Reading list" and the gate
// called it untranslated text. Translating a file name would be the defect, not the fix.
const FILE_EXT = /\.(txt|md|pdf|png|jpg|jpeg|gif|svg|webp|mp4|mp3|wav|zip|tar|gz|iso|deb|sh|py|js|json|csv|docx|xlsx|pptx|html|css|desktop)$/i;
function isFileName(text) {
  return FILE_EXT.test(text.trim());
}

// Numbers, dates and clock values change between runs, and a gate that goes red because
// the clock moved is a gate people switch off. They are folded to a placeholder, so what
// is compared is the words.
function normalize(text) {
  return text.replace(/\s+/g, " ").trim()
    .replace(/\d+/g, "{n}")
    .replace(/\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/gi, "{day}")
    .replace(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\b/gi, "{month}");
}

function page() {
  const dir = mkdtempSync(join(tmpdir(), "orion-latin-"));
  cpSync(shell, dir, { recursive: true });
  return dir;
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
  const srv = createServer();
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  const p = srv.address().port;
  await new Promise((ok) => srv.close(ok));
  return p;
}

// The seed the shell host injects on the real machine, so what renders here is the
// installed desktop and not the first-run wizard.
function seedFor(lang) {
  return {
    v: 1, installed: true, lang,
    user: { name: "abdelrhman", full: "Abdelrhman Kotb", pass: "" },
    settings: { theme: "dark", accent: "#7c8cff", wall: 301, fs: 16, look: "2", speak: false, pal: "violet" },
    recents: [], disk: { name: "ORION", size: 32, host: "orion" }, boots: 0, fs: { t: "d", c: {} },
  };
}

// "Cannot look" is not "found nothing". A browser that never comes up must not read as a
// clean session, so it gets its own error and its own exit code, and the message carries
// what the browser itself said on its way out.
class Unmeasured extends Error {}
/* A BROWSER THAT NEVER COMES UP IS A RED, NOT AN "UNMEASURED". On 2026-12-16 this job exited 3 three times with
   "stayed running and never opened a devtools port on 127.0.0.1:46009 - it said: Try 'chrome_crashpad_handler --help'",
   and a 3 reads as "the thing could not be measured", which sent the search to the shell instead of to the launcher.
   The shell is fine when Chrome cannot start; the launcher is what is broken, and a broken instrument is a red. So it
   gets its own class, its own exit code (1) and the browser's own output in the message. */
class BrowserDown extends Error {}

async function readShell(url, lang, attempt = 1) {
  const port = await freePort();
  const profile = mkdtempSync(join(tmpdir(), "orion-chrome-"));
  const errPath = join(profile, "chrome-stderr.log");
  const errFd = openSync(errPath, "a");
  const chrome = spawn(chromeBin, [
    attempt >= 3 ? "--headless" : "--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-sandbox",
    "--disable-crash-reporter", "--disable-breakpad",
    "--disable-dev-shm-usage", "--no-first-run", "--no-default-browser-check",
    `--lang=${lang}`, `--accept-lang=${lang}`,
    `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    "--window-size=1440,900", "about:blank",
  ], { stdio: ["ignore", "ignore", errFd] });
  try {
    let target = null;
    for (let i = 0; i < 100 && !target; i++) {
      await sleep(200);
      if (chrome.exitCode !== null) break;
      try {
        const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        target = list.find((t) => t.type === "page");
      } catch {}
    }
    if (!target) {
      const exited = chrome.exitCode !== null ? `exited ${chrome.exitCode}` : "stayed running";
      let said = "";
      try {
        said = readFileSync(errPath, "utf8").split("\n").map((l) => l.trim()).filter(Boolean).slice(-2).join(" | ");
      } catch {}
      if (attempt < 3) {
        console.log(`   ${lang}: the browser did not come up on attempt ${attempt} (${exited}); trying again`);
        return await readShell(url, lang, attempt + 1);
      }
      let log = "";
      try { log = readFileSync(errPath, "utf8").split("\n").filter((l) => l.trim()).slice(-40).join("\n"); } catch {}
      const e = new BrowserDown(`${chromeBin} ${exited} and never opened a devtools port on 127.0.0.1:${port} `
        + `after ${attempt} attempt(s), on flags: ${attempt >= 3 ? "--headless" : "--headless=new"}`
        + `${said ? " - it said: " + said.slice(0, 300) : ""}`);
      e.log = log;
      e.flags = `${attempt >= 3 ? "--headless" : "--headless=new"}`;
      throw e;
    }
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
    // The dictionary the page actually merges packs over is L, not the file on disk, so the
    // pack compared here is the one the runtime holds for this locale.
    const PACK_LANG = JSON.stringify(lang);
    const evaluate = async (expression) => {
      const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + " " + (r.exceptionDetails.exception || {}).description);
      return r.result.value;
    };
    await send("Page.enable");
    await send("Runtime.enable");
    await send("Page.navigate", { url });
    for (let i = 0; i < 150 && !seen.has("Page.loadEventFired"); i++) await sleep(200);
    // the host seeds state before the shell reads it; do the same, then reload
    await evaluate(`localStorage.setItem('orion.v1', ${JSON.stringify(JSON.stringify(seedFor(lang)))}); 1`);
    seen.delete("Page.loadEventFired");
    await send("Page.reload", { ignoreCache: true });
    for (let i = 0; i < 150 && !seen.has("Page.loadEventFired"); i++) await sleep(200);
    // The scan reads what a person can see: visible text nodes and the attributes that
    // draw words. Latin text outside product names is the finding.
    const SCAN = `(() => {
      const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
        return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0'; };
      const texts = [];
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        const t = (walk.currentNode.nodeValue || '').replace(/\\s+/g, ' ').trim();
        if (!t) continue;
        const el = walk.currentNode.parentElement;
        if (!el || !vis(el)) continue;
        // Everything drawn on the desktop is the person's own files and folders, with the
        // names they have: "Reading list", "Ideas", a folder they made. None of it is chrome,
        // and translating it would be the defect. The first version of this skipped only
        // #desktop .dicon, a class the shell's CSS mentions and its JavaScript never sets, so
        // it matched nothing and file names kept arriving as untranslated strings. The whole
        // desktop is skipped; the shell's own words are read from the panels, which are
        // scanned separately and are not inside #desktop.
        if (el.closest('#desktop')) continue;
        texts.push(t);
      }
      for (const el of document.querySelectorAll('[placeholder],[title],[aria-label]')) {
        if (!vis(el)) continue;
        for (const a of ['placeholder', 'title', 'aria-label']) {
          const v = el.getAttribute(a);
          if (v) texts.push(v);
        }
      }
      // The dock and the clock are the shell's own words, not the person's files, and the
      // whole desktop is skipped above because its contents are the person's names. The date
      // under the clock fell through that hole: on a real frame it reads
      // "الأربعاء، 9 ديسمبر" in Latin digits and the scan never saw it, so the digits rule was
      // blind to the one string it was seeded with. The dock's leaf text nodes are read here.
      const dock = document.querySelector('#mdock');
      if (dock) {
        const dw = document.createTreeWalker(dock, NodeFilter.SHOW_TEXT);
        while (dw.nextNode()) {
          const dt = (dw.currentNode.nodeValue || '').replace(/\\s+/g, ' ').trim();
          const del = dw.currentNode.parentElement;
          if (dt && del && vis(del)) texts.push(dt);
        }
      }
      // How much of the surface the scan actually read. A window whose body hands over no
      // string is not an empty window: it is a window the gate could not see into, and on the
      // v472 bundle that is every app - settings gave a search box and no section labels, the
      // monitor gave no numbers. Counting the body apart from the titlebar is what makes a
      // green legible as "five surfaces read, three of their bodies empty" instead of a bare
      // pass. The walker is the same one above, so the count and the strings agree.
      const winList = [...document.querySelectorAll('.win')].filter(vis);
      const topWin = winList.length ? winList[winList.length - 1] : null;
      // Two counts, because the gap between them is the finding: how many visible text nodes
      // the window body holds, and how many of them the scan above would actually read. On
      // the v472 bundle those are 52 and 0 for settings, because the scan skips #desktop and
      // #wins lives inside it. A single number hid that; the pair names it.
      const countText = (root, honourSkip) => { if (!root) return 0; let n = 0;
        const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        while (w.nextNode()) {
          const t = (w.currentNode.nodeValue || '').replace(/\\s+/g, ' ').trim();
          const el = w.currentNode.parentElement;
          if (!t || !el || !vis(el)) continue;
          if (honourSkip && el.closest('#desktop')) continue;
          n++;
        }
        return n; };
      const bodyNodeCount = countText(topWin && topWin.querySelector('.wb'), false);
      const bodyCount = countText(topWin && topWin.querySelector('.wb'), true);
      const titleCount = countText(topWin && topWin.querySelector('.tb'), true);
      // The dictionary is a top-level const L, so it lives in the global lexical scope and is
      // reachable by name but NOT as window.L. Reading window.L here returned undefined and the
      // key counts silently reported nothing.
      const DICT = (typeof L === "undefined" || !L) ? {} : L;
      const en = Object.keys(DICT.en || {});
      const pack = DICT[${PACK_LANG}] || {};
      const packValues = new Set(Object.values(pack).map((v) => String(v)));
      return JSON.stringify({
        html: document.documentElement.lang || null,
        dir: document.documentElement.dir || null,
        texts,
        windows: winList.length,
        windowBody: bodyCount,
        windowBodyNodes: bodyNodeCount,
        windowTitle: titleCount,
        enKeys: en,
        packKeys: Object.keys(pack).length,
        missing: en.filter((k) => !(k in pack)).map((k) => ({ key: k, en: String((DICT.en || {})[k] || "") }))
          .filter((r) => !packValues.has(r.en)),
        dock: !!document.querySelector('#mdock'),
        login: !!document.querySelector('#login') && getComputedStyle(document.querySelector('#login')).display !== 'none',
      });
    })()`;

    // wait for a desktop, not for a timer: the dock is what the shell builds last
    const scan = async () => {
      const raw = await evaluate(SCAN);
      if (typeof raw !== "string") throw new Error("the scan came back as " + typeof raw + ", not JSON text");
      return JSON.parse(raw);
    };
    let got = null;
    for (let i = 0; i < 100; i++) {
      got = await scan();
      // L is built once the shell's scripts run, which is after the first paint, so the scan
      // that counts keys has to be a scan where the dictionary exists.
      if (got.texts.length > 8 && got.enKeys && got.enKeys.length) break;
      await sleep(300);
    }
    // The panels are where the strings Main named actually live, and a fresh desktop does
    // not show them: open each one, read it, close it. A panel that will not open is said
    // out loud rather than skipped, because a probe that cannot open a window proves
    // nothing about the words inside it.
    const surfaces = [
      ["launcher", `(() => { const b = document.querySelector('#dkl') || document.querySelector('#tl');
         if (!b) return 'no launcher button'; b.click(); return 'opened'; })()`],
      ["settings", `(() => { if (typeof openApp !== 'function') return 'openApp is not global';
         openApp('set'); return 'opened'; })()`],
      ["monitor", `(() => { if (typeof openApp !== 'function') return 'openApp is not global';
         openApp('mon'); return 'opened'; })()`],
      ["files", `(() => { if (typeof openApp !== 'function') return 'openApp is not global';
         openApp('files'); return 'opened'; })()`],
    ];
    const panels = [];
    for (const [name, code] of surfaces) {
      // a clean desktop for each surface: two windows open at once would read the same
      // strings twice and make "43 identical" a number nobody can act on
      seen.delete("Page.loadEventFired");
      await send("Page.reload", { ignoreCache: true });
      for (let i = 0; i < 150 && !seen.has("Page.loadEventFired"); i++) await sleep(200);
      await sleep(1200);
      let how = "";
      try { how = String(await evaluate(code)); } catch (exc) { how = "threw: " + exc.message; }
      await sleep(1200);
      const read = await scan();
      panels.push({ name, how, texts: read.texts, missing: read.missing,
        windows: read.windows, windowBody: read.windowBody, windowTitle: read.windowTitle,
        windowBodyNodes: read.windowBodyNodes });
      try { await evaluate(`(() => { if (typeof closeLauncher === 'function') closeLauncher();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return 1; })()`); } catch {}
      await sleep(600);
    }
    ws.close();
    return { ...got, panels };
  } finally {
    chrome.kill("SIGKILL");
    try { closeSync(errFd); } catch {}
  }
}

// The comparison that settles it: read every surface in English and in the locale under
// test. A string that comes back byte-identical in both has not been translated, whatever
// the reason - a missing entry or a literal in the markup. Product names are excluded, so
// what is left is copy that reaches an Arabic screen in English.
async function surfacesIn(lang) {
  const dir = page();
  const srv = await serve(dir);
  const url = `http://127.0.0.1:${srv.address().port}/index.html`;
  try {
    return await readShell(url, lang);
  } finally {
    srv.close();
  }
}

let baselineRows = [];
try {
  baselineRows = JSON.parse(readFileSync(baselinePath, "utf8")).rows || [];
} catch {
  console.log(`no frozen list at ${baselinePath}: every finding counts as new`);
}
const frozen = new Set(baselineRows.map((r) => r.locale + "\u0000" + r.text));
const seenRows = new Set();
const findings = [];

// Words the two languages share. This scan compares what a surface printed with the English
// map, so a French word spelled exactly like the English one reads the same as an English word
// nobody translated: "Notifications" and "Capture" are correct French and were counted as leaks.
// The judgement is recorded per string - locale, text, why, and the date a person looked at it -
// in build/latin-identical.json, and a record without a reason does not count: it is printed and
// refused, because a list of names with no reasons is how a gate stops meaning anything.
const identicalPath = process.env.ORION_LATIN_IDENTICAL || join(here, "latin-identical.json");
const identical = new Map();
try {
  const doc = JSON.parse(readFileSync(identicalPath, "utf8"));
  for (const e of doc.entries || []) {
    if (!e.locale || !e.text || !e.reason || !e.reviewed) {
      console.log(`latin-identical.json: refusing ${JSON.stringify(e)} - an entry needs locale, text, reason and reviewed`);
      process.exitCode = 1;
      continue;
    }
    identical.set(e.locale + "\u0000" + e.text, e);
  }
} catch (err) {
  if (err.code !== "ENOENT") throw err;
  console.log(`no identical-word record at ${identicalPath}: every shared word counts as a leak`);
}
const identicalSeen = new Set();
// every string any locale showed, so the named-gap row below can look for a surface the
// harness never renders
const everyText = [];
// How much of each window surface the scan actually read, kept across locales. A row whose
// surface was not read cannot be called stale: it may be sitting there, printed and unseen.
// That is not a hypothetical - eight rows were deleted on exactly that mistake, and the only
// thing that would have stopped it is the gate saying it had not looked.
const surfaceBody = new Map();

let digitRows = [];
try {
  digitRows = JSON.parse(readFileSync(digitsBaselinePath, "utf8")).rows || [];
} catch {
  console.log(`no frozen digits list at ${digitsBaselinePath}: every digits finding counts as new`);
}
const digitFrozen = new Set(digitRows.map((r) => r.locale + "\u0000" + r.text));
const digitSeen = new Set();
const digitFindings = [];

// --- the digits rule, per leaf text node -------------------------------------
const AR_DIGITS = /[\u0660-\u0669\u06F0-\u06F9]/;
const LATIN_DIGIT = /\d/;
// Digits are consistent within a surface, and for this product that means Latin
// everywhere in Arabic: the clock, the workspace card and the measurements all read Latin
// digits on a real frame, and an Egyptian reader writes a date the same way. So there is
// no readout-versus-prose rule here to get wrong - the surface's own majority decides, and
// a string that disagrees with it is the finding.
const AR_DAYS = /(الأحد|الاثنين|الثلاثاء|الأربعاء|الخميس|الجمعة|السبت)/g;
const AR_MONTHS = /(يناير|فبراير|مارس|أبريل|مايو|يونيو|يوليو|أغسطس|سبتمبر|أكتوبر|نوفمبر|ديسمبر)/g;
// A date changes every day, and a ledger that goes stale overnight is a ledger people
// switch off. The day and the month are folded, exactly as the Latin ledger folds them.
function normalizeDigits(text) {
  return normalize(text).replace(AR_DAYS, "{day}").replace(AR_MONTHS, "{month}")
    .replace(/[\u0660-\u0669\u06F0-\u06F9]+/g, "{n}");
}

let bad = 0;
// A surface's status is not a boolean, and an exact-string test for "opened" is a coverage
// trap: ORION's gate dropped a surface that answered "opened with a query" and its coverage
// line still read complete, so 49 strings had never been counted on any run. A status that
// starts with "opened" was read. A status that is neither that nor one of the refusals this
// harness can produce is printed as UNEXPECTED and fails the check, because a surface nobody
// can classify is a surface nobody can account for in the count.
const KNOWN_REFUSALS = [/^no launcher button$/, /^openApp is not global$/, /^threw: /, /^no window/];
const wasRead = (how) => /^opened\b/.test(String(how == null ? "" : how));
const knownRefusal = (how) => KNOWN_REFUSALS.some((re) => re.test(String(how == null ? "" : how)));
let baseline;
try {
  baseline = await surfacesIn("en");
} catch (exc) {
  if (exc instanceof BrowserDown) {
    console.log(`\nBROWSER DID NOT START: ${exc.message}`);
    if (exc.log) console.log("what the browser said, last 40 lines:\n" + exc.log);
    console.log("This is a red against the launcher, not against the shell: nothing about the shell's text was read.");
    process.exit(1);
  }
  if (!(exc instanceof Unmeasured)) throw exc;
  console.log(`\nUNMEASURED: no locale was read, because the browser did not start: ${exc.message}`);
  console.log("This is not a pass and not a finding: nothing about the shell's text is known from this run.");
  process.exit(3);
}
const englishOf = new Map();
for (const surface of [{ name: "desktop", texts: baseline.texts }, ...(baseline.panels || [])]) {
  englishOf.set(surface.name, new Set(surface.texts.map((t) => normalize(t))));
}
for (const lang of langs) {
  let got;
  try {
    got = lang === "en" ? baseline : await surfacesIn(lang);
  } catch (exc) {
    if (exc instanceof BrowserDown) {
      console.log(`\nBROWSER DID NOT START on ${lang}: ${exc.message}`);
      if (exc.log) console.log("what the browser said, last 40 lines:\n" + exc.log);
      console.log("This is a red against the launcher, not against the shell.");
      process.exit(1);
    }
    if (exc instanceof Unmeasured) {
      console.log(`\nUNMEASURED: ${lang} was not read, because the browser did not start: ${exc.message}`);
      console.log("This is not a pass and not a finding.");
      process.exit(3);
    }
    console.log(`${lang}: the shell did not render: ${exc.message}`);
    bad++;
    continue;
  }
  // A panel that did not open proves nothing about the words inside it, so its reading is
  // dropped rather than counted: that is what made the gate flicker between runs.
  const all = [{ name: "desktop", how: "always", texts: got.texts },
    ...(got.panels || []).filter((p) => wasRead(p.how))];
  for (const p of (got.panels || []).filter((x) => !wasRead(x.how))) {
    if (knownRefusal(p.how)) {
      console.log(`   ${p.name}: not read (${p.how})`);
    } else {
      console.log(`   ${p.name}: UNEXPECTED status ${JSON.stringify(p.how)} - neither read nor a known refusal,`
        + ` so the coverage line cannot account for this surface`);
      bad++;
    }
  }
  for (const p of (got.panels || []).filter((x) => wasRead(x.how) && x.how !== "opened")) {
    console.log(`   ${p.name}: read, and its status was ${JSON.stringify(p.how)} - counted, and said out loud`);
  }
  console.log(`\n== ${lang}: html lang=${got.html || "(none)"} dir=${got.dir || "(none)"} dock=${got.dock} login=${got.login}`);
  if (got.enKeys && got.enKeys.length) {
    // Two different questions, kept apart. The runtime dictionary is the authority on what a
    // session can render; lang/en.json is the file the shell ships. A key the runtime declares
    // and the English file lacks is drift that the static gate in check-lang-keys.py cannot see.
    const published = new Set(Object.keys(JSON.parse(readFileSync(join(shell, "lang/en.json"), "utf8"))));
    const runtimeOnly = got.enKeys.filter((k) => !published.has(k));
    const fileOnly = [...published].filter((k) => !got.enKeys.includes(k));
    console.log(`   runtime dictionary: ${got.enKeys.length} keys; ${lang} pack carries ${got.packKeys};`
      + ` ${got.missing.length} English key(s) absent from it (count only: check-lang-keys.py owns that gate)`);
    console.log(`   runtime vs lang/en.json (${published.size} keys): ${runtimeOnly.length} only at runtime`
      + `${runtimeOnly.length ? " (" + runtimeOnly.slice(0, 6).join(", ") + ")" : ""},`
      + ` ${fileOnly.length} only in the file${fileOnly.length ? " (" + fileOnly.slice(0, 6).join(", ") + ")" : ""}`);
  } else {
    console.log(`   runtime dictionary: not readable in this session - the key counts are unmeasured here`);
  }
  const skippedNames = new Set();
  for (const surface of all) for (const t of surface.texts) if (isFileName(t)) skippedNames.add(normalize(t));
  for (const surface of all) everyText.push(...surface.texts);
  if (skippedNames.size) {
    console.log(`   skipped as file names, not chrome: ${[...skippedNames].join(", ")}`);
  }
  let untranslated = 0;
  for (const surface of all) {
    const english = englishOf.get(surface.name) || new Set();
    const same = new Map();
    for (const t of surface.texts) {
      const key = normalize(t);
      if (!/[A-Za-z]/.test(key) || allowed(key) || isFileName(key)) continue;
      if (lang !== "en" && english.has(key)) same.set(key, (same.get(key) || 0) + 1);
    }
    if (lang !== "en") untranslated += same.size;
    // The split, per surface, so nobody reads "41 visible strings" as "the settings app was
    // read". A window that opened and gave the scan nothing inside its body says so here.
    let reach = "";
    if (wasRead(surface.how)) {
      const nodes = surface.windowBodyNodes || 0;
      if (!surface.windows) reach = "; no window found, nothing inside an app was read";
      else if (!nodes) reach = "; window opened with an empty body";
      else if (nodes > surface.windowBody) reach = `; window body holds ${nodes} text node(s) and the scan read ${surface.windowBody} of them - the app's own text was not reached`;
      else reach = `; window body ${nodes} text node(s), all read; titlebar ${surface.windowTitle}`;
    }
    console.log(`   ${surface.name}: ${surface.texts.length} visible strings (${surface.how})` +
      (lang === "en" ? "" : `, ${same.size} identical to the English session`) + reach);
    for (const [text, n] of [...same].sort((a, b) => b[1] - a[1]).slice(0, 60)) {
      console.log(`   - "${text.slice(0, 96)}"${n > 1 ? " x" + n : ""}`);
    }
  }
  // One line a reader can act on: which surfaces were read in full and which were read as
  // chrome only. That is the number Main asked for - how much of the product a green here
  // actually covers. It is reported, not failed on: a body the harness cannot reach is a gap
  // in the gate, not a defect in the product, and it should not turn the run red for a reason
  // the product cannot fix. Making it fail is the step after the harness can reach the bodies.
  for (const x of all) {
    if (!wasRead(x.how)) continue;
    const seen = surfaceBody.has(x.name) ? surfaceBody.get(x.name) : Infinity;
    surfaceBody.set(x.name, Math.min(seen, x.windowBody || 0));
  }
  const opened = all.filter((x) => wasRead(x.how));
  const bodiesEmpty = opened.filter((x) => x.windows && (x.windowBodyNodes || 0) > (x.windowBody || 0))
    .map((x) => `${x.name} (${x.windowBodyNodes} node(s), 0 read)`);
  const noWindow = opened.filter((x) => !x.windows).map((x) => x.name);
  const totalStrings = all.reduce((n, x) => n + x.texts.length, 0);
  const bodyStrings = opened.reduce((n, x) => n + (x.windowBody || 0), 0);
  console.log(`   coverage: ${all.length} surface(s), ${totalStrings} string(s) read, ${bodyStrings} of them`
    + ` inside a window body` + (bodiesEmpty.length ? `; bodies that gave nothing: ${bodiesEmpty.join(", ")}` : "")
    + (noWindow.length ? `; no window to read: ${noWindow.join(", ")}` : "")
    + ". A green here covers what this line says it read, and nothing else.");

  // ORION_DUMP_TEXTS names a file to write every string this surface actually showed.
  // A gate that cannot show what it looked at is a gate that can be green about nothing.
  if (process.env.ORION_DUMP_TEXTS) {
    writeFileSync(process.env.ORION_DUMP_TEXTS, JSON.stringify({ locale: lang, surfaces: all.map((x) => ({ name: x.name, texts: x.texts })) }, null, 1));
  }
  for (const surface of all) {
    if (lang === "en") continue;
    const english = englishOf.get(surface.name) || new Set();
    for (const t of surface.texts) {
      const key = normalize(t);
      if (!/[A-Za-z]/.test(key) || allowed(key) || isFileName(key) || !english.has(key)) continue;
      const id = lang + "\u0000" + key;
      seenRows.add(id);
      if (identical.has(id)) {
        // The same word in both languages, recorded with its reason: not a finding.
        identicalSeen.add(id);
        continue;
      }
      const row = { locale: lang, surface: surface.name, text: key, how: surface.how };
      if (!frozen.has(id)) row.isNew = true;
      findings.push(row);
    }
    // The digits rule, on the same strings: digits are consistent within a surface. For
    // this product that means Latin everywhere in Arabic - the clock, the workspace card
    // and the measurements all read Latin digits on a real frame, and an Egyptian reader
    // writes a date that way too, so a date in Arabic-Indic digits would be the odd one
    // out, not the right one. So the surface decides its own majority and every string
    // whose digits disagree with it is a finding. A surface with only one digit-bearing
    // string has no majority to disagree with and reports nothing, which is honest: one
    // number is not a pattern.
    if (lang === "ar" || lang.startsWith("ar-")) {
      const withAr = [];
      const withLatin = [];
      for (const t of surface.texts) {
        if (AR_DIGITS.test(t)) withAr.push(t);
        else if (LATIN_DIGIT.test(t)) withLatin.push(t);
      }
      const majority = withAr.length === withLatin.length ? ""
        : (withAr.length > withLatin.length ? "Arabic-Indic" : "Latin");
      const deviants = majority === "Latin" ? withAr : majority === "Arabic-Indic" ? withLatin : [];
      for (const t of deviants) {
        const key = normalizeDigits(t);
        const did = lang + "\u0000" + key;
        digitSeen.add(did);
        const how = "digits differ from the rest of this surface, which reads " + majority + " digits";
        const drow = { locale: lang, surface: surface.name, text: key, how };
        if (!digitFrozen.has(did)) drow.isNew = true;
        digitFindings.push(drow);
      }
    }
  }
  if (lang !== "en" && untranslated) {
    const fresh = findings.filter((f) => f.locale === lang && f.isNew);
    console.log(`   ${untranslated} string(s) reach this screen in English, ${fresh.length} of them new`);
    if (fresh.length) bad++;
  }
}
// A named gap, reported rather than left out. The workspace card's figures are read from
// the shell's host, which the harness does not have, so the card never renders here and
// nothing is known about the digits in it. An absent row reads as covered; a row that says
// not measured reads as true.
const CARD_SHAPE = /\d+m\s+\d+s|\d+(?:[.,]\d+)?\s*KB\b/;
const cardSeen = everyText.some((t) => CARD_SHAPE.test(t));
console.log(cardSeen
  ? "workspace card: rendered, its figures are in the strings above"
  : "NOT MEASURED workspace card: its figures need the shell's host to answer and do not render in the harness, so their digits are unknown from this run");

const digitFresh = digitFindings.filter((f) => f.isNew);
console.log(`\ndigits: ${digitFindings.length} string(s) break the rule, ${digitFresh.length} of them new`);
for (const f of digitFresh.slice(0, 25)) {
  console.log(`   NEW ${f.locale} ${f.surface}: ${JSON.stringify(f.text.slice(0, 70))} - ${f.how}`);
}
if (digitFresh.length) bad++;
const digitStale = digitRows.filter((r) => !digitSeen.has(r.locale + "\u0000" + r.text));
if (digitStale.length) {
  console.log(`\n${digitStale.length} row(s) in the digits ledger no longer appear; delete them from build/arabic-digits-baseline.json:`);
  for (const r of digitStale.slice(0, 20)) console.log(`   ${r.locale}  ${JSON.stringify(r.text.slice(0, 70))}`);
}
if (writeBaseline) {
  const keptD = process.argv.includes("--prune") ? []
    : digitRows.filter((r) => !digitFindings.some((f) => f.locale === r.locale && f.text === r.text));
  const rowsD = [...keptD, ...digitFindings.map((f) => ({ locale: f.locale, surface: f.surface, text: f.text, how: f.how }))]
    .sort((a, b) => a.locale.localeCompare(b.locale) || a.text.localeCompare(b.text));
  writeFileSync(digitsBaselinePath, JSON.stringify({
    _note: ("Readouts stay Latin, prose goes Arabic-Indic. Both directions are defects. "
            + "Measured per leaf text node by build/check-latin-chrome.mjs. This list only shrinks: "
            + "regenerate with --write-baseline after a shell fix lands."),
    rows: rowsD,
  }, null, 1) + "\n");
  console.log(`digits ledger: ${digitsBaselinePath} (${rowsD.length} rows)`);
}
if (writeBaseline) {
  // Union, not replacement: a string that only appears on a machine with a different core
  // count or a different set of apps is still a real row, and a local run that does not
  // render it must not delete it from the ledger. Shrinking the list is --prune, on purpose.
  const kept = process.argv.includes("--prune")
    ? []
    : baselineRows.filter((r) => !findings.some((f) => f.locale === r.locale && f.text === r.text));
  const rows = [...kept, ...findings.map((f) => ({ locale: f.locale, surface: f.surface, text: f.text, how: f.how }))]
    .sort((a, b) => a.locale.localeCompare(b.locale) || a.text.localeCompare(b.text));
  writeFileSync(baselinePath, JSON.stringify({
    _note: ("This list only shrinks: green means no new defect, never that the work is finished. Strings that reach a non-English screen in English, "
            + "measured by build/check-latin-chrome.mjs on the locales named on its command "
            + "line. Regenerate with --write-baseline after a pack or shell fix lands."),
    rows,
  }, null, 1) + "\n");
  console.log(`\nbaseline: ${baselinePath} (${rows.length} rows)`);
  process.exit(0);
}
// the list only shrinks: a row that no longer appears is named so it can be deleted - but
// only when this run actually read the surface it lives on. A row on a surface whose window
// body gave the scan nothing is unverified, not stale, and saying so is the difference
// between a tidy ledger and a lie about what was measured.
const stale = baselineRows.filter((r) => !seenRows.has(r.locale + "\u0000" + r.text));
const unseen = stale.filter((r) => surfaceBody.get(r.surface) === 0);
const gone = stale.filter((r) => !unseen.includes(r));
if (gone.length) {
  console.log(`\n${gone.length} row(s) in the frozen list no longer appear; delete them from build/latin-baseline.json:`);
  for (const r of gone.slice(0, 20)) console.log(`   ${r.locale}  ${JSON.stringify(r.text.slice(0, 70))}`);
}
if (unseen.length) {
  console.log(`\n${unseen.length} row(s) did not appear but cannot be called stale: this run did not read the body of`
    + ` their surface, so the string may still be printed and unseen. Left in the list:`);
  for (const r of unseen.slice(0, 20)) console.log(`   ${r.locale}  ${r.surface}  ${JSON.stringify(r.text.slice(0, 70))}`);
}
if (jsonOut) {
  writeFileSync(jsonOut, JSON.stringify({ rows: findings }, null, 1) + "\n");
  console.log(`\n${findings.length} finding(s) written to ${jsonOut}`);
}
// The shared words are printed, not swallowed: a judgement that does not appear in the log is
// indistinguishable from a finding someone deleted, and the next reader has no way to tell.
for (const id of identicalSeen) {
  const e = identical.get(id);
  console.log(`same word in ${e.locale}: "${e.text}" - ${e.reason} (reviewed ${e.reviewed})`);
}
for (const [id, e] of identical) {
  if (!identicalSeen.has(id)) {
    console.log(`NOTE: latin-identical.json names ${e.locale} "${e.text}" and this run never saw it - the record may be stale`);
  }
}

console.log(bad ? `\nFAIL: ${bad} check(s) are red - text the map does not cover, or a number on the wrong side of the digits rule`
                : "\nPASS: every English string on a non-English screen is on the frozen list, and every number is on its own side of the digits rule");
process.exit(bad ? 1 : 0);
