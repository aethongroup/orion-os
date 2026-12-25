/* One version-document read for the web apps. THIS FILE IS THE SOURCE OF TRUTH; it is vendored into each app
 * tree, because each app is served on its own and cannot reach a shared path.
 *
 * Why it exists (2026-12-22). Two things emptied the account's free Worker allowance for the second time in
 * ten days. One was apps asking for the version document with a fresh timestamp on the URL, which no cache can
 * ever answer - that is fixed at each call site. The other was that nothing in the web fleet had a cadence:
 * every launch of every app asked, so even a revalidated 304 is a Worker request, and a 304 is cheaper than a
 * document but it is not free. Only not asking is free.
 *
 * So: ask at most once per four hours, keep the ETag, and send it back so the first ask after the window is a
 * 304 rather than a document. A 429 is remembered and is not retried here - a quota answer has an hour or more
 * of life in it, and a page that retries it spends the rest of the allowance asking to be refused.
 *
 *   AethonVersionCheck.fetchDoc('version.json')              -> { kind: 'ok'|'skipped'|'not-modified'|'refused'|'error', doc }
 *   AethonVersionCheck.fetchDoc('version.json', {manual:true}) -> the person asked, so it always asks
 */
/* WHY A 304 IS STILL A REQUEST, AND WHY THE FLOOR IS THE WHOLE POINT.
 *
 * Two different mistakes emptied the account's allowance, and fixing only one of them fixes nothing:
 *
 *   A URL with a timestamp in it can never be answered from any cache, so every launch costs a document. That is
 *   the loud mistake, and removing it feels like the fix.
 *
 *   But a revalidated read is still a request. A 304 is cheaper than a document - no body, an edge answer, a few
 *   hundred bytes - and it is still a Worker invocation on the account's counter. The only launch that costs
 *   nothing is the one that does not ask. That is what the four-hour floor is for: the floor, not the ETag, is
 *   what makes a launch free. The ETag is what makes the first ask after the floor cheap.
 *
 * AND A PROBE IS EXEMPT. A connectivity probe - the offline page asking whether the network is back - is not an
 * update check. It asks every time it runs, by definition, because that is the question it answers: "is the
 * network back NOW". Putting a cadence on a probe does not save a request, it breaks the one thing the page
 * does. Only a check gets a floor.
 *
 * AND A SKIPPED CHECK HAS NO VERDICT. A 304 has one - the feed answered "nothing has changed" - so it may set a
 * state that says so. A check the cadence skipped measured nothing at all, so it must not claim "up to date":
 * the previous answer stands and the log says the check was skipped. "Up to date because we did not look" is the
 * instrument-that-lies problem this file exists to remove.
 */

(function (global) {
  'use strict';
  var KEY = 'aethon.versionCheck.v1';
  var FOUR_HOURS = 4 * 3600 * 1000;

  function readState() {
    try { return JSON.parse(global.localStorage.getItem(KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function writeState(s) {
    try { global.localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* private mode: ask again next load */ }
  }
  /* due() is the whole cadence rule, and it is a function so it can be tested without a browser. A refusal and
     a check both start the same window: after a 429 the app is quieter than after a 200, not louder. */
  function due(st, now, manual) {
    if (manual) return true;
    var last = Math.max(Number(st && st.lastCheckAt) || 0, Number(st && st.refusedAt) || 0);
    if (!last) return true;
    var age = now - last;
    return !(age >= 0 && age < FOUR_HOURS);
  }
  function fetchDoc(url, opts) {
    opts = opts || {};
    var now = Date.now(), st = readState();
    if (!due(st, now, !!opts.manual)) return Promise.resolve({ kind: 'skipped', doc: st.doc || null });
    var init = { cache: 'no-cache' };
    if (st.etag) init.headers = { 'If-None-Match': st.etag };
    return global.fetch(url, init).then(function (r) {
      if (r.status === 304) { writeState({ lastCheckAt: now, etag: st.etag || '', doc: st.doc || null }); return { kind: 'not-modified', doc: st.doc || null }; }
      if (r.status === 429) { writeState({ lastCheckAt: st.lastCheckAt || 0, etag: st.etag || '', doc: st.doc || null, refusedAt: now, refusedStatus: 429 }); return { kind: 'refused', status: 429, doc: st.doc || null }; }
      if (!r.ok) { return { kind: 'refused', status: r.status, doc: null }; }
      var etag = '';
      try { etag = (r.headers && r.headers.get && r.headers.get('etag')) || ''; } catch (e) { etag = ''; }
      return r.json().then(function (doc) {
        writeState({ lastCheckAt: now, etag: etag, doc: doc });
        return { kind: 'ok', doc: doc };
      });
    }).catch(function (e) {
      return { kind: 'error', error: String((e && e.message) || e), doc: null };
    });
  }
  global.AethonVersionCheck = { fetchDoc: fetchDoc, due: due, KEY: KEY, FOUR_HOURS: FOUR_HOURS };
})(typeof window !== 'undefined' ? window : globalThis);
