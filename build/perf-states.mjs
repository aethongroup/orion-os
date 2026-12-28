#!/usr/bin/env node
/* THE FOUR STATES THE PERFORMANCE PANEL CAN BE IN, DRIVEN AGAINST THE PAGE'S OWN CODE.

   The rule is one sentence: the panel must never show a number it cannot say the origin of. The
   service is authoritative and the copy perf.js is a cache, so there are four states, and each one
   has an answer that is either right or wrong - no judgement between them:

     1. service running, file fresh      -> the reading, nothing extra
     2. service running, file stale      -> the reading, with the time the machine read it
     3. service stopped, copy present    -> the copy's numbers, with the host's own reason and the
                                            time the copy was read, never as the answer
     4. service stopped, no copy         -> the host's reason, and no number at all

   This runs the page's real perfLoad/perfState, extracted from index.html and given a host and a
   window in place of the shell's. It is the only way to check a display rule: reading the source
   back would pass for a page that computes the right sentence and shows the wrong one.

   Run against the page before 0002 and states 3 and 4 fail - the copy was shown as the answer with
   an empty reason - which is the defect this exists to catch.

     node build/perf-states.mjs --page <index.html> --lang <en.json>
     node build/perf-states.mjs --self-test

   Exit 0 when every state answers right, 1 when one does not, 3 when it cannot look.
*/
import fs from 'fs';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };

function loadRegion(pagePath) {
  const page = fs.readFileSync(pagePath, 'utf8');
  const start = page.indexOf('const PERF={');
  const end = page.indexOf('function perfFit(){');
  if (start < 0 || end < 0 || end <= start) return null;
  return page.slice(start, end);
}

/* The page's perf block, run with a host answer and a window we choose. Everything the block reaches
   for from the rest of the shell is supplied here; nothing else about the shell is faked. */
function makePanel(region, lang, fixture) {
  const window = {};
  if (fixture.copy) window.ORION_PERF = fixture.copy;
  const t = (k) => (lang && lang[k]) || k;
  const body =
    region + '\n;return {PERF:PERF, perfLoad:perfLoad, perfState:perfState, perfCpu:perfCpu, ' +
    'perfGov:perfGov, perfCeil:perfCeil, perfTurbo:perfTurbo};';
  const fn = new Function('window', 'document', 'hostCall', 'refreshSettings', 't', 'numF', 'cnt',
                          'HOST_WAIT_MS', 'HOST_SLOW_MS', 'HOST_SLOW_MAX_MS', 'setTimeout', body);
  const api = fn(window,
                 { documentElement: { classList: { contains: () => false } } },
                 () => fixture.host,
                 () => {},
                 t,
                 (x) => String(x),
                 (n, w) => n + ' ' + w,
                 [10, 20], 50, 100,
                 () => 0);
  api.perfLoad(0);
  return api;
}

const NOW = '2026-12-28T01:40:00+0200';
const OLD = '2026-12-27T23:10:00+0200';
const REASON = 'no /run/orion/performance.json (No such file or directory)';
const READING = {
  cpu: { online_count: 8, present_count: 8 },
  cpufreq: { policies: [{ governor: 'performance' }], turbo: true },
  read_at: NOW,
};
const COPY = Object.assign({}, READING, { read_at: OLD });

function hostAnswer(present, data, extra) {
  return Object.assign({ state: 'ok', value: JSON.stringify(Object.assign(
    { orion_host: 1, present: present },
    present ? { data: data } : { why: REASON },
    extra || {})) }, {});
}

