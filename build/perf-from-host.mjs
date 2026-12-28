#!/usr/bin/env node
/* THE PANEL MUST NEVER DRAW A NUMBER WHOSE ORIGIN IT CANNOT STATE, DRIVEN THROUGH THE PATH THE PAGE ACTUALLY TAKES.

   The rule is one sentence: the service is authoritative, perf.js is a cache, and the panel must say which
   one it is showing and when it was read. This drives the page's own perfFromHost/perfState, extracted from
   index.html and given a fetch and a window in place of the shell's, through the three answers the host can
   give. Reading the source back would pass for a page that computes the right sentence and draws the wrong
   one, and that is exactly the defect this exists to catch.

     1. reading present        -> the numbers, not marked cached
     2. no reading (present:false) -> the host's own sentence in the row, and no number
     3. fetch failed, copy present -> the copy, marked, saying when it was read

   perfFromHost is the entry point on the page the site serves (orion-web-v908); it asks /api/perf itself and
   settles the panel from the host's answer. build/perf-states.mjs drove the older perfLoad bridge, which
   v908 no longer uses, so it was retired on 2026-12-28 and its record lives in build/check-perf-panel.py.
   A page that predates perfFromHost cannot be measured by this file and says so with exit 3 instead of
   reporting a defect the page does not have.

   Run against the page before 0004, cases 2 and 3 fail in the page's own words: "no reading offered" and
   "8 / 8 online . turbo on" for a copy the service had stopped writing hours earlier.

   Usage:
     node build/perf-from-host.mjs [--page <index.html>] [--lang <en.json>]
   Exit 0 when every case answers right, 1 when one does not, 3 when it cannot look.
*/
import fs from 'fs';
import path from 'path';

const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.dirname(here);
const args = process.argv.slice(2);
const arg = (name, dflt) => {
  const i = args.indexOf('--' + name);
  return i >= 0 && args[i + 1] ? args[i + 1] : dflt;
};
const pagePath = arg('page', path.join(root, 'build/live/includes.chroot/usr/share/orion/shell/index.html'));
const langPath = arg('lang', path.join(root, 'build/live/includes.chroot/usr/share/orion/shell/lang/en.json'));

let page, lang;
try {
  page = fs.readFileSync(pagePath, 'utf8');
  lang = JSON.parse(fs.readFileSync(langPath, 'utf8'));
} catch (e) {
  console.error('COULD-NOT-RUN: cannot read the page or the language pack: ' + e.message);
  process.exit(3);
}
if (page.indexOf('function perfFromHost(') < 0) {
  const stamp = (page.match(/orion-web-v[0-9]+/) || ['a page with no stamp'])[0];
  console.error('COULD-NOT-RUN: ' + stamp + ' has no perfFromHost, so the panel\'s states cannot be driven '
    + 'here: the entry point this file drives arrived on orion-web-v908, and a page older than that has the '
    + 'panel\'s decision somewhere else. Measure the fetched page, not a copy that predates it.');
  process.exit(3);
}
const start = page.indexOf('const PERF=');
const end = page.indexOf('function perfFit(');
if (start < 0 || end < 0 || end < start) {
  console.error('COULD-NOT-RUN: the perf block is not where this file looks for it (const PERF= .. perfFit), '
    + 'so nothing was measured');
  process.exit(3);
}
const region = page.slice(start, end);

function panel(fixture) {
  const window = {};
  if (fixture.copy) window.ORION_PERF = fixture.copy;
  const t = (k) => lang[k] || k;
  const body = region + '\n;return {PERF:PERF, perfFromHost:perfFromHost, perfState:perfState};';
  const fn = new Function('window', 'document', 'fetch', 'refreshSettings', 't', 'numF', 'cnt',
                          'HOST_WAIT_MS', 'HOST_SLOW_MS', 'HOST_SLOW_MAX_MS', 'setTimeout', body);
  return fn(window,
            { documentElement: { classList: { contains: () => false } } },
            fixture.fetch,
            () => {},
            t,
            (x) => String(x),
            (n, w) => n + ' ' + w,
            [10, 20], 50, 100,
            () => 0);
}

const READING = { cpu: { online_count: 8, present_count: 8 },
                  cpufreq: { policies: [{ governor: 'performance' }], turbo: true },
                  read_at: '2026-12-27T23:10:00+0200' };
const REASON = 'no /run/orion/performance.json (No such file or directory)';

const cases = [
  ['reading present: the numbers, not cached', {
    fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve(
      { orion_host: 1, present: true, data: READING }) }) },
   async (api) => {
     const s = api.perfState();
     if (api.PERF.cached) return 'a live reading is marked cached';
     if (!/8 \/ 8/.test(s)) return 'no reading shown: ' + s;
     return null;
   }],
  ['no reading: the host\'s own sentence reaches the row', {
    fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve(
      { orion_host: 1, present: false, why: REASON }) }) },
   async (api) => {
     const s = api.perfState();
     if (api.PERF.data) return 'the panel invented data with nothing to read';
     if (s.indexOf(REASON) < 0) return 'the host\'s reason is not in the row: ' + s;
     return null;
   }],
  ['fetch failed, copy present: the copy, marked, with when it was read', {
    fetch: () => Promise.reject(new Error('ECONNREFUSED')),
    copy: READING },
   async (api) => {
     const s = api.perfState();
     if (!api.PERF.cached) return 'the boot copy is presented as the answer: ' + s;
     if (api.PERF.data !== READING) return 'the copy is not offered at all';
     if (s.indexOf('2026') < 0) return 'the row does not say when the copy was read: ' + s;
     return null;
   }],
];

let fails = 0;
for (const [name, fixture, want] of cases) {
  const api = panel(fixture);
  try {
    await api.perfFromHost();
  } catch (e) {
    fails++;
    console.log('FAIL: ' + name + '\n      perfFromHost threw: ' + e.message);
    continue;
  }
  const bad = await want(api);
  if (bad) { fails++; console.log('FAIL: ' + name + '\n      ' + bad); }
  else console.log('PASS: ' + name);
}
console.log(fails ? 'perf-from-host: ' + fails + ' of ' + cases.length + ' answer wrong'
                  : 'perf-from-host: all ' + cases.length + ' answer right');
process.exit(fails ? 1 : 0);
