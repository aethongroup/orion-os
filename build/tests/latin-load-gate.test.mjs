#!/usr/bin/env node
/* FIXTURES FOR THE LOAD GATE IN build/check-latin-chrome.mjs, BOTH WAYS.

   A check that waits for a language pack has two ways to be wrong, and each needs a case that
   makes it fire:
     a) the pack never lands   -> the run must fail with LOAD FAILURE named, and must NOT report
                                  the English fallback as untranslated strings;
     b) the pack lands and one string is still English -> the run must fail naming that string,
                                  and must NOT blame the load.
   Both cases run the REAL checker against a planted copy of the shell (ORION_SHELL_DIR), because a
   fixture that re-implements the check tests the fixture, not the check.

   Measured 2026-12-30: before the wait existed, the same commit came back with 183 findings on one
   run and 2 on the next, so a green here was a coin. Case (a) is that coin, planted on purpose.

   Usage: node build/tests/latin-load-gate.test.mjs [a|b]   (no argument runs both) */
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";

const here = dirname(new URL(import.meta.url).pathname);
const check = join(here, "..", "check-latin-chrome.mjs");
const shell = process.env.ORION_SHELL_SRC || join(here, "..", "live/includes.chroot/usr/share/orion/shell");
const only = (process.argv[2] || "").toLowerCase();

const plant = () => {
  const dir = mkdtempSync(join(tmpdir(), "latin-load-fixture-"));
  cpSync(shell, dir, { recursive: true });
  return dir;
};

const run = (dir, extraEnv = {}) => {
  // Scoped to the boot surface: one browser session, so a fixture costs a minute and not four. The
  // gate under test is the load gate, and the load gate lives on the boot read.
  const r = spawnSync(process.execPath, [check, "ar", "--surface=boot"], {
    encoding: "utf8",
    env: { ...process.env, ORION_SHELL_DIR: dir, ...extraEnv },
    timeout: 15 * 60 * 1000,
  });
  return { code: r.status, out: (r.stdout || "") + (r.stderr || "") };
};

let failed = 0;
const ok = (name, cond, detail, out) => {
  console.log(`  ${cond ? "ok  " : "FAIL"} ${name}${cond ? "" : "\n       " + detail}`);
  // A fixture that fails must show what it read, or the next reader is hunting the checker blind.
  if (!cond && out) for (const l of out.split("\n").filter((l) => /English|NOT COUNTED|LOAD FAILURE|pack:/.test(l)).slice(0, 6)) console.log("       | " + l.slice(0, 160));
  if (!cond) failed++;
};

/* ---- a: the pack does not land -------------------------------------------------------------- */
if (!only || only === "a") {
  console.log("latin load gate: a pack that does not land is a load failure, not 183 findings");
  const dir = plant();
  try {
    // A truncated pack is what a half-finished fetch looks like to the page: JSON that does not
    // parse, so langLoad's catch fires, L stays English, and LANGLOADED is never set.
    writeFileSync(join(dir, "lang/ar.json"), '{"a_build": "x", "a_host": "y",');
    const { code, out } = run(dir, { ORION_LATIN_PACK_WAIT_MS: "1500" });
    ok("the run is red", code === 1, `exit ${code}`);
    ok("it names the load failure", /LOAD FAILURE \(boot\): the ar pack did not land/.test(out), "no LOAD FAILURE line");
    ok("it prints the keys the page held against the pack's own count",
      /the page held \d+ key\(s\) in L\[ar\] and \d+ key\(s\) the pack carries were absent from it/.test(out),
      "the count line is missing");
    // The load must not be laundered into a string count: no "N strings reach this screen in English"
    // with N>0, and no label reported as having stayed English. Both are the same fact reported wrongly.
    ok("the English fallback is NOT counted as untranslated strings",
      !/reach this screen in English, [1-9]\d* of them new/.test(out) && !/[1-9]\d* label\(s\) stayed English/.test(out),
      "an English count was still reported as findings", out);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/* ---- b: the pack lands, one string is still English ----------------------------------------- */
if (!only || only === "b") {
  console.log("latin load gate: a pack that landed, with one string still English, names the string");
  const dir = plant();
  try {
    const en = JSON.parse(readFileSync(join(dir, "lang/en.json"), "utf8"));
    const arPath = join(dir, "lang/ar.json");
    const ar = JSON.parse(readFileSync(arPath, "utf8"));
    /* THE CELL HAS TO BE ONE THE BOOT SURFACE ACTUALLY DRAWS. The first version flipped the Settings
       row "Disk" (ins_disk), which --surface=boot never opens - so the pack landed, the screen held no
       English at all, and the fixture failed on its own choice of string rather than on the gate.
       Measured 2026-12-30 by dumping the English boot surface: "Search apps and files" (tb_search) is
       drawn in the top bar, exactly one key carries it, and the identical-word record does not cover
       it - so it has to be a finding. If the shell stops shipping it, the fixture says so rather than
       passing on a string nobody prints. */
    const KEY_EN = "Search apps and files";
    const key = Object.keys(en).find((k) => en[k] === KEY_EN && ar[k] && ar[k] !== KEY_EN);
    if (!key) { ok(`a key whose English is "${KEY_EN}" is in the pack`, false, "not found - the fixture needs a new string"); }
    else {
      ar[key] = KEY_EN;                       // landed, translated everywhere but here
      writeFileSync(arPath, JSON.stringify(ar, null, 1));
      const { code, out } = run(dir);
      ok("the run is red", code === 1, `exit ${code}`);
      ok("the pack is reported as landed", /pack: the ar pack landed before the first read/.test(out), "no pack-landed line");
      ok("no load failure is blamed", !/LOAD FAILURE/.test(out), "it blamed the load for a string");
      ok("the string is named", /- "Search apps and files"/.test(out) && /reach this screen in English, [1-9]\d* of them new/.test(out),
        "the finding does not name the string the fixture left English", out);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

console.log(failed ? `FAIL: ${failed} case(s)` : "PASS: both directions fire");
process.exit(failed ? 1 : 0);