const STATES = [
  {
    name: '1. service running, file fresh: the reading, nothing extra',
    fixture: { host: hostAnswer(true, READING, { age_s: 3, stale: false }) },
    want(api) {
      const s = api.perfState();
      if (api.PERF.cached) return 'the panel calls a fresh reading cached';
      if (!/8 \/ 8/.test(s)) return 'the panel does not show the reading it was given: ' + s;
      if (s.indexOf(REASON) >= 0) return 'a fresh reading is shown with an absent reason: ' + s;
      return null;
    },
  },
  {
    name: '2. service running, file stale: the reading, and when it was read',
    fixture: { host: hostAnswer(true, COPY, { age_s: 9000, stale: true }) },
    want(api) {
      const s = api.perfState();
      if (!api.PERF.cached) return 'the panel shows a stale reading as a live one';
      if (!/8 \/ 8/.test(s)) return 'the panel drops the numbers instead of marking them: ' + s;
      if (!api.PERF.data || api.PERF.data.read_at !== OLD) return 'the panel lost the reading time';
      if (s.indexOf('27/12/2026') < 0 && s.indexOf('2026') < 0) {
        return 'the panel does not say when the stale reading was read: ' + s;
      }
      return null;
    },
  },
  {
    name: '3. service stopped, copy present: the copy, the host reason, and its time',
    fixture: { host: hostAnswer(false, null), copy: COPY },
    want(api) {
      const s = api.perfState();
      if (api.PERF.data !== COPY) return 'the panel does not offer the copy that is there';
      if (!api.PERF.cached) return 'the panel shows the boot copy as the answer';
      if (s.indexOf(REASON) < 0) {
        return 'the panel does not carry the host\'s own reason: ' + s;
      }
      if (s.indexOf('2026') < 0) return 'the panel does not say when the copy was read: ' + s;
      return null;
    },
  },
  {
    name: '3b. no bridge at all (a wrapper with no perfJson), copy present: the copy, marked',
    fixture: { host: { state: 'absent' }, copy: COPY },
    want(api) {
      const s = api.perfState();
      if (api.PERF.data !== COPY) return 'the panel does not offer the copy that is there';
      if (!api.PERF.cached) return 'the panel shows the boot copy as the answer: ' + s;
      if (s.indexOf('2026') < 0) return 'the panel does not say when the copy was read: ' + s;
      return null;
    },
  },
  {
    name: '4. service stopped, no copy: the host reason, and no number at all',
    fixture: { host: hostAnswer(false, null) },
    want(api) {
      const s = api.perfState();
      if (api.PERF.data) return 'the panel invented data with nothing to read';
      if (s.indexOf(REASON) < 0) return 'the panel does not say why it has no reading: ' + s;
      for (const row of [api.perfCpu(), api.perfGov(), api.perfCeil(), api.perfTurbo()]) {
        if (/[0-9]/.test(row)) return 'a row shows a number with no reading behind it: ' + row;
      }
      return null;
    },
  },
];

function main() {
  const page = opt('--page');
  const langPath = opt('--lang');
  if (!page) {
    console.error('usage: node build/perf-states.mjs --page <index.html> [--lang <en.json>]');
    return 3;
  }
  let region;
  try {
    region = loadRegion(page);
  } catch (e) {
    console.error('COULD-NOT-RUN: ' + e.message);
    return 3;
  }
  if (!region) {
    console.error('COULD-NOT-RUN: the perf block (const PERF={ .. function perfFit(){ ) is not in ' +
                  page + ', so the states cannot be driven');
    return 3;
  }
  let lang = {};
  if (langPath) {
    try { lang = JSON.parse(fs.readFileSync(langPath, 'utf8')); } catch (e) { lang = {}; }
  }
  let fails = 0;
  for (const st of STATES) {
    let api, err = null;
    try { api = makePanel(region, lang, st.fixture); } catch (e) { err = e.message; }
    const bad = err ? 'the page threw: ' + err : st.want(api);
    if (bad) { fails++; console.log('FAIL: ' + st.name + '\n      ' + bad); }
    else console.log('PASS: ' + st.name);
  }
  console.log(fails ? 'perf-states: ' + fails + ' of ' + STATES.length + ' state(s) answer wrong'
                    : 'perf-states: all ' + STATES.length + ' states answer right');
  return fails ? 1 : 0;
}

process.exit(main());
