import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

export class BrowserDown extends Error {}

export function browserVersion(bin) {
  const version = spawnSync(bin, ["--version"], { encoding: "utf8", timeout: 3000 });
  return version.stdout?.trim() || "unavailable";
}

// Give crashpad and the browser a writable home, independent of the job's
// build-time sudo, and let Chrome allocate its own loopback debugging port.
export async function launchChrome(bin, ownFlags = [], timeout = 20000) {
  const dir = mkdtempSync(join(tmpdir(), "orion-chrome-"));
  const profile = join(dir, "profile");
  const env = { ...process.env, HOME: dir };
  for (const key of ["CONFIG", "CACHE", "DATA", "STATE", "RUNTIME_DIR"]) {
    const name = key === "RUNTIME_DIR" ? "XDG_RUNTIME_DIR" : `XDG_${key}_HOME`;
    env[name] = join(dir, key.toLowerCase());
    mkdirSync(env[name], { mode: 0o700 });
  }
  const child = spawn(bin, [
    "--headless", "--disable-gpu", "--hide-scrollbars", "--no-sandbox",
    "--disable-dev-shm-usage", "--no-first-run", "--no-default-browser-check",
    "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=0",
    `--user-data-dir=${profile}`, ...ownFlags, "about:blank",
  ], { env, stdio: ["ignore", "ignore", "pipe"] });
  let stderr = "", spawnError;
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (data) => { stderr = (stderr + data).slice(-12000); });
  child.on("error", (err) => { spawnError = err; });
  const stop = async () => {
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      const exited = new Promise((resolve) => child.once("exit", resolve));
      child.kill("SIGTERM");
      await Promise.race([exited, sleep(800, undefined, { ref: false })]);
      if (child.exitCode === null && child.signalCode === null) {
        child.kill("SIGKILL");
        await Promise.race([exited, sleep(800, undefined, { ref: false })]);
      }
    }
    try {
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 120 });
    } catch (err) {
      // A helper can still be closing the profile. Never mask the render result.
      console.error(`Chrome profile cleanup: ${err.code || "failed"}`);
    }
  };
  const deadline = Date.now() + timeout;
  let port;
  try {
    while (Date.now() < deadline && !spawnError && child.exitCode === null && child.signalCode === null) {
      try {
        const value = readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0];
        if (/^\d{1,5}$/.test(value) && Number(value) >= 1 && Number(value) <= 65535) {
          port = Number(value);
          const res = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(800) });
          const list = await res.json();
          const target = list.find((t) => t.type === "page" && typeof t.webSocketDebuggerUrl === "string");
          if (target && new URL(target.webSocketDebuggerUrl).origin === `ws://127.0.0.1:${port}`) {
            return { target, port, stop };
          }
        }
      } catch { /* Chrome may be writing the port file or opening the listener. */ }
      await sleep(150);
    }
    const why = spawnError?.message || (child.exitCode !== null ? `exited ${child.exitCode}` : child.signalCode || "startup deadline passed");
    const err = new BrowserDown(`${bin}: ${why}; no DevTools page target${port ? ` on its port ${port}` : ""}`);
    err.log = stderr.split("\n").filter(Boolean).slice(-24).map((line) => `chrome: ${line}`).join("\n");
    throw err;
  } catch (err) {
    await stop();
    throw err;
  }
}
