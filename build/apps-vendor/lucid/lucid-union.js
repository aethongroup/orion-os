/* LUCID union pack — brings the old LUCID features that the new one was missing.
   Additive only. Nothing here removes or replaces an existing feature.
   Adds: Mini games, Saved code, attachments ZIP backup, full backup export/import, print/PDF. */
(function () {
  var ROOT = document.documentElement;
  var isAr = function () {
    var lang = '';
    try { lang = (JSON.parse(localStorage.getItem('lucid.v1') || '{}').lang) || ''; } catch (e) {}
    if (!lang) lang = ROOT.lang || 'ar';
    return String(lang).toLowerCase().indexOf('ar') === 0;
  };
  /* Labels are resolved by NAME in window.LUCID_SRC, never by a hardcoded slot number:
     the pack is positional and append-only, so a number written by hand goes stale the moment
     anything is appended. A label that is not in the source yet falls back to the literal. */
  var t = function (ar, en) {
    /* Resolved through the page's own resolver. This used to read the positional pack global directly, a
       global the page does not define for a long time now: the lookup missed every time and the English
       literal came back, so all fifty labels built in this file were English in every non-Arabic language.
       Arabic looked right by accident, because the fallback returns the Arabic literal - which is the one
       language the owner reads. Measured on the live 1.10.80 page on 2026-12-19: that global was undefined
       while window.LUCID_T('Save audio') returned the Bengali cell. LUCID_T is the resolver the rest of the
       app uses; the fallback stays as it was. */
    try {
      if (typeof window.LUCID_T === 'function') {
        var v = window.LUCID_T(en);
        if (v) return v;
      }
    } catch (e) {}
    return isAr() ? ar : en;
  };
  /* A count is a phrase in several states and the states belong to the language: a Russian pack could
     only say "1 чатов" because the source offered one form. These are ICU plural templates, one per
     phrase, evaluated with Intl.PluralRules for the language in use, carrying the categories that
     language actually has - Russian and Polish one/few/many, Arabic zero/one/two/few/many. A language
     with no template keeps its pack string exactly as it is, so nothing that reads correctly today
     changes. Follow-up for the language lane: the templates belong in the packs as keys; they live here
     because moving them is a pack migration, not a fix. */
  var PLURAL = {
    '{n} chats': {
      en: '{n, plural, one {# chat} other {# chats}}',
      ru: '{n, plural, one {# чат} few {# чата} many {# чатов} other {# чата}}',
      pl: '{n, plural, one {# czat} few {# czaty} many {# czatów} other {# czatu}}',
      ar: '{n, plural, zero {لا محادثات} one {محادثة واحدة} two {محادثتان} few {# محادثات} many {# محادثة} other {# محادثة}}'
    }
  };
  var curLang = function () {
    var lang = '';
    try { lang = (JSON.parse(localStorage.getItem('lucid.v1') || '{}').lang) || ''; } catch (e) {}
    if (!lang) lang = ROOT.lang || 'en';
    return String(lang);
  };
  /* Pick the branch the language's own rules name and put the number where the branch puts '#'. A
     template that does not parse falls back to the old substitution, so a malformed string shows the
     pack's sentence rather than a literal template to the reader. */
  var pluralOf = function (tpl, n) {
    var head = /^\s*\{\s*n\s*,\s*plural\s*,/.exec(tpl);
    if (!head) return tpl.replace('{n}', n);
    var cat = 'other';
    try { cat = new Intl.PluralRules(curLang().replace('_', '-')).select(Number(n)); } catch (e) {}
    var bodies = {}, i = head[0].length;
    while (i < tpl.length) {
      while (i < tpl.length && /[\s,]/.test(tpl.charAt(i))) i++;
      if (i >= tpl.length || tpl.charAt(i) === '}') break;
      var j = i;
      while (j < tpl.length && /[A-Za-z]/.test(tpl.charAt(j))) j++;
      var name = tpl.slice(i, j);
      while (j < tpl.length && /\s/.test(tpl.charAt(j))) j++;
      if (tpl.charAt(j) !== '{') break;
      var depth = 0, k = j;
      for (; k < tpl.length; k++) { if (tpl.charAt(k) === '{') depth++; else if (tpl.charAt(k) === '}') { depth--; if (depth === 0) break; } }
      bodies[name] = tpl.slice(j + 1, k); i = k + 1;
    }
    var body = (bodies[cat] !== undefined) ? bodies[cat] : bodies.other;
    if (body === undefined) return tpl.replace('{n}', n);
    return body.split('#').join(String(n));
  };
  /* tp takes the same two literals t() takes, so the call sites read the same, and a language without a
     template gets exactly what t() gave it before. */
  var tp = function (ar, en, n) {
    var table = PLURAL[en];
    var tpl = table && (table[curLang()] || table[curLang().split('-')[0]] || table.en);
    if (tpl) return pluralOf(tpl, n);
    return t(ar, en).replace('{n}', n);
  };
  var $ = function (s, r) { return (r || document).querySelector(s); };

  /* The three game pages are built as one srcdoc string, so their labels cannot go through t() one at
     a time. loc() rewrites the built page instead: for Arabic nothing changes, and for any other
     language every phrase in the table is replaced and the page direction follows. A phrase that is
     not in the table is not translated, which tools/release/lucid-union-literal-gate.mjs fails on, so
     a new Arabic string inside a game page cannot ship silently. */
  var LOC = [
    ["دوس على الزرار واستنى اللون الأخضر", "Tap the button and wait for green"],
    ["استنى الأخضر المرة الجاية", "Wait for green next time"],
    ["دوس على كرت وافتح زوجه", "Tap a card to find its pair"],
    ["متضغطش قبل الأخضر", "Don't tap before green"],
    ["سريع جداً", "Very fast"],
    ["جرّب تاني", "Try again"],
    ["بدري جداً", "Too early"],
    ["الكمبيوتر كسب", "Computer wins"],
    ["خلصت في ", "Finished in "],
    ["محاولات: ", "Tries: "],
    ["حركات: ", "Moves: "],
    ["استنى…", "Wait…"],
    ["كسبت 🎉", "You win 🎉"],
    ["تعادل", "Draw"],
    ["كويس", "Good"],
    ["دوس!", "Tap!"],
    ["إنت X", "You are X"],
    ["من الأول", "Restart"],
    ["تاني", "Again"],
    [" مللي", " ms"],
    [" حركة", " moves"],
  ];
  var loc = function (html) {
    if (isAr()) return html;
    var out = String(html);
    for (var i = 0; i < LOC.length; i++) out = out.split(LOC[i][0]).join(LOC[i][1]);
    out = out.split('dir="rtl" lang="ar"').join('dir="ltr" lang="en"');
    return out;
  };

  function lsGet(k, d) { try { var v = JSON.parse(localStorage.getItem(k) || 'null'); return v === null ? d : v; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function state() { return lsGet('lucid.v1', { chats: [], folders: [] }); }
  function toast(msg) {
    var w = $('.toasts');
    if (!w) { w = document.createElement('div'); w.className = 'toasts'; document.body.appendChild(w); }
    var d = document.createElement('div'); d.className = 'toast'; d.textContent = msg; w.appendChild(d);
    setTimeout(function () { d.remove(); }, 2600);
  }

  /* ---------- styles (follow the active look through CSS vars) ---------- */
  var css = document.createElement('style');
  css.textContent = [
    '.un-modal{position:fixed;inset:0;z-index:9000;display:flex;align-items:center;justify-content:center;padding:14px;background:rgba(4,3,10,.62);backdrop-filter:blur(6px)}',
    '.un-card{width:min(680px,100%);max-height:88vh;max-height:88dvh;overflow:auto;background:var(--bg2);color:var(--txt);border:1px solid var(--line2);border-radius:var(--radius);padding:14px;box-shadow:var(--shadow)}',
    '.un-head{display:flex;align-items:center;gap:10px;margin-bottom:10px}',
    '.un-head h2{font-size:16px;margin:0;flex:1}',
    '.un-x{border:0;background:var(--panel2);color:var(--txt);width:32px;height:32px;border-radius:10px;font-size:15px;cursor:pointer}',
    '.un-tabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px}',
    '.un-tabs button{border:1px solid var(--line2);background:var(--panel);color:var(--txt);border-radius:10px;padding:7px 11px;font:600 12.5px/1 var(--ls);cursor:pointer}',
    '.un-tabs button.on{background:color-mix(in srgb,var(--accent) 24%,transparent);border-color:var(--accent)}',
    '.un-frame{width:100%;height:min(62vh,460px);border:1px solid var(--line2);border-radius:12px;background:#0b0b12}',
    '.un-row{display:flex;align-items:center;gap:8px;padding:9px 10px;border:1px solid var(--line2);border-radius:10px;margin-bottom:7px;background:var(--panel)}',
    '.un-row .un-t{flex:1;min-width:0}',
    '.un-row b{display:block;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.un-row small{color:var(--muted);font-size:11px}',
    '.un-btn{border:1px solid var(--line2);background:var(--panel2);color:var(--txt);border-radius:9px;padding:7px 10px;font:600 12px/1 var(--ls);cursor:pointer}',
    '.un-btn.pri{background:var(--accent);border-color:var(--accent);color:#fff}',
    '.un-empty{color:var(--muted);font-size:12.5px;padding:16px 4px;text-align:center}',
    '.un-note{color:var(--muted);font-size:11.5px;margin:6px 0 10px;line-height:1.6}',
    '.un-code{width:100%;min-height:120px;background:var(--panel);color:var(--txt);border:1px solid var(--line2);border-radius:10px;padding:10px;font:12.5px/1.6 ui-monospace,Menlo,monospace;direction:ltr;text-align:left}'
  ].join('\n');
  document.head.appendChild(css);

  /* ---------- modal helper ---------- */
  function modal(title) {
    var root = document.createElement('div');
    root.className = 'un-modal';
    root.innerHTML = '<div class="un-card"><div class="un-head"><h2></h2><button class="un-x" aria-label="close"><svg class="ic" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div><div class="un-body"></div></div>';
    $('.un-head h2', root).textContent = title;
    var api = { root: root, body: $('.un-body', root) };
    api.close = function () { root.remove(); };
    root.addEventListener('click', function (e) { if (e.target === root) api.close(); });
    $('.un-x', root).onclick = function () { api.close(); };
    document.body.appendChild(root);
    return api;
  }

  /* ============================================================
     1) MINI GAMES
     ============================================================ */
  var GAMES = [
    {
      id: 'reflex', ar: 'سرعة الرد', en: 'Reflex',
      html: function () {
        return '<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>' +
          'html,body{margin:0;height:100%;background:#0b0b12;color:#F2F0FA;font:15px/1.6 system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif;display:grid;place-items:center}' +
          '.w{text-align:center;padding:18px}.big{font-size:44px;font-weight:800;margin:6px 0}' +
          '#pad{width:min(78vw,300px);height:170px;border-radius:20px;border:0;font:800 18px/1 inherit;color:#fff;background:#7C5CFF;cursor:pointer;transition:background .12s}' +
          '#pad.go{background:#22C55E}#pad.early{background:#EF4444}.h{color:#9EA3B8;font-size:12.5px}</style></head><body><div class="w">' +
          '<div class="big" id="ms">—</div><div class="h" id="hint">دوس على الزرار واستنى اللون الأخضر</div>' +
          '<p><button id="pad">استنى…</button></p><div class="h" id="best"></div></div><script>' +
          'var pad=document.getElementById("pad"),ms=document.getElementById("ms"),hint=document.getElementById("hint"),best=document.getElementById("best");' +
          'var st="idle",t0=0,timer=0,tries=[],bestV=0;' +
          'function render(){best.textContent=tries.length?("محاولات: "+tries.join(" / ")+" مللي"):""}' +
          'pad.onclick=function(){if(st==="idle"||st==="done"){st="wait";pad.className="";pad.textContent="استنى…";ms.textContent="—";hint.textContent="متضغطش قبل الأخضر";timer=setTimeout(function(){st="go";t0=performance.now();pad.className="go";pad.textContent="دوس!";hint.textContent="";},600+Math.random()*2200);}' +
          'else if(st==="wait"){clearTimeout(timer);st="done";pad.className="early";pad.textContent="بدري جداً";hint.textContent="استنى الأخضر المرة الجاية";}' +
          'else if(st==="go"){var d=Math.round(performance.now()-t0);tries.push(d);if(tries.length>5)tries.shift();ms.textContent=d+" مللي";st="done";pad.className="";pad.textContent="تاني";hint.textContent=d<220?"سريع جداً":d<320?"كويس":"جرّب تاني";render();}};' +
          '<\/script></body></html>';
      }
    },
    {
      id: 'xo', ar: 'XO ذكي', en: 'Smart XO',
      html: function () {
        return '<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>' +
          'html,body{margin:0;height:100%;background:#0b0b12;color:#F2F0FA;font:15px/1.5 system-ui,sans-serif;display:grid;place-items:center}' +
          '.g{display:grid;grid-template-columns:repeat(3,84px);gap:8px}' +
          '.c{width:84px;height:84px;border-radius:14px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.05);color:#fff;font:800 34px/1 inherit;cursor:pointer}' +
          '.c.x{color:#B79BFF}.c.o{color:#7C5CFF}.s{margin:12px 0 0;text-align:center;color:#9EA3B8;font-size:13px}' +
          '#r{margin-top:10px;border:0;background:#7C5CFF;color:#fff;border-radius:12px;padding:9px 14px;font:700 13px/1 inherit;cursor:pointer}</style></head><body><div>' +
          '<div class="g" id="g"></div><p class="s" id="s">إنت X</p><p style="text-align:center"><button id="r">من الأول</button></p></div><script>' +
          'var b=["","","","","","","","",""],over=false;var g=document.getElementById("g"),st=document.getElementById("s");' +
          'var W=[[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];' +
          'function win(x){for(var i=0;i<W.length;i++){var w=W[i];if(b[w[0]]===x&&b[w[1]]===x&&b[w[2]]===x)return w;}return null}' +
          'function draw(){g.innerHTML="";for(var i=0;i<9;i++){(function(i){var c=document.createElement("button");c.className="c"+(b[i]?" "+b[i].toLowerCase():"");c.textContent=b[i];c.onclick=function(){play(i)};g.appendChild(c)})(i)}}' +
          'function play(i){if(over||b[i])return;b[i]="X";step()}' +
          'function step(){draw();var w=win("X");if(w){over=true;st.textContent="كسبت 🎉";return}if(b.indexOf("")<0){over=true;st.textContent="تعادل";return}' +
          'var mv=best("O");b[mv]="O";draw();var v=win("O");if(v){over=true;st.textContent="الكمبيوتر كسب";return}if(b.indexOf("")<0){over=true;st.textContent="تعادل"}}' +
          'function best(p){var o=p==="O"?"X":"O",bs=-99,mv=-1;for(var i=0;i<9;i++){if(b[i])continue;b[i]=p;var s=score(p,o,0);b[i]="";if(s>bs){bs=s;mv=i}}return mv<0?b.indexOf(""):mv}' +
          'function score(p,o,d){var wp=win(p),wo=win(o);if(wp)return 10-d;if(wo)return d-10;if(b.indexOf("")<0)return 0;var bestS=-99;for(var i=0;i<9;i++){if(b[i])continue;b[i]=p;var s=-score(o,p,d+1);b[i]="";if(s>bestS)bestS=s}return bestS}' +
          'document.getElementById("r").onclick=function(){b=["","","","","","","","",""];over=false;st.textContent="إنت X";draw()};' +
          'draw();<\/script></body></html>';
      }
    },
    {
      id: 'memory', ar: 'اختبار الذاكرة', en: 'Memory',
      html: function () {
        return '<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>' +
          'html,body{margin:0;height:100%;background:#0b0b12;color:#F2F0FA;font:15px/1.5 system-ui,sans-serif;display:grid;place-items:center}' +
          '.g{display:grid;grid-template-columns:repeat(4,66px);gap:7px}' +
          '.c{width:66px;height:66px;border-radius:12px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);font-size:26px;cursor:pointer;display:grid;place-items:center;color:transparent}' +
          '.c.on{background:#7C5CFF;color:#fff}.c.done{background:rgba(34,197,94,.25);border-color:#22C55E;color:#fff}' +
          '.s{margin:10px 0 0;text-align:center;color:#9EA3B8;font-size:13px}</style></head><body><div>' +
          '<div class="g" id="g"></div><p class="s" id="s">دوس على كرت وافتح زوجه</p></div><script>' +
          'var vals=["\uD83C\uDF47","\uD83C\uDF47","\uD83C\uDFA7","\uD83C\uDFA7","\uD83D\uDE80","\uD83D\uDE80","\uD83C\uDF19","\uD83C\uDF19","\uD83D\uDD25","\uD83D\uDD25","\uD83D\uDCA1","\uD83D\uDCA1","\uD83C\uDFAF","\uD83C\uDFAF","\u26A1","\u26A1"];' +
          'vals.sort(function(){return Math.random()-.5});' +
          'var cards=vals.map(function(v){return {v:v,on:false,done:false}});' +
          'var open=[],moves=0,done=0,lock=false;var g=document.getElementById("g"),st=document.getElementById("s");' +
          'function draw(){g.innerHTML="";cards.forEach(function(c,i){var b=document.createElement("button");b.className="c"+(c.on?" on":"")+(c.done?" done":"");b.textContent=c.v;b.onclick=function(){flip(i)};g.appendChild(b)})}' +
          'function flip(i){if(lock||cards[i].done||cards[i].on)return;cards[i].on=true;open.push(i);draw();' +
          'if(open.length===2){moves++;lock=true;var a=cards[open[0]],b=cards[open[1]];' +
          'if(a.v===b.v){a.done=true;b.done=true;a.on=false;b.on=false;open=[];lock=false;done++;draw();st.textContent="حركات: "+moves;if(done===8)st.textContent="خلصت في "+moves+" حركة"}' +
          'else{setTimeout(function(){a.on=false;b.on=false;open=[];lock=false;draw();st.textContent="حركات: "+moves},650)}}}' +
          'st.textContent="دوس على كرت وافتح زوجه";draw();<\/script></body></html>';
      }
    }
  ];

  function openGames() {
    var m = modal(t('ألعاب', 'Mini games'));
    var tabs = document.createElement('div'); tabs.className = 'un-tabs';
    var frame = document.createElement('iframe'); frame.className = 'un-frame'; frame.setAttribute('sandbox', 'allow-scripts');
    GAMES.forEach(function (g, i) {
      var b = document.createElement('button');
      b.textContent = isAr() ? g.ar : g.en;
      if (i === 0) b.className = 'on';
      b.onclick = function () {
        Array.prototype.forEach.call(tabs.children, function (x) { x.classList.remove('on'); });
        b.classList.add('on');
        frame.srcdoc = loc(g.html());
      };
      tabs.appendChild(b);
    });
    m.body.appendChild(tabs);
    m.body.appendChild(frame);
    var note = document.createElement('p'); note.className = 'un-note';
    note.textContent = t('ألعاب صغيرة تشتغل من غير إنترنت، جوه التطبيق.', 'Small offline games that run inside the app.');
    m.body.appendChild(note);
    frame.srcdoc = loc(GAMES[0].html());
  }

  /* ============================================================
     2) SAVED CODE
     ============================================================ */
  var CODES = 'lucid.codes.v1';
  function savedCodes() { var list = lsGet(CODES, []); return Array.isArray(list) ? list.filter((c) => c && typeof c === 'object') : []; }
  function saveCode(entry) {
    var list = savedCodes();
    entry.id = 'sc' + Date.now().toString(36);
    entry.at = Date.now();
    list.unshift(entry);
    if (list.length > 200) list.length = 200;
    return lsSet(CODES, list);
  }
  function openCodes() {
    var m = modal(t('الأكواد المحفوظة', 'Saved code'));
    var list = savedCodes();
    if (!list.length) {
      var e = document.createElement('div'); e.className = 'un-empty';
      e.textContent = t('لسه مفيش أكواد محفوظة. من أي رد فيه كود، دوس «حفظ الكود».', 'No saved code yet. In any reply with code, tap “Save code”.');
      m.body.appendChild(e);
    }
    list.forEach(function (c) {
      var row = document.createElement('div'); row.className = 'un-row';
      var box = document.createElement('div'); box.className = 'un-t';
      var b = document.createElement('b'); b.textContent = c.title || t('كود', 'Code');
      var s = document.createElement('small'); s.textContent = (c.lang || 'code') + ' · ' + new Date(c.at).toLocaleDateString();
      box.appendChild(b); box.appendChild(s);
      var copy = document.createElement('button'); copy.className = 'un-btn'; copy.textContent = t('نسخ', 'Copy');
      copy.onclick = function () { navigator.clipboard.writeText(c.code).then(function () { toast(t('اتنسخ', 'Copied')); }); };
      var del = document.createElement('button'); del.className = 'un-btn'; del.textContent = t('حذف', 'Delete');
      del.onclick = function () {
        var l = savedCodes().filter(function (x) { return x.id !== c.id; });
        lsSet(CODES, l); row.remove(); toast(t('اتشال', 'Removed'));
      };
      row.appendChild(box); row.appendChild(copy); row.appendChild(del);
      m.body.appendChild(row);
    });
    var note = document.createElement('p'); note.className = 'un-note';
    note.textContent = t('بيتحفظ على جهازك، ومش بيتشال لو مسحت المحادثة.', 'Kept on your device, and not removed when a chat is deleted.');
    m.body.appendChild(note);
  }

  /* add a “save code” button to every code block in a reply */
  function decorateCodeBlocks() {
    Array.prototype.forEach.call(document.querySelectorAll('.code-block'), function (block) {
      if (block.dataset.unSaved !== undefined) return;
      var head = block.querySelector('.code-head');
      var code = block.querySelector('pre code') || block.querySelector('code');
      if (!head || !code) return;
      block.dataset.unSaved = '1';
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = t('حفظ الكود', 'Save code');
      b.onclick = function () {
        var lang = (block.querySelector('.code-head span') || {}).textContent || '';
        saveCode({ title: lang.trim() ? lang.trim() + ' ' + t('كود', 'code') : t('كود', 'Code'), lang: lang.trim(), code: code.textContent });
        toast(t('اتحفظ في الأكواد', 'Saved to codes'));
      };
      head.appendChild(b);
    });
  }
  var mo = new MutationObserver(function () { decorateCodeBlocks(); });
  document.addEventListener('DOMContentLoaded', function () {
    decorateCodeBlocks();
    var box = $('#messages'); if (box) mo.observe(box, { childList: true, subtree: true });
  });

  /* ============================================================
     3) ZIP backup of attachments  (own store-only zip, no library)
     ============================================================ */
  var CRCT = (function () {
    var table = new Uint32Array(256);
    for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
    return table;
  })();
  function crc32(buf) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < buf.length; i++) c = CRCT[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function zipStore(files) {
    var enc = new TextEncoder();
    var parts = [], central = [], offset = 0;
    files.forEach(function (f) {
      var nameBytes = enc.encode(f.name);
      var data = f.data;
      var crc = crc32(data);
      var local = new Uint8Array(30 + nameBytes.length);
      var dv = new DataView(local.buffer);
      dv.setUint32(0, 0x04034b50, true); dv.setUint16(4, 20, true); dv.setUint16(6, 0x0800, true);
      dv.setUint16(8, 0, true); dv.setUint16(10, 0, true); dv.setUint16(12, 0, true);
      dv.setUint32(14, crc, true); dv.setUint32(18, data.length, true); dv.setUint32(22, data.length, true);
      dv.setUint16(26, nameBytes.length, true); dv.setUint16(28, 0, true);
      local.set(nameBytes, 30);
      parts.push(local, data);
      var cen = new Uint8Array(46 + nameBytes.length);
      var cv = new DataView(cen.buffer);
      cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true); cv.setUint16(10, 0, true); cv.setUint16(12, 0, true); cv.setUint16(14, 0, true);
      cv.setUint32(16, crc, true); cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBytes.length, true); cv.setUint16(30, 0, true); cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true); cv.setUint16(36, 0, true); cv.setUint32(38, 0, true); cv.setUint32(42, offset, true);
      cen.set(nameBytes, 46);
      central.push(cen);
      offset += local.length + data.length;
    });
    var centralSize = central.reduce(function (a, b) { return a + b.length; }, 0);
    var end = new Uint8Array(22);
    var ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true); ev.setUint32(16, offset, true);
    var all = parts.concat(central, [end]);
    var total = all.reduce(function (a, b) { return a + b.length; }, 0);
    var out = new Uint8Array(total), pos = 0;
    all.forEach(function (p) { out.set(p, pos); pos += p.length; });
    return new Blob([out], { type: 'application/zip' });
  }
  function dataUrlToBytes(url) {
    var i = url.indexOf(',');
    var meta = url.slice(0, i), b64 = url.slice(i + 1);
    if (meta.indexOf('base64') === -1) return new TextEncoder().encode(decodeURIComponent(b64));
    var bin = atob(b64), arr = new Uint8Array(bin.length);
    for (var k = 0; k < bin.length; k++) arr[k] = bin.charCodeAt(k);
    return arr;
  }
  function saveBlob(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 800);
  }
  function collectAttachments() {
    var out = [];
    (state().chats || []).forEach(function (c) {
      (c.messages || []).forEach(function (msg, mi) {
        (msg.attachments || []).forEach(function (a, ai) {
          var safe = (a.name || ('file' + ai)).replace(/[^\w.\-\u0600-\u06FF]+/g, '_');
          if (a.thumb) out.push({ name: (c.title || 'chat').slice(0, 24) + '/' + mi + '-' + safe + (a.thumb.indexOf('image/') > -1 ? '' : '.bin'), data: dataUrlToBytes(a.thumb) });
          else if (a.text) out.push({ name: (c.title || 'chat').slice(0, 24) + '/' + mi + '-' + (safe.indexOf('.') > -1 ? safe : safe + '.txt'), data: new TextEncoder().encode(a.text) });
        });
        if (msg.image && msg.image.indexOf('data:') === 0) out.push({ name: (c.title || 'chat').slice(0, 24) + '/' + mi + '-image.png', data: dataUrlToBytes(msg.image) });
      });
    });
    return out;
  }
  function downloadAttachmentsZip() {
    var files = collectAttachments();
    if (!files.length) { toast(t('مفيش مرفقات لسه', 'No saved attachments yet')); return; }
    var d = new Date().toISOString().slice(0, 10);
    saveBlob(zipStore(files), 'lucid-attachments-' + d + '.zip');
    toast(t('اتحفظ ' + files.length + ' ملف ✓', files.length + ' files downloaded ✓'));
  }

  /* ============================================================
     4) FULL BACKUP (export / import) — conversations, projects,
        saved code, canvas projects and settings
     ============================================================ */
  function fullBackup() {
    var s = state();
    var data = {
      v: 1, at: new Date().toISOString(), app: 'lucid',
      settings: { lang: s.lang, reply: s.reply, theme: s.theme, accent: s.accent, font: s.font, anim: s.anim, name: s.name, web: s.web },
      folders: s.folders || [],
      chats: s.chats || [],
      codes: savedCodes(),
      canvas: lsGet('lucid.canvas.v1', null)
    };
    saveBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), 'lucid-ai-backup.json');
    toast(t('اتصدّر النسخة الكاملة ✓', 'Full backup exported ✓'));
  }
  function importBackup() {
    var inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = function () {
      var f = inp.files[0]; if (!f) return;
      var r = new FileReader();
      r.onload = function () {
        var d;
        try { d = JSON.parse(r.result); } catch (e) { toast(t('الملف مش نسخة صحيحة', 'Not a valid backup')); return; }
        if (!d || !d.chats) { toast(t('الملف مش نسخة صحيحة', 'Not a valid backup')); return; }
        var s = state();
        s.chats = d.chats; s.folders = d.folders || s.folders;
        if (d.settings) Object.keys(d.settings).forEach(function (k) { if (d.settings[k] !== undefined && d.settings[k] !== null) s[k] = d.settings[k]; });
        lsSet('lucid.v1', s);
        if (d.codes) lsSet(CODES, d.codes);
        if (d.canvas) lsSet('lucid.canvas.v1', d.canvas);
        toast(t('اتسترجع — بيعيد التحميل', 'Restored — reloading'));
        setTimeout(function () { location.reload(); }, 700);
      };
      r.readAsText(f);
    };
    inp.click();
  }

  /* ============================================================
     5) PRINT / PDF of the open conversation
     ============================================================ */
  function printChat() {
    var s = state();
    var cur = (s.chats || []).filter(function (c) { return c.id === s.activeChat; })[0] || (s.chats || [])[0];
    if (!cur) { toast(t('مفيش محادثة', 'No conversation')); return; }
    var esc = function (x) { return String(x).replace(/[&<>]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]; }); };
    var html = '<!DOCTYPE html><html dir="' + (isAr() ? 'rtl' : 'ltr') + '"><head><meta charset="utf-8"><title>' + esc(cur.title || 'LUCID') + '</title><style>' +
      'body{font:14px/1.9 system-ui,Tahoma,sans-serif;color:#111;margin:28px;max-width:760px}' +
      'h1{font-size:20px;margin:0 0 4px}.m{margin:14px 0;padding:10px 12px;border:1px solid #e5e5ea;border-radius:10px}' +
      '.u{background:#f4f1ff}.r{background:#fff}.w{font-size:11px;color:#777;margin-bottom:4px}' +
      'pre{background:#f6f6f8;padding:8px;border-radius:8px;overflow:auto;direction:ltr;text-align:left}' +
      '.f{margin-top:22px;font-size:11px;color:#888}</style></head><body><h1>' + esc(cur.title || 'LUCID') + '</h1>' +
      '<div style="font-size:12px;color:#777">LUCID — DATUM</div>';
    (cur.messages || []).forEach(function (m) {
      var isUser = m.role === 'user';
      html += '<div class="m ' + (isUser ? 'u' : 'r') + '"><div class="w">' + (isUser ? (s.name || 'You') : 'LUCID') + '</div>' +
        '<div>' + esc(m.content || '').replace(/\n/g, '<br>') + '</div>';
      if (m.sources && m.sources.length) html += '<div style="font-size:11px;color:#555">' + m.sources.map(function (x, i) { return '[' + (i + 1) + '] ' + esc(x.title) + ' — ' + esc(x.url); }).join('<br>') + '</div>';
      html += '</div>';
    });
    html += '<div class="f">' + new Date().toLocaleString() + '</div></body></html>';
    /* The app cannot open a window. A WebView never creates one (no multi-window support), so this
       ended in a "Popup blocked" toast and a chat could not be printed on the phone at all. Android
       prints through its own framework, so the finished HTML goes to the native bridge when the app
       carries it; the browser path below stays for the web. */
    if (window.LucidAndroid && window.LucidAndroid.printHtml) {
      try { window.LucidAndroid.printHtml(html); return; } catch (e) {}
    }
    var w = window.open('', '_blank');
    if (!w) { toast(t('المتصفح منع النافذة', 'Popup blocked')); return; }
    w.document.write(html); w.document.close();
    setTimeout(function () { try { w.focus(); w.print(); } catch (e) {} }, 350);
  }

  /* ============================================================
     6) 3D VIEWER (three.js loaded only when the tool opens)
     ============================================================ */
  var THREE_URLS = [
    'https://cdn.jsdelivr.net/npm/three@0.150.1/build/three.min.js',
    'https://unpkg.com/three@0.150.1/build/three.min.js'
  ];
  function loadThree(ok, fail) {
    if (window.THREE) { ok(window.THREE); return; }
    var i = 0;
    (function next() {
      if (i >= THREE_URLS.length) { fail(); return; }
      var sc = document.createElement('script');
      sc.src = THREE_URLS[i++];
      sc.onload = function () { window.THREE ? ok(window.THREE) : next(); };
      sc.onerror = next;
      document.head.appendChild(sc);
    })();
  }
  function open3D(shapeIndex, settled) {
    var loaded = false, loadTimer;
    function answer(ok, shape) {
      if (loaded) return;
      loaded = true; clearTimeout(loadTimer);
      if (typeof settled === 'function') settled(ok, shape);
    }
    var m = modal(t('3D', '3D'));
    var status = document.createElement('p'); status.className = 'un-note';
    status.textContent = t('بنجهّز المشهد…', 'Preparing the scene…');
    var tabs = document.createElement('div'); tabs.className = 'un-tabs';
    var stage = document.createElement('div');
    stage.style.cssText = 'position:relative;width:100%;height:min(60vh,440px);border:1px solid var(--line2);border-radius:12px;overflow:hidden;background:#07070c';
    var cv = document.createElement('canvas');
    cv.style.cssText = 'width:100%;height:100%;display:block;touch-action:none';
    stage.appendChild(cv);
    m.body.appendChild(tabs); m.body.appendChild(status); m.body.appendChild(stage);

    var close = m.close;
    loadTimer = setTimeout(function () {
      status.textContent = t('عرض 3D مش متاح هنا.', '3D rendering is unavailable here.'); answer(false);
    }, 12000);
    m.close = function () { close(); answer(false); };
    loadThree(function (THREE) {
      if (loaded || !m.root.isConnected) { answer(false); return; }
      status.textContent = t('اسحب بإصبعك تدوّر الشكل.', 'Drag to spin the shape.');
      var renderer;
      try { renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true }); }
      catch (e) { status.textContent = t('عرض 3D مش متاح هنا.', '3D rendering is unavailable here.'); answer(false); return; }
      renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
      var scene = new THREE.Scene();
      var cam = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
      cam.position.set(0, 0, 4.2);
      scene.add(new THREE.AmbientLight(0xffffff, 0.55));
      var l1 = new THREE.DirectionalLight(0xb79bff, 1.6); l1.position.set(3, 4, 5); scene.add(l1);
      var l2 = new THREE.DirectionalLight(0x7c5cff, 1.1); l2.position.set(-4, -2, -3); scene.add(l2);
      var mat = new THREE.MeshStandardMaterial({ color: 0x7c5cff, roughness: 0.32, metalness: 0.55, wireframe: false });
      var mesh = new THREE.Mesh(undefined, mat);
      scene.add(mesh);

      function fit() {
        var w = stage.clientWidth || 320, h = stage.clientHeight || 320;
        renderer.setSize(w, h, false);
        cam.aspect = w / h; cam.updateProjectionMatrix();
      }
      fit();
      var raf = 0, rx = 0.35, ry = 0.6, drag = null;
      function loop() {
        raf = requestAnimationFrame(loop);
        if (!drag) ry += 0.006;
        mesh.rotation.x = rx; mesh.rotation.y = ry;
        renderer.render(scene, cam);
      }
      function down(e) { var p = e.touches ? e.touches[0] : e; drag = { x: p.clientX, y: p.clientY, rx: rx, ry: ry }; }
      function move(e) {
        if (!drag) return;
        var p = e.touches ? e.touches[0] : e;
        ry = drag.ry + (p.clientX - drag.x) * 0.01;
        rx = drag.rx + (p.clientY - drag.y) * 0.01;
        if (e.cancelable) e.preventDefault();
      }
      function up() { drag = null; }
      cv.addEventListener('pointerdown', down); window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
      cv.addEventListener('touchstart', down, { passive: true }); cv.addEventListener('touchmove', move, { passive: false }); cv.addEventListener('touchend', up);
      window.addEventListener('resize', fit);

      var shapes = [
        { ar: 'عقدة', en: 'Knot', g: function () { return new THREE.TorusKnotGeometry(0.95, 0.3, 140, 20); } },
        { ar: 'كرة', en: 'Sphere', g: function () { return new THREE.IcosahedronGeometry(1.25, 1); } },
        { ar: 'مكعب', en: 'Cube', g: function () { return new THREE.BoxGeometry(1.6, 1.6, 1.6, 3, 3, 3); } },
        { ar: 'موجة', en: 'Wave', g: function () { return new THREE.TorusGeometry(1.15, 0.34, 24, 90); } }
      ];
      var selected = shapes[shapeIndex] ? shapeIndex : 0;
      mesh.geometry.dispose();
      mesh.geometry = shapes[selected].g();
      shapes.forEach(function (sh, i) {
        var b = document.createElement('button');
        b.textContent = isAr() ? sh.ar : sh.en;
        if (i === selected) b.className = 'on';
        b.onclick = function () {
          Array.prototype.forEach.call(tabs.children, function (x) { x.classList.remove('on'); });
          b.classList.add('on');
          mesh.geometry.dispose(); mesh.geometry = sh.g();
        };
        tabs.appendChild(b);
      });
      var wb = document.createElement('button');
      wb.textContent = t('شبكة', 'Wireframe');
      wb.onclick = function () { mat.wireframe = !mat.wireframe; wb.classList.toggle('on', mat.wireframe); };
      tabs.appendChild(wb);

      var oldClose = m.close;
      m.close = function () {
        cancelAnimationFrame(raf);
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
        window.removeEventListener('resize', fit);
        try { mesh.geometry.dispose(); mat.dispose(); renderer.dispose(); } catch (e) {}
        oldClose();
      };
      var xBtn = $('.un-x', m.root);
      if (xBtn) xBtn.onclick = function () { m.close(); };
      try { renderer.render(scene, cam); loop(); answer(true, shapes[selected]); }
      catch (e) { answer(false); m.close(); }
    }, function () {
      answer(false);
      status.textContent = t('محتاج إنترنت أول مرة عشان نحمّل مكتبة 3D. بعد كده بتشتغل من الكاش.',
        'Needs internet once to fetch the 3D library. After that it runs from cache.');
    });
  }

  /* ============================================================
     7) CAMERA capture (reuses the app's own attach flow)
     ============================================================ */
  function shoot() {
    var inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*'; inp.setAttribute('capture', 'environment');
    inp.onchange = function () {
      var f = inp.files && inp.files[0];
      if (!f) return;
      var target = document.getElementById('fileInput');
      if (!target) { toast(t('المرفقات مش جاهزة', 'Attachments not ready')); return; }
      try {
        var dt = new DataTransfer();
        dt.items.add(f);
        target.files = dt.files;
        target.dispatchEvent(new Event('change'));
      } catch (e) { toast(t('مش قادر أضيف الصورة', 'Could not add the photo')); }
    };
    inp.click();
  }

  /* ============================================================
     8) PROJECTS — group chats into named projects
     ============================================================ */
  function openProjects() {
    var m = modal(t('المشاريع', 'Projects'));
    function render() {
      m.body.innerHTML = '';
      var s = state();
      var folders = s.folders || [];
      var chats = s.chats || [];
      var note = document.createElement('p'); note.className = 'un-note';
      note.textContent = t('المشاريع بتجمّع المحادثات. مفيش حاجة بتتمسح غير اسم المشروع لوحده، والمحادثات بتفضل مكانها.',
        'Projects group chats. Deleting a project only removes its name; the chats stay.');
      m.body.appendChild(note);

      var add = document.createElement('div'); add.className = 'un-row';
      var inp = document.createElement('input');
      inp.type = 'text'; inp.placeholder = t('اسم مشروع جديد', 'New project name');
      inp.style.cssText = 'flex:1;background:var(--panel);border:1px solid var(--line2);color:var(--txt);border-radius:9px;padding:8px 10px;font:13px var(--ls)';
      var ok = document.createElement('button'); ok.className = 'un-btn pri'; ok.textContent = t('إضافة', 'Add');
      ok.onclick = function () {
        var name = inp.value.trim(); if (!name) return;
        var st = state(); st.folders = st.folders || [];
        st.folders.push({ id: 'f' + Date.now().toString(36), name: name });
        lsSet('lucid.v1', st); render(); toast(t('اتضاف', 'Added'));
      };
      add.appendChild(inp); add.appendChild(ok); m.body.appendChild(add);

      if (!folders.length) {
        var e = document.createElement('div'); e.className = 'un-empty'; e.textContent = t('مفيش مشاريع لسه', 'No projects yet');
        m.body.appendChild(e);
      }
      folders.forEach(function (f) {
        var n = chats.filter(function (c) { return c.folder === f.id; }).length;
        var row = document.createElement('div'); row.className = 'un-row';
        var box = document.createElement('div'); box.className = 'un-t';
        var b = document.createElement('b'); b.textContent = f.name;
        /* The count and the word are one sentence, not a number glued to a fragment: a translator who
           only ever sees " chats" cannot put the number where their language wants it. One key with a
           placeholder puts that choice where it belongs, and the placeholder-parity check in
           tools/release/i18n_pack_add_missing.mjs refuses any answer that drops it. */
        var sm = document.createElement('small'); sm.textContent = tp('{n} محادثة', '{n} chats', n);
        box.appendChild(b); box.appendChild(sm);
        var rn = document.createElement('button'); rn.className = 'un-btn'; rn.textContent = t('تسمية', 'Rename');
        rn.onclick = async function () {
          /* A WebView answers prompt() with null without drawing anything, so naming a project did nothing at
             all on the phone. The page's own field asks instead - the same one the chat and folder renames
             use - and this file is a deferred script, so app.js has already put it on the window. */
          var ask = window.lucidAskText;
          if (!ask) { toast(t('مش قادر أفتح خانة الاسم هنا', 'This build cannot open a name field here')); return; }
          var v = await ask(t('اسم المشروع', 'Project name'), f.name);
          if (!v) return;
          var st = state(); (st.folders || []).forEach(function (x) { if (x.id === f.id) x.name = v; });
          lsSet('lucid.v1', st); render();
        };
        var del = document.createElement('button'); del.className = 'un-btn'; del.textContent = t('حذف', 'Delete');
        del.onclick = function () {
          var st = state();
          st.folders = (st.folders || []).filter(function (x) { return x.id !== f.id; });
          (st.chats || []).forEach(function (c) { if (c.folder === f.id) c.folder = null; });
          lsSet('lucid.v1', st); render(); toast(t('اتشال، والمحادثات فضلت', 'Removed; chats kept'));
        };
        row.appendChild(box); row.appendChild(rn); row.appendChild(del);
        m.body.appendChild(row);
      });

      var cur = (state().chats || []).filter(function (c) { return c.id === state().activeChat; })[0];
      if (cur) {
        var mv = document.createElement('div'); mv.className = 'un-row';
        var lab = document.createElement('div'); lab.className = 'un-t';
        var lb = document.createElement('b'); lb.textContent = t('المحادثة الحالية', 'Current chat');
        var ls2 = document.createElement('small'); ls2.textContent = cur.title || '';
        lab.appendChild(lb); lab.appendChild(ls2);
        var sel = document.createElement('select');
        sel.style.cssText = 'background:var(--panel);border:1px solid var(--line2);color:var(--txt);border-radius:9px;padding:8px';
        sel.innerHTML = '<option value="">' + t('بدون مشروع', 'No project') + '</option>' +
          (folders || []).map(function (f) { return '<option value="' + f.id + '">' + f.name.replace(/[<>&]/g, '') + '</option>'; }).join('');
        sel.value = cur.folder || '';
        sel.onchange = function () {
          var st = state();
          (st.chats || []).forEach(function (c) { if (c.id === cur.id) c.folder = sel.value || null; });
          lsSet('lucid.v1', st); toast(t('اتحفظ', 'Saved'));
        };
        mv.appendChild(lab); mv.appendChild(sel);
        m.body.appendChild(mv);
      }
    }
    render();
  }

  /* ============================================================
     9) SAVE THE SPOKEN REPLY AS AN AUDIO FILE
     ============================================================ */
  function langCode() {
    var l = '';
    try { l = (JSON.parse(localStorage.getItem('lucid.v1') || '{}').lang) || ''; } catch (e) {}
    if (!l) l = ROOT.lang || 'ar';
    if (l === 'ar') return 'ar';
    if (l === 'en') return 'en';
    return String(l).slice(0, 2);
  }
  function cleanForSpeech(text) {
    return String(text || '')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/https?:\/\/\S+/g, '')
      .replace(/[*#`>_\[\]]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 900);
  }
  async function downloadAudio(btn, bubble) {
    var txt = cleanForSpeech(bubble ? bubble.textContent : '');
    if (!txt) { toast(t('مفيش نص', 'Nothing to read')); return; }
    var old = btn.textContent;
    btn.textContent = t('بجهّز…', 'Preparing…');
    try {
      var r = await fetch('/api/tts?lang=' + encodeURIComponent(langCode()) + '&text=' + encodeURIComponent(txt));
      if (!r.ok) throw new Error('http ' + r.status);
      var b = await r.blob();
      if (!b || b.size < 500) throw new Error('empty');
      var ext = (b.type.indexOf('mpeg') > -1 || b.type.indexOf('mp3') > -1) ? 'mp3' : (b.type.indexOf('wav') > -1 ? 'wav' : 'ogg');
      saveBlob(b, 'lucid-voice-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.' + ext);
      toast(t('اتحمّل الصوت ✓', 'Audio saved ✓'));
    } catch (e) {
      toast(t('مش قادر أحمّل الصوت دلوقتي', 'Could not save the audio right now'));
    } finally { btn.textContent = old; }
  }
  function decorateAudio() {
    Array.prototype.forEach.call(document.querySelectorAll('.msg:not(.user)'), function (msg) {
      var tools = msg.querySelector('.msg-tools');
      var bubble = msg.querySelector('.bubble');
      if (!tools || !bubble || tools.dataset.unAudio) return;
      tools.dataset.unAudio = '1';
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'tool-btn icon-tool'; b.innerHTML = '<svg class="ic" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v9.5"/><path d="M8 10l4 4 4-4"/><path d="M5 19.5h14"/></svg>';
      b.setAttribute('title', t('تنزيل الصوت', 'Save audio'));
      b.setAttribute('aria-label', t('تنزيل الصوت', 'Save audio'));
      b.onclick = function () { downloadAudio(b, bubble); };
      tools.appendChild(b);
    });
  }
  document.addEventListener('DOMContentLoaded', function () {
    decorateAudio();
    var box = $('#messages'); if (box) new MutationObserver(decorateAudio).observe(box, { childList: true, subtree: true });
  });

  /* ============================================================
     tools row
     ============================================================ */
  var SVG = {
    games: '<rect x="3" y="8" width="18" height="9" rx="4.5"/><path d="M7 12.5h2M8 11.5v2M15.5 12h.01M17.5 13.5h.01"/>',
    cube: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/>',
    folder: '<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>',
    camera: '<rect x="3" y="7" width="18" height="13" rx="3"/><circle cx="12" cy="13.5" r="3.5"/><path d="M8.5 7l1.5-2h4l1.5 2"/>',
    code: '<path d="M9 8l-4 4 4 4M15 8l4 4-4 4"/>',
    box: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 3v18M4 7.5l8 4.5 8-4.5"/>',
    down: '<path d="M12 4v10m0 0l-4-4m4 4l4-4M5 19h14"/>',
    up: '<path d="M12 20V10m0 0l-4 4m4-4l4 4M5 5h14"/>',
    print: '<path d="M7 8V4h10v4M7 17H5a2 2 0 01-2-2v-4a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2h-2M7 14h10v7H7z"/>'
  };
  function svgIcon(name) {
    return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (SVG[name] || '') + '</svg>';
  }

  var TOOLS = [
    { icon: 'games', ar: 'ألعاب', en: 'Games', fn: function () { openGames(); } },
    { icon: 'cube', ar: '3D', en: '3D', fn: function () { open3D(); } },
    { icon: 'folder', ar: 'المشاريع', en: 'Projects', fn: function () { openProjects(); } },
    { icon: 'camera', ar: 'كاميرا', en: 'Camera', fn: function () { shoot(); } },
    { icon: 'code', ar: 'الأكواد', en: 'Saved code', fn: function () { openCodes(); } },
    { icon: 'box', ar: 'نسخة المرفقات ZIP', en: 'Attachments ZIP', fn: function () { downloadAttachmentsZip(); } },
    { icon: 'down', ar: 'نسخة كاملة', en: 'Full backup', fn: function () { fullBackup(); } },
    { icon: 'up', ar: 'استرجاع نسخة', en: 'Restore backup', fn: function () { importBackup(); } },
    { icon: 'print', ar: 'طباعة / PDF', en: 'Print / PDF', fn: function () { printChat(); } }
  ];

  function openTools() {
    var m = modal(t('الأدوات', 'Tools'));
    var grid = document.createElement('div');
    grid.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:8px';
    TOOLS.forEach(function (it) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'un-tool';
      var label = isAr() ? it.ar : t('', it.en);
      b.innerHTML = '<span class="un-tool-i">' + svgIcon(it.icon) + '</span><span class="un-tool-t"></span>';
      b.querySelector('.un-tool-t').textContent = label;
      b.onclick = function () { m.close(); setTimeout(function () { it.fn(); }, 60); };
      grid.appendChild(b);
    });
    m.body.appendChild(grid);
  }

  function addTools() {
    var row = document.querySelector('.tool-row');
    if (!row) {
      var side = document.querySelector('.sidebar .search-wrap') || document.querySelector('.sidebar');
      if (!side) return;
      row = document.createElement('div');
      row.className = 'tool-row';
      side.parentNode.insertBefore(row, side.nextSibling);
    }
    if (row.dataset.unTools) return;
    row.dataset.unTools = '1';
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'tool-btn'; b.id = 'unToolsBtn';
    b.innerHTML = '<span class="un-tool-i" style="display:inline-flex;vertical-align:-4px;margin-inline-end:6px">' + svgIcon('box') + '</span><span></span>';
    /* The label belongs to the interface language, so the standard [data-i18n] pass owns it. It used to
       be written once from isAr(), which is why switching to English left this one button reading
       "الأدوات" while every other string on the page had changed. */
    b.lastChild.setAttribute('data-i18n', 'Tools');
    b.lastChild.textContent = t('الأدوات', 'Tools');
    b.onclick = function () { openTools(); };
    row.insertBefore(b, row.firstChild);
  }

  /* per-reply buttons become icons, keeping their words as tooltip + accessible label */
  var ICONS = [
    { test: 'data-copy-msg', glyph: '⧉' },
    { test: 'data-regen', glyph: '↻' },
    { test: 'data-edit', glyph: '✎' },
    { test: 'data-listen', glyph: '🔊' },
    { test: 'data-speak', glyph: '🔊' },
    { test: 'data-quote', glyph: '❝' }
  ];
  function decorateIcons() {
    Array.prototype.forEach.call(document.querySelectorAll('.msg-tools .tool-btn'), function (b) {
      if (b.dataset.unIcon) return;
      var glyph = null;
      for (var i = 0; i < ICONS.length; i++) {
        if (b.hasAttribute(ICONS[i].test) || (b.dataset && Object.keys(b.dataset).some(function (k) { return k.toLowerCase().indexOf(ICONS[i].test.replace('data-', '')) > -1; }))) { glyph = ICONS[i].glyph; break; }
      }
      if (!glyph) {
        var t2 = (b.textContent || '').trim().toLowerCase();
        if (t2.indexOf('copy') > -1 || t2.indexOf('نسخ') > -1) glyph = '⧉';
        else if (t2.indexOf('regen') > -1 || t2.indexOf('إعادة') > -1) glyph = '↻';
        else if (t2.indexOf('edit') > -1 || t2.indexOf('تعديل') > -1) glyph = '✎';
        else if (t2.indexOf('listen') > -1 || t2.indexOf('اسمع') > -1 || t2.indexOf('استمع') > -1) glyph = '🔊';
        else if (t2.indexOf('quote') > -1 || t2.indexOf('اقتبس') > -1) glyph = '❝';
        else if (t2.indexOf('stop') > -1 || t2.indexOf('إيقاف') > -1) glyph = '■';
      }
      if (!glyph) return;
      var label = (b.getAttribute('aria-label') || b.textContent || '').trim();
      b.dataset.unIcon = '1';
      b.setAttribute('title', label);
      b.setAttribute('aria-label', label);
      b.textContent = glyph;
      b.classList.add('icon-tool');
    });
  }
  document.addEventListener('DOMContentLoaded', function () {
    decorateIcons();
    var box = $('#messages'); if (box) new MutationObserver(function () { decorateIcons(); decorateAudio(); }).observe(box, { childList: true, subtree: true });
  });

  // Tools are reached through a chat request, not a second sidebar menu.

  function previewMarkup(html) {
    var input = document.createElement('template');
    input.innerHTML = html;
    var output = document.createElement('div');
    var tags = new Set('H1 H2 H3 P DIV SPAN B STRONG I EM UL OL LI BR HR PRE CODE BLOCKQUOTE'.split(' '));
    function add(node, to, depth) {
      if (depth > 24) return;
      if (node.nodeType === 3) { to.appendChild(document.createTextNode(node.textContent)); return; }
      if (node.nodeType !== 1 || !tags.has(node.tagName)) return;
      var el = document.createElement(node.tagName.toLowerCase());
      for (var child of node.childNodes) add(child, el, depth + 1);
      to.appendChild(el);
    }
    for (var node of input.content.childNodes) add(node, output, 0);
    return { markup: output.innerHTML, text: output.textContent.trim() };
  }

  function chatTool(text, say) {
    var ar = /[\u0600-\u06FF]/.test(text);
    var sayIn = (en, egyptian, code) => say(ar ? egyptian : en, code);
    var shape = text.match(/^(?:(?:show|render) (?:me )?(?:a )?3d (knot|sphere|cube|wave)|(?:وريني|اعرض)(?: شكل)? (عقدة|كرة|مكعب|موجة) (?:3d|ثلاثي الأبعاد))[.!]?$/i);
    if (shape) {
      var index = ['knot', 'sphere', 'cube', 'wave', 'عقدة', 'كرة', 'مكعب', 'موجة'].indexOf((shape[1] || shape[2]).toLowerCase()) % 4;
      sayIn('Loading the 3D scene.', 'بجهّز الشكل ثلاثي الأبعاد.');
      open3D(index, function (ok, drawn) {
        if (ok) sayIn('Rendered the ' + drawn.en.toLowerCase() + ' in 3D. Drag it to turn it.', 'عرضت الشكل ثلاثي الأبعاد: ' + drawn.ar + '. اسحبه عشان تلفّه.');
        else sayIn('The 3D scene did not render.', 'الشكل ثلاثي الأبعاد ما اتعرضش.');
      });
      return true;
    }
    var preview = text.match(/^(?:preview html|معاينة html|جرّب html|جرب html)\s*:\s*```html[ \t]*\r?\n([\s\S]{1,12000})\r?\n```$/i);
    if (preview) {
      var sanitized = previewMarkup(preview[1]);
      if (!sanitized.text) { sayIn('There is no supported HTML content to preview.', 'مفيش محتوى HTML مدعوم أقدر أعرضه.'); return true; }
      var m = modal(ar ? 'معاينة HTML' : 'HTML preview');
      var frame = document.createElement('iframe'); frame.className = 'un-frame'; frame.setAttribute('sandbox', '');
      sayIn('Preparing the HTML preview.', 'بجهّز معاينة HTML.');
      var pending = true;
      var timer = setTimeout(function () {
        if (!pending) return; pending = false;
        sayIn('The HTML preview did not load.', 'معاينة HTML ما اتحمّلتش.');
      }, 5000);
      var closePreview = m.close;
      m.close = function () { closePreview(); if (pending) { pending = false; clearTimeout(timer); sayIn('The HTML preview was closed before loading.', 'معاينة HTML اتقفلت قبل ما تتحمّل.'); } };
      frame.onload = function () {
        if (!pending) return; pending = false; clearTimeout(timer);
        sayIn('The HTML preview is loaded. Scripts and external resources are disabled.', 'معاينة HTML اتحمّلت. السكريبتات والموارد الخارجية مقفولة.');
      };
      frame.srcdoc = '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'"><style>html{color-scheme:light dark}body{font:16px/1.55 system-ui,sans-serif;margin:20px;overflow-wrap:anywhere}h1{font-size:1.45rem;line-height:1.2}pre{white-space:pre-wrap}</style></head><body>' + sanitized.markup + '</body></html>';
      m.body.appendChild(frame);
      return true;
    }
    var save = text.match(/^(?:save (?:code|snippet)|احفظ (?:كود|الكود))\s+([\p{L}\p{N} _-]{1,48}):\s*```([a-z0-9+#-]{0,16})[ \t]*\r?\n([\s\S]{1,12000})\r?\n```$/iu);
    var find = text.match(/^(?:show saved code|show snippet|وريني كود|هات الكود)\s+([\p{L}\p{N} _-]{1,48})$/iu);
    var list = /^(?:list saved code|list saved snippets|اعرض الأكواد المحفوظة|وريني الأكواد المحفوظة)[.!]?$/i.test(text);
    if (save) {
      var title = save[1].trim();
      if (!title || savedCodes().some((c) => String(c.title).toLowerCase() === title.toLowerCase())) {
        sayIn('Pick a new snippet name. Nothing was overwritten.', 'اختار اسم جديد للكود. مفيش حاجة اتغيرت.'); return true;
      }
      if (savedCodes().length >= 200) { sayIn('The code library is full. Nothing was removed.', 'مكتبة الأكواد مليانة. مفيش حاجة اتمسحت.'); return true; }
      if (saveCode({ title: title, lang: save[2], code: save[3] })) sayIn('Saved ' + title + ' in this browser.', 'حفظت ' + title + ' في المتصفح ده.');
      else sayIn('The browser did not save the snippet.', 'المتصفح ما حفظش الكود.');
      return true;
    }
    if (find) {
      var hit = savedCodes().find((c) => String(c.title).toLowerCase() === find[1].trim().toLowerCase());
      if (hit && typeof hit.code === 'string') sayIn('Found ' + hit.title + ' in your saved code.', 'لقيت ' + hit.title + ' في الأكواد المحفوظة.', hit.code);
      else sayIn('There is no saved snippet by that name.', 'مفيش كود محفوظ بالاسم ده.');
      return true;
    }
    if (list) {
      var codes = savedCodes();
      if (codes.length) sayIn('Saved code (' + codes.length + '): ' + codes.slice(0, 20).map((c) => c.title).join(', ') + '.', 'الأكواد المحفوظة (' + codes.length + '): ' + codes.slice(0, 20).map((c) => c.title).join('، ') + '.');
      else sayIn('There are no saved snippets in this browser.', 'مفيش أكواد محفوظة في المتصفح ده.');
      return true;
    }
    return false;
  }

  window.LUCID_UNION = {
    chatTool: chatTool,
    games: openGames, codes: openCodes, zip: downloadAttachmentsZip,
    backup: fullBackup, restore: importBackup, print: printChat,
    threeD: open3D, projects: openProjects, camera: shoot, audio: function(){ var m=document.querySelector('.msg:not(.user) .bubble'); var b=document.createElement('button'); downloadAudio(b, m); },
    _collect: collectAttachments, _zip: zipStore, _backupData: function () { return fullBackup; }
  };
})();
