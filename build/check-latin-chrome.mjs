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
import { BrowserDown, browserVersion, launchChrome } from "./lib/headless-chrome.mjs";
import { digitDeviants } from "./lib/digits-rule.mjs";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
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

/* WHICH TREE THIS MEASURED. On 2026-12-24 this gate read a shell that was not on main - a stray
   worktree carried an unparseable page - and reported "html lang=en, dock=false, 0 strings, PASS"
   about it. Nothing in the output said which tree it had looked at, so the only thing that caught
   it was somebody doubting the result. So the identity is printed before any measurement and the
   run refuses rather than measure a tree it cannot name. ORION_SHELL_DIR is the documented way to
   point it at a planted copy (that is how the gate is proved to fail), and a planted copy is
   labelled as one: the refusal is about the repository's own tree. */
function git(dir, argv) {
  try { return execFileSync("git", ["-C", dir, ...argv], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); }
  catch { return ""; }
}
/* THE BUILD'S OWN WRITES ARE NOT A HUMAN'S EDIT. The stamp and the declared-patch applier
   write these three files into the shell tree by design, so a judge that refuses on their
   output refuses on every correct build - which is what happened on run 52275592798, where
   the seal passed and this gate still called the tree dirty. The teeth stay where they were:
   these paths are the chain's declared outputs and are named as such, and any other change
   in the tree is still a refusal. What gets measured is what the image ships. */
const CHAIN_WRITES = ["SHELL-PROVENANCE.json", "build.json", "index.html"];
function isChainWrite(path) {
  return CHAIN_WRITES.some((name) => path === name || path.endsWith("/" + name));
}
function dirtyVerdict(dirty) {
  const rows = String(dirty || "").split("\n").filter((line) => line.trim().length > 0).map((line) => ({
    code: line.slice(0, 2).trim() || "?",
    path: line.slice(3).trim(),
  }));
  return {
    expected: rows.filter((row) => isChainWrite(row.path)),
    unexpected: rows.filter((row) => !isChainWrite(row.path)),
  };
}
const selfTest = process.argv.includes("--self-test");
if (selfTest) {
  // The dirty-tree rule is proved in both directions on real git output, not on a hand-written
  // string: a tree carrying only the chain's writes passes, and a tree carrying one change the
  // chain did not make refuses. A rule that cannot tell those apart is a rule that gets turned off.
  const dir = mkdtempSync(join(tmpdir(), "latin-dirty-"));
  const run = (argv) => execFileSync("git", ["-C", dir, ...argv], { encoding: "utf8" });
  mkdirSync(join(dir, "lang"), { recursive: true });
  for (const name of CHAIN_WRITES) writeFileSync(join(dir, name), "base\n");
  writeFileSync(join(dir, "lang/ar.json"), "{}\n");
  run(["init", "-q"]);
  run(["add", "-A"]);
  run(["-c", "user.email=gate@orion.local", "-c", "user.name=gate", "commit", "-qm", "base"]);
  const cases = [];
  for (const name of CHAIN_WRITES) writeFileSync(join(dir, name), "chain write\n");
  let status = run(["status", "--porcelain", "--", "."]);
  let v = dirtyVerdict(status);
  cases.push({
    name: "the chain's three writes are expected, not a refusal",
    ok: v.expected.length === 3 && v.unexpected.length === 0,
    saw: `expected=${v.expected.length} unexpected=${v.unexpected.length}`,
  });
  writeFileSync(join(dir, "lang/ar.json"), '{"changed":true}\n');
  status = run(["status", "--porcelain", "--", "."]);
  v = dirtyVerdict(status);
  cases.push({
    name: "a change the chain did not write still refuses",
    ok: v.expected.length === 3 && v.unexpected.length === 1 && v.unexpected[0].path === "lang/ar.json",
    saw: `expected=${v.expected.length} unexpected=${v.unexpected.map((r) => r.path).join(",")}`,
  });
  writeFileSync(join(dir, "stray.txt"), "x\n");
  status = run(["status", "--porcelain", "--", "."]);
  v = dirtyVerdict(status);
  cases.push({
    name: "an untracked file the chain did not write refuses",
    ok: v.unexpected.some((row) => row.path === "stray.txt"),
    saw: `unexpected=${v.unexpected.map((r) => r.path).join(",")}`,
  });
  let failed = 0;
  for (const c of cases) {
    console.log(`${c.ok ? "ok  " : "FAIL"} ${c.name} (${c.saw})`);
    if (!c.ok) failed += 1;
  }
  console.log(`PASS: ${cases.length - failed} case(s), ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

function treeIdentity(shellDir) {
  const page = join(shellDir, "index.html");
  let bytes;
  try { bytes = readFileSync(page); } catch (exc) {
    console.log(`tree: CANNOT READ ${page} - ${exc.message}`);
    console.log("REFUSING: there is no page to measure.");
    process.exit(2);
  }
  const blob = createHash("sha256").update(bytes).digest("hex");
  const root = git(shellDir, ["rev-parse", "--show-toplevel"]) || "(not a git worktree)";
  const head = git(shellDir, ["rev-parse", "HEAD"]) || "(no HEAD)";
  const subject = git(shellDir, ["log", "-1", "--format=%s"]);
  const dirty = git(shellDir, ["status", "--porcelain", "--", "."]);
  const planted = !!process.env.ORION_SHELL_DIR;
  const hasOriginMain = !!git(shellDir, ["rev-parse", "--verify", "--quiet", "origin/main"]);
  let ancestor = null;
  if (hasOriginMain) {
    try { execFileSync("git", ["-C", shellDir, "merge-base", "--is-ancestor", "HEAD", "origin/main"], { stdio: "ignore" }); ancestor = true; }
    catch { ancestor = false; }
  }
  console.log(`tree: ${root}`);
  console.log(`      HEAD ${head}${subject ? "  (" + subject.slice(0, 70) + ")" : ""}`);
  console.log(`      index.html sha256 ${blob} (${bytes.length} bytes)`);
  console.log(ancestor === null
    ? "      origin/main is not in this checkout, so whether HEAD is on main is unverified here"
    : `      HEAD is ${ancestor ? "" : "NOT "}an ancestor of origin/main`);
  if (planted) {
    console.log("      ORION_SHELL_DIR is set: this is a planted copy, not the repository's tree");
    return { blob, head, planted };
  }
  const verdict = dirtyVerdict(dirty);
  if (verdict.expected.length) {
    console.log("the tree carries the chain's own writes, which is what the image ships:");
    for (const row of verdict.expected.slice(0, 8)) console.log("      " + row.code + " " + row.path);
  }
  if (verdict.unexpected.length) {
    console.log("REFUSING: the shell tree carries a change the chain did not write, so this would measure bytes no rule produced:");
    for (const row of verdict.unexpected.slice(0, 8)) console.log("      " + row.code + " " + row.path);
    console.log("      the chain writes, and only these: " + CHAIN_WRITES.join(", "));
    process.exit(2);
  }
  if (ancestor === false) {
    console.log("REFUSING: HEAD is not an ancestor of origin/main - this checkout is not main, and a report about it is not a report about main.");
    process.exit(2);
  }
  return { blob, head, planted };
}
const TREE = treeIdentity(shell);

// Names that are allowed to stay Latin: they are the products, and renaming them would be
// a different kind of wrong. Everything else on this list is not a word but a unit or a
// key cap - MB, GB, Ctrl, Super - which no language translates.
const ALLOW = [
  "ORION", "DATUM", "EON", "FORGE", "PRISM", "REDLINE", "CORTEX", "LUCID", "IDENT",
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

function seedFor(lang) {
  return {
    v: 1, installed: true, lang,
    user: { name: "abdelrhman", full: "Abdelrhman Kotb", pass: "" },
    settings: { theme: "dark", accent: "#7c8cff", wall: 302, fs: 16, look: "2", speak: false, pal: "violet" },
    recents: [], disk: { name: "ORION", size: 32, host: "orion" }, boots: 0, fs: { t: "d", c: {} },
  };
}

// "Cannot look" is not "found nothing". A browser that never comes up must not read as a
// clean session, so it gets its own error and its own exit code, and the message carries
// what the browser itself said on its way out.
class Unmeasured extends Error {}
async function readShell(url, lang, switchTo) {
  const { target, stop } = await launchChrome(chromeBin, [
    `--lang=${lang}`, `--accept-lang=${lang}`, "--window-size=1440,900",
  ]);
  try {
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
      /* THE WINDOW BODIES ARE INSIDE #desktop, AND THE WALK ABOVE SKIPS #desktop ON PURPOSE,
         because everything drawn on the desktop is the person's own files. A window's body is not
         one of those: it is the app the shell opened, and the words in it are the shell's words.
         Reading the skip as "not chrome" made every app invisible - settings and the monitor
         handed over a titlebar and nothing else, and this gate then called the strings inside them
         absent and proposed deleting their rows. The launcher is not a window at all, so no
         window-body count ever reached it. Read both by name here, and count what is read. */
      const bodyRoots = [];
      for (const w of [...document.querySelectorAll('.win')].filter(vis)) {
        const b = w.querySelector('.wb');
        if (b && vis(b)) bodyRoots.push(b);
      }
      const launcherPanel = document.querySelector('#launcher');
      if (launcherPanel && vis(launcherPanel)) bodyRoots.push(launcherPanel);
      const already = new Set(texts);
      const addBodyText = (t) => {
        const n = String(t == null ? '' : t).replace(/\\s+/g, ' ').trim();
        if (n && !already.has(n)) { already.add(n); texts.push(n); }
      };
      for (const r of bodyRoots) {
        const bw = document.createTreeWalker(r, NodeFilter.SHOW_TEXT);
        while (bw.nextNode()) {
          const el = bw.currentNode.parentElement;
          if (!el || !vis(el)) continue;
          addBodyText(bw.currentNode.nodeValue || '');
        }
        for (const el of r.querySelectorAll('[placeholder],[title],[aria-label]')) {
          if (!vis(el)) continue;
          for (const a of ['placeholder', 'title', 'aria-label']) { const v = el.getAttribute(a); if (v) addBodyText(v); }
        }
      }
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
      const bodyNodeCount = bodyRoots.reduce((n, r) => n + countText(r, false), 0);
      const bodyCount = bodyNodeCount;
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
        dictKeys: Object.keys(pack),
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
      // "files" is no longer a surface in this page. The shell's built-in Files app drew a tree
      // out of the page's own storage and never asked the machine, so the image ships a real file
      // manager instead (build/shell-patches/0001) and the id opens a GTK program this harness
      // cannot read: a browser probe can only see the page. Reading it here would measure the
      // desktop twice and call the second reading "files".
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
    // A SWITCH WITH NO RELOAD. Every label the chrome carries was written once, when its control was
    // built, and a control built before the language changed keeps the language it was built in. That is
    // how the notification bell and the capture button stayed English after a switch nobody re-read. So
    // this loads in English, switches the page to the locale under test without a reload, and asks every
    // element that draws a word through an attribute whether its value is still an English one. It names
    // the element and the key, because a failure has to be a fix and not a hunt. A value more than one key
    // carries is skipped, the same rule the shell's own sweep uses: key order is not meaning.
    if (switchTo) {
      try {
        got.switched = await evaluate(`(async () => {
          /* THE SWITCH THE PRODUCT HAS, NOT A SIMULATION OF IT. The check used to set S.lang itself and
             repaint, which is a path no person takes: the picker calls langSet2, which now loads the pack
             before repainting. Setting the language by hand skipped that load, so the repaint ran against
             a partial dictionary and the check called the result a stale label. A gate that drives its own
             copy of the mechanism measures the copy. So this calls langSet2 when it exists, and waits for
             the pack the way a person waits for the screen: until the language reports itself loaded. */
          const nap=(ms)=>new Promise(function(r){setTimeout(r,ms)});
          const set=async function(l){
            if(typeof langSet2==='function'){
              try{ langSet2(l) }catch(e){ S.lang=l; applyLang(); if(typeof relangAll==='function')relangAll(); if(typeof buildBar==='function')buildBar(); }
            } else { S.lang=l; applyLang(); if(typeof relangAll==='function')relangAll(); if(typeof buildBar==='function')buildBar(); }
            for(let i=0;i<60;i++){
              if(l==='en')break;
              if(typeof LANGLOADED!=='undefined'&&LANGLOADED[l])break;
              await nap(50);
            }
            await nap(80);
          };
          const was='en (boot)'; await set('en'); await set(${JSON.stringify(switchTo)});
          const en=(typeof L!=='undefined'&&L.en)||{}; const rev=Object.create(null);
          for(const k in en){const v=en[k];if(typeof v!=='string'||!v)continue;(rev[v]||(rev[v]=[])).push(k)}
          const out=[];
          document.querySelectorAll('[aria-label],[title]').forEach(el=>{
            ['aria-label','title'].forEach(attr=>{
              const cur=el.getAttribute(attr); if(!cur) return;
              const keys=rev[cur]; if(!keys) return;
              /* THE PROBE. A label that stayed English is either in a window the switch never walks or a
                 word whose key the sweep refused; the two need different fixes, and the message could not
                 tell them apart. So the offender carries the window it lives in, whether that window is a
                 registered one the relabel visits, the key the element declares for itself (if any), the
                 value every candidate key has in the pack right now, and the path the sweep would take. */
              const winOf=function(el){
                const w=el.closest&&el.closest('.win');
                if(!w)return {win:null,where:(el.closest&&el.closest('#tbar'))?'top bar':(el.closest&&el.closest('#mdock'))?'dock':(el.closest&&el.closest('#launcher'))?'launcher panel':'desktop'};
                let reg=false; try{reg=(typeof WINS!=='undefined')&&WINS.some(function(x){return x.el===w})}catch(e){}
                const tt=w.querySelector('.tt');
                return {win:{app:(w.dataset&&w.dataset.app)||'',title:tt?String(tt.textContent||'').trim():'',
                             registered:reg,connected:!!w.isConnected,
                             visible:!!(w.offsetWidth||w.offsetHeight)},where:'window'};
              };
              const packOf=function(keys){
                const cur=(typeof L!=='undefined'&&L[S.lang])||{}; const enD=(typeof L!=='undefined'&&L.en)||{};
                const o={}; keys.forEach(function(k){o[k]={pack:(cur[k]===undefined?'(absent)':String(cur[k])),en:String(enD[k]===undefined?'':enD[k])}}); return o;
              };
              const el0=Object.assign({attr:attr,value:cur,tag:el.tagName.toLowerCase(),id:el.id||'',
                         cls:String(el.className||'').split(' ')[0],
                         dataKey:el.getAttribute('data-i18n-aria')||el.getAttribute('data-i18n')||''},
                         winOf(el),{pack:packOf(keys)});
              if(keys.length===1){
                const want=t(keys[0]);
                if(want&&want!==cur) out.push(Object.assign({key:keys[0],want:want,ambiguous:false},el0));
              } else {
                /* MORE THAN ONE KEY CARRIES THIS WORD. The shell's sweep declines these on purpose unless the
                   element says which key it was labelled from, so an English value here is either a call site
                   that has not named its key yet or a control that carries data-i18n and did not get swept.
                   Reporting them is the point: silence here is how the dock's Home, Apps, Language, Power and
                   Volume stayed English while this check said nothing, and how two instruments disagreed. */
                const differs=keys.filter(k=>{const v=t(k);return v&&v!==cur});
                if(differs.length) out.push(Object.assign({key:keys[0],want:t(keys[0]),ambiguous:true,
                  keys:keys.join('/')},el0));
              }
            });
          });
          const D=(typeof L!=='undefined'&&L[S.lang])||{};
          const EN=(typeof L!=='undefined'&&L.en)||{};
          return {was:was, now:S.lang, offenders:out, how:(typeof langSet2==='function'?'langSet2':'raw'),
                  dictSize:Object.keys(D).length, enSize:Object.keys(EN).length,
                  langLoaded:(typeof LANGLOADED!=='undefined'&&LANGLOADED[S.lang])?1:0,
                  hasSc:(Object.prototype.hasOwnProperty.call(D,'sc_close')?1:0),
                  hasS3:(Object.prototype.hasOwnProperty.call(D,'s3_dnd')?1:0),
                  how:(typeof langSet2==='function'?"langSet2 (the picker path)":"raw set - langSet2 is not in this build")};
        })()`);
      } catch (exc) { got.switched = { error: String((exc && exc.message) || exc) }; }
    }
    ws.close();
    return { ...got, panels };
  } finally {
    await stop();
  }
}

// The comparison that settles it: read every surface in English and in the locale under
// test. A string that comes back byte-identical in both has not been translated, whatever
// the reason - a missing entry or a literal in the markup. Product names are excluded, so
// what is left is copy that reaches an Arabic screen in English.
async function surfacesIn(lang, switchTo) {
  const dir = page();
  const srv = await serve(dir);
  const url = `http://127.0.0.1:${srv.address().port}/index.html`;
  try {
    return await readShell(url, lang, switchTo);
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
// What each locale's run actually covered, kept for the closing line. A green that does not say
// how much of the product it read is read as "every language renders" when it means "the desktop,
// the launcher and the window chrome render".
const coverageByLocale = [];

let digitRows = [];
try {
  digitRows = JSON.parse(readFileSync(digitsBaselinePath, "utf8")).rows || [];
} catch {
  console.log(`no frozen digits list at ${digitsBaselinePath}: every digits finding counts as new`);
}
const digitFrozen = new Set(digitRows.map((r) => r.locale + "\u0000" + r.text));
const digitSeen = new Set();
const digitFindings = [];
/* Strings exempted as version or build identifiers, collected across surfaces so the run can print them. */
const digitExempt = new Set();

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
console.log(`language browser: ${chromeBin} (${browserVersion(chromeBin)}); Node ${process.version}`);
let baseline;
try {
  baseline = await surfacesIn("en");
} catch (exc) {
  if (exc instanceof BrowserDown) {
    console.log(`\nUNMEASURED: browser did not start: ${exc.message}`);
    if (exc.log) console.log("what the browser said:\n" + exc.log);
    console.log("This is a red against the launcher, not against the shell: nothing about the shell's text was read.");
    process.exit(3);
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
      console.log(`\nUNMEASURED: browser did not start on ${lang}: ${exc.message}`);
      if (exc.log) console.log("what the browser said:\n" + exc.log);
      console.log("This is a red against the launcher, not against the shell.");
      process.exit(3);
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
  // The switch assertion. A label that stayed English across a language change with no reload is the defect
  // this exists for: it is invisible in a fresh load, so a check that only loads each locale cannot see it.
  if (got.switched && got.switched.offenders) {
    if (got.switched.offenders.length) {
      console.log(`   ${got.switched.offenders.length} label(s) stayed English across a switch with no reload`
        + ` (${got.switched.was} -> ${got.switched.now}):`);
      for (const o of got.switched.offenders.slice(0, 20)) {
        console.log(`     ${o.tag}${o.id ? "#" + o.id : ""}${o.cls ? "." + o.cls : ""} ${o.attr}="${o.value}"`
          + ` should be t('${o.key}') = "${o.want}"`
          + (o.ambiguous ? ` (ambiguous: ${o.keys} all carry it - the sweep will not choose, so the element`
            + ` must carry data-i18n or its call site must name one key)` : ""));
        console.log(`       where: ${o.where}`
          + (o.win ? ` - app "${o.win.app}" title "${o.win.title}", registered in WINS: ${o.win.registered},`
            + ` connected: ${o.win.connected}, visible: ${o.win.visible}` : "")
          + (o.win && !o.win.registered ? `  <-- THE SWITCH NEVER WALKS THIS WINDOW, so no relabel reaches it` : ""));
        console.log(`       declared key: ${o.dataKey || "(none - the element names no key, so only a lookup by text can find one)"}`);
        console.log(`       pack values: ` + Object.entries(o.pack || {}).map(([k, v]) => k + '="' + v.pack + '" (en "' + v.en + '")').join(', '));
      }
      bad++;
    } else {
      console.log(`   switch with no reload (${got.switched.was} -> ${got.switched.now}): no label stayed English`);
    }
  } else if (got.switched && got.switched.error) {
    console.log(`   switch with no reload: UNMEASURED (${got.switched.error}) - not a pass`);
    bad++;
  }
  // THE CASE A PERSON ACTUALLY HITS: the machine boots in one language and they switch later, so every
  // control built at boot was built in the language it booted in. Reading each locale from a fresh load
  // cannot see that, and neither can a switch that starts from the locale under test - which is what the
  // block above did before this existed, and why it named the window dots and never the notification bell.
  // So this run boots in English and switches to the locale, and asks the same question of every label.
  if (lang !== "en") {
    try {
      const boot = await surfacesIn("en", lang);
      const s2 = boot.switched;
      if (s2 && s2.offenders) {
        if (s2.offenders.length) {
          console.log(`   ${s2.offenders.length} label(s) stayed English when the machine booted in English and`
            + ` switched to ${lang}:`);
          for (const o of s2.offenders.slice(0, 20)) {
            console.log(`     ${o.tag}${o.id ? "#" + o.id : ""}${o.cls ? "." + o.cls : ""} ${o.attr}="${o.value}"`
              + ` should be t('${o.key}') = "${o.want}"`
              + (o.ambiguous ? ` (ambiguous: ${o.keys} all carry it)` : ""));
            console.log(`       where: ${o.where}`
              + (o.win ? ` - app "${o.win.app}" title "${o.win.title}", registered in WINS: ${o.win.registered},`
                + ` connected: ${o.win.connected}, visible: ${o.win.visible}` : "")
              + (o.win && !o.win.registered ? `  <-- THE SWITCH NEVER WALKS THIS WINDOW, so no relabel reaches it` : ""));
            console.log(`       declared key: ${o.dataKey || "(none - the element names no key, so only a lookup by text can find one)"}`);
            console.log(`       pack values: ` + Object.entries(o.pack || {}).map(([k, v]) => k + '="' + v.pack + '" (en "' + v.en + '")').join(', '));
            console.log(`       dictionary at that moment: ${s2.dictSize} key(s), English table ${s2.enSize},`
              + ` the language's pack loaded: ${s2.langLoaded ? 'yes' : 'NO'}, has sc_close: ${s2.hasSc ? 'yes' : 'no'}, has s3_dnd: ${s2.hasS3 ? 'yes' : 'no'}`);
          }
          bad++;
        } else {
          console.log(`   booted in English, switched to ${lang}: no label stayed English`);
        }
      } else {
        console.log(`   booted in English, switched to ${lang}: UNMEASURED`
          + ` (${(s2 && s2.error) || "the switch did not report"}) - not a pass`);
        bad++;
      }
    } catch (exc) {
      console.log(`   booted in English, switched to ${lang}: UNMEASURED (${exc.message}) - not a pass`);
      bad++;
    }
  }
  if (got.enKeys && got.enKeys.length) {
    // Two different questions, kept apart. The runtime dictionary is the authority on what a
    // session can render; lang/en.json is the file the shell ships. A key the runtime declares
    // and the English file lacks is drift that the static gate in check-lang-keys.py cannot see.
    const published = new Set(Object.keys(JSON.parse(readFileSync(join(shell, "lang/en.json"), "utf8"))));
    const runtimeOnly = got.enKeys.filter((k) => !published.has(k));
    const fileOnly = [...published].filter((k) => !got.enKeys.includes(k));
    // A NOTE, NOT A FINDING, AND IT HAS TO LOOK LIKE ONE. This line counts keys the runtime can render and
    // the pack does not carry; it never adds to `bad`, because check-lang-keys.py is the gate for that and
    // this is a count. It used to sit in the same shape as the findings above it, so a run that was red for
    // a real reason and a run that merely had four runtime-only keys read the same way at a glance. It is
    // marked now, and it says what it is not.
    console.log(`   NOTE (not a finding, does not affect the verdict): ${got.missing.length} English key(s)`
      + ` absent from the ${lang} pack - the runtime can render ${got.enKeys.length} keys and the pack carries`
      + ` ${got.packKeys}; check-lang-keys.py owns whether that is red`);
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
      if (!nodes && !surface.windows) reach = "; no window found, nothing inside an app was read";
      else if (!nodes) reach = "; window opened with an empty body";
      else if (!surface.windows) reach = `; panel body ${nodes} text node(s), all read (a panel is not a window)`;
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
  const noWindow = opened.filter((x) => !x.windows && !x.windowBody).map((x) => x.name);
  const totalStrings = all.reduce((n, x) => n + x.texts.length, 0);
  const bodyStrings = opened.reduce((n, x) => n + (x.windowBody || 0), 0);
  console.log(`   coverage: ${all.length} surface(s), ${totalStrings} string(s) read, ${bodyStrings} of them`
    + ` inside a window body` + (bodiesEmpty.length ? `; bodies that gave nothing: ${bodiesEmpty.join(", ")}` : "")
    + (noWindow.length ? `; no window to read: ${noWindow.join(", ")}` : "")
    + ". A green here covers what this line says it read, and nothing else.");
  /* THE CLASS BEHIND THE THREE LABELS. A cell the pack carries and the page's dictionary does not is a
     cell no screen can ever draw: it is not a missing translation and no other counter sees it. Two of
     them showed themselves only because an English label made them visible, so this measures the whole
     class per locale instead of waiting for the next one to announce itself. */
  try {
    const packFile = JSON.parse(readFileSync(join(shell, 'lang', lang + '.json'), 'utf8'));
    const dict = new Set((got && got.dictKeys) || []);
    const dropped = Object.keys(packFile).filter((k) => !k.startsWith('_') && !dict.has(k));
    console.log(`   dictionary: the pack carries ${Object.keys(packFile).filter((k) => !k.startsWith('_')).length} key(s),`
      + ` the page's dictionary holds ${[...dict].filter((k) => !k.startsWith('_')).length}, and ${dropped.length} carried by the pack never reach the page`
      + (dropped.length ? ': ' + dropped.slice(0, 8).join(', ') + (dropped.length > 8 ? ' (+' + (dropped.length - 8) + ' more)' : '') : ''));
  } catch (e) {
    console.log('   dictionary: UNMEASURED (' + e.message + ') - the pack could not be read, so the class size is unknown from this run');
  }
  coverageByLocale.push({ locale: lang, surfaces: all.length, read: opened.length, bodyStrings,
    unreadBodies: bodiesEmpty.map((x) => x.split(" (")[0]), noWindow });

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
      /* The rule and its one exemption live in build/lib/digits-rule.mjs, with the reason written there
         and a fixture that proves both directions. A version or build stamp is an identifier, not a
         readout, so it is exempt - and counted out loud below, never silently skipped. */
      const { majority, deviants, exempt } = digitDeviants(surface.texts);
      for (const t of exempt) digitExempt.add(t);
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
console.log(`\ndigits: ${digitFindings.length} string(s) break the rule, ${digitFresh.length} of them new`
  + (digitExempt.size ? `; ${digitExempt.size} exempt as a version or build identifier: ` + [...digitExempt].slice(0, 4).map((t) => JSON.stringify(t.slice(0, 40))).join(", ") : ""));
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
/* A record can only be called stale by a run that looked, and there are two ways this run may not
   have looked: it never scanned the entry's locale, or it scanned it and did not read the body of a
   surface. The default invocation scans ar alone, so every fr record was noted as "may be stale" on
   every run - eight notes that read as eight problems and were none, while a record that really had
   gone would have been hidden among them. So the note says which of the three it is: not scanned,
   scanned with a gap (left in the list, and the gap is named), or read in full and gone. */
const byLocale = new Map(coverageByLocale.map((c) => [c.locale, c]));
for (const [id, e] of identical) {
  if (identicalSeen.has(id)) continue;
  const c = byLocale.get(e.locale);
  if (!c) {
    console.log(`NOTE: latin-identical.json names ${e.locale} "${e.text}" - this run scanned ${langs.join(", ")}, not ${e.locale},`
      + ` so it neither confirms nor contradicts the record. Left in the list.`);
    continue;
  }
  const gaps = [...(c.unreadBodies || []).map((s) => s + " body unread"), ...(c.noWindow || []).map((s) => s + " has no window to read")];
  if (gaps.length) {
    console.log(`NOTE: latin-identical.json names ${e.locale} "${e.text}" - not seen, but this run did not read all of ${e.locale}:`
      + ` ${gaps.join(", ")}, so the string may still be printed and unseen. Left in the list.`);
    continue;
  }
  /* Judged on the gaps, not on how many surfaces answered "opened": the desktop renders always and
     never reports as opened, so a test for "all four opened" can never pass and would be a branch
     that cannot fire - the same shape as the stale-waiver check that sat behind a return. What this
     line claims is what the run measured: every surface the harness opens was read in full for this
     locale, and the string was not on any of them. */
  console.log(`STALE: latin-identical.json names ${e.locale} "${e.text}" - ${e.locale} was read in full on every surface this`
    + ` harness opens (${c.surfaces}: every window body read) and this string was not printed on any of them.`
    + ` Delete the entry from build/latin-identical.json.`);
}

/* WHAT THE GREEN COVERS, IN THE LINE THAT SAYS GREEN. Measured 2026-12-24: the Settings window body
   held 91 text nodes and this read 0 of them, Monitor 41 and 0, and the launcher had no window at
   all - so a pass covered the desktop, the launcher chrome and the window chrome, and nothing inside
   any app. A system whose apps are entirely untranslated passes that. The reach is a separate piece
   of work (each app draws its own body through its own renderer, so reaching in is an entry point
   per app, not a wider selector); until it lands, the pass says what it did not read, so nobody can
   read it as a statement about the apps. */
const cov = coverageByLocale.length
  ? (() => {
      const unread = [...new Set(coverageByLocale.flatMap((c) => c.unreadBodies))];
      const noWin = [...new Set(coverageByLocale.flatMap((c) => c.noWindow))];
      const surfaces = Math.max(...coverageByLocale.map((c) => c.surfaces));
      const read = Math.min(...coverageByLocale.map((c) => c.read));
      return `\n      measured ${read} of ${surfaces} surface(s) per locale`
        + (unread.length ? `; no window body was read for ${unread.join(", ")}` : "")
        + (noWin.length ? `; no window exists to read for ${noWin.join(", ")}` : "")
        + "; the inside of an application is NOT covered by this line";
    })()
  : "";
console.log(bad ? `\nFAIL: ${bad} check(s) are red - text the map does not cover, or a number on the wrong side of the digits rule` + cov
                : "\nPASS: every English string on a non-English screen is on the frozen list, and every number is on its own side of the digits rule" + cov);
process.exit(bad ? 1 : 0);
