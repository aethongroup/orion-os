(function(){
'use strict';
var SK='eon_v1',PK='eon_keys_v1',LK='eon_lang',TK='eon_theme',LOK='eon_look';
var $=function(s,r){return (r||document).querySelector(s)};
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
/* No stored choice: the device's own language decides. Exact tag first (ar-EG finds ar-EG if we ship
   it, ar-EG finds ar), then English only when nothing matches. A stored choice always wins, so anyone
   who picked a language keeps it. Direction is read off this same variable below (RTLS), never a flag. */
var lang=(function(){
  var have={},i,k;
  try{var L=window.EONLANGS||[];for(i=0;i<L.length;i++){have[String(L[i][0]).toLowerCase()]=L[i][0];}}catch(e){}
  try{for(k in window.EONTR){if(Object.prototype.hasOwnProperty.call(window.EONTR,k))have[String(k).toLowerCase()]=k;}}catch(e){}
  /* Chinese is the one language whose script is not implied by the base tag: a request for zh-Hant or zh-HK is
     Traditional, and the base-tag fallback would hand it the Simplified pack. These aliases are resolved before
     the fallback, so a link written in any of the standard forms lands on the right script. */
  var ALIAS={'zh-cn':'zh','zh-hans':'zh','zh-sg':'zh','zh-my':'zh','zh-hant':'zh-tw','zh-hk':'zh-tw','zh-mo':'zh-tw',
    /* Tagalog is the canonical code for the language EON ships as fil, and a link written either way has to land. */
    'tl':'fil','fil-ph':'fil'};
  function canon(t){
    t=String(t||'').toLowerCase(); if(!t) return null;
    if(ALIAS[t]&&have[ALIAS[t]]) return have[ALIAS[t]];
    if(have[t]) return have[t];
    var b=t.split('-')[0];
    if(ALIAS[b]&&have[ALIAS[b]]) return have[ALIAS[b]];
    if(have[b]) return have[b];
    return null;
  }
  /* A link can carry the language: ?lang=de opens the page in German. The URL wins over a stored choice,
     because a shared link is what the reader came for, and the choice is stored so the session keeps it. */
  var q=''; try{q=new URLSearchParams(location.search).get('lang')||''}catch(e){}
  if(q){
    var hit=canon(q);
    if(hit){ try{localStorage.setItem(LK,hit)}catch(e){} return hit; }
  }
  var stored=null; try{stored=localStorage.getItem(LK)}catch(e){}
  if(stored) return stored;
  var tags=[]; try{tags=(navigator.languages&&navigator.languages.length)?navigator.languages:[navigator.language||'en'];}catch(e){tags=['en'];}
  for(i=0;i<tags.length;i++){ var t2=canon(tags[i]); if(t2) return t2; }
  return 'en';
})();
var RTLS=['ar','he','fa','ur','ps','sd','ug','yi','dv'];
/* A value that is the English source again, only wrapped in bidi isolate marks, is not a translation.
   The marks are stripped for the comparison, so an untranslated string falls back to the source instead
   of passing as translated. The value itself keeps its marks: bidi() puts them there so mixed-direction
   text renders in order, and stripping them from a real translation would break that order. */
var ISOM=/[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;
function noIso(s){return String(s).replace(ISOM,'')}
var RTLX=/^(ar|he|fa|ur|ps|sd|ug|yi|dv|ku|ckb)$/;
/* Neutral for bidi means ASCII punctuation and the Unicode dashes: an en dash between two
   numbers is what makes "1-2" read as "2-1" in a right-to-left sentence. */
var ASCIIN=/[\x21-\x2F\x3A-\x40\x5B-\x60\x7B-\x7E\u2010-\u2015\u2212\u2030\u2031\u066A\u00d7]/;
/* Only a run whose edges or interior punctuation are neutral needs an isolate. A plain
   Latin word is already kept left to right by the bidi algorithm, so EON, API, JSON,
   DATUM and Ed25519 are left alone: an isolate there costs copied text and brittle
   string comparisons for nothing. */
function bidiTok(t){if(!/[A-Za-z0-9]/.test(t))return false;if(t.indexOf('://')>=0)return true;
  if(ASCIIN.test(t.charAt(0))||ASCIIN.test(t.charAt(t.length-1)))return true;
  for(var i=1;i<t.length-1;i++){var c=t.charAt(i);if(ASCIIN.test(c)&&/[A-Za-z0-9]/.test(t.charAt(i-1))&&/[A-Za-z0-9]/.test(t.charAt(i+1)))return true}
  return false}
/* A range written with spaces around its dash ("1 - 2 seconds", "10:00 - 11:30") is several
   whitespace tokens, so the token test never sees it as one run and it reverses. Isolate the
   whole spaced range first, then let the token test handle everything else. */
var NUMSEP=/\d+(?:[ \t]*[-\u2010-\u2015\u2212:\/\u00d7][ \t]*\d+)+/g;
/* A percent or per-mille sign written with a space before it ("50 %") is a separate token
   too, and paints as "% 50". */
var PCTSEP=/\d+(?:[ \t]*[%\u2030\u2031\u066A])+/g;
/* A size or duration is a number and a short Latin unit with a space between them
   ("2.5 GB", "120 ms"). Wrapped apart, the unit lands on the wrong side of the number. */
var UNITSEP=/\d+(?:[.,]\d+)?[ \t](?:GB|MB|KB|TB|PB|ms|ns|px|fps|Hz|kHz|MHz|GHz|mAh|kg|km|cm|mm|ml|s)(?![A-Za-z])/g;
function sp(m){return /[ \t]/.test(m)?'\u2066'+m+'\u2069':m}
function bidi(s){if(!RTLX.test(lang))return s;var o=String(s).replace(NUMSEP,sp).replace(PCTSEP,sp).replace(UNITSEP,function(m){return '\u2066'+m+'\u2069'});
  return o.replace(/\S+/g,function(t){return bidiTok(t)?'\u2066'+t+'\u2069':t})}
/* A value with no translation is a whole English sentence, so it is isolated once, as one run.
   Isolating it token by token splits the sentence and an RTL paragraph then orders the pieces
   right to left: "Version 5.81.0 is available." painted as ".available is 5.81.0 Version". */
function fb(s){return RTLX.test(lang)?'\u2066'+String(s)+'\u2069':String(s)}
/* A value appended to a translated string is a seam: it skips the passes above, so a size or a
   range inside it reverses against the Arabic around it ("2.5 GB" paints as "GB 2.5"). isoV runs
   the same range, percent and unit passes on the value and isolates the whole thing as one run.
   Applied where the value can carry a unit, a range or a count. Known debt: a composer for every
   append would remove the seam entirely; this is the narrow fix until then. */
function isoV(x){var s=String(x);if(!RTLX.test(lang))return s;s=s.replace(NUMSEP,sp).replace(PCTSEP,sp).replace(UNITSEP,function(m){return '\u2066'+m+'\u2069'});return '\u2066'+s+'\u2069'}
function L(en){var t=window.EONTR&&window.EONTR[lang];var v=t&&t[en];if(v){var s=bidi(v);if(noIso(s)!==noIso(en))return s}return fb(en)}
/* a status pill: the dictionaries carry the enum keys in upper case (ACTIVE, PENDING, ...), so try the
   value as given and then its upper case before falling back to the raw word */
/* The notice about machine translation is not a translated string: it is declared per language in
   i18n/provenance.js and shown only for a language whose declaration says machine-assisted. Arabic
   declares hand-written, so the sheet says nothing about it. */
function provNote(){var p=window.EONPROV&&window.EONPROV[lang];if(!p||p.mode!=='machine-assisted')return '';return '<p>'+bidi(p.notice||'')+'</p>'}
function stT(s){var k=String(s==null?'':s);var t=window.EONTR&&window.EONTR[lang];if(t){var v=t[k]||t[k.toUpperCase()];if(v){var q=bidi(v);if(noIso(q)!==noIso(k))return q}}
  var w=k.toLowerCase().replace(/_/g,' ').replace(/^state /,'');return w.charAt(0).toUpperCase()+w.slice(1)}
function T(x){var t=window.EONTR&&window.EONTR[lang];var v=t&&t[x];if(v){var s=bidi(v);if(noIso(s)!==noIso(x))return s}return fb(x)}
/* The address bar carries the language, so a link opens in the language it was shared in. replaceState keeps
   the router's hash and fires no hashchange, so the page does not re-render for it. */
function syncLangUrl(c){
  try{
    var u=new URL(location.href), p=new URLSearchParams(u.search);
    if(c)p.set('lang',c); else p.delete('lang');
    var s=p.toString();
    history.replaceState(history.state,'',u.pathname+(s?'?'+s:'')+u.hash);
  }catch(e){}
}
function loadLang(c,cb){if(c==='en'||(window.EONTR&&window.EONTR[c])){cb();return}var e=document.createElement('script');e.src='i18n/'+c+'.js?v='+((document.querySelector('meta[name=packs]')||{}).content||VER);e.onload=cb;e.onerror=cb;document.head.appendChild(e)}
function openLangs(){if(document.getElementById('lgdlg'))return;var o=document.createElement('div');o.id='lgdlg';o.className='xo lo';o.setAttribute('role','dialog');o.setAttribute('aria-modal','true');
 var LG=window.EONLANGS||[['en','English',0],['ar','العربية',1]];
 o.innerHTML='<div class="xs ls"><h3 aria-level="2">'+L('Language')+'</h3><p>'+provNote()+'</p><input id="lgq" type="search" placeholder="'+L('Search languages')+'" aria-label="'+L('Search languages')+'"><div class="ll" id="lgl"></div><div class="xb"><button class="xg" data-x="cancel">'+L('Cancel')+'</button></div></div>';
 function draw(q){q=(q||'').toLowerCase();document.getElementById('lgl').innerHTML=LG.filter(function(x){return !q||x[1].toLowerCase().indexOf(q)>=0||x[0].indexOf(q)>=0}).map(function(x){return '<button class="li'+(x[0]===lang?' on':'')+'" data-l="'+x[0]+'" lang="'+x[0]+'"><span>'+x[1]+'</span><em>'+x[0]+'</em></button>'}).join('')}
 function close(){o.classList.add('xc');setTimeout(function(){o.remove()},180)}
 o.addEventListener('click',function(e){var t=e.target,b=t.closest&&t.closest('[data-l]');if(b){var c=b.getAttribute('data-l');close();loadLang(c,function(){lang=c;localStorage.setItem(LK,c);syncLangUrl(c);render();try{window.dispatchEvent(new Event('eon-lang'))}catch(e){}});return}if(t===o||(t.closest&&t.closest('[data-x]')))close()});
 document.body.appendChild(o);draw('');var q=o.querySelector('#lgq');q.oninput=function(){draw(q.value)}}
document.addEventListener('keydown',function(e){var o=document.getElementById('lgdlg');if(o&&e.key==='Escape')o.remove()});
function theme(){var t=localStorage.getItem(TK)||'dark';return t==='system'?(matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'):t}
function applyTheme(){document.documentElement.setAttribute('data-theme',theme());document.documentElement.lang=lang;document.documentElement.dir=RTLS.indexOf(lang)>=0?'rtl':'ltr';var m=document.querySelector('meta[name=theme-color]');if(m)m.content=theme()==='light'?'#f3f5fb':'#06080f'}
/* ---------- store ---------- */
var VER='6eca25e7';
var RELEASE='1.12.35';    /* the release number; the build counter above is not one */
var DB;
function load(){try{DB=JSON.parse(localStorage.getItem(SK)||'null')}catch(e){}if(!DB||!DB.entities)DB={entities:{},audit:[],msgs:[]};if(!DB.tomb)DB.tomb={};if(!DB.squads)DB.squads={};if(!DB.squpd)DB.squpd=0;DB.sig=DB.sig||{}}
var SIGS={};
function stamp(){Object.keys(DB.entities).forEach(function(i){var e=DB.entities[i],u=e.upd;delete e.upd;var j=JSON.stringify(e);if(SIGS[i]!==j){e.upd=(SIGS[i]===undefined&&u)?u:Date.now();SIGS[i]=j}else e.upd=u})}
function save(){stamp();try{localStorage.setItem(SK,JSON.stringify(DB))}catch(e){toast(L('Storage full'))}schedPush()}
function keys(){try{return JSON.parse(localStorage.getItem(PK)||'{}')}catch(e){return {}}}
function saveKeys(k){localStorage.setItem(PK,JSON.stringify(k))}
function rid(p){var a=new Uint8Array(5);crypto.getRandomValues(a);return p+'_'+Array.from(a,function(x){return x.toString(16).padStart(2,'0')}).join('')}
/* Activity text and category words come from the pack like every other string. The patterns below
   are shapes, not text: each names the English key the pack carries, and {0}/{1} are filled from the
   match. Arabic lives in i18n/ar.js with everything else, so a translator sees it in one place. */
var ATRULES=[[new RegExp("^created from starter \"(.+)\"$"),"created from starter \"{0}\""],[new RegExp("^derived from (.+)$"),"derived from {0}"],[new RegExp("^derived (.+)$"),"derived {0}"],[new RegExp("^created$"),"created"],[new RegExp("^validation passed$"),"validation passed"],[new RegExp("^by owner$"),"by owner"],[new RegExp("^identity (\\w+) (.+)$"),"identity {0} {1}"],[new RegExp("^failed: (.+)$"),"failed: {0}"],[new RegExp("^entity deleted$"),"entity deleted"],[new RegExp("^item deleted$"),"item deleted"],[new RegExp("^all memory deleted by owner$"),"all memory deleted by owner"],[new RegExp("^chat turn$"),"chat turn"],[new RegExp("^new version deployed$"),"new version deployed"],[new RegExp("^proposal created$"),"proposal created"],[new RegExp("^change rejected by tests: (.+)$"),"change rejected by tests: {0}"],[new RegExp("^testing (.+)$"),"testing {0}"],[new RegExp("^applied (.+) \u2192 v(.+)$"),"applied {0} \u2192 v{1}"],[new RegExp("^rejected (.+)$"),"rejected {0}"],[new RegExp("^rolled back v(.+) \u2192 v(.+)$"),"rolled back v{0} \u2192 v{1}"],[new RegExp("^added: (.+)$"),"added: {0}"],[new RegExp("^daily limit (.+)$"),"daily limit {0}"],[new RegExp("^daily limit reached$"),"daily limit reached"],[new RegExp("^daily brain limit reached$"),"daily brain limit reached"],[new RegExp("^installed from template \"(.+)\" by (.+)$"),"installed from template \"{0}\" by {1}"],[new RegExp("^sent (\\S+) to (.+)$"),"sent {0} to {1}"],[new RegExp("^received result (\\S+) \\((.+)\\)$"),"received result {0} \\({1}\\)"],[new RegExp("^accepted (\\S+) from (.+) \\(granted (.+)\\)$"),"accepted {0} from {1} \\(granted {2}\\)"],[new RegExp("^requested (.+)$"),"requested {0}"],[new RegExp("^squad \"(.+)\" created with (\\d+) members$"),"squad \"{0}\" created with {1} members"],[new RegExp("^mission run for \"(.+)\" finished \\((.+)\\)$"),"mission run for \"{0}\" finished \\({1}\\)"],[new RegExp("^rejected message with bad signature$"),"rejected message with bad signature"],[new RegExp("^EONP request refused: (.+)$"),"EONP request refused: {0}"]];
function AK(k){return L(k)}
/* Arabic counts a noun four ways - one, two, three to ten, and eleven and up - and the noun changes shape for
   each. A pack that needs that writes the four forms pipe-separated in one value ("one|two|{n} few|{n} many"),
   so the forms stay in the pack with the rest of the language instead of a table in here; a pack with one form
   behaves exactly as before. */
function arForm(n){n=Math.abs(Number(n)||0);if(n===1)return 0;if(n===2)return 1;if(n%100>=3&&n%100<=10)return 2;return 3}
function cnt(n,key){var f=String(L(key)).split('|');if(f.length===4)return f[arForm(n)].split('{n}').join(n);return n+' '+L(key)}
function AT(t){var s=String(t);for(var i=0;i<ATRULES.length;i++){var m=s.match(ATRULES[i][0]);if(m){var v=T(ATRULES[i][1]);if(v!==ATRULES[i][1]){v=v.replace(/\{n(\d):([A-Za-z .'-]+)\}/g,function(_,g,k){return cnt(m[+g],k)});for(var j=1;j<m.length;j++)v=v.split('{'+(j-1)+'}').join(m[j]);return v}}}return s}
function audit(eid,kind,text){DB.audit.unshift({ts:Date.now(),e:eid,k:kind,t:text});if(DB.audit.length>400)DB.audit.length=400}
function toast(t){var d=document.createElement('div');d.className='toast';d.textContent=t;document.body.appendChild(d);setTimeout(function(){d.remove()},2600)}
function ago(ts){var sp=(lang==='ar'?' ':''),s=(Date.now()-ts)/1000;if(s<60)return L('now');if(s<3600)return N(Math.floor(s/60))+sp+L('m');if(s<86400)return N(Math.floor(s/3600))+sp+L('h');return N(Math.floor(s/86400))+sp+L('d')}

/* ---------- account + sync ---------- */
function tok(){
  /* The bearer lives where the shared DATUM modal puts it. aethon_auth_v1 is this app's older store: read it
     once, copy it across, and never write it again, so a person who was signed in stays signed in. */
  try{
    var t=localStorage.getItem('aethon_token');
    if(t)return t;
    var old=localStorage.getItem('aethon_auth_v1');
    if(old){var o=JSON.parse(old);if(o&&o.token){localStorage.setItem('aethon_token',o.token);return o.token}}
  }catch(e){}
  return '';
}
/* The shared account control mounts itself on DOMContentLoaded, which is before EON has drawn its header,
   so it lands in its own fallback spot. render() replaces the header on every route change, so this puts the
   one button back into the header slot each time instead of letting a second one appear. */
var accBtn=null;
/* Capture the shared control's node before render() replaces #app, so the wipe cannot orphan it. */
function takeAccount(){
  try{var b=document.getElementById('datumAccountBtn');if(b)accBtn=b;}catch(e){}
}
function mountAccount(){
  try{
    var host=document.querySelector('[data-datum-account]');if(!host)return;
    /* The shared control's own button. Hold the node itself: render() replaces #app, which detaches it, and a
       fresh getElementById would come back null while the node and its handler are still alive. */
    var b=document.getElementById('datumAccountBtn')||accBtn;if(!b)return;accBtn=b;
    if(b.parentNode===host)return;
    b.style.position='';b.style.top='';b.style.insetInlineEnd='';b.style.zIndex='';
    b.style.background='';b.style.color='';b.style.backdropFilter='';
    host.appendChild(b);
  }catch(e){}
  /* The pill's label and the legal row are EON's own strings, drawn from EON's dictionary. The shared control
     is a host script: the packaged app fetches it from the shared account host, that fetch can fail, and
     its own labels only exist in English and Arabic. A string that lives in a host-injected script does not
     exist in a packaged app, so the visible words come from here and the shared control only adds identity. */
  /* The legal row is filled by the same shared script, and it fills whatever exists when it runs. render()
     replaces the footer on every route change, so ask it again after each render - and then draw our own,
     because the shared script only knows English and Arabic. */
  try{window.DatumAccount&&window.DatumAccount.legalRow&&window.DatumAccount.legalRow()}catch(e){}
  keepOwnStrings();
}
/* The footer's legal row: the words come from EON's dictionary, the links stay the shared control's. The
   shared script owns the two destinations and only knows English and Arabic, so this relabels the row it drew
   rather than drawing one of its own - EON must not hard-code the legal host. */
function legalRow(){
  try{
    var el=document.querySelector('[data-datum-legal]');if(!el)return;
    var a=el.querySelectorAll('a');if(a.length<2)return;
    var priv=L('Privacy'),terms=L('Terms');
    if(a[0].textContent!==priv)a[0].textContent=priv;
    if(a[1].textContent!==terms)a[1].textContent=terms;
    el.setAttribute('dir',document.documentElement.dir||'ltr');
  }catch(e){}
}
/* The shared control repaints its label when it learns the account state, in English or Arabic only, and it
   does it after EON has drawn the header. This puts EON's own word back when it differs, and never touches the
   label when it is the signed-in address, which is the user's own text.
   Who is signed in is the control's fact, so this reads the state the control painted instead of asking the
   auth module separately: AethonAuth.user() can still be empty for a moment after a sign-in, and the old check
   then put "Sign in" back over a correct label about 130ms later, leaving the button with its signed-in class
   and initials and a signed-out word - a control disagreeing with itself. `on` is the class the control paints
   from, written in the same paint() that sets the label, so the two cannot part. */
function ownPillLabel(){
  try{
    var b=document.getElementById('datumAccountBtn')||accBtn;if(!b)return;
    if(b.classList.contains('on')||(meEmail()||'').trim())return;
    var want=L('Sign in'),lbl=b.querySelector('.lbl');
    if(lbl&&lbl.textContent!==want)lbl.textContent=want;
    var t=L('DATUM account');
    if(b.title!==t)b.title=t;
    if(b.getAttribute('aria-label')!==want)b.setAttribute('aria-label',want);
  }catch(e){}
}
var ownQueued=0;
function keepOwnStrings(){
  try{legalRow()}catch(e){}
  try{ownPillLabel()}catch(e){}
  if(ownQueued)return;ownQueued=1;
  setTimeout(function(){ownQueued=0;try{legalRow();ownPillLabel()}catch(e){}try{fitBottom()}catch(e){}try{fitAccount()}catch(e){}
  /* The header can lose room without a resize event: a system text scale, a font that finishes loading, or the
     shared account control painting its label after this render. Watching the row itself catches all three. */
  try{ if(window.ResizeObserver){ if(render._ro)render._ro.disconnect(); render._ro=new ResizeObserver(function(){try{fitAccount()}catch(e){}}); var tp=document.querySelector('.top'); if(tp)render._ro.observe(tp); } }catch(e){}},350);
}
try{
  if(!window.__eonOwnStrings){
    window.__eonOwnStrings=1;
    var moT=0;
    var mo=new MutationObserver(function(){if(moT)return;moT=setTimeout(function(){moT=0;keepOwnStrings()},120)});
    var moRoot=document.getElementById('app');
    if(moRoot)mo.observe(moRoot,{childList:true,subtree:true,characterData:true});
  }
}catch(e){}
/* The one reader of who is signed in: the shared account control's own account state. EON used to read the
   auth module here as well, which is the second copy of one fact that let the header disagree with the control
   it was painting over. */
function meEmail(){try{var d=window.DatumAccount;var u=d&&d.user&&d.user();return (u&&u.email)||''}catch(e){return ''}}
function hdr(){var h={'content-type':'application/json'};var t=tok();if(t)h.authorization='Bearer '+t;return h}
var pushT=null,syncing=false,syncState='';
function schedPush(){if(!tok())return;clearTimeout(pushT);pushT=setTimeout(function(){sync(false)},2500)}
function items(){var o=[];Object.keys(DB.entities).forEach(function(i){var e=DB.entities[i];o.push({k:'e:'+i,upd:e.upd||0,v:JSON.stringify(e)})});Object.keys(DB.tomb).forEach(function(i){o.push({k:'e:'+i,upd:DB.tomb[i],v:null})});
  if(Object.keys(DB.squads).length)o.push({k:'squads',upd:DB.squpd||0,v:JSON.stringify(DB.squads)});o.push({k:'audit',upd:DB.audit.length?DB.audit[0].ts:0,v:JSON.stringify(DB.audit.slice(0,150))});o.push({k:'msgs',upd:DB.msgs.length?DB.msgs[0].ts:0,v:JSON.stringify(DB.msgs.slice(0,100))});return o}
async function sync(pull){
  if(syncing||!tok())return;syncing=true;syncState='syncing';
  try{
    var changed=false,srv={};
    var r=await fetch('/api/sync',{headers:hdr()});if(r.status===401){syncState='auth';syncing=false;return}if(!r.ok)throw 0;
    var d=await r.json();(d.items||[]).forEach(function(it){srv[it.k]=it});
    Object.keys(srv).forEach(function(k){var it=srv[k];
      if(k.indexOf('e:')===0){var id=k.slice(2),loc=DB.entities[id],lu=loc?(loc.upd||0):(DB.tomb[id]||0);
        if(it.upd>lu){if(it.v==null){if(loc){delete DB.entities[id];delete SIGS[id];changed=true}DB.tomb[id]=it.upd}else{try{var e=JSON.parse(it.v);e.upd=it.upd;DB.entities[id]=e;delete DB.tomb[id];SIGS[id]=undefined;changed=true}catch(x){}}}}
      else if(k==='squads'){if(it.upd>(DB.squpd||0)){try{DB.squads=JSON.parse(it.v||'{}');DB.squpd=it.upd;changed=true}catch(x){}}}
      else if(k==='audit'||k==='msgs'){try{var a=JSON.parse(it.v||'[]'),cur=DB[k==='audit'?'audit':'msgs'],seen={};cur.forEach(function(x){seen[x.ts+(x.t||x.id||'')]=1});a.forEach(function(x){if(!seen[x.ts+(x.t||x.id||'')]){cur.push(x);changed=true}});cur.sort(function(x,y){return y.ts-x.ts});if(cur.length>400)cur.length=400}catch(x){}}});
    if(changed){stamp();try{localStorage.setItem(SK,JSON.stringify(DB))}catch(e){}}
    var up=items().filter(function(it){var s=srv[it.k];if(it.k==='squads')return !s||it.upd>s.upd;return !s||it.upd>s.upd||(it.k==='audit'||it.k==='msgs')&&(it.v!==s.v)});
    for(var i=0;i<up.length;i+=20){var pr=await fetch('/api/sync',{method:'PUT',headers:hdr(),body:JSON.stringify({items:up.slice(i,i+20)})});if(!pr.ok)throw 0}
    syncState='ok';if(changed&&pull!==false)render()
  }catch(e){syncState='err'}
  syncing=false
}
/* ---------- identity (Ed25519, fallback ECDSA) ---------- */
var ENC=new TextEncoder();
function b64(buf){var s='';new Uint8Array(buf).forEach(function(b){s+=String.fromCharCode(b)});return btoa(s)}
function ub64(s){var b=atob(s),a=new Uint8Array(b.length);for(var i=0;i<b.length;i++)a[i]=b.charCodeAt(i);return a}
function algo(alg){return alg==='Ed25519'?{name:'Ed25519'}:{name:'ECDSA',hash:'SHA-256'}}
async function newIdentity(){
  var alg='Ed25519',kp;
  try{kp=await crypto.subtle.generateKey({name:'Ed25519'},true,['sign','verify'])}
  catch(e){alg='ECDSA';kp=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify'])}
  var pub=await crypto.subtle.exportKey('jwk',kp.publicKey),priv=await crypto.subtle.exportKey('jwk',kp.privateKey);
  var raw=await crypto.subtle.exportKey('raw',kp.publicKey),h=await crypto.subtle.digest('SHA-256',raw);
  var fp=Array.from(new Uint8Array(h).slice(0,6),function(x){return x.toString(16).padStart(2,'0')}).join('');
  return {alg:alg,pub:pub,priv:priv,fp:fp}
}
async function sign(eid,text){
  var k=keys()[eid],e=DB.entities[eid];if(!k)throw new Error('no key');
  var imp=e.alg==='Ed25519'?{name:'Ed25519'}:{name:'ECDSA',namedCurve:'P-256'};
  var key=await crypto.subtle.importKey('jwk',k,imp,false,['sign']);
  return b64(await crypto.subtle.sign(algo(e.alg),key,ENC.encode(text)))
}
async function verify(eid,text,sig){
  var e=DB.entities[eid];if(!e)return false;
  var imp=e.alg==='Ed25519'?{name:'Ed25519'}:{name:'ECDSA',namedCurve:'P-256'};
  try{var key=await crypto.subtle.importKey('jwk',e.pub,imp,false,['verify']);return await crypto.subtle.verify(algo(e.alg),key,ub64(sig),ENC.encode(text))}catch(x){return false}
}
/* ---------- brain ---------- */
function gview(e){return {name:e.name,purpose:e.purpose,traits:e.traits,skills:e.skills,goals:e.goals,version:e.genome.version}}
// Keep a server snapshot in memory only. A missing field is not a zero, and a snapshot
// is not a promise: another caller can use the shared pool before the next request.
var sharedCalls=null, quotaRequest=0;
async function think(payload){payload.lang=lang;
  var id=++quotaRequest;sharedCalls=null;
  var r;try{r=await fetch('/api/think',{method:'POST',headers:hdr(),body:JSON.stringify(payload)})}catch(e){throw new Error('network')}
  var d={};try{d=await r.json()}catch(e){}
  var expiry=Date.parse(d.quota_valid_until);
  if(id===quotaRequest&&Number.isSafeInteger(d.shared_remaining_today)&&d.shared_remaining_today>=0&&expiry>Date.now()){
    sharedCalls={remaining:d.shared_remaining_today, expiry:expiry};
  }
  if(!r.ok||!d.ok){if(d.error==='anon_limit'||d.error==='daily_limit')toast(d.error==='anon_limit'?L('Daily free limit reached on this network. Sign in for more.'):L('Daily account limit reached'));throw new Error(d.error||('http_'+r.status))}
  return d.out||{}
}
function budget(e){
  var day=new Date().toISOString().slice(0,10);if(!e.usage||e.usage.day!==day)e.usage={day:day,n:0};
  return e.usage.n<e.limits.daily_calls
}
function spend(e){budget(e);e.usage.n++}
function memPick(e,n){return e.mem.slice(0,n).map(function(m){return {type:m.type,text:m.text}})}
function addMem(e,type,text){text=String(text||'').trim().slice(0,300);if(!text)return;if(['episodic','semantic','procedural','working'].indexOf(type)<0)type='episodic';
  if(e.mem.some(function(m){return m.text===text}))return;e.mem.unshift({id:rid('mem'),type:type,text:text,ts:Date.now()});if(e.mem.length>120)e.mem.length=120}
/* ---------- lifecycle ---------- */
var STATES=['DRAFT','INITIALIZED','VALIDATING','ACTIVE','PAUSED','QUARANTINED','EVOLVING','ARCHIVED'];
function setState(e,s,why){var o=e.lifecycle;e.lifecycle=s;audit(e.id,'lifecycle',o+' → '+s+(why?' ('+why+')':''))}
function validate(e){
  var f=[];
  if(!e.name||e.name.length<2)f.push('name');
  if(!e.purpose||e.purpose.length<10)f.push('purpose');
  /* skills and traits are genuinely optional: creation asks for a name and a purpose, so an entity
     with those is valid. An entity that starts with a purpose and grows skills is the product; an
     entity carrying invented skills would be a lie. */
  if(!Array.isArray(e.skills))f.push('skills');
  if(!e.pub||!e.id)f.push('identity');
  if(e.perms.external_actions!==false)f.push('governance: external_actions must stay off in v0');
  if(!e.limits||e.limits.daily_calls<1||e.limits.daily_calls>200)f.push('limits');
  return f
}
function runValidation(e){
  setState(e,'VALIDATING');var f=validate(e);
  if(f.length){setState(e,'QUARANTINED','failed: '+f.join(', '))}else setState(e,'ACTIVE','validation passed');
  save();return f
}
async function createEntity(g,parent){
  var id=rid('eon'),idn=await newIdentity(),k=keys();k[id]=idn.priv;saveKeys(k);
  var e={id:id,species:'AETHON_EON',name:g.name,purpose:g.purpose,traits:g.traits,skills:g.skills,goals:g.goals,
    genome:{version:'1.0.0',history:[]},alg:idn.alg,pub:idn.pub,fp:idn.fp,owner:'local-owner',
    perms:{read_data:true,modify_data:false,external_actions:false},limits:{daily_calls:30},usage:{day:'',n:0},
    lifecycle:'DRAFT',autonomy:'bounded',mem:[],chat:[],proposals:[],parent:parent||null,created:Date.now()};
  DB.entities[id]=e;audit(id,'genesis',parent?'derived from '+parent:'created');
  audit(id,'security','identity key created, '+idn.alg+' '+String(idn.fp).slice(0,12));
  setState(e,'INITIALIZED','identity '+idn.alg+' '+idn.fp);
  addMem(e,'semantic','My purpose: '+e.purpose);
  audit(id,'memory','purpose stored in memory');
  runValidation(e);return e
}
function list(){return Object.keys(DB.entities).map(function(k){return DB.entities[k]}).sort(function(a,b){return b.created-a.created})}
function ver(v,part){var p=v.split('.').map(Number);p[part]++;for(var i=part+1;i<3;i++)p[i]=0;return p.join('.')}
/* A lifecycle value is data - 'ACTIVE' is what the state machine stores - and a label is a pack key. They
   were the same string, so one word had two spellings in every pack and the spelling a screen showed
   depended on the casing the call site happened to use. Each state now has one key, named here once.
   PAUSED keeps its existing translation key. */
var STATEKEY={DRAFT:'state_draft',INITIALIZED:'state_initialized',VALIDATING:'state_validating',ACTIVE:'state_active',PAUSED:'PAUSED',QUARANTINED:'state_quarantined',EVOLVING:'state_evolving',ARCHIVED:'state_archived'};function stateKey(s){return STATEKEY[s]||s}
/* ---------- ui helpers ---------- */
function stPill(s){return '<span class="pill s-'+s+'">'+stT(stateKey(s))+'</span>'}
function chips(a){return (a||[]).map(function(x){return '<span class="chip">'+esc(x)+'</span>'}).join('')}
var ICON={home:'<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',eon:'<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="9"/>',plus:'<path d="M12 5v14M5 12h14"/>',net:'<circle cx="5" cy="6" r="2"/><circle cx="19" cy="8" r="2"/><circle cx="12" cy="19" r="2"/><path d="M7 7l10 1M6 8l5 10M18 10l-5 8"/>',info:'<circle cx="12" cy="12" r="9"/><path d="M12 8h.01M11 12h1v5h1"/>',pulse:'<path d="M3 12h4l2-6 4 12 2-6h6"/>',mem:'<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4"/>',msg:'<path d="M20 15a2 2 0 0 1-2 2H9l-4 3V6a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2z"/>'};
function ic(n){return '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+ICON[n]+'</svg>'}
/* keyboard support for tabs (Enter/Space activate, arrows move) */
document.addEventListener('keydown',function(ev){
  var t=ev.target&&ev.target.closest&&ev.target.closest('.tab[data-tab]');if(!t)return;
  if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();t.click();return}
  var all=Array.prototype.slice.call(t.parentNode.querySelectorAll('.tab[data-tab]')),i=all.indexOf(t),rtl=document.documentElement.dir==='rtl',n=null;
  if(ev.key==='ArrowRight')n=all[i+(rtl?-1:1)];else if(ev.key==='ArrowLeft')n=all[i+(rtl?1:-1)];else if(ev.key==='Home')n=all[0];else if(ev.key==='End')n=all[all.length-1];
  if(n){ev.preventDefault();n.setAttribute('tabindex','0');t.setAttribute('tabindex','-1');n.focus()}
});
var A11Y_N=0;
function a11yFix(root){
  Array.prototype.forEach.call(root.querySelectorAll('label:not([for])'),function(l){
    if(l.querySelector('input,select,textarea'))return;
    var c=l.nextElementSibling;
    if(c&&/^(INPUT|SELECT|TEXTAREA)$/.test(c.tagName)&&c.type!=='hidden'){if(!c.id)c.id='a11y-'+(++A11Y_N);l.htmlFor=c.id}
  });
  Array.prototype.forEach.call(root.querySelectorAll('pre:not([tabindex])'),function(p){p.setAttribute('tabindex','0')})
}
/* The chip's label: one short token, never a truncated tag like "ZH-" and never longer than three characters.
   Arabic keeps its own letter, as it always has. */
function langChip(){
  var l=String(lang||'en');
  if(l==='ar')return '\u0639';
  var b=l.split('-')[0].toUpperCase();
  return b.length>3?b.slice(0,3):b;
}
function shell(inner,route){
  var auth=window.AethonAuth;
  var nav=[['#/','home',L('Home')],['#/entities','eon',L('Entities')],['#/new','plus',L('Create')],['#/net','net',L('Network')],['#/about','info',L('About')]];
  return '<div class="sft" aria-hidden="true"></div><div class="wrap" data-r="'+route+'"><header class="top"><div class="logo"></div><div class="brand"><b>EON</b><small><i class="dmk" aria-hidden="true"></i>'+'by DATUM'+'</small></div><div class="sp"></div><span class="dacc" data-datum-account></span>'+
   '<button class="ib" id="bT" title="'+L('Theme')+'" aria-label="'+esc(theme()==='light'?L('Switch to dark'):L('Switch to light'))+'">'+(theme()==='light'?'<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.1"/><path d="M12 2.4v2.2M12 19.4v2.2M2.4 12h2.2M19.4 12h2.2M5.2 5.2l1.6 1.6M17.2 17.2l1.6 1.6M18.8 5.2l-1.6 1.6M6.8 17.2l-1.6 1.6"/></svg>':'<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M20.4 14.6A8.6 8.6 0 1 1 9.4 3.6a6.9 6.9 0 0 0 11 11z"/></svg>')+'</button><button class="ib'+(langChip().length>2?' s3':'')+'" id="bL" aria-haspopup="dialog" aria-label="'+L('Language')+'">'+langChip()+'</button></header><main class="pg" id="main">'+(/<h1[\s>]/.test(inner)?'':'<h1 class="sr">EON</h1>')+inner+'</main>'
   +'<footer class="ft"><span data-datum-legal="eon"></span></footer>'
   +'</div>'+
   '<nav class="nav" aria-label="'+L('Main navigation')+'">'+nav.map(function(n){return '<a href="'+n[0]+'" class="'+(route===n[0]?'on':'')+'"'+(route===n[0]?' aria-current="page"':'')+'>'+ic(n[1])+n[2]+'</a>'}).join('')+'</nav>'
}
/* ---------- views ---------- */
var ACC=['#5fe3f7','#38bdf8','#a5f3fc','#7dd3fc','#2dd4bf'];
function accent(id){var h=0;for(var i=0;i<id.length;i++)h=(h*31+id.charCodeAt(i))>>>0;return ACC[h%ACC.length]}
var BRAIN='<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="2.2"/><path d="M12 3.5a8.5 8.5 0 1 0 8.5 8.5"/><path d="M12 7.2a4.8 4.8 0 1 0 4.8 4.8"/></svg>';
function tagOf(k){k=String(k||'');if(/quarant|fail|denied|block|reject|limit/i.test(k))return [T('WARN'),'warn'];if(/evol|propos|derive|spawn|sign|msg/i.test(k))return [T('TIP'),'tip'];if(/live|chat|think/i.test(k))return [T('LIVE'),'live'];return [T('INFO'),'info']}
function swarm(){var n=[0,0,0,0,0,0,0],now=Date.now(),mx=1;DB.audit.forEach(function(a){var d=Math.floor((now-a.ts)/864e5);if(d>=0&&d<7)n[6-d]++});n.forEach(function(v){if(v>mx)mx=v});var pts=n.map(function(v,i){return (8+i*(264/6)).toFixed(1)+','+(58-v/mx*48).toFixed(1)}).join(' ');return '<svg class="swm" viewBox="0 0 280 66" preserveAspectRatio="none"><polyline points="'+pts+'" fill="none" stroke="var(--c1)" stroke-width="1.5"/>'+n.map(function(v,i){return '<circle cx="'+(8+i*(264/6)).toFixed(1)+'" cy="'+(58-v/mx*48).toFixed(1)+'" r="2.5" fill="var(--c1)"/>'}).join('')+'</svg>'}
/* The hero carries the download for the device that is reading it, on EON's own /get route,
   so a phone can install without scrolling to the download card and without an account.
   Inside the native shell, and on a device with no build, it renders nothing. */
/* An iPhone has no build here, and no button at all is what reads as "the download link is missing".
   Say what is true and point at the page that lists every platform - the same page datumhq sends an
   iPhone to, so both surfaces answer a phone the same way. macOS is named for the build it hands over:
   nothing in a user agent tells an Intel Mac from an Apple silicon one, so the primary action states
   which build it is and the Intel build stays visible as its own choice in the card below. */
function dlHero(){if(!/^https?:/.test(location.protocol)||isAnd()||/^(localhost|127\.)/.test(location.hostname))return '';var o=dlOS();var N={android:'Android',windows:'Windows',mac:'macOS (Apple silicon)',linux:'Linux'};if(!o)return '<a class="btn g" href="https://datumhq.pages.dev/install/eon/" style="text-decoration:none">'+L('No iOS build yet - see all platforms')+'</a>';return '<a class="btn g" href="/get?os='+o+'" style="text-decoration:none">'+L('Download for')+' '+N[o]+'</a>'}
function dlOS(){var u=navigator.userAgent||'',pl=navigator.platform||'';if(/Android/i.test(u))return 'android';if(/iPhone|iPad|iPod/i.test(u))return '';if(/Win/i.test(pl)||/Windows/i.test(u))return 'windows';if(/Mac/i.test(pl))return 'mac';if(/Linux|X11/i.test(u+pl))return 'linux';return ''}
function dlCard(){if(!/^https?:/.test(location.protocol)||isAnd()||/^(localhost|127\.)/.test(location.hostname))return '';var o=dlOS(),N={android:'Android',windows:'Windows',mac:'macOS (Apple silicon)',linux:'Linux'};var oth=[['android','Android'],['windows','Windows'],['mac','macOS (Apple silicon)'],['mac-intel','macOS (Intel)'],['linux','Linux (AppImage)'],['deb','Linux (.deb)']].filter(function(x){return x[0]!==o}).map(function(x){return '<a class="chip" href="/get?os='+x[0]+'" style="text-decoration:none;color:var(--c1)">'+x[1]+'</a>'}).join('');return '<div class="card" id="dlc"><h3 aria-level="2">'+L('Download the app')+'</h3>'+(o?'<a class="btn" href="/get?os='+o+'" style="text-decoration:none;display:block;text-align:center">'+L('Download for')+' '+N[o]+'</a>':'')+'<div class="mu sm" style="margin:8px 0 6px">'+L('Other systems')+'</div><div class="row" style="flex-wrap:wrap;gap:6px">'+oth+'</div><div class="mu sm" style="margin-top:8px">'+L('Always the latest release.')+'</div></div>'}
function callsLine(){
  if(!sharedCalls||sharedCalls.expiry<=Date.now())return '';
  return '<div class="mu sm cnt">'+L('Calls left today: {n}').replace('{n}', '<bdi>'+sharedCalls.remaining+'</bdi>')+'</div>';
}
/* ---------- the two looks ----------
   A look is the arrangement of the home screen, not a second app: the same entities, the same audit
   feed, the same actions, one setting apart. «المظهر» stays what it always was (light/dark); «الشكل»
   is which of the two arrangements the home screen draws. It applies on the next render, the way the
   theme already does - no relaunch, because a setting that needs one is a setting people stop using. */
function look(){try{return localStorage.getItem(LOK)==='1'?'1':'2'}catch(e){return '2'}}
/* The readings, computed from the store rather than typed. A number printed beside rows has to be the
   rows' own number, or it is decoration pretending to be a measurement:
   حمل عصبي - today's brain calls used over today's daily caps, summed over your entities. budget() is
     the same call the chat path makes, so this is the number that decides whether a turn can be sent.
   كيانات نشطة - entities in the ACTIVE state.
   مهام جارية - squad missions that have not produced a result yet: a mission is in flight until its
     squad runs.
   بانتظارك - entities that need you: quarantined after a failed validation, or still a draft. */
function lkData(){
  var es=list(),act=0,used=0,cap=0,wait=0,tasks=0,sq=0;
  es.forEach(function(e){
    budget(e);
    if(e.lifecycle==='ACTIVE')act++;
    else if(e.lifecycle==='QUARANTINED'||e.lifecycle==='DRAFT'||e.lifecycle==='VALIDATING')wait++;
    used+=(e.usage&&e.usage.n)||0;
    cap+=(e.limits&&e.limits.daily_calls)||0;
  });
  Object.keys(DB.squads||{}).forEach(function(k){var q=DB.squads[k];if(!q)return;sq++;if(q.mission&&!(q.runs&&q.runs.length))tasks++});
  var today=0,dayStart=Date.now()-864e5;
  DB.audit.forEach(function(a){if(a.ts>=dayStart)today++});
  return {es:es,n:es.length,act:act,wait:wait,tasks:tasks,sq:sq,load:cap?Math.round(used/cap*100):0,today:today};
}
/* One entity's share of its own daily brain budget, which is what its bar and its ring draw. */
function lkLoad(e){budget(e);var cap=(e.limits&&e.limits.daily_calls)||0,use=(e.usage&&e.usage.n)||0;return cap?Math.max(0,Math.min(100,Math.round(use/cap*100))):0}
/* A name longer than the ring can hold is cut with an ellipsis: the label stays inside the drawing
   instead of running under the next node or off the edge of the card. */
/* Labels are measured, not guessed: the canvas measures the name in the drawing's own font at the
   drawing's own size, and it is only shortened when the space on its own side of the node cannot hold
   it. At six entities nothing is shortened; at twenty only the names that truly do not fit are. */
var _mc=null,_ff='';
function textW(s,px){if(!_mc)_mc=document.createElement('canvas').getContext('2d');if(!_ff)_ff=getComputedStyle(document.body).fontFamily||'sans-serif';_mc.font=px+'px '+_ff;return _mc.measureText(s).width}
function fitName(s,px,avail){s=String(s||'');if(textW(s,px)<=avail)return s;var t=s;while(t.length>1&&textW(t+'\u2026',px)>avail)t=t.slice(0,-1);return t.replace(/\s+$/,'')+'\u2026'}
function clip(s,n){s=String(s||'');return s.length>n?s.slice(0,n-1).trim()+'\u2026':s}
function N(x){var s=String(x);return lang==='ar'?s.replace(/[0-9]/g,function(c){return '\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669'.charAt(+c)}):s}
/* Digits follow the frame: an Arabic screen reads \u0663\u0666, not 36, so every number on it goes through N(). */
function lkPct(v){return N(v)+(lang==='ar'?'\u066a':'%')}
/* A ring's arc is that reading's own fraction of its own whole. A count has no whole of its own, so it
   is drawn against the entities it is drawn beside rather than as a full ring, which would read as
   100% of something that was never measured. */
function lkRing(v,whole,big,label,ac){
  var p=whole>0?Math.max(0,Math.min(1,v/whole)):0,r=30,c=2*Math.PI*r;
  return '<div class="rg"><div class="rgd"><svg viewBox="0 0 72 72" width="72" height="72" aria-hidden="true">'+
    '<circle cx="36" cy="36" r="'+r+'" fill="none" stroke="var(--line)" stroke-width="6"/>'+
    '<circle cx="36" cy="36" r="'+r+'" fill="none" stroke="'+(ac||'var(--c1)')+'" stroke-width="6" stroke-linecap="round" stroke-dasharray="'+c.toFixed(1)+'" stroke-dashoffset="'+(c*(1-p)).toFixed(1)+'" transform="rotate(-90 36 36)"/></svg>'+
    '<b>'+big+'</b></div><span>'+label+'</span></div>'
}
/* The live pill reads the connection the app actually has, not a decoration: online says مباشر,
   offline says غير متصل, which is the state the brain calls fail in. */
function lkLive(){return '<div class="lk-top"><span class="lklive'+(navigator.onLine?'':' off')+'"><i></i>'+L(navigator.onLine?'LIVE':'OFFLINE')+'</span></div>'}
function lkFeed(n){
  /* One row per entity and per kind first, so the feed shows what actually happened across the account
     instead of the last few events of whichever entity was touched last. Then fill with anything left. */
  var seenE={},seenK={},picked=[],i,a;
  for(i=0;i<DB.audit.length&&picked.length<n;i++){a=DB.audit[i];if(seenE[a.e]||seenK[a.k])continue;seenE[a.e]=1;seenK[a.k]=1;picked.push(a)}
  for(i=0;i<DB.audit.length&&picked.length<n;i++){a=DB.audit[i];if(seenE[a.e])continue;seenE[a.e]=1;picked.push(a)}
  for(i=0;i<DB.audit.length&&picked.length<n;i++){a=DB.audit[i];if(picked.indexOf(a)<0)picked.push(a)}
  picked.sort(function(x,y){return y.ts-x.ts});
  var rows=picked.slice(0,n).map(function(a){
    var e=DB.entities[a.e];
    return '<div class="lfi"><b style="color:'+(e?accent(e.id):'var(--mu)')+'">'+esc(e?e.name:'-')+'</b><span class="mu sm">'+esc(AK(a.k))+'</span><em class="mu sm">'+ago(a.ts)+'</em></div>'
  }).join('');
  return '<div class="lk-card"><h3 aria-level="2">'+L('Live feed')+'</h3>'+(rows||'<div class="mu sm">'+L('No events yet.')+'</div>')+'</div>'
}
/* Both looks end on the same pair of controls, drawn the same way: the solid pill with the top
   highlight and the bottom shadow, and the square ghost beside it. The pill asks the entity you used
   last; with nothing created yet it says what the same press will do instead of naming a chat that
   does not exist. */
function lkBottom(d){
  var top=null,i;
  for(i=0;i<d.es.length;i++){if(d.es[i].lifecycle==='ACTIVE'){top=d.es[i];break}}
  if(!top)top=d.es[0]||null;
  var main=top?('<a class="lk-main" href="#/e/'+top.id+'" data-go="'+top.id+':chat">'+L('Ask your entity')+'</a>'):('<a class="lk-main" href="#/new">'+L('Create an EON')+'</a>');
  var ghost=top?('<a class="lk-ghost" href="#/new" aria-label="'+L('Create an EON')+'" title="'+L('Create an EON')+'">'+ic('plus')+'</a>'):('<a class="lk-ghost" href="#/net" aria-label="'+L('Open network')+'" title="'+L('Open network')+'">'+ic('net')+'</a>');
  return '<div class="lk-bot">'+main+ghost+'</div>'
}
/* Look ١, غرفة العمليات: three rings, one row per entity with its load bar, three events. */
function lkOne(d){
  var rows=d.es.map(function(e){
    var p=lkLoad(e),ac=accent(e.id),tr=(e.traits&&e.traits[0])||(e.skills&&e.skills[0])||'';
    return '<a class="lke" href="#/e/'+e.id+'"><span class="lkav" style="color:'+ac+'">'+BRAIN+'</span>'+
      '<span class="lkeb"><b>'+esc(e.name)+'</b><small>'+esc(String(tr))+'</small></span>'+
      '<span class="lkbar"><i style="width:'+p+'%;background:'+ac+'"></i></span><em>'+lkPct(p)+'</em></a>'
  }).join('')||'<div class="mu sm">'+L('No entities yet. Create the first one.')+'</div>';
  return lkLive()+
    '<div class="lk-rings">'+lkRing(d.load,100,lkPct(d.load),L('Neural load'))+lkRing(d.act,d.n,N(d.act),L('Active entities'))+lkRing(d.tasks,d.sq,N(d.tasks),L('Running tasks'))+'</div>'+
    '<div class="lk-card"><h3 aria-level="2">'+L('Entities')+'</h3><div class="lkes">'+rows+'</div></div>'+
    lkFeed(3)+lkBottom(d)
}
/* Look ٢, الميكس, and the default: the readings as three chips, the graph in the middle with each node
   carrying its own load bar and percentage inside the circle, one line under it, two events. */
function lkTwo(d){
  /* Every entity the line under this graph counts is drawn in it, and every node carries its name.
     One ring holds up to 8; past that an outer ring of 8 and an inner ring of 12 hold 20; past 20 the
     count line names the rest rather than the graph dropping them without saying so. Labels sit on each
     node's own outward radius, so the bottom node's name is inside the drawing instead of below it. */
  var CAP=20,shown=d.es.slice(0,CAP),n=shown.length,cx=200,cy=160,W=400,H=320,edge='',nodes='',i;
  var outer=n<=8?n:8,inner=n-outer;
  for(i=0;i<n;i++){
    var onOuter=i<outer,k=onOuter?i:i-outer,cnt=onOuter?outer:inner,
        R=onOuter?90:52,rr=onOuter?24:9,fs=onOuter?13:10,lab=onOuter?9.5:8.5,off=onOuter?42:30,bar=onOuter?34:24;
    var a=(-90+k*(360/Math.max(cnt,1)))*Math.PI/180,
        ca=Math.cos(a),sa=Math.sin(a),
        x=cx+R*ca,y=cy+R*sa,
        p=lkLoad(shown[i]),ac=accent(shown[i].id);
    /* The name starts at the edge of its own circle and runs away from the hub, so it cannot sit on
       the node it names or on the next one. Left and right nodes anchor by their outer edge, top and
       bottom ones centre above and below. */
    var anch=ca>0.35?'start':(ca<-0.35?'end':'middle'),
        lx=cx+(R+rr+4)*ca,ly=cy+(R+rr+8)*sa+3.4;
    var X=x.toFixed(1),Y=y.toFixed(1),barw=(bar*p/100).toFixed(1);
    edge+='<line x1="'+cx+'" y1="'+cy+'" x2="'+X+'" y2="'+Y+'" stroke="var(--line)" stroke-width="1"/>';
    /* Past eight entities the outer ring is the eight that are named; the rest are drawn as dots on an
       inner ring, so the graph holds every entity it counts without stacking names on top of each other.
       The line under it says how many are named. */
    nodes+='<a href="#/e/'+shown[i].id+'" aria-label="'+esc(shown[i].name)+' '+lkPct(p)+'"><circle cx="'+X+'" cy="'+Y+'" r="'+rr+'" fill="var(--bg2)" stroke="'+ac+'" stroke-width="1.5"/>'+
      (onOuter?('<text x="'+X+'" y="'+(y-1).toFixed(1)+'" text-anchor="middle" fill="'+ac+'" font-size="'+fs+'" font-weight="700">'+lkPct(p)+'</text>'+
      '<rect x="'+(x-bar/2).toFixed(1)+'" y="'+(y+5).toFixed(1)+'" width="'+bar+'" height="3.5" rx="1.75" fill="var(--line)"/>'+
      '<rect x="'+(x-bar/2).toFixed(1)+'" y="'+(y+5).toFixed(1)+'" width="'+barw+'" height="3.5" rx="1.75" fill="'+ac+'"/>'+
      '<text x="'+lx.toFixed(1)+'" y="'+ly.toFixed(1)+'" text-anchor="'+anch+'" direction="ltr" fill="var(--tx)" font-size="'+lab+'">'+esc(fitName(shown[i].name,lab,anch==='start'?(W-2-lx):(anch==='end'?(lx-2):(2*Math.min(lx,W-lx)-4))))+'</text>'):'')+'</a>';
  }
  var hub='<circle cx="'+cx+'" cy="'+cy+'" r="26" fill="none" stroke="var(--c1)" stroke-width="1.5"/><text x="'+cx+'" y="'+(cy+4)+'" text-anchor="middle" fill="var(--c1)" font-size="11" letter-spacing="2">EON</text>';
  var line=L('Entities')+' '+N(d.n)+' · '+L('Swarm tasks')+' '+N(d.tasks)+' · '+L('Neural load')+' '+lkPct(d.load);
  var chips=[['Neural load',lkPct(d.load)],['Events today',N(d.today)],['Running tasks',N(d.tasks)],['Waiting for you',N(d.wait)]].map(function(c){
    return '<div class="lkc"><span>'+L(c[0])+'</span><b>'+c[1]+'</b></div>'
  }).join('');
  var badge=inner>0?'<text x="'+(W-6)+'" y="'+(H-10)+'" text-anchor="end" font-size="9.5" fill="var(--mu)">+'+N(inner)+'</text>':'';
  return lkLive()+'<div class="lk-chips">'+chips+'</div>'+
    '<div class="lk-graph"><svg viewBox="0 0 '+W+' '+H+'" width="100%" role="group" aria-label="'+esc(line)+(inner>0?', '+N(inner)+' '+L('not named'):'')+'">'+edge+hub+nodes+badge+'</svg></div>'+
    '<div class="lk-line mu sm">'+esc(line)+'</div>'+
    lkFeed(4)+lkBottom(d)
}
/* The first screen a person ever sees. It used to be lkTwo's graph with no nodes in it: a ring in the middle
   of an empty panel, four zero counts above it, and the starter gallery - the one thing that says what the app
   is for - starting below the fold because the graph is taller than a 1280x800 window. Measured on 2026-12-14
   from a photographed first-run window: four zeros and an empty ring, which reads as a product that does not
   work even though the gallery was there, off-screen. So with nothing to draw, the page says so in a line and
   puts the gallery first; the graph comes back the moment there is an entity to put in it. */
function lkEmpty(d){
  var chips=[['Neural load',lkPct(d.load)],['Events today',N(d.today)],['Running tasks',N(d.tasks)],['Waiting for you',N(d.wait)]].map(function(c){
    return '<div class="lkc"><span>'+L(c[0])+'</span><b>'+c[1]+'</b></div>'
  }).join('');
  return lkLive()+'<div class="lk-chips">'+chips+'</div>'+
    '<div class="sm" style="margin-top:12px">'+L('No entities yet, so there is no graph to draw. Start from a starter EON below - one tap creates a real entity with its own keys - or create one from scratch.')+'</div>'+
    '<div class="row" style="margin-top:10px"><a class="btn" href="#/new">'+L('Create a new entity')+'</a><a class="btn g" href="#/entities">'+L('What an entity is')+'</a></div>';
}
/* Two-press confirm. confirm() is blocked inside a WebView: it returns false without drawing anything, so on
   the phone these buttons did nothing at all - no dialog, no error, nothing to read - and the app looked
   broken at the one moment it most needs to be clear. So the control itself carries the question: the first
   press turns the button into "Press again to delete ...", the second press does it, and it goes back to its
   own label after six seconds or when the page re-renders. The armed state lives on the control, not in a
   toast, because a toast can vanish before the WebView has painted it. */
var PRESSARM={};
function armPress(btn,key,armedLabel,run){
  if(!btn)return;
  var now=Date.now(),held=PRESSARM[key];
  if(held&&now-held.at<6000){
    clearTimeout(held.timer);delete PRESSARM[key];
    /* Put the control back to its own label before acting. The page usually re-renders and the label goes
       with it, but a control whose action does not re-render was left reading "Press again to ..." after it
       had already acted - the one state that says "do it again" about something that is already done. */
    var back=btn.getAttribute('data-idle');
    if(back!=null){btn.textContent=back;btn.setAttribute('aria-label',back)}
    run();return}
  if(held)clearTimeout(held.timer);
  var idle=btn.getAttribute('data-idle')||btn.textContent;
  btn.setAttribute('data-idle',idle);
  btn.textContent=armedLabel;
  btn.setAttribute('aria-label',armedLabel);
  PRESSARM[key]={at:now,timer:setTimeout(function(){delete PRESSARM[key];if(btn.getAttribute('data-idle')===idle){btn.textContent=idle;btn.setAttribute('aria-label',idle)}},6000)};
}
function vHome(){
  var d=lkData(),one=look()==='1',firstRun=!d.n;
  var mems=d.es.reduce(function(a,e){return a+e.mem.length},0);
  var tl=DB.audit.slice(0,5).map(function(a,i){var e=DB.entities[a.e];return '<div class="tl"><i class="'+(i===0?'now':'')+'"></i><span>'+esc(e?e.name:'-')+' · '+esc(AK(a.k))+'</span><em>'+ago(a.ts)+'</em></div>'}).join('')||'<div class="mu sm">'+L('No events yet.')+'</div>';
  var qc='<a class="qc" href="#/new">'+ic('plus')+L('Create a new entity')+'</a><a class="qc" href="#/entities">'+ic('eon')+L('Open all entities')+'</a><a class="qc" href="#/net">'+ic('net')+L('Show the network graph')+'</a><a class="qc" href="#/relations">'+ic('net')+L('Manage entity relationships')+'</a><a class="qc" href="#/federation">'+ic('net')+L('Federation inbox')+'</a><a class="qc" href="#/squads">'+ic('net')+L('Squads: teams of entities on a mission')+'</a><a class="qc" href="#/market">'+ic('plus')+L('Marketplace: community templates')+'</a><a class="qc" href="#/about" id="qdp">'+ic('info')+L('Device access and permissions')+'</a><a class="qc" href="#/dev">'+ic('info')+L('Developer API and keys')+'</a><a class="qc" href="#/about">'+ic('info')+L('What is built and what is not')+'</a>';
  /* First run keeps the starter gallery first: a person who opens this with nothing yet gets something
     that shows what the app is for, and both looks keep it in the same place. */
  var graph='<div class="lk lk'+(one?'1':'2')+'">'+(firstRun?lkEmpty(d):(one?lkOne(d):lkTwo(d)))+'</div>';
  return '<div class="dh">'+(firstRun?starterCards()+graph:graph)+
   (firstRun?'':'')+
   '<div class="dh-a"><div class="card"><h3 aria-level="2">'+L('Quick commands')+'</h3>'+qc+'</div></div>'+
   '<div class="dh-b"><div class="card"><h3 aria-level="2">'+L('Swarm activity')+'</h3>'+swarm()+'<div class="mu sm" style="margin-top:6px">'+L('Events per day, last 7 days')+'</div></div>'+
   '<div class="card"><h3 aria-level="2">'+L('Mission timeline')+'</h3>'+tl+'</div>'+dlCard()+'</div>'+
   '<div class="dh-c"><div class="card">'+dlHero()+'<div class="mu sm">'+L('Memories')+': '+N(mems)+' · '+L('EONP messages')+': '+N(DB.msgs.length)+'</div></div>'+acct()+'</div></div>'
}
function acct(){
  var si=!!tok();
  return '<div class="card"><h3 aria-level="2">'+L('Account and sync')+'</h3>'+(si?'<div class="sm">'+L('Signed in as')+' <b>'+esc(meEmail())+'</b></div><div class="mu sm" style="margin-top:4px">'+({ok:L('Synced to your DATUM account (entities, memory, audit).'),syncing:L('Syncing...'),err:L('Sync failed, will retry on the next change.'),auth:L('Session expired, sign in again.')}[syncState]||L('Sync pending.'))+'</div><div class="mu sm" style="margin-top:4px">'+L('Private keys stay on this device. On another device an entity can chat but cannot sign EONP messages.')+'</div><div class="row" style="margin-top:8px"><button class="btn g" id="syn">'+L('Sync now')+'</button><button class="btn g" id="sgo">'+L('Sign out')+'</button></div>':
   '<div class="sm mu">'+L('Without an account your entities live only on this device and the brain has a small daily limit. Sign in to sync them to the cloud and get a higher limit.')+'</div><div class="row" style="margin-top:8px"><button class="btn" id="sgn">'+L('Sign in with DATUM')+'</button></div>')+'</div>'
}
function agentCard(e){
  var ac=accent(e.id),tr=(e.traits&&e.traits[0])||(e.skills&&e.skills[0])||'entity';
  return '<div class="ag" style="--ac:'+ac+'"><div class="agh"><span class="agi">'+BRAIN+(e.lifecycle==='ACTIVE'?'<i class="pu"></i>':'')+'</span><div class="agn"><b>'+esc(e.name)+'</b><small>'+esc(String(tr).toUpperCase())+'</small></div>'+stPill(e.lifecycle)+'</div>'+
   '<div class="agb"><a href="#/e/'+e.id+'" data-go="'+e.id+':chat">'+L('Chat')+'</a><a href="#/e/'+e.id+'" data-go="'+e.id+':mem">'+L('Memory')+'</a><a href="#/e/'+e.id+'" data-go="'+e.id+':aud">'+L('LOG')+'</a></div></div>'
}
function entCard(e){return agentCard(e)}
var entQ='',entF='ALL';
function entFiltered(){var q=entQ.trim().toLowerCase();return list().filter(function(e){return(entF==='ALL'||e.lifecycle===entF)&&(!q||[e.name,e.purpose].concat(e.traits||[],e.skills||[]).join(' ').toLowerCase().indexOf(q)>=0)})}
function entGrid(){var all=list(),es=entFiltered();return es.map(entCard).join('')||'<div class="card mu">'+(all.length?L('No entities match.'):L('No entities yet.')+' <a href="#/new" style="color:var(--c1)">'+L('Create one')+'</a>')+'</div>'}
function vEntities(){
  var all=list(),st=['ALL'];all.forEach(function(e){if(st.indexOf(e.lifecycle)<0)st.push(e.lifecycle)});if(st.indexOf(entF)<0)entF='ALL';
  return '<h1>'+L('Entities')+'</h1>'+(all.length>1?'<div class="row" style="margin-bottom:10px"><input id="eq" type="search" maxlength="60" aria-label="'+L('Search entities')+'" placeholder="'+L('Search entities')+'" value="'+esc(entQ)+'"><select id="ef" aria-label="'+L('Filter by state')+'">'+st.map(function(x){return '<option value="'+x+'"'+(x===entF?' selected':'')+'>'+(x==='ALL'?L('All states'):stT(stateKey(x)))+'</option>'}).join('')+'</select></div>':'')+'<div class="eg" id="eg" aria-live="polite">'+entGrid()+'</div>'+(all.length?'':starterCards())
}
function bindEntities(){var q=$('#eq'),f=$('#ef');function up(){$('#eg').innerHTML=entGrid()}if(q)q.oninput=function(){entQ=q.value;up()};if(f)f.onchange=function(){entF=f.value;up()}}
var STARTERS=[
{name:'Scout',purpose:'Tracks one topic you choose and writes a short, plain summary of what changed.',traits:['curious','concise','careful'],skills:['research','summarizing','note taking'],goals:['Summarize the topic every day in five lines','Say clearly when a source is unreliable']},
{name:'Tutor',purpose:'Explains hard ideas step by step and checks your understanding with small questions.',traits:['patient','clear','encouraging'],skills:['teaching','examples','quizzing'],goals:['Explain each idea with one simple example','Ask one check question after every lesson']},
{name:'Planner',purpose:'Turns a messy list of tasks into a realistic plan for the day and the week.',traits:['organized','realistic','calm'],skills:['planning','prioritizing','scheduling'],goals:['Produce a day plan with three main tasks','Flag tasks that do not fit in the time available']},
{name:'Writer',purpose:'Drafts and edits short texts such as messages, posts and summaries in your voice.',traits:['clear','friendly','precise'],skills:['drafting','editing','tone matching'],goals:['Keep every draft under the length you ask for','Offer two versions with different tones']},
{name:'Coach',purpose:'Helps you build one small habit at a time with daily check-ins and honest feedback.',traits:['supportive','honest','steady'],skills:['habit tracking','motivation','reflection'],goals:['Check in once a day with one question','Celebrate streaks and reset gently after a miss']},
{name:'Analyst',purpose:'Reads numbers and tables you paste in and explains trends, outliers and next questions.',traits:['rigorous','skeptical','plain-spoken'],skills:['data reading','comparison','charts in words'],goals:['State the main trend in one sentence','List assumptions behind every conclusion']}];

function stData(t){function m(a){return (a||[]).map(function(x){return T(x)})}
  /* One source for every language: the english fields are the keys and the pack carries the words,
     arabic included. There used to be a second, hand-written arabic table here, which meant the two
     copies could drift and nothing compared them. */;
  return {name:T(t.name),purpose:T(t.purpose),traits:m(t.traits),skills:m(t.skills),goals:m(t.goals)}}
function starterCards(){return '<div class="sec"><h3 aria-level="2">'+L('Starter EONs')+'</h3></div><div class="mu sm" style="margin-bottom:8px">'+L('Ready-made examples. One tap creates a real entity with its own keys, empty memory and all permissions off. You can edit it afterwards.')+'</div><div class="eg">'+STARTERS.map(function(t,i){var s=stData(t);return '<div class="card"><b>'+esc(s.name)+'</b><div class="mu sm desc" dir="auto" style="margin:4px 0 8px">'+esc(s.purpose)+'</div>'+chips(s.skills)+chips(s.traits)+'<div class="row" style="margin-top:10px"><button class="btn" data-st="'+i+'">'+L('Create this EON')+'</button><button class="btn g" data-stc="'+i+'">'+L('Customize first')+'</button></div></div>'}).join('')+'</div>'}
document.addEventListener('click',async function(ev){var b=ev.target.closest&&ev.target.closest('[data-st],[data-stc]');if(!b)return;var c=b.hasAttribute('data-stc'),t=STARTERS[+b.getAttribute(c?'data-stc':'data-st')];if(!t)return;var d=stData(t);
 if(c){draft={name:d.name,purpose:d.purpose,traits:d.traits.join(', '),skills:d.skills.join(', '),goals:d.goals.join('\n')};if(location.hash==='#/new')render();else location.hash='#/new';return}
 b.disabled=true;try{var e=await createEntity({name:d.name,purpose:d.purpose,traits:d.traits.slice(),skills:d.skills.slice(),goals:d.goals.slice()});audit(e.id,'starter','created from starter "'+t.name+'"');save();toast(e.lifecycle==='ACTIVE'?L('Validated. Entity is ACTIVE.'):L('Quarantined. See audit.'));location.hash='#/e/'+e.id}catch(x){toast(L('Create failed'));b.disabled=false}});
var draft={name:'',purpose:'',traits:'',skills:'',goals:''};
function vNew(){
  return '<h1>'+L('Genesis')+'</h1><div class="mu sm">'+L('Describe what you want and let the brain draft a genome, or fill it by hand.')+'</div>'+
  '<div class="card" style="margin-top:12px"><h3 aria-level="2">'+L('Describe it')+'</h3><textarea id="gd" placeholder="'+L('A research assistant that tracks AI papers and explains them simply')+'"></textarea><div class="row" style="margin-top:8px"><button class="btn g" id="gAI">'+L('Draft genome with AI')+'</button><span id="gS" class="mu sm"></span></div></div>'+
  '<div class="card"><h3 aria-level="2">'+L('Genome')+'</h3><label>'+L('Name')+'</label><input id="fn" maxlength="24" value="'+esc(draft.name)+'"><label>'+L('Purpose')+'</label><textarea id="fp">'+esc(draft.purpose)+'</textarea><label>'+L('Traits (comma separated)')+'</label><input id="ft" value="'+esc(draft.traits)+'"><label>'+L('Skills (comma separated)')+'</label><input id="fs" value="'+esc(draft.skills)+'"><label>'+L('Goals (one per line)')+'</label><textarea id="fg">'+esc(draft.goals)+'</textarea>'+
  '<div class="note" style="margin-top:10px">'+L('Defaults: bounded autonomy, read data on, modify data off, external actions off, 30 brain calls per day.')+'</div><div class="row" style="margin-top:12px"><button class="btn" id="gGo">'+L('Create and validate')+'</button></div><div class="note" id="gMsg" role="alert" aria-live="assertive" style="display:none;margin-top:8px"></div></div>'+starterCards()
}
function bindNew(){
  function rd(){draft={name:$('#fn').value,purpose:$('#fp').value,traits:$('#ft').value,skills:$('#fs').value,goals:$('#fg').value}}
  ['fn','fp','ft','fs','fg'].forEach(function(i){$('#'+i).oninput=rd});
  $('#gAI').onclick=async function(){var d=$('#gd').value.trim();if(!d)return;$('#gS').textContent=L('Thinking...');
    try{var o=await think({mode:'genesis',message:d});draft={name:String(o.name||'').slice(0,24),purpose:String(o.purpose||''),traits:(o.traits||[]).join(', '),skills:(o.skills||[]).join(', '),goals:(o.goals||[]).join('\n')};render()}
    catch(e){$('#gS').textContent=L('Brain unavailable, fill by hand.')}};
  $('#gGo').onclick=async function(){rd();var sp=function(s){return s.split(/[,\n،]/).map(function(x){return x.trim()}).filter(Boolean).slice(0,10)};
    var g={name:draft.name.trim(),purpose:draft.purpose.trim(),traits:sp(draft.traits),skills:sp(draft.skills),goals:draft.goals.split('\n').map(function(x){return x.trim()}).filter(Boolean).slice(0,6)};
    /* A press that does nothing visible is worse than an error: the capture lane pressed this with only a
       name filled and the dump showed no message, no highlight and no navigation - the toast it did raise sits
       behind the bottom navigation on a phone. So the reason goes in the form itself, announced, and the field
       it is about takes focus. */
    if(!g.name||g.purpose.length<10){
      var msg=L('Name and a purpose (10+ chars) are required');
      var box=$('#gMsg');
      if(box){box.textContent=msg;box.style.display='block'}
      toast(msg);
      var f=!g.name?$('#fn'):$('#fp');
      if(f&&f.focus)f.focus();
      return}
    $('#gGo').disabled=true;var e=await createEntity(g);draft={name:'',purpose:'',traits:'',skills:'',goals:''};toast(e.lifecycle==='ACTIVE'?L('Validated. Entity is ACTIVE.'):L('Quarantined. See audit.'));location.hash='#/e/'+e.id}
}

/* ---------- squads (v0.5): organizations of entities ---------- */
var sqSel={name:'',mission:'',members:{},run:null,busy:false};
function vSquads(){
  var es=list().filter(function(e){return e.lifecycle==='ACTIVE'}),sq=Object.keys(DB.squads).map(function(k){return DB.squads[k]}).sort(function(a,b){return b.ts-a.ts});
  var mem=es.map(function(e){return '<label class="mk"><input type="checkbox" data-m="'+e.id+'"'+(sqSel.members[e.id]?' checked':'')+'> <span>'+esc(e.name)+'</span></label>'}).join('');
  var list_=sq.map(function(q){var last=q.runs&&q.runs[0];return '<div class="card"><div class="row"><b>'+esc(q.name)+'</b><span class="sp"></span><span class="chip">'+cnt(q.members.length,'members')+'</span></div><div class="mu sm" style="margin:4px 0 8px">'+esc(q.mission)+'</div>'+
    q.members.map(function(m){var e=DB.entities[m];return '<span class="chip" style="border-color:'+(e?accent(e.id):'var(--line)')+'">'+esc(e?e.name:'?')+(m===q.lead?' ★':'')+'</span>'}).join('')+
    (last?'<div class="sm" style="margin-top:10px"><b>'+L('Last result')+' · '+ago(last.ts)+'</b><div style="white-space:pre-wrap;margin-top:4px">'+esc(last.result)+'</div><details style="margin-top:6px"><summary class="mu sm">'+L('Steps')+' ('+last.steps.length+')</summary>'+last.steps.map(function(x){return '<div class="sm" style="margin-top:6px"><b>'+esc(x.name)+'</b> <span class="mu">'+(x.sig?'✓ '+L('signed'):'')+'</span><div style="white-space:pre-wrap">'+esc(x.text)+'</div></div>'}).join('')+'</details></div>':'')+
    '<div class="row" style="margin-top:10px"><button class="btn" data-run="'+q.id+'"'+(sqSel.busy?' disabled':'')+'>'+L('Run mission')+'</button><button class="btn d" data-del="'+q.id+'">'+L('Delete')+'</button><span class="mu sm" id="sqS_'+q.id+'"></span></div></div>'}).join('');
  return '<h1>'+L('Squads')+'</h1><div class="mu sm">'+L('A squad is a team of ACTIVE entities. The lead splits the mission, each member answers over a signed EONP message, then the lead writes the result.')+'</div>'+
   '<div class="card" style="margin-top:12px"><h3 aria-level="2">'+L('New squad')+'</h3>'+(es.length<2?'<div class="note">'+L('You need at least two ACTIVE entities.')+'</div>':
   '<label>'+L('Name')+'</label><input id="qn" maxlength="30" value="'+esc(sqSel.name)+'"><label>'+L('Mission')+'</label><textarea id="qm">'+esc(sqSel.mission)+'</textarea><label>'+L('Members (2 to 4, the first one ticked leads)')+'</label><div class="mks">'+mem+'</div><div class="note" style="margin-top:8px">'+L('Read-only: squads cannot modify data or take external actions in v0.')+'</div><div class="row" style="margin-top:10px"><button class="btn" id="qc">'+L('Create squad')+'</button></div>')+'</div>'+(list_||'<div class="card mu sm">'+L('No squads yet.')+'</div>')
}
function bindSquads(){
  function keep(){if(!$('#qn'))return;sqSel.name=$('#qn').value;sqSel.mission=$('#qm').value;document.querySelectorAll('[data-m]').forEach(function(c){if(c.checked){if(!sqSel.members[c.dataset.m])sqSel.members[c.dataset.m]=Date.now()}else delete sqSel.members[c.dataset.m]})}
  if($('#qn')){$('#qn').oninput=$('#qm').oninput=keep;document.querySelectorAll('[data-m]').forEach(function(c){c.onchange=keep})}
  if($('#qc'))$('#qc').onclick=function(){keep();var ids=Object.keys(sqSel.members).sort(function(a,b){return sqSel.members[a]-sqSel.members[b]});
    if(!sqSel.name.trim()||sqSel.mission.trim().length<10){toast(L('Name and a mission (10+ chars) are required'));return}
    if(ids.length<2||ids.length>4){toast(L('Pick 2 to 4 members'));return}
    var id=rid('sq');DB.squads[id]={id:id,name:sqSel.name.trim().slice(0,30),mission:sqSel.mission.trim().slice(0,400),members:ids,lead:ids[0],runs:[],ts:Date.now()};DB.squpd=Date.now();
    audit(ids[0],'squad','squad "'+DB.squads[id].name+'" created with '+ids.length+' members');sqSel={name:'',mission:'',members:{},run:null,busy:false};save();render()};
  document.querySelectorAll('[data-del]').forEach(function(b){b.onclick=function(){delete DB.squads[b.dataset.del];DB.squpd=Date.now();save();render()}});
  document.querySelectorAll('[data-run]').forEach(function(b){b.onclick=function(){runSquad(b.dataset.run)}})
}
async function runSquad(id){
  var q=DB.squads[id];if(!q||sqSel.busy)return;var st=function(t){var el=document.getElementById('sqS_'+id);if(el)el.textContent=t};
  var ms=q.members.map(function(m){return DB.entities[m]}).filter(function(e){return e&&e.lifecycle==='ACTIVE'});
  if(ms.length<2){toast(L('Not enough ACTIVE members'));return}
  for(var i=0;i<ms.length;i++)if(!budget(ms[i])){toast(ms[i].name+': '+L('daily limit reached'));return}
  sqSel.busy=true;var steps=[],lead=ms[0],kk=keys(),ctx='';
  try{
    for(var i=1;i<ms.length;i++){
      var e=ms[i];st(L('Asking ')+e.name+'...');
      var task='Squad "'+q.name+'" mission: '+q.mission+(ctx?'\nWhat the squad has so far:\n'+ctx:'')+'\nGive your part of the work in under 120 words.';
      var o=await think({mode:'eonp',genome:gview(e),memory:memPick(e,10),permissions:{read_data:true,modify_data:false,external_actions:false},sender:lead.name,message:task});
      var txt=String(o.reply||'').slice(0,900),sg=false;
      if(kk[e.id]){try{var sig=await sign(e.id,txt);sg=await verify(e.id,txt,sig)}catch(x){}}
      DB.msgs.unshift({ts:Date.now(),id:rid('msg'),type:'squad_reply',sender:e.id,recipient:lead.id,t:'squad '+q.name});
      spend(e);steps.push({e:e.id,name:e.name,text:txt,sig:sg});ctx+='- '+e.name+': '+txt+'\n';if(o.learn)(o.learn||[]).slice(0,1).forEach(function(l){addMem(e,l.type,l.text)})
    }
    st(L('Lead is writing the result...'));
    var fo=await think({mode:'eonp',genome:gview(lead),memory:memPick(lead,10),permissions:{read_data:true,modify_data:false,external_actions:false},sender:'squad "'+q.name+'"',message:'You lead squad "'+q.name+'". Mission: '+q.mission+'\nMember reports:\n'+ctx+'Write the final combined result in under 160 words.'});
    spend(lead);q.runs=q.runs||[];q.runs.unshift({ts:Date.now(),steps:steps,result:String(fo.reply||'').slice(0,1200)});q.runs.length=Math.min(q.runs.length,3);DB.squpd=Date.now();
    audit(lead.id,'squad','mission run for "'+q.name+'" finished ('+steps.length+' member replies)');
  }catch(x){toast(L('Run failed: ')+(x&&x.message||x))}
  sqSel.busy=false;save();render()
}

/* ---------- developer API (v0.7) ---------- */
var devSt={keys:null,fresh:'',err:'',busy:false};
async function devLoad(){if(!tok()){devSt.keys=null;return}try{var r=await fetch('/api/keys',{headers:hdr()});var d=await r.json();devSt.keys=d.ok?d.keys:[];devSt.err=d.ok?'':(d.error||'')}catch(e){devSt.err='network'}render()}
function vDev(){
  var base=location.origin,si=!!tok();
  var keys=(devSt.keys||[]).map(function(k){return '<div class="tg"><div><b class="sm">'+esc(k.label)+'</b><div class="mu sm">'+esc(k.prefix)+'… · '+ago(k.created)+(k.last?' · '+L('used')+' '+ago(k.last):' · '+L('never used'))+'</div></div><button class="btn d" data-rk="'+k.id+'">'+L('Revoke')+'</button></div>'}).join('')||'<div class="mu sm">'+L('No keys yet.')+'</div>';
  var ex='curl '+base+'/api/v1/entities \\\n  -H "Authorization: Bearer eonk_YOUR_KEY"\n\ncurl -X POST '+base+'/api/v1/entities/ENTITY_ID/chat \\\n  -H "Authorization: Bearer eonk_YOUR_KEY" \\\n  -H "content-type: application/json" \\\n  -d \'{"message":"Summarize your purpose"}\'';
  return '<h1>'+L('Developer API')+'</h1><div class="mu sm">'+L('Use your synced entities from your own apps. Read entity identity and chat with ACTIVE entities. Chat is stateless and read-only: it never changes memory or takes actions.')+'</div>'+
  '<div class="card" style="margin-top:12px"><h3 aria-level="2">'+L('API keys')+'</h3>'+(!si?'<div class="note">'+L('Sign in with your DATUM account to create keys. Your entities are read from your synced account.')+'</div><div class="row" style="margin-top:10px"><button class="btn" id="dsg">'+L('Sign in')+'</button></div>':
   (devSt.fresh?'<div class="note" style="border-style:solid;border-color:var(--ok);margin-bottom:10px"><b>'+L('Copy it now, it is shown once:')+'</b><pre style="user-select:all;word-break:break-all;white-space:pre-wrap">'+esc(devSt.fresh)+'</pre><button class="btn g" id="dcp">'+L('Copy')+'</button></div>':'')+keys+
   '<div class="row" style="margin-top:12px"><input id="dl" placeholder="'+L('Key name (optional)')+'" style="flex:1;min-width:160px" maxlength="30"><button class="btn" id="dk"'+(devSt.busy?' disabled':'')+'>'+L('Create key')+'</button></div>'+(devSt.err?'<div class="sm" style="color:var(--bad);margin-top:6px">'+esc(devSt.err)+'</div>':'')+'<div class="mu sm" style="margin-top:8px">'+L('Up to 5 keys. Sync first so your entities are in the cloud (Home, Sync now).')+'</div>')+'</div>'+
  '<div class="card"><h3 aria-level="2">'+L('Endpoints')+'</h3><div class="sm"><code>GET /api/v1/entities</code><br><code>GET /api/v1/entities/{id}</code><br><code>POST /api/v1/entities/{id}/chat</code></div><div class="mu sm" style="margin-top:8px">'+L('Limit: 100 chats per key per day. Entity JSON includes id, name, purpose, traits, skills, goals, lifecycle, version, public key and fingerprint. Private keys never leave the device.')+'</div></div>'+
  '<div class="card"><h3 aria-level="2">'+L('Example')+'</h3><pre dir="ltr" style="white-space:pre;overflow:auto">'+esc(ex)+'</pre></div>'
}
function bindDev(){
  if(!tok())setTimeout(function(){if(tok()&&location.hash==='#/dev')render()},1200);
  if(devSt.keys===null&&tok())devLoad();
  if($('#dsg'))$('#dsg').onclick=function(){window.AethonAuth&&window.AethonAuth.open()};
  if($('#dcp'))$('#dcp').onclick=function(){try{navigator.clipboard.writeText(devSt.fresh);toast(L('Copied'))}catch(e){toast(L('Select and copy manually'))}};
  if($('#dk'))$('#dk').onclick=async function(){devSt.busy=true;devSt.err='';var lab=$('#dl').value;try{var r=await fetch('/api/keys',{method:'POST',headers:hdr(),body:JSON.stringify({label:lab})});var d=await r.json();if(d.ok){devSt.fresh=d.key;devSt.keys=null}else devSt.err=d.error==='max_keys'?L('You already have 5 keys. Revoke one first.'):(d.error||'error')}catch(e){devSt.err='network'}devSt.busy=false;if(devSt.keys===null)await devLoad();else render()};
  document.querySelectorAll('[data-rk]').forEach(function(b){b.onclick=async function(){try{await fetch('/api/keys?id='+b.dataset.rk,{method:'DELETE',headers:hdr()})}catch(e){}devSt.keys=null;devSt.fresh='';await devLoad()}})
}

/* ---------- marketplace (v0.8): free community templates ---------- */
var mkSt={items:null,mine:null,err:'',busy:false,sel:''};
async function mkLoad(){try{var r=await fetch('/api/market');var d=await r.json();mkSt.items=d.ok?d.items:[]}catch(e){mkSt.items=[];mkSt.err='network'}
  if(tok()){try{var r2=await fetch('/api/market?mine=1',{headers:hdr()});var d2=await r2.json();mkSt.mine=d2.ok?d2.items:[]}catch(e){mkSt.mine=[]}}else mkSt.mine=[];render()}
function MT(en,ar){return (lang==='ar'&&ar)?bidi(ar):L(en,en)}
function mkCard(t,mine){var NM=MT(t.name,t.name_ar),PU=MT(t.purpose,t.purpose_ar),SK=(lang==='ar'&&t.skills_ar)||t.skills,TR=(lang==='ar'&&t.traits_ar)||t.traits;return '<div class="card"><div class="row"><b>'+esc(NM)+'</b><span class="sp"></span><span class="chip">'+t.installs+' '+L('installs')+'</span></div><div class="mu sm desc" dir="auto" style="margin:4px 0 8px">'+esc(PU)+'</div>'+chips(SK.slice(0,4))+chips(TR.slice(0,3))+'<div class="mu sm" style="margin-top:6px">'+esc(t.author)+' · '+ago(t.created)+'</div><div class="row" style="margin-top:10px">'+(mine?'<button class="btn d" data-un="'+t.id+'">'+L('Unpublish')+'</button>':'<button class="btn" data-in="'+t.id+'">'+L('Install')+'</button>')+'</div></div>'}
function vMarket(){
  var si=!!tok(),mine=mkSt.mine||[],own=list().filter(function(e){return e.lifecycle==='ACTIVE'});
  var cards=(mkSt.items||[]).map(function(t){return mkCard(t,false)}).join('')||'<div class="card mu sm">'+(mkSt.items===null?L('Loading...'):L('No templates yet. Publish the first one.'))+'</div>';
  return '<h1>'+L('Marketplace')+'</h1><div class="mu sm">'+L('Free community templates. A template is only a genome (name, purpose, traits, skills, goals). Installing creates a brand new entity on your device with its own keys, empty memory and all permissions off.')+'</div>'+
  '<div class="card" style="margin-top:12px"><h3 aria-level="2">'+L('Publish a template')+'</h3>'+(!si?'<div class="note">'+L('Sign in with your DATUM account to publish. Browsing and installing are open to everyone.')+'</div><div class="row" style="margin-top:10px"><button class="btn" id="msg">'+L('Sign in')+'</button></div>':
   (own.length?'<label>'+L('Choose one of your ACTIVE entities')+'</label><select id="mse">'+own.map(function(e){return '<option value="'+e.id+'"'+(mkSt.sel===e.id?' selected':'')+'>'+esc(e.name)+'</option>'}).join('')+'</select><div class="note" style="margin-top:8px">'+L('Only the genome is shared. Memory, chat, keys and your account email are never published; you appear as an anonymous "Builder" label. Max 5 per day.')+'</div><div class="row" style="margin-top:10px"><button class="btn" id="mpb"'+(mkSt.busy?' disabled':'')+'>'+L('Publish')+'</button></div>':'<div class="note">'+L('You need an ACTIVE entity to publish.')+'</div>')+(mkSt.err?'<div class="sm" style="color:var(--bad);margin-top:6px">'+esc(mkSt.err)+'</div>':''))+'</div>'+
  (mine.length?'<div class="sec"><h3 aria-level="2">'+L('Your listings')+'</h3></div><div class="eg">'+mine.map(function(t){return mkCard(t,true)}).join('')+'</div>':'')+
  starterCards()+'<div class="sec"><h3 aria-level="2">'+L('Community templates')+'</h3></div><div class="eg">'+cards+'</div>'
}
function bindMarket(){
  if(mkSt.items===null)mkLoad();else if(tok()&&mkSt.mine&&!mkSt.mine.length&&!mkSt.chk){mkSt.chk=1;mkLoad()}
  if(!tok())setTimeout(function(){if(tok()&&location.hash==='#/market'){mkSt.chk=0;render()}},1200);
  if($('#msg'))$('#msg').onclick=function(){window.AethonAuth&&window.AethonAuth.open()};
  if($('#mse'))$('#mse').onchange=function(){mkSt.sel=$('#mse').value};
  if($('#mpb'))$('#mpb').onclick=async function(){var id=$('#mse').value,e=DB.entities[id];if(!e)return;mkSt.busy=true;mkSt.err='';render();
    try{var r=await fetch('/api/market',{method:'POST',headers:hdr(),body:JSON.stringify({genome:{name:e.name,purpose:e.purpose,traits:e.traits,skills:e.skills,goals:e.goals}})});var d=await r.json();
      if(d.ok){toast(L('Published'));mkSt.items=null}else mkSt.err=({content_not_allowed:L('Template text contains links or instruction-like phrases and cannot be published.'),publish_limit:L('Daily publish limit reached.'),max_listings:L('Listing limit reached.')})[d.error]||d.error||'error'}catch(x){mkSt.err='network'}
    mkSt.busy=false;if(mkSt.items===null)mkLoad();else render()};
  document.querySelectorAll('[data-in]').forEach(function(b){b.onclick=async function(){b.disabled=true;
    try{var r=await fetch('/api/market?install='+b.dataset.in,{method:'POST',headers:hdr(),body:'{}'});var d=await r.json();if(!d.ok){toast(d.error==='daily_limit'?L('Daily install limit reached'):L('Install failed'));b.disabled=false;return}
      var g=d.genome,GN=MT(g.name,g.name_ar),GP=MT(g.purpose,g.purpose_ar),GT=(lang==='ar'&&g.traits_ar)||g.traits,GS=(lang==='ar'&&g.skills_ar)||g.skills,GG=(lang==='ar'&&g.goals_ar)||g.goals;var e=await createEntity({name:GN,purpose:GP,traits:GT,skills:GS,goals:GG});audit(e.id,'market','installed from template "'+GN+'" by '+g.author);save();toast(L('Installed. Entity is ')+e.lifecycle);location.hash='#/e/'+e.id}catch(x){toast(L('Install failed'));b.disabled=false}}});
  document.querySelectorAll('[data-un]').forEach(function(b){b.onclick=async function(){try{await fetch('/api/market?id='+b.dataset.un,{method:'DELETE',headers:hdr()})}catch(e){}mkSt.items=null;mkLoad()}})
}
var tab='chat',busy=false;
function vEntity(id){
  var e=DB.entities[id];if(!e)return '<div class="card">'+L('Not found')+'</div>';
  var TABS=[['chat',L('Chat')],['mem',L('Memory')],['gen',L('Genome')],['evo',L('Evolution')],['gov',L('Governance')],['aud',L('Audit')]];
  var head='<div class="card ag" style="--ac:'+accent(e.id)+'"><div class="row"><h2 style="margin:0">'+esc(e.name)+'</h2><span class="sp"></span>'+stPill(e.lifecycle)+'</div><div class="mu sm desc" dir="auto" style="margin-top:4px">'+esc(e.purpose)+'</div><div class="mu sm" style="margin-top:6px">'+e.id+' · '+e.alg+' · '+e.fp+' · v'+e.genome.version+(e.parent&&DB.entities[e.parent]?' · '+L('from')+' <a href="#/e/'+e.parent+'" style="color:var(--c1)">'+esc(DB.entities[e.parent].name)+'</a>':'')+'</div></div>';
  var tabs='<div class="tabs" role="tablist">'+TABS.map(function(t){return '<div class="tab '+(tab===t[0]?'on':'')+'" data-tab="'+t[0]+'" role="tab" tabindex="'+(tab===t[0]?'0':'-1')+'" aria-selected="'+(tab===t[0])+'">'+t[1]+'</div>'}).join('')+'</div>';
  var body='';
  if(tab==='chat'){
    var can=e.lifecycle==='ACTIVE';
    body='<div class="card"><div class="chat" id="chat">'+(e.chat.slice(-30).map(function(m){return '<div class="m '+(m.role==='user'?'u':'e')+'" dir="auto">'+esc(m.text)+'</div>'}).join('')||'<div class="mu sm">'+L('Say hello. It will remember what matters.')+'</div>')+'</div>'+
     (can?'<div class="composer">'+callsLine()+'<div class="row"><input id="cm" placeholder="'+L('Message or task...')+'" style="flex:1"><button class="btn" id="cs">'+L('Send')+'</button></div></div>':'<div class="note">'+L('Entity is not ACTIVE. Activate it in Governance.')+'</div>')+'</div>'
  }
  if(tab==='mem'){
    var order=['semantic','episodic','procedural','working'];
    /* An empty section says what would be here, in one line, instead of a dash. A dash is what a screen shows
       when nobody decided what the empty state says, and beside Delete all memory it reads as broken data
       rather than as an empty list. Each line is what the code actually writes into that type: semantic is
       the entity's own purpose, episodic is what you said and the tasks it finished, procedural is the
       changes it has made to how it works, and working is what it holds while a task is running. */
    var none={semantic:L('Nothing kept yet. Facts it is told about itself and its world are kept here.'),
              episodic:L('Nothing yet. What you say to it and the tasks it finishes are kept here.'),
              procedural:L('Nothing yet. Changes it has made to how it works are kept here.'),
              working:L('Nothing held right now. What it keeps in mind while a task runs appears here.')};
    body=order.map(function(ty){var ms=e.mem.filter(function(m){return m.type===ty});return '<div class="card"><h3 aria-level="2">'+T(ty)+' ('+ms.length+')</h3>'+(ms.slice(0,12).map(function(m){return '<div class="tg"><span class="sm" dir="auto">'+esc(m.text)+'</span><button class="ib" data-delm="'+m.id+'">✕</button></div>'}).join('')||'<div class="mu sm">'+none[ty]+'</div>')+'</div>'}).join('')+
     '<div class="row"><button class="btn g" id="mx">'+L('Export memory')+'</button><button class="btn d" id="mw">'+L('Delete all memory')+'</button></div>'
  }
  if(tab==='gen'){
    body='<div class="card"><h3 aria-level="2">'+L('Genome')+' v'+e.genome.version+'</h3><div class="sm"><b>'+L('Traits')+'</b><br>'+chips(e.traits)+'<br><b>'+L('Skills')+'</b><br>'+chips(e.skills)+'<br><b>'+L('Goals')+'</b>'+(e.goals.map(function(g){return '<div>• '+esc(g)+'</div>'}).join('')||' -')+'</div></div>'+
     '<div class="card"><h3 aria-level="2">'+L('Lineage')+'</h3><div class="mu sm">'+L('Create a derived entity with its own identity, resources and a record of where it came from.')+'</div><div class="row" style="margin-top:8px"><button class="btn g" id="dv">'+L('Derive a new EON')+'</button></div></div>'+
     '<div class="card"><h3 aria-level="2">'+L('Public identity (JWK)')+'</h3><pre>'+esc(JSON.stringify({entity_id:e.id,species:e.species,genome_version:e.genome.version,alg:e.alg,public_key:e.pub.x||e.pub.y,lifecycle:e.lifecycle},null,1))+'</pre><button class="btn g" id="gx">'+L('Export genome')+'</button></div>'
  }
  if(tab==='evo'){
    var ps=e.proposals.slice(0,6);
    body='<div class="card"><h3 aria-level="2">'+L('Evolution engine')+'</h3><div class="mu sm">'+L('It proposes small genome changes. Nothing applies without your approval, a validation pass and a saved rollback point.')+'</div><div class="row" style="margin-top:8px"><button class="btn" id="ev"'+(e.lifecycle==='ACTIVE'?'':' disabled')+'>'+L('Propose improvement')+'</button><span class="mu sm" id="evS"></span></div></div>'+
     ps.map(function(p){return '<div class="card"><div class="row"><b class="sm">'+esc(p.summary)+'</b><span class="sp"></span><span class="pill">'+esc(stT(p.status))+'</span></div><div class="mu sm">'+esc(p.rationale)+'</div><pre>'+esc(JSON.stringify(p.changes,null,1))+'</pre>'+(p.status==='pending'?'<div class="row"><button class="btn" data-ap="'+p.id+'">'+L('Approve')+'</button><button class="btn g" data-rj="'+p.id+'">'+L('Reject')+'</button></div>':'')+'</div>'}).join('')+
     (e.genome.history.length?'<div class="card"><h3 aria-level="2">'+L('Versions')+'</h3><div class="mu sm">v'+e.genome.version+' ('+L('current')+'), '+e.genome.history.map(function(h){return 'v'+h.version}).join(', ')+'</div><button class="btn g" id="rb" style="margin-top:8px">'+L('Roll back one version')+'</button></div>':'')
  }
  if(tab==='gov'){
    function tg(k,lock){return '<div class="tg"><div><b class="sm">'+k+'</b><div class="mu sm">'+({read_data:L('May read shared data in tasks'),modify_data:L('May modify data'),external_actions:L('Real-world actions (locked in v0)')}[k])+'</div></div><button class="sw'+(e.perms[k]?' on':'')+(lock?' lock':'')+'" data-perm="'+k+'" role="switch" aria-checked="'+(e.perms[k]?'true':'false')+'" aria-label="'+esc(L('Permissions'))+': '+esc(k)+'" '+(lock?'disabled':'')+'></button></div>'}
    body='<div class="card"><h3 aria-level="2">'+L('Permissions')+'</h3>'+tg('read_data')+tg('modify_data')+tg('external_actions',true)+'</div>'+
     '<div class="card"><h3 aria-level="2">'+L('Resource limit')+'</h3><label>'+L('Brain calls per day')+': <b id="lv">'+e.limits.daily_calls+'</b></label><input type="range" id="lim" min="5" max="100" step="5" value="'+e.limits.daily_calls+'"></div>'+
     '<div class="card"><h3 aria-level="2">'+L('Lifecycle')+'</h3><div class="row">'+
      (e.lifecycle==='ACTIVE'?'<button class="btn g" data-st="PAUSED">'+L('Pause')+'</button><button class="btn d" data-st="QUARANTINED">'+L('Quarantine')+'</button>':'')+
      (e.lifecycle==='PAUSED'?'<button class="btn" data-st="ACTIVE">'+L('Resume')+'</button>':'')+
      (e.lifecycle==='QUARANTINED'||e.lifecycle==='INITIALIZED'?'<button class="btn" id="rv">'+L('Re-validate')+'</button>':'')+
      (e.lifecycle==='ARCHIVED'?'<button class="btn g" data-st="PAUSED">'+L('Restore')+'</button>':'<button class="btn g" data-st="ARCHIVED">'+L('Archive')+'</button>')+
      '</div></div><div class="card"><button class="btn d" id="del">'+L('Delete entity and its keys')+'</button></div>'
  }
  if(tab==='aud'){
    body='<div class="card"><div class="log">'+(DB.audit.filter(function(a){return a.e===e.id}).slice(0,50).map(function(a){return '<div><em>'+new Date(a.ts).toLocaleString((lang==='ar'?'ar-EG':lang==='en'?'en-GB':lang),{hour12:false,month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})+'</em> '+esc(AK(a.k))+' · '+esc(AT(a.t))+'</div>'}).join('')||'-')+'</div></div>'
  }
  return '<div class="ed"><div class="ed-l">'+head+tabs+'</div><div class="ed-r">'+body+'</div></div>'
}
function bindEntity(id){
  var e=DB.entities[id];if(!e)return;
  document.querySelectorAll('[data-tab]').forEach(function(t){t.onclick=function(){tab=t.dataset.tab;render()}});
  /* The newest message is the one a person waited for, so the transcript opens at its end - after the DOM has
     settled, not only synchronously, because a render that lands a frame later leaves scrollTop at 0 and the last
     bubble half under the composer. Measured at 360 before this: chat 230px tall, 292px of content, scrollTop 0. */
  var ch=$('#chat');
  if(ch)pinChat(ch);
  if($('#cs')){var go=async function(){var v=$('#cm').value.trim();if(!v||busy)return;
    if(!budget(e)){audit(e.id,'limit','daily brain limit reached');save();toast(L('Daily limit reached for this entity'));return}
    busy=true;sharedCalls=null;e.chat.push({role:'user',text:v,ts:Date.now()});e.usage.n++;save();render();
    try{var o=await think({mode:'chat',genome:gview(e),memory:memPick(e,20),history:e.chat.slice(-9,-1).map(function(m){return {role:m.role,text:m.text}}),permissions:e.perms,message:v});
      var rep=String(o.reply||'...');e.chat.push({role:'entity',text:rep,ts:Date.now()});if(e.chat.length>80)e.chat.splice(0,e.chat.length-80);
      addMem(e,'episodic',L('Owner said: ')+v.slice(0,120));
      (o.learn||[]).slice(0,2).forEach(function(l){addMem(e,l&&l.type,l&&l.text)});
      if(o.goal&&typeof o.goal==='string'&&e.goals.length<8){e.goals.push(o.goal.slice(0,120));audit(e.id,'goal','added: '+o.goal.slice(0,60))}
      audit(e.id,'task','chat turn')}
    catch(x){var code=String((x&&x.message)||'');var why=
      (code==='anon_limit'||code==='daily_limit')?L('This entity has used its calls for today. It can answer again after midnight UTC.')
      /* brain_allowance is the provider refusing because the shared daily pool is spent, not this entity running out
         of its own turns. It gets the same plain line as our own account cap: "unreachable" reads like a glitch, and
         during a filmed session it would look like the entity broke rather than the account being out. */
      :(code==='account_allowance'||code==='brain_allowance')?L('Daily account limit reached')
      :code==='account_quota_unavailable'?L('The call limit could not be checked, so nothing was sent. Try again in a moment.')
      :code==='brain_not_configured'?L('The brain is not set up on this build yet, so the entity cannot answer.')
      :(code==='network'||code==='Failed to fetch'||code==='Load failed')?L('No connection. Your message is saved; send it again when you are back online.')
      :L('My brain is unreachable right now. Try again in a moment.');
      e.chat.push({role:'entity',text:why,ts:Date.now()});audit(e.id,'error','brain: '+code)}
    busy=false;save();render()};
    $('#cs').onclick=go;$('#cm').onkeydown=function(k){if(k.key==='Enter')go()}}
  document.querySelectorAll('[data-delm]').forEach(function(b){b.onclick=function(){e.mem=e.mem.filter(function(m){return m.id!==b.dataset.delm});audit(e.id,'memory','item deleted');save();render()}});
  if($('#mw'))$('#mw').onclick=function(){var b=this;armPress(b,'mem:'+e.id,L('Press again to delete all memory'),function(){e.mem=[];e.chat=[];audit(e.id,'memory','all memory deleted by owner');save();render()})};
  if($('#mx'))$('#mx').onclick=function(){dl(e.name+'-memory.json',e.mem)};
  if($('#gx'))$('#gx').onclick=function(){dl(e.name+'-genome.json',{entity_id:e.id,species:e.species,genome_version:e.genome.version,identity:{name:e.name,public_key:e.pub},purpose:e.purpose,traits:e.traits,skills:e.skills,goals:e.goals,governance:{autonomy:e.autonomy,permissions:e.perms,limits:e.limits},lineage:e.parent})};
  if($('#dv'))$('#dv').onclick=async function(){var g={name:(e.name+' II').slice(0,24),purpose:e.purpose,traits:e.traits.slice(),skills:e.skills.slice(),goals:e.goals.slice()};var c=await createEntity(g,e.id);audit(e.id,'lineage','derived '+c.id);save();toast(L('Derived entity created'));location.hash='#/e/'+c.id};
  if($('#ev'))$('#ev').onclick=async function(){if(!budget(e)){toast(L('Daily limit reached'));return}e.usage.n++;$('#evS').textContent=L('Thinking...');
    try{var o=await think({mode:'evolve',genome:gview(e),memory:memPick(e,16),history:e.chat.slice(-10).map(function(m){return {role:m.role,text:m.text}})});var c=o.changes||{};
      var ch={};if(typeof c.purpose==='string'&&c.purpose.length>=10)ch.purpose=c.purpose.slice(0,400);['traits','skills','goals'].forEach(function(k){var a=c['add_'+k];if(Array.isArray(a)&&a.length)ch['add_'+k]=a.slice(0,3).map(function(x){return String(x).slice(0,120)})});
      if(!Object.keys(ch).length){$('#evS').textContent=L('No change proposed.');save();return}
      e.proposals.unshift({id:rid('prp'),summary:String(o.summary||'Improvement').slice(0,160),rationale:String(o.rationale||'').slice(0,300),changes:ch,status:'pending',ts:Date.now()});audit(e.id,'evolution','proposal created');save();notify(e.name,L('An evolution proposal needs your approval.'));render()}
    catch(x){$('#evS').textContent=L('Brain unavailable.')}};
  document.querySelectorAll('[data-ap]').forEach(function(b){b.onclick=function(){var p=e.proposals.find(function(x){return x.id===b.dataset.ap});if(!p)return;
    setState(e,'EVOLVING','testing '+p.id);var snap=JSON.parse(JSON.stringify({version:e.genome.version,purpose:e.purpose,traits:e.traits,skills:e.skills,goals:e.goals}));
    var c=p.changes;if(c.purpose)e.purpose=c.purpose;if(c.add_traits)e.traits=e.traits.concat(c.add_traits).slice(0,12);if(c.add_skills)e.skills=e.skills.concat(c.add_skills).slice(0,14);if(c.add_goals)e.goals=e.goals.concat(c.add_goals).slice(0,8);
    var f=validate(e);if(f.length){e.purpose=snap.purpose;e.traits=snap.traits;e.skills=snap.skills;e.goals=snap.goals;p.status='failed';setState(e,'ACTIVE','change rejected by tests: '+f.join(','));toast(L('Failed tests, not applied'))}
    else{e.genome.history.unshift(snap);if(e.genome.history.length>10)e.genome.history.length=10;e.genome.version=ver(e.genome.version,c.purpose?1:2);p.status='applied';addMem(e,'procedural','Evolved to v'+e.genome.version+': '+p.summary);audit(e.id,'evolution','applied '+p.id+' → v'+e.genome.version);setState(e,'ACTIVE','new version deployed');toast(L('Applied as v')+isoV(e.genome.version))}
    save();render()}});
  document.querySelectorAll('[data-rj]').forEach(function(b){b.onclick=function(){var p=e.proposals.find(function(x){return x.id===b.dataset.rj});if(p){p.status='rejected';audit(e.id,'evolution','rejected '+p.id);save();render()}}});
  if($('#rb'))$('#rb').onclick=function(){var h=e.genome.history.shift();if(!h)return;e.purpose=h.purpose;e.traits=h.traits;e.skills=h.skills;e.goals=h.goals;audit(e.id,'evolution','rolled back v'+e.genome.version+' → v'+h.version);e.genome.version=h.version;save();render()};
  document.querySelectorAll('[data-perm]').forEach(function(b){b.onclick=function(){var k=b.dataset.perm;if(k==='external_actions')return;e.perms[k]=!e.perms[k];audit(e.id,'governance',k+' = '+e.perms[k]);save();render()}});
  if($('#lim')){$('#lim').oninput=function(){$('#lv').textContent=this.value};$('#lim').onchange=function(){e.limits.daily_calls=+this.value;audit(e.id,'governance','daily limit '+this.value);save()}}
  document.querySelectorAll('[data-st]').forEach(function(b){b.onclick=function(){setState(e,b.dataset.st,'by owner');save();render()}});
  if($('#rv'))$('#rv').onclick=function(){var f=runValidation(e);toast(f.length?L('Still failing: ')+f.join(', '):stT(stateKey('ACTIVE')));render()};
  if($('#del'))$('#del').onclick=function(){var b=this;armPress(b,'del:'+e.id,L('Press again to delete')+' '+e.name,function(){var k=keys();delete k[e.id];saveKeys(k);Object.keys(DB.entities).forEach(function(i){if(DB.entities[i].parent===e.id)DB.entities[i].parent=null});delete DB.entities[e.id];delete SIGS[e.id];DB.tomb[e.id]=Date.now();audit(e.id,'delete','entity deleted');save();location.hash='#/entities'})};
}
function dl(name,obj){var a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(obj,null,2)],{type:'application/json'}));a.download=name.replace(/[^\w.-]+/g,'_');a.click()}
/* network */
var netSel={from:'',to:'',task:'',rp:{read_data:false,modify_data:false}},lastEnv=null;
function vNet(){
  var es=list(),W=520,H=330,cx=W/2,cy=H/2,R=Math.min(cx,cy)-46,pos={};
  es.forEach(function(e,i){var a=es.length===1?0:i/es.length*Math.PI*2-Math.PI/2;pos[e.id]=[cx+(es.length===1?0:R*Math.cos(a)),cy+(es.length===1?0:R*Math.sin(a))]});
  var edges='',used={};
  es.forEach(function(e){if(e.parent&&pos[e.parent])edges+='<line x1="'+pos[e.parent][0]+'" y1="'+pos[e.parent][1]+'" x2="'+pos[e.id][0]+'" y2="'+pos[e.id][1]+'" stroke="var(--c2)" stroke-dasharray="4 4" opacity=".7"/>'});
  DB.msgs.slice(0,30).forEach(function(m){if(m.type!=='task_request'||!pos[m.sender]||!pos[m.recipient])return;var k=m.sender+m.recipient;if(used[k])return;used[k]=1;edges+='<line x1="'+pos[m.sender][0]+'" y1="'+pos[m.sender][1]+'" x2="'+pos[m.recipient][0]+'" y2="'+pos[m.recipient][1]+'" stroke="var(--c1)" stroke-width="2" opacity=".85"/>'});
  var nodes=es.map(function(e){var p=pos[e.id],col=e.lifecycle==='ACTIVE'?accent(e.id):e.lifecycle==='QUARANTINED'?'var(--bad)':'var(--mu)';return '<a href="#/e/'+e.id+'"><circle cx="'+p[0]+'" cy="'+p[1]+'" r="24" fill="'+col+'" opacity=".14" class="nh"/><circle cx="'+p[0]+'" cy="'+p[1]+'" r="16" fill="var(--bg2)" stroke="'+col+'" stroke-width="2"/><circle cx="'+p[0]+'" cy="'+p[1]+'" r="6" fill="'+col+'"/><text x="'+p[0]+'" y="'+(p[1]+31)+'" text-anchor="middle">'+esc(e.name.slice(0,14))+'</text></a>'}).join('');
  var kk=keys(),act=es.filter(function(e){return e.lifecycle==='ACTIVE'&&kk[e.id]});
  var opts=function(sel){return act.map(function(e){return '<option value="'+e.id+'"'+(sel===e.id?' selected':'')+'>'+esc(e.name)+'</option>'}).join('')};
  var disc=es.map(function(e){return '<div class="tg"><div><b class="sm">'+esc(e.name)+'</b><div class="mu sm">'+chips(e.skills.slice(0,4))+'</div></div>'+stPill(e.lifecycle)+'</div>'}).join('')||'<span class="mu sm">-</span>';
  return '<h1>'+L('EON Network')+'</h1><div class="row" style="margin-bottom:10px"><span class="chip">'+es.length+' '+L('nodes')+'</span><span class="chip">'+DB.msgs.length+' EONP</span><a class="chip" href="#/squads" style="text-decoration:none;color:var(--c1)">'+L('Squads →')+'</a><a class="chip" href="#/relations" style="text-decoration:none;color:var(--c1)">'+L('Relationships →')+'</a></div><div class="ng"><div class="ng-l"><div class="card"><svg viewBox="0 0 '+W+' '+H+'" width="100%">'+(es.length?edges+nodes:'<text x="'+cx+'" y="'+cy+'" text-anchor="middle">'+L('No entities yet')+'</text>')+'</svg><div class="mu sm">'+L('Dashed: lineage. Solid: EONP task links.')+'</div></div>'+
  '</div><div class="ng-r"><div class="card"><h3 aria-level="2">EONP · '+L('Task negotiation')+'</h3>'+(act.length<2?'<div class="note">'+L('You need two ACTIVE entities to exchange tasks.')+'</div>':
   '<label>'+L('From')+'</label><select id="nf">'+opts(netSel.from)+'</select><label>'+L('To')+'</label><select id="nt">'+opts(netSel.to||(act[1]&&act[1].id))+'</select><label>'+L('Task')+'</label><textarea id="nk">'+esc(netSel.task)+'</textarea>'+
   '<div class="tg"><span class="sm">read_data</span><button class="sw'+(netSel.rp.read_data?' on':'')+'" data-rp="read_data" role="switch" aria-checked="'+(netSel.rp.read_data?'true':'false')+'" aria-label="read_data"></button></div><div class="tg"><span class="sm">modify_data</span><button class="sw'+(netSel.rp.modify_data?' on':'')+'" data-rp="modify_data" role="switch" aria-checked="'+(netSel.rp.modify_data?'true':'false')+'" aria-label="modify_data"></button></div><div class="tg"><span class="sm">external_actions</span><button class="sw lock" disabled aria-label="'+(L('Real-world actions (locked in v0)'))+'" role="switch" aria-checked="false"></button></div>'+
   '<div class="row" style="margin-top:10px"><button class="btn" id="ns">'+L('Sign and send')+'</button><span class="mu sm" id="nS"></span></div>')+'</div>'+
  (lastEnv?'<div class="card"><h3 aria-level="2">'+L('Last exchange')+'</h3><div class="sm"><b>'+L('Signature check')+':</b> '+lastEnv.sig+'<br><b>'+L('Result')+':</b> '+esc(lastEnv.reply)+'</div><pre>'+esc(JSON.stringify(lastEnv.env,null,1))+'</pre></div>':'')+
  '<div class="card"><h3 aria-level="2">'+L('Discovery')+'</h3>'+disc+'</div></div></div>'
}
function bindNet(){
  document.querySelectorAll('[data-rp]').forEach(function(b){b.onclick=function(){keep();netSel.rp[b.dataset.rp]=!netSel.rp[b.dataset.rp];render()}});
  function keep(){if($('#nf')){netSel.from=$('#nf').value;netSel.to=$('#nt').value;netSel.task=$('#nk').value}}
  if($('#nf')){$('#nf').onchange=$('#nt').onchange=keep}
  if($('#ns'))$('#ns').onclick=async function(){keep();var S=DB.entities[netSel.from||$('#nf').value],R=DB.entities[netSel.to||$('#nt').value],task=netSel.task.trim();
    var st=function(t){$('#nS').textContent=t};
    if(!S||!R||S.id===R.id){st(L('Pick two different entities'));return}if(!task){st(L('Write a task'));return}
    if(!budget(R)){st(L('Recipient hit its daily limit'));audit(R.id,'limit','EONP request refused: daily limit');save();return}
    var env={protocol:'EONP/1.0',message_id:rid('msg'),sender:S.id,recipient:R.id,type:'task_request',task:{description:task.slice(0,600),deadline:null},permissions:{read_data:!!netSel.rp.read_data,modify_data:!!netSel.rp.modify_data,external_actions:false},ts:new Date().toISOString()};
    var body=JSON.stringify(env);st(L('Signing...'));env.signature=await sign(S.id,body);
    var ok=await verify(S.id,body,env.signature),sigtxt=ok?'valid':'INVALID';
    audit(S.id,'eonp','sent '+env.message_id+' to '+R.name);DB.msgs.unshift({id:env.message_id,type:'task_request',sender:S.id,recipient:R.id,ts:Date.now()});
    if(!ok){audit(R.id,'security','rejected message with bad signature');save();st(L('Rejected: bad signature'));return}
    var granted={read_data:env.permissions.read_data&&R.perms.read_data,modify_data:env.permissions.modify_data&&R.perms.modify_data,external_actions:false};
    audit(R.id,'eonp','accepted '+env.message_id+' from '+S.name+' (granted '+Object.keys(granted).filter(function(k){return granted[k]}).join(',')+')');
    st(L('Recipient is thinking...'));R.usage.n++;
    var reply;try{var o=await think({mode:'eonp',genome:gview(R),memory:memPick(R,12),permissions:granted,sender:S.name,message:task});reply=String(o.reply||'')}catch(x){reply=L('(brain unavailable)')}
    var re={protocol:'EONP/1.0',message_id:rid('msg'),sender:R.id,recipient:S.id,type:'result',in_reply_to:env.message_id,result:{text:reply.slice(0,1200)},ts:new Date().toISOString()};
    re.signature=await sign(R.id,JSON.stringify(re));var ok2=await verify(R.id,JSON.stringify({protocol:re.protocol,message_id:re.message_id,sender:re.sender,recipient:re.recipient,type:re.type,in_reply_to:re.in_reply_to,result:re.result,ts:re.ts}),re.signature);
    DB.msgs.unshift({id:re.message_id,type:'result',sender:R.id,recipient:S.id,ts:Date.now()});audit(S.id,'eonp','received result '+re.message_id+' ('+(ok2?'valid':'invalid')+')');
    addMem(S,'episodic','Asked '+R.name+': '+task.slice(0,100));addMem(R,'episodic','Did a task for '+S.name+': '+task.slice(0,100));
    lastEnv={sig:sigtxt+' / '+(ok2?'valid':'INVALID'),reply:reply,env:env};save();render()}
}
/* ---------- install prompt (v0.84) ----------
   Same pattern as PRISM's About panel: capture beforeinstallprompt, keep the event, show the control only while
   that event is held, and drop it once the app is installed or the choice has been made. The event never fires on
   a browser that cannot install (desktop Firefox, an already-installed app, iOS Safari), so the control stays
   hidden rather than offering something that does nothing. */
var eonDP=null;
function installStandalone(){try{return (matchMedia('(display-mode: standalone)').matches||navigator.standalone===true)===true}catch(e){return false}}
function vInstall(){
  return '<div class="card" id="instCard" style="display:none"><h3 aria-level="2">'+L('Install app')+'</h3>'+
    '<div class="mu sm">'+L('Add EON to this device so it opens from its own icon and starts without a network.')+'</div>'+
    '<div class="row" style="margin-top:8px"><button class="btn" id="btnInstall">'+L('Install app')+'</button></div></div>'
}
function syncInstall(){
  var c=document.getElementById('instCard');if(!c)return;
  c.style.display=(!!eonDP&&!installStandalone())?'':'none';
}
addEventListener('beforeinstallprompt',function(e){e.preventDefault();eonDP=e;syncInstall()});
addEventListener('appinstalled',function(){eonDP=null;syncInstall()});
function instBind(){
  var b=document.getElementById('btnInstall');
  if(b)b.onclick=async function(){
    if(!eonDP)return;
    eonDP.prompt();
    try{await eonDP.userChoice}catch(e){}
    eonDP=null;syncInstall();
  };
  syncInstall();
}

/* The eleven layer names are shown in capitals, but since 1.12.11 the packs carry one key per word (Genesis, not
   GENESIS and Genesis). Looking the capitals up exactly found nothing, so the About page showed GENESIS, MEMORY,
   NETWORK, EVOLUTION and GOVERNANCE in English in every language. Try the key as written, then the same word in
   its one-key form, and put the capitals back on the translation. */
function layerT(k){var v=T(k);if(v!==k&&v!==fb(k))return v;var c=k.charAt(0)+k.slice(1).toLowerCase();var w=T(c);if(w===c||w===fb(c))return v;try{return w.toLocaleUpperCase(lang)}catch(e){return w.toUpperCase()}}
/* «الشكل» and «المظهر» as two rows in one settings card. The theme already had a header button, and
   that button is the first control the header drops when the row runs out of room, so the row is not a
   second way to do the same thing - it is the way that survives a narrow screen. Both rows write and
   re-render, so a switch lands on the screen it changes, without a relaunch. */
function vAppear(){
  var seg=function(id,opts,cur){
    return '<div class="seg" id="'+id+'" role="group">'+opts.map(function(o){
      return '<button type="button" data-v="'+o[0]+'" aria-pressed="'+(o[0]===cur?'true':'false')+'"'+(o[0]===cur?' class="on"':'')+'>'+o[1]+'</button>'
    }).join('')+'</div>'
  };
  return '<div class="card" id="apc"><h3 aria-level="2">'+L('Settings')+'</h3>'+
    '<div class="tg"><div><b class="sm">'+L('Theme')+'</b></div>'+seg('apTh',[['dark',L('Dark')],['light',L('Light')]],theme())+'</div>'+
    '<div class="tg"><div><b class="sm">'+L('Look')+'</b><div class="mu sm">'+L('The arrangement of the home screen. Same entities, same feed, same actions.')+'</div></div>'+seg('apLk',[['1',L('Operations room')],['2',L('The mix')]],look())+'</div>'+
    '</div>'
}
function lookBind(){
  var i,th=document.getElementById('apTh'),lk=document.getElementById('apLk');
  var wire=function(box,key,named){
    if(!box)return;
    var b=box.querySelectorAll('[data-v]');
    for(i=0;i<b.length;i++)(function(el){
      el.onclick=function(){
        try{localStorage.setItem(key,el.getAttribute('data-v'))}catch(e){}
        if(named)toast(L(el.getAttribute('data-v')==='1'?'Operations room':'The mix'));
        render()
      }
    })(b[i])
  };
  wire(th,TK,false);wire(lk,LOK,true)
}
function vAbout(){
  var layers=[['EXPERIENCE','dashboard, chat, network map','live'],['IDENTITY','Ed25519 keys, signed messages','live'],['GENESIS','genome, validation, lineage','live'],['COGNITION','free AI chain, bounded','live'],['MEMORY','4 types, export and delete','live'],['RUNTIME','per-entity limits, pause, quarantine','partial'],['NETWORK','EONP/1.0 tasks and results','live'],['EVOLUTION','proposals, tests, rollback','live'],['GOVERNANCE','permissions, audit, human approval','live'],['RELATIONSHIPS','account-scoped entity links and requests','live'],['FEDERATION','signed cross-server connection requests','partial']];
  return '<h1>'+L('What is v0')+'</h1>'+vAppear()+'<div class="card"><div class="sm"><b>EON '+RELEASE+'</b> · '+L('build')+' <bdi>'+VER+'</bdi>'+'</div></div><div class="card"><div class="sm">'+L('EON turns an AI into a persistent entity: its own identity, a genome that defines it, memory that grows, and rules set by a human. This first version runs entirely in your browser and a small free cloud function.')+'</div></div>'+
  '<div class="card"><h3 aria-level="2">'+T('Eleven layers')+'</h3>'+layers.map(function(l,i){return '<div class="tg"><div><b class="sm">'+((i+1)<10?'0':'')+(i+1)+' '+layerT(l[0])+'</b><div class="mu sm">'+T(l[1])+'</div></div><span class="pill '+(l[2]==='live'?'s-ACTIVE':'s-PAUSED')+'">'+stT(l[2])+'</span></div>'}).join('')+'</div>'+
  '<div class="card"><h3 aria-level="2">'+L('Not yet')+'</h3><div class="sm mu">'+L('Full federation remains partial: signed cross-server connection requests are supported, while direct messaging, ownership transfer, reputation scoring, real tool use by entities (all external actions are locked), and multi-user organizations are not yet implemented. The charter separates proven tech from research goals; so does this page: nothing here claims consciousness or real autonomy.')+'</div></div>'+
  '<div class="card"><h3 aria-level="2">'+L('Your data')+'</h3><div class="sm mu">'+L('Entities, keys and memory live in this browser. Clearing site data deletes them. Messages you send to an entity go to the EON AI brain to get a reply.')+'</div></div>'+vPerm()+vBackup()+vInstall()
}

/* ---------- relationship center (v0.23) ---------- */
var relState={items:[],loading:false,error:'',busy:false,loaded:false};
var REL_TYPES=['collaborates','mentors','peer','depends_on','communicates'];
function relName(id){var e=DB.entities[id];return e?e.name:id}
function relTypeLabel(t){return ({collaborates:L('Collaborates'),mentors:L('Mentors'),peer:L('Peer'),depends_on:L('Depends on'),communicates:L('Communicates')})[t]||t}
async function relLoad(){
  if(!tok()){relState.items=[];relState.error='auth';return}
  relState.loading=true;relState.error='';
  try{var r=await fetch('/api/relations',{headers:hdr()});var d=await r.json();if(!r.ok)throw new Error(d.error||'request_failed');relState.items=Array.isArray(d.relations)?d.relations:[]}
  catch(e){relState.error=String(e.message||'network')}
  relState.loading=false;relState.loaded=true;
}
function vRelations(){
  var es=list(),rels=relState.items,accepted=rels.filter(function(r){return r.status==='ACCEPTED'}),pending=rels.filter(function(r){return r.status==='PENDING'}),blocked=rels.filter(function(r){return r.status==='BLOCKED'});
  var nodes=es.slice(0,18),W=620,H=270,cx=W/2,cy=H/2,R=Math.min(118,Math.max(48,nodes.length*8)),pos={};
  nodes.forEach(function(e,i){var a=nodes.length===1?0:i/nodes.length*Math.PI*2-Math.PI/2;pos[e.id]=[cx+(nodes.length===1?0:R*Math.cos(a)),cy+(nodes.length===1?0:R*Math.sin(a))]});
  var edges=accepted.filter(function(r){return pos[r.source_id]&&pos[r.target_id]}).map(function(r){var a=pos[r.source_id],b=pos[r.target_id];return '<line x1="'+a[0]+'" y1="'+a[1]+'" x2="'+b[0]+'" y2="'+b[1]+'" stroke="var(--c1)" stroke-width="2" opacity=".8"/>'}).join('');
  var circles=nodes.map(function(e){var p=pos[e.id],c=accent(e.id);return '<a href="#/e/'+e.id+'"><circle cx="'+p[0]+'" cy="'+p[1]+'" r="22" fill="'+c+'" opacity=".16"/><circle cx="'+p[0]+'" cy="'+p[1]+'" r="14" fill="var(--bg2)" stroke="'+c+'" stroke-width="2"/><text x="'+p[0]+'" y="'+(p[1]+37)+'" text-anchor="middle">'+esc(e.name.slice(0,13))+'</text></a>'}).join('');
  var cards=rels.map(function(r){var incoming=r.status==='PENDING';return '<div class="card rel-card"><div class="row"><b>'+esc(relName(r.source_id))+'</b><span class="mu">↔</span><b>'+esc(relName(r.target_id))+'</b><span class="sp"></span>'+stPill(r.status)+'</div><div class="sm mu" style="margin:7px 0">'+esc(relTypeLabel(r.relation_type))+(r.note?' · '+esc(r.note):'')+'</div><div class="row">'+(incoming?'<button class="btn" data-rel-accept="'+esc(r.id)+'" data-rel-peer="'+esc(r.source_id)+'" data-rel-actor="'+esc(r.target_id)+'">'+L('Accept')+'</button>':'')+(r.status!=='BLOCKED'?'<button class="btn g" data-rel-block="'+esc(r.id)+'" data-rel-actor="'+esc(r.source_id)+'" data-rel-peer="'+esc(r.target_id)+'">'+L('Block')+'</button>':'')+'<button class="btn d" data-rel-delete="'+esc(r.id)+'">'+L('Remove')+'</button></div></div>'}).join('');
  var entityOptions=es.map(function(e){return '<option value="'+esc(e.id)+'">'+esc(e.name)+' · '+esc(e.lifecycle)+'</option>'}).join('');
  return '<h1>'+L('Relationship Center')+'</h1><p class="mu sm">'+L('Create and manage explicit relationships between your entities. Pending requests require acceptance.')+'</p>'+
    (!tok()?'<div class="card"><h3 aria-level="2">'+L('Sign in required')+'</h3><p class="sm mu">'+L('Sign in to synchronize and manage relationships in your account.')+'</p><button class="btn" id="rel-sign">'+L('Sign in')+'</button></div>':'')+
    (relState.error&&relState.error!=='auth'?'<div class="note">'+L('Could not load relationships: ')+esc(relState.error)+'</div>':'')+
    '<div class="grid"><div class="stat"><b>'+accepted.length+'</b><span>'+L('Accepted links')+'</span></div><div class="stat"><b>'+pending.length+'</b><span>'+L('Pending requests')+'</span></div></div>'+
    '<div class="card"><div class="row"><h3 aria-level="2" style="margin:0">'+L('Relationship graph')+'</h3><span class="sp"></span><button class="btn g" id="rel-refresh">'+L('Refresh')+'</button></div><svg viewBox="0 0 '+W+' '+H+'" width="100%" role="group" aria-label="Entity relationship graph">'+edges+circles+'</svg><div class="sm mu">'+L('Only accepted relationships are drawn. Showing up to 18 local entities.')+'</div></div>'+
    '<div class="card"><h3 aria-level="2">'+L('Create relationship request')+'</h3>'+(es.length<2?'<div class="note">'+L('Create at least two entities first.')+'</div>':'<label>'+L('From entity')+'</label><select id="rel-from">'+entityOptions+'</select><label>'+L('To entity')+'</label><select id="rel-to">'+entityOptions+'</select><label>'+L('Relationship type')+'</label><select id="rel-type">'+REL_TYPES.map(function(t){return '<option value="'+t+'">'+esc(relTypeLabel(t))+'</option>'}).join('')+'</select><label>'+L('Note (optional)')+'</label><input id="rel-note" maxlength="240" placeholder="'+L('Why should these entities connect?')+'"><div class="row" style="margin-top:10px"><button class="btn" id="rel-create">'+L('Send request')+'</button><span class="sm mu" id="rel-status"></span></div>')+'</div>'+
    '<div class="card"><h3 aria-level="2">'+L('Requests and relationships')+'</h3>'+(relState.loading?'<div class="note">'+L('Loading…')+'</div>':cards||'<div class="note">'+L('No relationships yet. Create the first request above.')+'</div>')+'</div>';
}
function bindRelations(){
  if($('#rel-sign'))$('#rel-sign').onclick=function(){window.AethonAuth&&window.AethonAuth.open()};
  if($('#rel-refresh'))$('#rel-refresh').onclick=async function(){await relLoad();render()};
  if($('#rel-create'))$('#rel-create').onclick=async function(){var actor=$('#rel-from').value,peer=$('#rel-to').value,st=$('#rel-status');if(!actor||!peer||actor===peer){st.textContent=L('Choose two different entities.');return}var b=$('#rel-create');b.disabled=true;st.textContent=L('Sending…');try{var r=await fetch('/api/relations',{method:'POST',headers:hdr(),body:JSON.stringify({action:'create',actor:actor,peer:peer,type:$('#rel-type').value,note:$('#rel-note').value})});var d=await r.json();if(!r.ok)throw new Error(d.error||'request_failed');audit(actor,'relationship','requested '+$('#rel-type').value+' relationship with '+relName(peer));await relLoad();render();toast(L('Relationship request saved.'))}catch(e){st.textContent=String(e.message||'error');b.disabled=false}};
  document.querySelectorAll('[data-rel-accept]').forEach(function(b){b.onclick=async function(){await relAction({action:'accept',actor:b.dataset.relActor,peer:b.dataset.relPeer},b)}});
  document.querySelectorAll('[data-rel-block]').forEach(function(b){b.onclick=function(){armPress(b,'relblock:'+b.dataset.relPeer,L('Press again to block this relationship'),function(){relAction({action:'block',actor:b.dataset.relActor,peer:b.dataset.relPeer},b)})}});
  document.querySelectorAll('[data-rel-delete]').forEach(function(b){b.onclick=function(){armPress(b,'reldel:'+b.dataset.relDelete,L('Press again to remove this relationship'),async function(){try{var r=await fetch('/api/relations',{method:'DELETE',headers:hdr(),body:JSON.stringify({id:b.dataset.relDelete})});var d=await r.json();if(!r.ok)throw new Error(d.error||'request_failed');await relLoad();render()}catch(e){toast(String(e.message||'error'))}})}});
}
async function relAction(payload,button){button.disabled=true;try{var r=await fetch('/api/relations',{method:'POST',headers:hdr(),body:JSON.stringify(payload)});var d=await r.json();if(!r.ok)throw new Error(d.error||'request_failed');await relLoad();render()}catch(e){button.disabled=false;toast(String(e.message||'error'))}}
async function openRelations(){await relLoad();render()}

/* ---------- entity messages (v0.25) ---------- */
var msgState={entity:'',items:[],relations:[],loading:false,error:''};
function msgEntityName(id){var e=DB.entities[id];return e?e.name:id}
async function msgLoad(){
  if(!tok()){msgState.items=[];msgState.error='auth';return}
  if(!msgState.entity){var es=list();msgState.entity=es.length?es[0].id:''}
  if(!msgState.entity){msgState.items=[];return}
  msgState.loading=true;msgState.error='';
  try{var r=await fetch('/api/messages?entity='+encodeURIComponent(msgState.entity),{headers:hdr()});var d=await r.json();if(!r.ok)throw new Error(d.error||'request_failed');msgState.items=Array.isArray(d.messages)?d.messages:[];
    var rr=await fetch('/api/relations',{headers:hdr()});var rd=await rr.json();if(!rr.ok)throw new Error(rd.error||'relations_failed');msgState.relations=(rd.relations||[]).filter(function(x){return x.status==='ACCEPTED'&&(x.source_id===msgState.entity||x.target_id===msgState.entity)});
  }catch(e){msgState.error=String(e.message||'network')}
  msgState.loading=false;
}
function vMessages(){
  var es=list(),opts=es.map(function(e){return '<option value="'+esc(e.id)+'" '+(e.id===msgState.entity?'selected':'')+'>'+esc(e.name)+'</option>'}).join('');
  var rels=msgState.relations.map(function(r){return r.source_id===msgState.entity?r.target_id:r.source_id}).filter(function(x,i,a){return a.indexOf(x)===i});
  var peerOpts=rels.map(function(id){return '<option value="'+esc(id)+'">'+esc(msgEntityName(id))+'</option>'}).join('');
  var rows=msgState.items.map(function(m){var incoming=m.recipient_id===msgState.entity,unread=incoming&&!m.read_at;return '<div class="card"><div class="row"><b>'+esc(incoming?msgEntityName(m.sender_id):L('You / ')+msgEntityName(m.sender_id))+'</b><span class="sp"></span><span class="sm mu">'+new Date(m.created_at).toLocaleString()+'</span></div><p style="white-space:pre-wrap;overflow-wrap:anywhere">'+esc(m.body)+'</p><div class="row"><span class="pill '+(unread?'s-ACTIVE':'')+'">'+(unread?L('Unread'):L('Read / sent'))+'</span>'+(unread?'<button class="btn g" data-msg-read="'+esc(m.id)+'">'+L('Read')+'</button>':'')+'</div></div>'}).join('');
  return '<h1>'+L('Entity Messages')+'</h1><p class="mu sm">'+L('Private messages between your entities with an accepted relationship.')+'</p>'+
    (!tok()?'<div class="card"><h3 aria-level="2">'+L('Sign in required')+'</h3><button class="btn" id="msg-sign">'+L('Sign in')+'</button></div>':'')+
    (msgState.error&&msgState.error!=='auth'?'<div class="note">'+L('Could not load messages: ')+esc(msgState.error)+'</div>':'')+
    '<div class="card"><label>'+L('Mailbox entity')+'</label><select id="msg-entity">'+opts+'</select><div class="row" style="margin-top:9px"><button class="btn g" id="msg-refresh">'+L('Refresh')+'</button><span class="sp"></span><span class="sm mu">'+msgState.items.length+' '+L('messages')+'</span></div></div>'+
    '<div class="card"><h3 aria-level="2">'+L('Compose message')+'</h3>'+(rels.length?'<label>'+L('Send from')+'</label><select id="msg-peer">'+peerOpts+'</select><label>'+L('Message')+'</label><textarea id="msg-body" maxlength="2000" rows="3" placeholder="'+L('Write a message…')+'"></textarea><div class="row" style="margin-top:9px"><button class="btn" id="msg-send">'+L('Send message')+'</button><span class="sm mu" id="msg-status"></span></div>':'<div class="note">'+L('No accepted relationships for this entity. Create and accept a relationship first.')+'</div>')+'</div>'+
    '<h3 aria-level="2">'+L('Conversation history')+'</h3>'+(msgState.loading?'<div class="note">'+L('Loading…')+'</div>':rows||'<div class="note">'+L('No messages yet.')+'</div>');
}
function bindMessages(){
  if($('#msg-sign'))$('#msg-sign').onclick=function(){window.AethonAuth&&window.AethonAuth.open()};
  if($('#msg-entity'))$('#msg-entity').onchange=async function(){msgState.entity=this.value;await msgLoad();render()};
  if($('#msg-refresh'))$('#msg-refresh').onclick=async function(){await msgLoad();render()};
  if($('#msg-send'))$('#msg-send').onclick=async function(){var b=$('#msg-send'),st=$('#msg-status'),peer=$('#msg-peer').value,body=$('#msg-body').value;b.disabled=true;st.textContent=L('Sending…');try{var r=await fetch('/api/messages',{method:'POST',headers:hdr(),body:JSON.stringify({sender:msgState.entity,recipient:peer,body:body})});var d=await r.json();if(!r.ok)throw new Error(d.error||'send_failed');await msgLoad();render();toast(L('Message sent.'))}catch(e){st.textContent=String(e.message||'error');b.disabled=false}};
  document.querySelectorAll('[data-msg-read]').forEach(function(b){b.onclick=async function(){b.disabled=true;try{var r=await fetch('/api/messages',{method:'POST',headers:hdr(),body:JSON.stringify({action:'read',entity:msgState.entity,message_ids:[b.dataset.msgRead]})});var d=await r.json();if(!r.ok)throw new Error(d.error||'read_failed');await msgLoad();render()}catch(e){b.disabled=false;toast(String(e.message||'error'))}}});
}

/* ---------- governance center (v0.27) ---------- */
var govState={reports:[],appeals:[],loading:false,error:''};
async function govLoad(){if(!tok()){govState.reports=[];govState.appeals=[];govState.error='auth';return}govState.loading=true;govState.error='';try{var r=await fetch('/api/governance',{headers:hdr()}),d=await r.json();if(!r.ok)throw new Error(d.error||'request_failed');govState.reports=Array.isArray(d.reports)?d.reports:[];govState.appeals=Array.isArray(d.appeals)?d.appeals:[]}catch(e){govState.error=String(e.message||'network')}govState.loading=false}
function govName(id){var e=DB.entities[id];return e?e.name:id}
function vGovernance(){var es=list(),opts=es.map(function(e){return '<option value="'+esc(e.id)+'">'+esc(e.name)+'</option>'}).join('');var rows=govState.reports.map(function(x){return '<div class="card"><div class="row"><b>'+esc(govName(x.subject_id))+'</b><span class="sp"></span><span class="pill">'+esc(stT(x.status))+'</span></div><div class="sm mu">'+esc(x.category)+' · '+new Date(x.created_at).toLocaleString()+'</div><p>'+esc(x.details)+'</p>'+(x.resolution?'<div class="note">'+esc(x.resolution)+'</div>':'')+(x.status==='OPEN'||x.status==='UNDER_REVIEW'?'<label>'+L('Human review note')+'</label><input data-gov-note="'+esc(x.id)+'" maxlength="1000" placeholder="'+L('Explain the decision…')+'"><div class="row" style="margin-top:8px"><button class="btn g" data-gov-action="resolve" data-gov-id="'+esc(x.id)+'">'+L('Resolve')+'</button><button class="btn g" data-gov-action="dismiss" data-gov-id="'+esc(x.id)+'">'+L('Dismiss')+'</button></div>':(x.status==='RESOLVED'||x.status==='DISMISSED'?'<label>'+L('Appeal details')+'</label><textarea data-gov-appeal-note="'+esc(x.id)+'" maxlength="1500" rows="2"></textarea><button class="btn g" data-gov-appeal="'+esc(x.id)+'" data-gov-subject="'+esc(x.subject_id)+'">'+L('Submit appeal as subject')+'</button>':''))+'</div>'}).join('');return '<h1>'+L('Governance Center')+'</h1><p class="mu sm">'+L('Reports, appeals and explicit human review. No entity is automatically punished.')+'</p>'+(govState.error&&govState.error!=='auth'?'<div class="note">'+esc(govState.error)+'</div>':'')+(!tok()?'<div class="card"><h3 aria-level="2">'+L('Sign in required')+'</h3><button class="btn" id="gov-sign">'+L('Sign in')+'</button></div>':'')+'<div class="card"><h3 aria-level="2">'+L('Submit a report')+'</h3>'+(es.length<2?'<div class="note">'+L('Create at least two entities first.')+'</div>':'<label>'+L('Reporting entity')+'</label><select id="gov-reporter">'+opts+'</select><label>'+L('Reported entity')+'</label><select id="gov-subject">'+opts+'</select><label>'+L('Category')+'</label><select id="gov-category"><option value="spam">Spam</option><option value="harassment">Harassment</option><option value="impersonation">Impersonation</option><option value="unsafe_behavior">Unsafe behavior</option><option value="fraud">Fraud</option><option value="other">Other</option></select><label>'+L('Details (10–1500 characters)')+'</label><textarea id="gov-details" maxlength="1500" rows="3"></textarea><button class="btn" id="gov-submit" style="margin-top:8px">'+L('Submit report')+'</button>')+'</div><div class="row"><h3 aria-level="2">'+L('Reports and review')+'</h3><span class="sp"></span><button class="btn g" id="gov-refresh">'+L('Refresh')+'</button></div>'+(govState.loading?'<div class="note">Loading…</div>':rows||'<div class="note">'+L('No reports yet.')+'</div>')+'<div class="card"><h3 aria-level="2">'+L('Appeals')+'</h3>'+(govState.appeals.map(function(a){return '<div class="sm">'+esc(a.report_id)+' · '+esc(a.status)+' · '+esc(a.details)+'</div>'}).join('')||'<span class="mu sm">'+L('No appeals yet.')+'</span>')+'</div>'}
function bindGovernance(){if($('#gov-sign'))$('#gov-sign').onclick=function(){window.AethonAuth&&window.AethonAuth.open()};if($('#gov-refresh'))$('#gov-refresh').onclick=async function(){await govLoad();render()};if($('#gov-submit'))$('#gov-submit').onclick=async function(){var b=$('#gov-submit');b.disabled=true;try{var r=await fetch('/api/governance',{method:'POST',headers:hdr(),body:JSON.stringify({action:'report',reporter:$('#gov-reporter').value,subject:$('#gov-subject').value,category:$('#gov-category').value,details:$('#gov-details').value})}),d=await r.json();if(!r.ok)throw new Error(d.error||'report_failed');await govLoad();render();toast(L('Report submitted for human review.'))}catch(e){toast(String(e.message||'error'));b.disabled=false}};document.querySelectorAll('[data-gov-action]').forEach(function(b){b.onclick=async function(){var id=b.dataset.govId,n=document.querySelector('[data-gov-note="'+id+'"]'),note=n&&n.value;if(!note||note.trim().length<5){toast(L('Enter a review note first.'));return}armPress(b,'gov:'+b.dataset.govAction+':'+id,L('Press again to record this review decision'),async function(){b.disabled=true;try{var r=await fetch('/api/governance',{method:'POST',headers:hdr(),body:JSON.stringify({action:b.dataset.govAction,report_id:id,resolution:note})}),d=await r.json();if(!r.ok)throw new Error(d.error||'review_failed');await govLoad();render()}catch(e){toast(String(e.message||'error'));b.disabled=false}})}});document.querySelectorAll('[data-gov-appeal]').forEach(function(b){b.onclick=async function(){var id=b.dataset.govAppeal,n=document.querySelector('[data-gov-appeal-note=\"'+id+'\"]');if(!n||n.value.trim().length<10){toast(L('Appeal must contain at least 10 characters.'));return}b.disabled=true;try{var r=await fetch('/api/governance',{method:'POST',headers:hdr(),body:JSON.stringify({action:'appeal',report_id:id,appellant:b.dataset.govSubject,details:n.value})}),d=await r.json();if(!r.ok)throw new Error(d.error||'appeal_failed');await govLoad();render();toast(L('Appeal submitted.'))}catch(e){toast(String(e.message||'error'));b.disabled=false}}})}

/* ---------- device access (notifications, durable storage, network) ---------- */
var PS={n:'default',st:'unknown'};
function isAnd(){try{return !!(window.Capacitor&&window.Capacitor.isNativePlatform&&window.Capacitor.isNativePlatform())}catch(e){return false}}
function LN(){return window.Capacitor&&window.Capacitor.Plugins&&window.Capacitor.Plugins.LocalNotifications}
async function permRead(){
  try{if(isAnd()&&LN()){var r=await LN().checkPermissions();PS.n=r.display==='granted'?'granted':r.display==='denied'?'denied':'default'}
  else PS.n=window.Notification?Notification.permission:'unsupported'}catch(e){PS.n='unsupported'}
  try{PS.st=navigator.storage&&navigator.storage.persisted?(await navigator.storage.persisted()?'granted':'default'):'unsupported'}catch(e){PS.st='unsupported'}
  if(isAnd()||window.aethonDesktop&&window.aethonDesktop.info)PS.st='granted'; /* app storage is private and permanent */
}
async function permAsk(k){
  try{if(k==='n'){if(isAnd()&&LN())await LN().requestPermissions();else if(window.Notification)await Notification.requestPermission()}
  else if(k==='st'&&navigator.storage&&navigator.storage.persist)await navigator.storage.persist()}catch(e){}
  await permRead();if(location.hash==='#/about')render()
}
function permSettings(){
  if(window.eonAndroid&&window.eonAndroid.openSettings){window.eonAndroid.openSettings();return}
  if(window.aethonDesktop&&window.aethonDesktop.openSettings){window.aethonDesktop.openSettings();return}
  toast(L('Open your browser site settings for this page and allow Notifications.'))
}
async function notify(title,body,force){
  await permRead();
  /* The moment of use: if the dialog was never answered, ask it here instead of dropping the notification and
     leaving the person to find a screen. A permanent refusal is not asked again; notify() just stays quiet. */
  if(PS.n==='default'){
    try{
      if(isAnd()&&LN()){var rq=await LN().requestPermissions();PS.n=rq&&rq.display==='granted'?'granted':(rq&&rq.display==='denied'?'denied':'default')}
      else if(window.Notification){PS.n=await Notification.requestPermission()}
    }catch(e){}
  }
  if(PS.n!=='granted')return false;
  if(!force&&!document.hidden&&document.hasFocus())return false;
  try{if(isAnd()&&LN())await LN().schedule({notifications:[{id:Math.floor(Math.random()*2e9),title:title,body:body}]});else new Notification(title,{body:body,icon:'icon-192.png'});return true}catch(e){return false}
}
/* ---------- backup and restore (v0.39) ---------- */
var BK_MAX=20*1024*1024,BK_ID=/^eon_[0-9a-f]{10}$/;
function vBackup(){
  var n=Object.keys(DB.entities).length;
  return '<div class="card" id="bk"><h3 aria-level="2">'+L('Backup and restore')+'</h3>'+
   '<div class="mu sm">'+L('Save all your entities, squads and activity log to one file, or restore them from one. Restoring only merges: it never deletes what is already here and keeps the newer copy of an entity.')+'</div>'+
   '<label class="sm" style="display:flex;gap:8px;align-items:center;margin:10px 0"><input type="checkbox" id="bkK"> '+L('Include private keys (keep the file secret)')+'</label>'+
   '<div class="sm mu" id="bkL" style="margin-bottom:8px">'+L('Last backup: ')+bkLast()+'</div>'+
   '<div class="row"><button class="btn" id="bkX"'+(n?'':' disabled')+'>'+L('Export backup')+'</button><button class="btn g" id="bkI">'+L('Restore from file')+'</button><button class="btn g" id="bkA"'+(DB.audit.length?'':' disabled')+'>'+L('Activity log (CSV)')+'</button></div>'+
   '<input type="file" id="bkF" accept=".json,application/json" hidden></div>'
}
function bkLast(){var t=0;try{t=Number(localStorage.getItem('eon_lastbk'))||0}catch(e){}return t?new Date(t).toLocaleDateString():L('never')}
function csvCell(v){v=String(v==null?'':v);if(/^[=+\-@\t\r]/.test(v))v="'"+v;return '"'+v.replace(/"/g,'""')+'"'}
function dlText(name,text,type){var a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+text],{type:type}));a.download=name.replace(/[^\w.-]+/g,'_');a.click();setTimeout(function(){URL.revokeObjectURL(a.href)},4000)}
function bkArr(v){return Array.isArray(v)}
function bkObj(v){return !!v&&typeof v==='object'&&!Array.isArray(v)}
function bkClean(e,id){
  if(!bkObj(e)||e.id!==id||typeof e.name!=='string'||!e.name||e.name.length>80||typeof e.lifecycle!=='string')return null;
  if(!bkObj(e.genome)||!bkObj(e.perms)||!bkObj(e.limits)||!bkObj(e.pub)||typeof e.created!=='number')return null;
  var ok=['mem','chat','proposals','traits','skills','goals'].every(function(k){return bkArr(e[k])});
  return ok?JSON.parse(JSON.stringify(e)):null
}
function bkRestore(d){
  if(!bkObj(d)||d.format!=='eon-backup'||d.version!==1||!bkObj(d.entities))return {err:L('This is not an EON backup file.')};
  var ids=Object.keys(d.entities);
  if(ids.length>500)return {err:L('Too many entities in this file.')};
  var r={added:0,updated:0,skipped:0,keys:0,squads:0},ks=keys(),now=Date.now();
  ids.forEach(function(id){
    var e=BK_ID.test(id)?bkClean(d.entities[id],id):null;
    if(!e){r.skipped++;return}
    var loc=DB.entities[id];
    if(loc&&(e.upd||e.created||0)<=(loc.upd||loc.created||0)){r.skipped++;return}
    e.upd=now;DB.entities[id]=e;SIGS[id]=undefined;delete DB.tomb[id];
    if(loc)r.updated++;else r.added++
  });
  if(bkObj(d.keys))Object.keys(d.keys).forEach(function(id){
    var k=d.keys[id];if(BK_ID.test(id)&&!ks[id]&&bkObj(k)&&typeof k.kty==='string'){ks[id]=JSON.parse(JSON.stringify(k));r.keys++}
  });
  if(r.keys)saveKeys(ks);
  if(bkObj(d.squads)){var sk=Object.keys(d.squads).slice(0,200);sk.forEach(function(id){
    if(/^[\w-]{1,40}$/.test(id)&&!DB.squads[id]&&bkObj(d.squads[id])){DB.squads[id]=JSON.parse(JSON.stringify(d.squads[id]));r.squads++}
  });if(r.squads)DB.squpd=now}
  if(bkArr(d.audit)){var seen={};DB.audit.forEach(function(x){seen[x.ts+(x.t||'')]=1});
    d.audit.slice(0,400).forEach(function(x){if(bkObj(x)&&typeof x.ts==='number'&&typeof x.e==='string'&&typeof x.k==='string'&&typeof x.t==='string'&&!seen[x.ts+x.t]){DB.audit.push({ts:x.ts,e:x.e.slice(0,40),k:x.k.slice(0,24),t:x.t.slice(0,300)})}});
    DB.audit.sort(function(a,b){return b.ts-a.ts});if(DB.audit.length>400)DB.audit.length=400}
  save();return r
}
function bkBind(){
  var g=function(i){return document.getElementById(i)};
  if(g('bkX'))g('bkX').onclick=function(){
    var o={format:'eon-backup',version:1,app:VER,exported:new Date().toISOString(),entities:DB.entities,squads:DB.squads,audit:DB.audit.slice(0,400)};
    if(g('bkK')&&g('bkK').checked)o.keys=keys();
    dl('eon-backup-'+o.exported.slice(0,10)+'.json',o);try{localStorage.setItem('eon_lastbk',String(Date.now()))}catch(x){}if(g('bkL'))g('bkL').textContent=L('Last backup: ')+bkLast();toast(L('Backup saved.'))
  };
  if(g('bkA'))g('bkA').onclick=function(){
    var rows=[['time','entity','kind','text']].concat(DB.audit.map(function(a){var e=DB.entities[a.e];return [new Date(a.ts).toISOString(),e?e.name:a.e,a.k,a.t]}));
    dlText('eon-activity-'+new Date().toISOString().slice(0,10)+'.csv',rows.map(function(r){return r.map(csvCell).join(',')}).join('\r\n'),'text/csv')
  };
  if(g('bkI')&&g('bkF')){
    g('bkI').onclick=function(){g('bkF').click()};
    g('bkF').onchange=function(){
      var f=g('bkF').files&&g('bkF').files[0];g('bkF').value='';if(!f)return;
      if(f.size>BK_MAX){toast(L('File is too large.'));return}
      f.text().then(function(t){var d;try{d=JSON.parse(t)}catch(e){toast(L('Not a valid JSON file.'));return}
        var r=bkRestore(d);if(r.err){toast(r.err);return}
        toast(L('Restored: ')+isoV(r.added)+L(' new, ')+isoV(r.updated)+L(' updated, ')+isoV(r.skipped)+L(' skipped'));render()
      }).catch(function(){toast(L('Could not read the file.'))})
    }
  }
}
function vPerm(){
  var n=PS.n,chip=function(on,t){return '<span class="pill" style="color:var(--'+(on?'ok':'mu')+')">'+t+'</span>'};
  var nb=n==='granted'?'<button class="btn g" id="pT">'+L('Send test')+'</button>':n==='denied'?'<button class="btn g" id="pS">'+L('Open settings')+'</button><button class="btn g" id="pN">'+L('Retry')+'</button>':n==='unsupported'?'':'<button class="btn" id="pN">'+L('Allow')+'</button>';
  var stb=PS.st==='default'?'<button class="btn" id="pK">'+L('Keep my data')+'</button>':'';
  var net=navigator.onLine;
  var row=function(a,b,c,d){return '<div class="tg"><div><b class="sm">'+a+'</b><div class="mu sm">'+b+'</div></div><div class="row" style="gap:8px;align-items:center">'+c+d+'</div></div>'};
  return '<div class="card" id="dp"><h3 aria-level="2">'+L('Device access')+'</h3>'+
   row(L('Notifications'),L('Optional. Tells you when an entity proposal needs your approval while the app is in the background.'),chip(n==='granted',n==='granted'?L('ON'):n==='denied'?L('OFF (blocked)'):n==='unsupported'?L('not available'):L('OFF')),nb)+
   row(L('Keep data on this device'),L('Stops the system from clearing your entities and keys when space is low.'),chip(PS.st==='granted',PS.st==='granted'?L('ON'):PS.st==='unsupported'?L('not available'):L('OFF')),stb)+
   row(L('Network'),L('Needed only for the AI brain, sync and marketplace. Everything else works offline.'),chip(net,net?L('ON'):L('OFFLINE')),'')+
   row(L('Files'),L('Backups use the system file picker. No permission is needed.'),chip(true,L('no permission needed')),'')+pxRows()+'</div>'
}
function bindPerm(){
  var g=function(i){return document.getElementById(i)};
  if(g('pN'))g('pN').onclick=function(){permAsk('n')};if(g('pK'))g('pK').onclick=function(){permAsk('st')};if(g('pS'))g('pS').onclick=permSettings;
  if(g('pT'))g('pT').onclick=async function(){var ok=await notify('EON',L('Notifications are working.'),true);toast(ok?L('Sent.'):L('Could not send. Check settings.'))};
  permRead().then(function(){var o=PS.n+'|'+PS.st;if(o!==bindPerm.o&&location.hash==='#/about'){bindPerm.o=o;render()}})
}
window.addEventListener('online',function(){if(location.hash==='#/about')render()});window.addEventListener('offline',function(){if(location.hash==='#/about')render()});

/* ---------- extra device permissions (web: camera, mic, location; app: the full Android/desktop list) ---------- */
var PX={};
var XD=[['camera',['Camera'],['Asked for only when you use it. Nothing opens it in the background.'],'web'],
 ['mic',['Microphone'],['Asked for only when you record. Nothing listens in the background.'],'web'],
 ['geo',['Location'],['Reads your position only when you ask for it. Never in the background.'],'web']];
function isDesk(){return !!(window.aethonDesktop&&window.aethonDesktop.permStatus)}
async function pxRead(){
  var m={};
  try{
    if(window.eonAndroid&&window.eonAndroid.status){m=JSON.parse(window.eonAndroid.status())}
    else if(isDesk()){m=await window.aethonDesktop.permStatus()}
    else if(navigator.permissions){
      var q=[['camera','camera'],['mic','microphone'],['geo','geolocation']];
      for(var i=0;i<q.length;i++){try{var r=await navigator.permissions.query({name:q[i][1]});m[q[i][0]]=r.state==='prompt'?'default':r.state}catch(e){m[q[i][0]]='default'}}
    }
  }catch(e){}
  PX=m
}
async function pxAsk(id){
  try{
    if(window.eonAndroid&&window.eonAndroid.request){window.eonAndroid.request(id);await new Promise(function(r){setTimeout(r,1500)})}
    else if(isDesk()){await window.aethonDesktop.permRequest(id)}
    else if(id==='camera'||id==='mic'){var st=await navigator.mediaDevices.getUserMedia(id==='camera'?{video:true}:{audio:true});st.getTracks().forEach(function(t){t.stop()})}
    else if(id==='geo'){await new Promise(function(res){navigator.geolocation.getCurrentPosition(res,res,{timeout:8000})})}
  }catch(e){}
  await pxRead();if(location.hash==='#/about')render()
}
function pxOpen(id){
  if(window.eonAndroid&&window.eonAndroid.open){window.eonAndroid.open(id);return}
  if(isDesk()&&window.aethonDesktop.openSettings){window.aethonDesktop.openSettings(id);return}
  toast(L('Open your browser site settings for this page and change it there.'))
}
function pxRows(){
  var app=!!(window.eonAndroid||isDesk());
  var rows=XD.filter(function(d){return d[3]==='web'||(d[3]==='and'&&!!window.eonAndroid)});
  /* In the app the shell is the authority on what the app can do: a row for a capability it does not declare
     would be a button that cannot raise a dialog, which is the noise he asked us to stop. Camera, microphone
     and location are gone from the Android manifest, so they have no row there; the browser and the desktop
     still show them, because there they are real. */
  if(window.eonAndroid)rows=rows.filter(function(d){return Object.prototype.hasOwnProperty.call(PX,d[0])});
  return rows.map(function(d){
    var st=PX[d[0]]||'default';
    var chip='<span class="pill" style="color:var(--'+(st==='granted'?'ok':'mu')+')">'+(st==='granted'?L('ON'):st==='denied'?L('OFF (blocked)'):L('OFF'))+'</span>';
    var b=st==='granted'?'<button class="btn g" data-px="open:'+d[0]+'">'+L('Settings')+'</button>':
      (
      st==='denied'?'<button class="btn g" data-px="open:'+d[0]+'">'+L('Open settings')+'</button><button class="btn g" data-px="ask:'+d[0]+'">'+L('Retry')+'</button>':
      '<button class="btn" data-px="ask:'+d[0]+'">'+L('Allow')+'</button>');
    return '<div class="tg"><div><b class="sm">'+L(d[1][0])+'</b><div class="mu sm">'+L(d[2][0])+'</div></div><div class="row" style="gap:8px;align-items:center">'+chip+b+'</div></div>'}).join('')
}
function pxBind(){
  document.querySelectorAll('[data-px]').forEach(function(b){b.onclick=function(){var a=b.dataset.px.split(':');if(a[0]==='ask')pxAsk(a[1]);else pxOpen(a[1])}});
  pxRead().then(function(){var o=JSON.stringify(PX);if(o!==pxBind.o&&location.hash==='#/about'){pxBind.o=o;render()}})
}
document.addEventListener('visibilitychange',function(){if(!document.hidden&&location.hash==='#/about'){pxRead().then(function(){render()})}});
/* ---------- cross-server federation interaction center (v0.35) ---------- */
var fedState={entity:'',profiles:[],connections:[],outgoing:[],messages:[],loading:false,error:''};
function fedB64u(bytes){var a=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes),s='';a.forEach(function(x){s+=String.fromCharCode(x)});return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'')}
function fedCanonical(v){if(v===null||typeof v!=='object')return JSON.stringify(v);if(Array.isArray(v))return '['+v.map(fedCanonical).join(',')+']';return '{'+Object.keys(v).sort().map(function(k){return JSON.stringify(k)+':'+fedCanonical(v[k])}).join(',')+'}'}
async function fedHexDigest(text){var h=await crypto.subtle.digest('SHA-256',ENC.encode(text));return Array.from(new Uint8Array(h),function(x){return x.toString(16).padStart(2,'0')}).join('')}
async function fedLoad(){if(!tok()){fedState.profiles=[];fedState.connections=[];fedState.error='auth';return}fedState.loading=true;fedState.error='';try{var pr=await fetch('/api/federation',{headers:hdr()}),pd=await pr.json();if(!pr.ok)throw new Error(pd.error||'profiles_failed');fedState.profiles=pd.profiles||[];if(!fedState.entity){var es=list();fedState.entity=es.length?es[0].id:''}if(fedState.entity){var cr=await fetch('/api/federation/remote-connections?entity_id='+encodeURIComponent(fedState.entity),{headers:hdr()}),cd=await cr.json();if(!cr.ok&&cr.error!=='verified_profile_not_found')throw new Error(cd.error||'inbox_failed');fedState.connections=cd.connections||[];var or=await fetch('/api/federation/outgoing-connections?entity_id='+encodeURIComponent(fedState.entity),{headers:hdr()}),od=await or.json();if(!or.ok&&od.error!=='verified_profile_not_found')throw new Error(od.error||'outgoing_failed');fedState.outgoing=od.connections||[];var mr=await fetch('/api/federation/messages?entity_id='+encodeURIComponent(fedState.entity),{headers:hdr()}),md=await mr.json();if(!mr.ok&&md.error!=='profile_not_found')throw new Error(md.error||'federated_messages_failed');fedState.messages=md.messages||[]}else{fedState.connections=[];fedState.outgoing=[];fedState.messages=[]}}catch(e){fedState.error=String(e.message||'network')}fedState.loading=false}
async function fedPublishAndVerify(entityId){var e=DB.entities[entityId];if(!e||e.alg!=='Ed25519'||!e.pub||!e.pub.x)throw new Error('Ed25519 identity required');var pub=e.pub.x;var r=await fetch('/api/federation',{method:'POST',headers:hdr(),body:JSON.stringify({action:'publish',entity_id:entityId,display_name:e.name,public_key:pub})}),d=await r.json();if(!r.ok)throw new Error(d.error||'publish_failed');var c=await fetch('/api/federation',{method:'PUT',headers:hdr(),body:JSON.stringify({action:'challenge',public_id:d.public_id})}),ch=await c.json();if(!c.ok)throw new Error(ch.error||'challenge_failed');var sig=await sign(entityId,ch.signing_message);var v=await fetch('/api/federation',{method:'PUT',headers:hdr(),body:JSON.stringify({action:'verify',public_id:d.public_id,challenge_id:ch.challenge_id,signature:sig.replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'')})}),vd=await v.json();if(!v.ok)throw new Error(vd.error||'verify_failed');return d.public_id}
async function fedSendDecision(row,status){var e=DB.entities[fedState.entity];if(!e||e.alg!=='Ed25519')throw new Error('Ed25519 identity required');if(!row.remote_origin)throw new Error('remote_node_origin_missing_republish_sender_profile');var profile=fedState.profiles.find(function(x){return x.entity_id===fedState.entity});if(!profile)throw new Error('local_profile_missing');var payload={connection_id:row.remote_connection_id,initiator_public_id:row.initiator_public_id,recipient_public_id:row.recipient_public_id,node_origin:location.origin};var payloadText=fedCanonical(payload),timestamp=Date.now(),nonce=fedB64u(crypto.getRandomValues(new Uint8Array(24))),eventId=crypto.randomUUID(),eventType=status==='ACCEPTED'?'connection.accepted':'connection.rejected';var hash=await fedHexDigest(payloadText);var message='AETHON-FED/0.3\nPOST\n/api/federation/inbox\n'+profile.public_id+'\n'+timestamp+'\n'+nonce+'\n'+eventId+'\n'+eventType+'\n'+hash;var signature=await sign(fedState.entity,message);signature=signature.replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'');var envelope={sender_public_id:profile.public_id,event_id:eventId,event_type:eventType,timestamp:timestamp,nonce:nonce,payload:payload,signature:signature};var out=await fetch('/api/federation/outbox',{method:'POST',headers:hdr(),body:JSON.stringify({entity_id:fedState.entity,target_node:row.remote_origin,envelope:envelope})}),od=await out.json();if(!out.ok)throw new Error(od.error||'queue_response_failed');var upd=await fetch('/api/federation/remote-connections',{method:'POST',headers:hdr(),body:JSON.stringify({entity_id:fedState.entity,connection_id:row.remote_connection_id,status:status})}),ud=await upd.json();if(!upd.ok)throw new Error(ud.error||'local_decision_failed');return od}
async function fedSendRequest(){var entity=DB.entities[fedState.entity],profile=fedState.profiles.find(function(x){return x.entity_id===fedState.entity});if(!entity||entity.alg!=='Ed25519'||!profile)throw new Error('verified_local_identity_required');var target=$('#fed-target-node').value.trim().replace(/\/$/,''),recipient=$('#fed-target-id').value.trim();if(!/^https:\/\//i.test(target)||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(recipient))throw new Error('enter_valid_https_node_and_public_id');if(target===location.origin)throw new Error('remote_node_must_be_different');var connectionId=crypto.randomUUID(),eventId=crypto.randomUUID(),timestamp=Date.now(),nonce=fedB64u(crypto.getRandomValues(new Uint8Array(24))),payload={connection_id:connectionId,recipient_public_id:recipient,initiator_display_name:entity.name,node_origin:location.origin},hash=await fedHexDigest(fedCanonical(payload)),message='AETHON-FED/0.3\nPOST\n/api/federation/inbox\n'+profile.public_id+'\n'+timestamp+'\n'+nonce+'\n'+eventId+'\nconnection.requested\n'+hash,signature=await sign(fedState.entity,message);signature=signature.replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'');var envelope={sender_public_id:profile.public_id,event_id:eventId,event_type:'connection.requested',timestamp:timestamp,nonce:nonce,payload:payload,signature:signature};var r=await fetch('/api/federation/outgoing-connections',{method:'POST',headers:hdr(),body:JSON.stringify({entity_id:fedState.entity,target_node:target,recipient_public_id:recipient,connection_id:connectionId,display_name:entity.name,node_origin:location.origin,envelope:envelope})}),d=await r.json();if(!r.ok)throw new Error(d.error||'request_failed');return d}
function vFederation(){var es=list(),opts=es.map(function(e){return '<option value="'+esc(e.id)+'" '+(e.id===fedState.entity?'selected':'')+'>'+esc(e.name)+'</option>'}).join('');var profile=fedState.profiles.find(function(x){return x.entity_id===fedState.entity});var peers=[];fedState.connections.filter(function(x){return x.status==='ACCEPTED'&&x.remote_origin}).forEach(function(x){peers.push({id:x.initiator_public_id,origin:x.remote_origin,name:x.initiator_name||x.initiator_public_id})});fedState.outgoing.filter(function(x){return x.status==='ACCEPTED'&&x.target_origin}).forEach(function(x){if(!peers.some(function(p){return p.id===x.recipient_public_id}))peers.push({id:x.recipient_public_id,origin:x.target_origin,name:x.recipient_public_id})});var peerOpts=peers.map(function(p){return '<option value="'+esc(p.id)+'" data-origin="'+esc(p.origin)+'">'+esc(p.name)+'</option>'}).join('');var rows=fedState.connections.map(function(x){return '<div class="card"><div class="row"><b>'+esc(x.initiator_name||x.initiator_public_id)+'</b><span class="sp"></span><span class="pill">'+esc(stT(x.status))+'</span></div><div class="sm mu">'+esc(x.initiator_public_id)+' · '+new Date(x.created_at).toLocaleString()+'</div>'+(x.status==='PENDING'?'<div class="row" style="margin-top:10px"><button class="btn" data-fed-decision="ACCEPTED" data-fed-id="'+esc(x.remote_connection_id)+'">'+L('Accept')+'</button><button class="btn g" data-fed-decision="REJECTED" data-fed-id="'+esc(x.remote_connection_id)+'">'+L('Reject')+'</button></div>':'')+'</div>'}).join('');return '<h1>'+L('Federation inbox')+'</h1><p class="mu sm">'+L('Review signed connection requests from trusted remote nodes. Decisions are signed and queued for delivery.')+'</p>'+(!tok()?'<div class="card"><h3 aria-level="2">'+L('Sign in required')+'</h3><button class="btn" id="fed-sign">'+L('Sign in')+'</button></div>':'')+(fedState.error&&fedState.error!=='auth'?'<div class="note">'+esc(fedState.error)+'</div>':'')+'<div class="card"><label>'+L('Local entity')+'</label><select id="fed-entity">'+opts+'</select><div class="row" style="margin-top:10px"><button class="btn g" id="fed-refresh">'+L('Refresh')+'</button><span class="sp"></span><span class="sm mu">'+fedState.connections.length+' '+L('requests')+'</span></div><div class="divider"></div>'+(profile?'<div class="sm">'+L('Published identity')+': <code>'+esc(profile.public_id)+'</code></div>':'<div class="note">'+L('This entity has no published federation identity yet.')+'</div>')+'<button class="btn" id="fed-publish" '+(!fedState.entity?'disabled':'')+'>'+L('Publish and verify identity')+'</button></div><div class="card"><h3 aria-level="2">'+L('Encryption key vault')+'</h3><p class="sm mu">'+L('Create a non-exportable P-256 private key stored locally in this browser. The public key is registered and announced to accepted peers.')+'</p><button class="btn" id="fed-create-key" '+(!profile?'disabled':'')+'>'+L('Create and publish encryption key')+'</button></div><div class="card"><h3 aria-level="2">'+L('Send a connection request')+'</h3><label>'+L('Remote node HTTPS origin')+'</label><input id="fed-target-node" placeholder="https://node.example"><label>'+L('Remote public ID')+'</label><input id="fed-target-id" placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"><button class="btn" id="fed-request" '+(!profile?'disabled':'')+'>'+L('Sign and send request')+'</button></div><h3 aria-level="2">'+L('Outgoing requests')+'</h3>'+(fedState.outgoing.length?fedState.outgoing.map(function(x){return '<div class="card"><div class="row"><b>'+esc(x.recipient_public_id)+'</b><span class="sp"></span><span class="pill">'+esc(stT(x.status))+'</span></div><div class="sm mu">'+esc(x.target_origin)+' · '+new Date(x.created_at).toLocaleString()+'</div></div>'}).join(''):'<div class="note">'+L('No outgoing requests yet.')+'</div>')+'<h3 aria-level="2">'+L('Incoming remote requests')+'</h3>'+(fedState.loading?'<div class="note">'+L('Loading…')+'</div>':rows||'<div class="note">'+L('No incoming remote requests.')+'</div>')+'<div class="card"><h3 aria-level="2">'+L('Send a federated message')+'</h3><label>'+L('Connected remote entity')+'</label><select id="fed-message-peer">'+peerOpts+'</select><label>'+L('Message')+'</label><textarea id="fed-message-body" maxlength="2000" rows="3" placeholder="'+L('Write a message…')+'"></textarea><button class="btn" id="fed-message-send" '+(!peers.length?'disabled':'')+'>'+L('Sign and queue message')+'</button></div><h3 aria-level="2">'+L('Federated messages')+'</h3>'+(fedState.messages.length?fedState.messages.map(function(m){return '<div class="card"><div class="row"><b>'+esc(m.remote_name||m.remote_public_id)+'</b><span class="sp"></span><span class="pill">'+esc(stT(m.direction==='OUTBOUND'?(m.delivery_status||'QUEUED'):m.direction))+'</span></div><div class="sm mu">'+esc(m.remote_origin)+' · '+new Date(m.created_at).toLocaleString()+'</div><p>'+esc(m.body)+'</p></div>'}).join(''):'<div class="note">'+L('No federated messages yet.')+'</div>')+'<div class="note sm">'+L('Only Ed25519 identities are supported for cross-server signing. Remote nodes must be allowlisted and their signed event must include a valid HTTPS node_origin.')+'</div>'}
async function fedCreateEncryptionKey(){if(!window.AETHONE2E)throw new Error('crypto_module_unavailable');var profile=fedState.profiles.find(function(x){return x.entity_id===fedState.entity});if(!profile)throw new Error('verified_local_identity_required');var existing=await window.AETHONE2E.getVaultPublicKey(profile.public_id),created=existing||await window.AETHONE2E.createVaultKeyPair(profile.public_id);var reg=await fetch('/api/federation/encryption-keys',{method:'POST',headers:hdr(),body:JSON.stringify({entity_id:fedState.entity,public_jwk:created.publicJwk})}),rd=await reg.json();if(!reg.ok)throw new Error(rd.error||'key_registry_failed');var peers=[];fedState.connections.filter(function(x){return x.status==='ACCEPTED'&&x.remote_origin}).forEach(function(x){peers.push({id:x.initiator_public_id,origin:x.remote_origin})});fedState.outgoing.filter(function(x){return x.status==='ACCEPTED'&&x.target_origin}).forEach(function(x){if(!peers.some(function(p){return p.id===x.recipient_public_id}))peers.push({id:x.recipient_public_id,origin:x.target_origin})});var sent=0;for(var i=0;i<peers.length;i++){var payload={public_id:profile.public_id,public_jwk:created.publicJwk,node_origin:location.origin},eventId=crypto.randomUUID(),timestamp=Date.now(),nonce=fedB64u(crypto.getRandomValues(new Uint8Array(24))),hash=await fedHexDigest(fedCanonical(payload)),message='AETHON-FED/0.3\nPOST\n/api/federation/inbox\n'+profile.public_id+'\n'+timestamp+'\n'+nonce+'\n'+eventId+'\nencryption.key.published\n'+hash,signature=await sign(fedState.entity,message);signature=signature.replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'');var envelope={sender_public_id:profile.public_id,event_id:eventId,event_type:'encryption.key.published',timestamp:timestamp,nonce:nonce,payload:payload,signature:signature};var q=await fetch('/api/federation/outbox',{method:'POST',headers:hdr(),body:JSON.stringify({entity_id:fedState.entity,target_node:peers[i].origin,envelope:envelope})});if(q.ok)sent++;}return {fingerprint:rd.fingerprint,sent:sent,total:peers.length};}
async function fedSendMessage(){var entity=DB.entities[fedState.entity],profile=fedState.profiles.find(function(x){return x.entity_id===fedState.entity}),sel=$('#fed-message-peer'),remote=sel&&sel.options[sel.selectedIndex],recipient=sel&&sel.value,body=$('#fed-message-body').value.trim();if(!entity||entity.alg!=='Ed25519'||!profile)throw new Error('verified_local_identity_required');if(!recipient||!remote||!body||body.length>2000)throw new Error('select_recipient_and_message');var messageId=crypto.randomUUID(),eventId=crypto.randomUUID(),timestamp=Date.now(),nonce=fedB64u(crypto.getRandomValues(new Uint8Array(24))),payload={message_id:messageId,recipient_public_id:recipient,body:body,node_origin:location.origin},hash=await fedHexDigest(fedCanonical(payload)),signed='AETHON-FED/0.3\nPOST\n/api/federation/inbox\n'+profile.public_id+'\n'+timestamp+'\n'+nonce+'\n'+eventId+'\nmessage.created\n'+hash,signature=await sign(fedState.entity,signed);signature=signature.replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'');var envelope={sender_public_id:profile.public_id,event_id:eventId,event_type:'message.created',timestamp:timestamp,nonce:nonce,payload:payload,signature:signature};var r=await fetch('/api/federation/send-message',{method:'POST',headers:hdr(),body:JSON.stringify({entity_id:fedState.entity,target_node:remote.dataset.origin,remote_public_id:recipient,message_id:messageId,body:body,envelope:envelope})}),d=await r.json();if(!r.ok)throw new Error(d.error||'message_send_failed');return d}
function bindFederation(){if($('#fed-create-key'))$('#fed-create-key').onclick=async function(){var b=$('#fed-create-key');b.disabled=true;try{var result=await fedCreateEncryptionKey();toast(L('Encryption key created. Fingerprint: ')+result.fingerprint+' · '+isoV(result.sent+'/'+result.total));await fedLoad();render()}catch(e){toast(String(e.message||'key_creation_failed'));b.disabled=false}};if($('#fed-sign'))$('#fed-sign').onclick=function(){window.AethonAuth&&window.AethonAuth.open()};if($('#fed-entity'))$('#fed-entity').onchange=async function(){fedState.entity=this.value;await fedLoad();render()};if($('#fed-refresh'))$('#fed-refresh').onclick=async function(){await fedLoad();render()};if($('#fed-publish'))$('#fed-publish').onclick=async function(){var b=$('#fed-publish');b.disabled=true;try{await fedPublishAndVerify(fedState.entity);await fedLoad();render();toast(L('Federation identity published and verified.'))}catch(e){toast(String(e.message||'publish_failed'));b.disabled=false}};if($('#fed-message-send'))$('#fed-message-send').onclick=async function(){var b=$('#fed-message-send');b.disabled=true;try{await fedSendMessage();await fedLoad();render();toast(L('Message signed and queued for delivery.'))}catch(e){toast(String(e.message||'message_send_failed'));b.disabled=false}};if($('#fed-request'))$('#fed-request').onclick=async function(){var b=$('#fed-request');b.disabled=true;try{await fedSendRequest();await fedLoad();render();toast(L('Signed connection request queued.'))}catch(e){toast(String(e.message||'request_failed'));b.disabled=false}};document.querySelectorAll('[data-fed-decision]').forEach(function(b){b.onclick=async function(){var row=fedState.connections.find(function(x){return x.remote_connection_id===b.dataset.fedId});if(!row)return;armPress(b,'feddec:'+b.dataset.fedId+':'+b.dataset.fedDecision,L('Press again to sign and send this decision'),async function(){b.disabled=true;try{await fedSendDecision(row,b.dataset.fedDecision);await fedLoad();render();toast(L('Signed response queued for delivery.'))}catch(e){toast(String(e.message||'decision_failed'));b.disabled=false}})}})}

/* ---------- one-time first-open: once per device, survives app updates ---------- */
var FILMK='eon_open_film';
function filmStill(){try{return !!(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches)}catch(e){return false}}
function filmNext(){
  var f=window.EONSplash&&window.EONSplash.film?window.EONSplash.film():'';
  if(!f){var last='';try{last=localStorage.getItem(FILMK)||''}catch(e){}f=last==='a'?'b':'a';try{localStorage.setItem(FILMK,f)}catch(e){}}
  return 'film-'+f+'-'+(window.innerWidth<=600?'360':'512')+'.mp4';
}

var FO='eon_open_v1';
function firstOpen(){
  return;/* one opening screen only: no first-run film dialog */
  if(document.getElementById('fo'))return;
  try{if(localStorage.getItem(FO))return;localStorage.setItem(FO,'1')}catch(e){return}
  var FILM_STILL=filmStill(),filmSrc=filmNext(),filmEl=null;
  var o=document.createElement('div');o.id='fo';o.className='fo';o.setAttribute('role','dialog');o.setAttribute('aria-modal','true');o.setAttribute('aria-label','EON');
  o.innerHTML='<div class="fob">'
   +'<div class="fom'+(FILM_STILL?' still':' vid')+'" aria-hidden="true">'+(FILM_STILL?'':'<video class="fov" muted playsinline autoplay loop preload="auto" poster="arcs-512.png"><source src="'+filmSrc+'" type="video/mp4"></video>')+'</div>'
   +'<div class="fow"><b>EON</b><span><i class="dmk" aria-hidden="true"></i>'+'by DATUM'+'</span></div>'
   +'<p class="fol">'+L('Persistent entities with identity, memory and human governance.')+'</p>'
   +'<p class="foc">'+L('permissions, audit, human approval')+'</p>'
   +'<button class="btn fobt" type="button">'+L('Begin')+'</button>'
   +'<i class="fop" aria-hidden="true"></i>'
   +'</div>';
  document.body.appendChild(o);
  filmEl=o.querySelector('.fov');
  if(filmEl){try{filmEl.muted=true;filmEl.defaultMuted=true;var pr=filmEl.play();if(pr&&pr.catch)pr.catch(function(){})}catch(e){}}
  var closed=false,tm=setTimeout(done,12000);
  function done(){if(closed)return;closed=true;clearTimeout(tm);o.classList.add('xc');setTimeout(function(){try{o.remove()}catch(e){}},420);window.__EONFIRSTOPEN=null}
  window.__EONFIRSTOPEN=done;
  o.addEventListener('click',done);
  document.addEventListener('keydown',function esc(e){if(e.key==='Escape'&&document.getElementById('fo')){done();document.removeEventListener('keydown',esc)}});
  o.tabIndex=-1;try{o.focus({preventScroll:true})}catch(e){}
}

/* ---------- in-app update card: web, Android, desktop ---------- */
var OTAK='eon_ota_dismiss';
var OTA={current:VER,latest:'',available:false,visible:false,dismissed:false,checking:false,checkedAt:0,platform:'web',url:''};
function otaPlatform(){if(window.eonAndroid)return 'android';if(isDesk())return dlOS()||'windows';return 'web'}
function otaNewer(cur,next){var a=String(cur||'').split('.'),b=String(next||'').split('.');for(var i=0;i<3;i++){var x=parseInt(a[i],10)||0,y=parseInt(b[i],10)||0;if(y!==x)return y>x}return false}
function otaSync(){OTA.current=otaInstalled();var _c=document.getElementById('otac');OTA.visible=!!_c&&!_c.classList.contains('xc');var h=window.__aethonOtaState;
  if(h){h.current=VER;h.latest=OTA.latest;h.available=OTA.available;h.visible=OTA.visible;h.dismissed=OTA.dismissed;h.checking=OTA.checking;h.checkedAt=OTA.checkedAt;h.platform=OTA.platform;h.url=OTA.url}
  return OTA}
function otaClose(){var c=document.getElementById('otac');if(c){c.classList.add('xc');setTimeout(function(){try{c.remove()}catch(e){}},240)}OTA.visible=false;return otaSync()}
function otaDismiss(){OTA.dismissed=true;try{localStorage.setItem(OTAK,OTA.latest||'1')}catch(e){}return otaClose()}
function otaAction(){
  if(OTA.platform==='web'){location.reload();return}
  /* On the phone the app installs its own update. Before this, Android went to a browser at /get?os=android:
     the check was right and the action threw the person out of the app to fetch a file by hand. The wrapper
     answers with one JSON line and the bar it is already drawing becomes the progress. */
  if(window.eonAndroid&&window.eonAndroid.updateApply){
    var started=false;
    try{ var r=JSON.parse(window.eonAndroid.updateApply()||'{}'); started=!!(r&&r.ok) }catch(e){ started=false }
    if(!started){ otaProgress('', 0, true); return }
    otaPoll();
    return;
  }
  var u=OTA.url||('/get?os='+OTA.platform);
  if(window.aethonDesktop&&window.aethonDesktop.openExternal){window.aethonDesktop.openExternal(u);return}
  var B=window.Capacitor&&window.Capacitor.Plugins&&window.Capacitor.Plugins.Browser;
  if(B){try{B.open({url:u});return}catch(e){}}
  try{window.open(u,'_blank')}catch(e){}
}
/* The card is the progress. No dialog, no shade entry, nothing that leaves the app. */
function otaProgress(text,pct,failed){
  var d=document.getElementById('otac');if(!d)return;
  var t=d.querySelector('.otat b'),g=d.querySelector('#otago');
  if(t&&text)t.textContent=text;
  if(g){ g.disabled=!!pct&&pct<100; g.textContent=failed?L('Retry'):(pct?(pct+'%'):L('Install')) }
}
var OTA_POLL=null;
function otaPoll(){
  if(OTA_POLL)clearInterval(OTA_POLL);
  var ticks=0;
  OTA_POLL=setInterval(function(){
    ticks++;
    var st={};try{ st=JSON.parse(window.eonAndroid.updateState()||'{}') }catch(e){}
    var p=typeof st.pct==='number'?st.pct:0;
    if(st.state==='downloading'){ otaProgress('EON '+esc(VER)+' → '+esc(st.version||OTA.latest)+' · '+p+'%', p||1, false) }
    else if(st.state==='ready'){ otaProgress('EON '+esc(VER)+' → '+esc(st.version||OTA.latest)+' · '+L('Install'), 100, false); clearInterval(OTA_POLL); OTA_POLL=null }
    else if(st.state==='failed'){ otaProgress(L('Install failed'), 0, true); clearInterval(OTA_POLL); OTA_POLL=null }
    else if(ticks>900){ clearInterval(OTA_POLL); OTA_POLL=null }
  },700);
}

function otaShow(latest,url){
  latest=latest||OTA.latest||'9.9.9';url=url||OTA.url||'';
  OTA.latest=latest;OTA.url=url;OTA.available=otaNewer(otaInstalled(),latest);
  if(!OTA.available)return otaSync();
  var old=document.getElementById('otac');if(old)old.remove();
  var d=document.createElement('div');d.id='otac';d.className='ota';d.setAttribute('role','status');
  d.innerHTML='<i class="otai" aria-hidden="true"></i><div class="otat"><b>EON '+esc(VER)+' &rarr; '+esc(latest)+'</b></div>'+
    '<button class="otab" type="button" id="otago">'+L('Refresh')+'</button>'+
    '<button class="otax" type="button" id="otano" aria-label="'+L('Close')+'">&times;</button>';
  document.body.appendChild(d);
  d.querySelector('#otago').onclick=function(e){e.stopPropagation();otaAction()};
  d.querySelector('#otano').onclick=function(e){e.stopPropagation();otaDismiss()};
  OTA.dismissed=false;return otaSync();
}
function otaRelabel(){var d=document.getElementById('otac');if(!d)return;var g=d.querySelector('#otago'),x=d.querySelector('#otax');if(g)g.textContent=L('Refresh');if(x)x.setAttribute('aria-label',L('Close'));return true}
window.addEventListener('eon-lang',function(){try{otaRelabel()}catch(e){}});
/* the installed version to compare against a release: the desktop shell's product version when there
   is one, otherwise the web build counter (which only the browser ever sees) */
function otaProduct(){
  try{ var v=window.aethonDesktop&&window.aethonDesktop.appVersion; if(v&&/^\d+\.\d+\.\d+/.test(v))return v; }catch(e){}
  return '';
}
function otaInstalled(){ return otaProduct()||VER }
async function otaCheck(opts){
  opts=opts||{};OTA.platform=otaPlatform();OTA.checking=true;otaSync();
  var latest=opts.latest,url=opts.url;
  /* On the phone the row comes from the wrapper, which asks the router for this product and platform. The
     packaged page has no /api/version of its own, so the old path answered nothing and the card never
     appeared - a check that could not ask, reading as nothing to say. */
  if(!latest&&window.eonAndroid&&window.eonAndroid.updateCheck){
    try{ var w=JSON.parse(window.eonAndroid.updateCheck()||'{}');
      OTA.checking=false;OTA.checkedAt=Date.now();
      if(w&&w.available){ OTA.latest=w.version||'';OTA.url='';OTA.available=true;OTA.dismissed=false;return otaShow(OTA.latest,'') }
      OTA.latest=(w&&w.version)||'';OTA.available=false;var c0=document.getElementById('otac');if(c0)c0.remove();OTA.visible=false;return otaSync()
    }catch(e){ OTA.checking=false;return otaSync() }
  }
  if(!latest){
    try{var r=await fetch('/api/version',{headers:{accept:'application/json'}});if(!r.ok)throw 0;var d=await r.json();
      /* a packaged app compares product versions; the browser has no product version, only its build
         counter, so it compares build numbers and never reports itself out of date against 1.12.7 */
      latest=otaProduct()?d.version:(d.build||d.version);url=(d.platforms&&d.platforms[OTA.platform])||''}catch(e){OTA.checking=false;return otaSync()}
  }
  OTA.checking=false;OTA.checkedAt=Date.now();OTA.latest=latest||'';OTA.url=url||'';
  var seen='';try{seen=localStorage.getItem(OTAK)||''}catch(e){}
  OTA.dismissed=!!seen&&seen===OTA.latest;
  OTA.available=otaNewer(otaInstalled(),OTA.latest);
  if(OTA.available&&!OTA.dismissed)return otaShow(OTA.latest,OTA.url);
  var c=document.getElementById('otac');if(c)c.remove();OTA.visible=false;return otaSync();
}
/* the one hook a release gate drives; name and shape are fixed for every EON build */
window.__aethonOtaState={current:VER,latest:'',available:false,visible:false,dismissed:false,checking:false,checkedAt:0,platform:'web',url:'',
  check:function(o){return otaCheck(o||{})},
  show:function(l,u){return otaShow(l,u)},
  dismiss:function(){return otaDismiss()},
  snapshot:function(){return {current:otaInstalled(),latest:OTA.latest,available:OTA.available,visible:OTA.visible,dismissed:OTA.dismissed,checking:OTA.checking,checkedAt:OTA.checkedAt,platform:OTA.platform,url:OTA.url}}};

/* ---------- router ---------- */
/* :has() is not parsed by a WebView older than Chrome 105, and a stylesheet drops a rule it cannot parse,
   so eleven rules in eon.css did nothing at all on those devices with no error anywhere but a console
   nobody reads (measured on a device by the CORTEX lane, 2026-12-15: "#root:has(.window:not(.min)) is not
   a valid selector"). Every one of the eleven asked the same shape of question - does this container hold
   X - so the question is answered here, once, with plain querySelector, and written as a class the CSS
   reads on every engine. Where :has() parses the rules apply exactly as before, because the class is
   written from the same predicate; where it does not, they apply too.
   Three questions, three classes: a page holding the composer, a row holding a switch, the account slot
   holding the compact button (that one is mounted after render by the shared account script). */
function syncHasContainers(){
  function mark(sel,cls,child){
    var els=document.querySelectorAll(sel);
    for(var i=0;i<els.length;i++){
      var want=!!els[i].querySelector(child);
      if(els[i].classList.contains(cls)!==want) els[i].classList.toggle(cls,want);
    }
  }
  mark('.pg','has-composer','.composer');
  mark('.tg','has-sw','.sw');
  mark('.dacc','has-compact','.datum-account-btn.compact');
}
/* The account button is mounted after render by the shared account script, and a view can be redrawn by a
   fetch, so the classes are re-synced on any child or class change inside #app rather than only at render.
   A class toggle only fires this when the class actually changed, so it settles after one pass. */
(function(){function install(){try{var app=document.getElementById('app');if(app&&window.MutationObserver){new MutationObserver(function(){syncHasContainers()}).observe(app,{childList:true,subtree:true,attributes:true,attributeFilter:['class']});}}catch(e){}}if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',install);else install();})();
function render(){
  applyTheme();var h=location.hash||'#/',app=$('#app'),inner,route=h,m;
  if(h.indexOf('#/e/')===0){var id=h.slice(4);inner=vEntity(id);route='#/entities'}
  else if(h==='#/entities')inner=vEntities();else if(h==='#/new')inner=vNew();else if(h==='#/net')inner=vNet();else if(h==='#/squads')inner=vSquads();else if(h==='#/dev')inner=vDev();else if(h==='#/market')inner=vMarket();else if(h==='#/about')inner=vAbout();else if(h==='#/relations')inner=vRelations();else if(h==='#/messages')inner=vMessages();else if(h==='#/governance')inner=vGovernance();else if(h==='#/federation')inner=vFederation();else{inner=vHome();route='#/'}
  var sc=window.scrollY;takeAccount();app.innerHTML=shell(inner,route);a11yFix(app);mountAccount();
  $('#bT').onclick=function(){var c=localStorage.getItem(TK)||'system';localStorage.setItem(TK,theme()==='light'?'dark':'light');render()};
  $('#bL').onclick=openLangs;
  if($('#sgn'))$('#sgn').onclick=function(){window.AethonAuth&&window.AethonAuth.open()};if($('#sgo'))$('#sgo').onclick=function(){window.AethonAuth&&window.AethonAuth.signOut();toast(L('Signed out.'));render()};if($('#syn'))$('#syn').onclick=function(){sync(true)};if(h==='#/entities')bindEntities();if(h==='#/new')bindNew();if(h==='#/net')bindNet();if(h==='#/squads')bindSquads();if(h==='#/dev')bindDev();if(h==='#/market')bindMarket();if(h==='#/about'){bindPerm();pxBind();bkBind();instBind();lookBind()}if(h==='#/relations')bindRelations();if(h==='#/messages')bindMessages();if(h==='#/governance')bindGovernance();if(h==='#/federation')bindFederation();if($('#qdp'))$('#qdp').onclick=function(){setTimeout(function(){var d=$('#dp');if(d)d.scrollIntoView()},300)};if(h.indexOf('#/e/')===0)bindEntity(h.slice(4));
  if(h==='#/relations'&&tok()&&!relState.loaded&&!relState.loading){relState.loading=true;relLoad().then(render)}if(h==='#/messages'&&tok()&&!msgState.loading&&!msgState.items.length){msgState.loading=true;msgLoad().then(render)}if(h==='#/governance'&&tok()&&!govState.loading&&!govState.reports.length){govState.loading=true;govLoad().then(render)}if(h==='#/federation'&&tok()&&!fedState.loading&&!fedState.profiles.length){fedState.loading=true;fedLoad().then(render)}
  window.scrollTo(0,h.indexOf('#/e/')===0?sc:sc);try{fitBottom()}catch(e){}try{fitAccount()}catch(e){}try{syncHasContainers()}catch(e){}
}
document.addEventListener('click',function(ev){var a=ev.target.closest&&ev.target.closest('[data-go]');if(a){tab=a.getAttribute('data-go').split(':')[1]}});
setInterval(function(){var c=document.getElementById('clk');if(c)c.textContent=isoV(new Date().toLocaleTimeString(lang==='en'?'en':lang+'-u-nu-latn', {hour:'2-digit',minute:'2-digit',second:'2-digit'}))},1000);

/* keyboard and landscape: keep the focused field above the on-screen keyboard, and let the CSS
   know how much of the layout viewport the keyboard is covering. Android shrinks the layout
   viewport (adjustResize), so --kb stays 0 there; iOS only shrinks the visual viewport, and this
   is what stops the composer sitting under the keyboard. */
/* The three heights the bottom stack needs, measured rather than typed: the tab bar's, the composer's and
   the legal row's. CSS pins the row into the band above the composer, sits the composer on the tab bar's
   measured top edge, and reserves all three heights in the page, so the row is never crossed by a control,
   the composer is never under the tab bar, and no message hides beneath either. A hand-typed height here
   would drift the moment a label wraps, the row gains a link or the tab bar's own line height changes. */
/* The account control has two forms: the pill with its label, and an icon-only form when the label cannot be
   read. The choice is measured against the room the header actually has, so a wide label on a narrow screen
   gives the icon instead of a sliver, and the label comes back when the room does. The label itself is never
   lost: the shared control keeps it in the button's aria-label and title. */
function fitAccount(){
  var host=document.querySelector('[data-datum-account]'),btn=host&&host.querySelector('.datum-account-btn'),top=document.querySelector('.top');
  if(!host||!btn||!top)return;
  if(!btn.classList.contains('compact')&&btn.scrollWidth>0)fitAccount.need=btn.scrollWidth;
  var want=fitAccount.need||0;if(!want)return;
  var others=0;
  Array.prototype.forEach.call(top.children,function(c){
    if(c===host||c===btn)return;
    if(!c.offsetParent&&c!==top)return;
    // A flexible spacer is slack, not a fixed neighbour: counting it would hide the room the pill can use.
    if((parseFloat(getComputedStyle(c).flexGrow)||0)>0)return;
    others+=c.getBoundingClientRect().width;
  });
  var gap=parseFloat(getComputedStyle(top).columnGap||getComputedStyle(top).gap||0)||0;
  var avail=top.clientWidth-others-gap*Math.max(0,top.children.length-1)-2;
  // No ellipsis tolerance: a label cut in half does not read, so the control takes the icon form instead.
  var compact=avail<want-2;
  if(compact!==btn.classList.contains('compact'))btn.classList.toggle('compact',compact);
  /* Last resort, and measured rather than guessed: if the row still runs off the screen with the icon form in
     place, the theme toggle is the one control that steps aside, because the brand, the language control and
     the account control all have to stay. A header that scrolls sideways is the defect this avoids. */
  top.classList.remove('tight');
  try{if(document.documentElement.scrollWidth>innerWidth+0.5)top.classList.add('tight')}catch(e){}
}
/* One measurement, one number. The whole fixed bottom stack - tab bar, composer, legal row and the keyboard
   inset - is measured here and published as --stack. The composer's offset, the row's offset, the toast's
   offset and the space the page reserves are all that one number, so the sums cannot drift apart the way
   three separate additions of the same heights could. The tab bar's own measured height already carries the
   safe-area padding, which is why no chain adds it a second time. */
function measureStack(){
  var r=document.documentElement;
  var n=document.querySelector('nav.nav'),c=document.querySelector('.composer'),f=document.querySelector('.ft');
  var nh=n?n.offsetHeight:0, ch=c?c.offsetHeight:0;
  /* The legal row is part of the fixed stack only where the composer pins it into one; in the flow it is the
     document's own height, and counting it here would reserve it twice. */
  var fh=(c&&f)?f.offsetHeight:0;
  var kb=0; try{ kb=parseFloat(getComputedStyle(r).getPropertyValue('--kb'))||0; }catch(e){}
  /* The measured stack is the chrome only. The keyboard inset stays a separate term the CSS adds, so the
     composer moves on the same frame the keyboard does instead of waiting for a re-measure. */
  var stack=Math.round(nh+ch+fh);
  try{
    r.style.setProperty('--nh',nh+'px');
    r.style.setProperty('--ch',ch+'px');
    r.style.setProperty('--fh',fh+'px');
    r.style.setProperty('--stack',stack+'px');
  }catch(e){}
  return {nh:nh,ch:ch,fh:fh,kb:kb,stack:stack};
}
/* The parts change size without a window resize: a label wraps, the row gains a link, the composer grows a
   line. Watch the three boxes themselves, so the one number is re-measured whenever any of them changes. */
var stackRO=null,stackEls=[];
function observeStack(){
  try{
    if(!window.ResizeObserver)return;
    var els=[document.querySelector('nav.nav'),document.querySelector('.composer'),document.querySelector('.ft')].filter(Boolean);
    if(stackRO&&els.length===stackEls.length&&els.every(function(e,i){return e===stackEls[i]}))return;
    if(!stackRO)stackRO=new ResizeObserver(function(){try{fitBottom()}catch(e){}});
    stackRO.disconnect();stackEls=els;els.forEach(function(e){stackRO.observe(e)});
  }catch(e){}
}
var inFit=false;
function fitBottom(){
  if(inFit)return; inFit=true;
  try{
    observeStack();
    var m=measureStack();
    try{ fitChat(m); }catch(e){}
  }finally{ inFit=false; }
}
/* The message list is the thing that scrolls. It ends above the fixed footer, and its own bottom padding
   equals the footer's measured height, so the last message of a conversation can never be covered by the
   footer or the composer - measured from the real heights, not a guessed number. The space it gets is the
   same --stack the offsets use, so the list and the band it sits on can never disagree about where the
   bottom of the screen is. */
/* The transcript is pinned to its newest line, and it stays pinned when a layout pass lands after the timers have
   run. Without the observer a fitChat or a keyboard change arriving 300ms late left the list exactly one line
   short of its end: measured at 390, scrollHeight - clientHeight - scrollTop = 44 with the last bubble cut at the
   list's own bottom edge, which reads as a broken message rather than as a scroll position. A person who has
   scrolled up keeps their place; only a list already at its end is re-pinned. */
var _chatEl=null,_chatRO=null;
function pinChat(ch){
  _chatEl=ch;ch.__want=true;
  var toEnd=function(){if(_chatEl!==ch)return;if(ch.scrollHeight>ch.clientHeight)ch.scrollTop=ch.scrollHeight-ch.clientHeight};
  toEnd();try{requestAnimationFrame(toEnd)}catch(x){}setTimeout(toEnd,60);setTimeout(toEnd,240);
  ch.addEventListener('scroll',function(){ch.__want=(ch.scrollHeight-ch.clientHeight-ch.scrollTop)<=24},{passive:true});
  try{ if(!_chatRO)_chatRO=new ResizeObserver(function(){var c=_chatEl;if(c&&c.__want&&c.scrollHeight>c.clientHeight)c.scrollTop=c.scrollHeight-c.clientHeight});
       _chatRO.disconnect();_chatRO.observe(ch);}catch(x){}
}
function fitChat(m){
  var chat=document.getElementById('chat'),pg=document.querySelector('.pg');
  if(!chat){ if(pg)pg.style.paddingBottom=''; return; }
  if(!m)m=measureStack();
  var top=chat.getBoundingClientRect().top+(window.scrollY||0);
  var avail=Math.round((window.innerHeight||0)-top-m.stack-m.kb-12);
  /* With room above the footer, the list takes it and the page reserves nothing twice. Without room - the
     keyboard is open, or the header and the tabs have eaten the screen - the list keeps its floor and the
     PAGE moves instead, because a 120px list that still ends under the composer is the defect: measured on
     the live build at 390x544, the last bubble ended 84px under the composer. The padding gives the document
     somewhere to scroll to; the scroll then puts the list's own bottom edge above the footer, so the last
     line is readable with the keyboard open at any width. */
  var room=avail>=120;
  if(pg)pg.style.paddingBottom=room?'0px':(m.stack+12)+'px';
  chat.style.maxHeight=Math.max(120,avail)+'px';
  chat.style.setProperty('--fh',m.fh+'px');
  if(!room){
    var c=document.querySelector('.composer');
    if(c){
      var cb=chat.getBoundingClientRect().bottom, ct=c.getBoundingClientRect().top;
      if(cb>ct-6){ try{ window.scrollBy(0,Math.round(cb-ct+6)); }catch(e){} }
    }
  }
}
function kbTrack(){
  var vv=window.visualViewport;
  function set(){
    var kb=0;
    try{ if(vv) kb=Math.max(0,Math.round((window.innerHeight||0)-vv.height-(vv.offsetTop||0))); }catch(e){}
    try{ document.documentElement.style.setProperty('--kb',kb+'px'); }catch(e){}
    try{ fitBottom(); }catch(e){}try{ fitAccount(); }catch(e){}
  }
  var lastScroll=0;
  function keepFocused(){
    var t=document.activeElement;
    if(!t||!/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))return;
    if(Date.now()-lastScroll<250)return;
    var r=t.getBoundingClientRect(),navH=0;
    try{ var n=document.querySelector('nav.nav'); if(n) navH=n.getBoundingClientRect().height; }catch(e){}
    var limit=innerHeight-navH-10;
    if(r.bottom>limit||r.top<8){
      lastScroll=Date.now();
      try{ t.scrollIntoView({block:'center',behavior:'smooth'}); }catch(err){ try{ t.scrollIntoView(); }catch(e2){} }
    }
  }
  try{ if(vv){ vv.addEventListener('resize',function(){set();setTimeout(keepFocused,140)}); vv.addEventListener('scroll',function(){set();setTimeout(keepFocused,140)}); } }catch(e){}
  window.addEventListener('resize',function(){set();setTimeout(keepFocused,140)}); window.addEventListener('orientationchange',function(){setTimeout(set,120)});
  document.addEventListener('focusin',function(e){
    var t=e.target;
    if(!t||!/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))return;
    setTimeout(function(){ try{ t.scrollIntoView({block:'center',behavior:'smooth'}); }catch(err){ try{ t.scrollIntoView(); }catch(e2){} } },260);
  });
  set();
}
load();kbTrack();window.addEventListener('hashchange',function(){window.scrollTo(0,0);render()});
matchMedia('(prefers-color-scheme: light)').addEventListener('change',render);
function d_has(d){return !!(d&&d.email)}
/* the account control reports who is signed in on every load; that is not a reason to spend a
   sync before the page has finished drawing. The first interaction (or the 20s fallback below)
   pulls, and by then firstTouch is set, so a sign-in that happens later still pulls at once. */
var firstTouch=false;
window.addEventListener('datum-auth',function(e){try{var d=e&&e.detail;if(d&&!d.email){relState.loaded=false;msgState.items=[];fedState.profiles=[]}}catch(x){};if(d_has(d)&&firstTouch){try{sync(true)}catch(x){}};render()});
/* The shared account control signals with datum-auth, handled on the line above; nothing fires the old
   aethon-auth event now that EON keeps no copy of the sign-in module, so there is no listener for it. */
/* no boot sync: the pull waits for the first interaction (or 20s), set up at the end of this file */

/* translate the shared sign-in popup text (its own file only knows EN/AR) */
(function(){var busy=0;function fix(){if(busy||lang==='en')return;busy=1;try{document.querySelectorAll('[class*="aeth"]').forEach(function(r){var w=document.createTreeWalker(r,NodeFilter.SHOW_TEXT),n;while(n=w.nextNode()){var v=n.textContent,k=v.trim();if(k){var t=T(k);if(t!==k)n.textContent=v.replace(k,t)}}r.querySelectorAll('[aria-label],[title]').forEach(function(e){['aria-label','title'].forEach(function(a){var v=e.getAttribute(a);if(v&&T(v)!==v)e.setAttribute(a,T(v))})})})}catch(e){}busy=0}
new MutationObserver(function(){fix()}).observe(document.documentElement,{childList:true,subtree:true,characterData:false});window.addEventListener('eon-lang',fix);document.addEventListener('DOMContentLoaded',fix)})();
/* Set from two places on purpose. The language pack's callback is the accurate path, but it is not the only
   one: if that callback is late or never arrives, the app has still painted and the opening screen must be
   told, or its recovery path waits on a mark that never comes. The parse-time floor below covers that. */
function eonAnnounceUp(){if(window.__eonAppUpAt)return;try{window.__eonAppUpAt=Math.round(performance.now())}catch(e){}
try{window.EONOpen&&window.EONOpen.ready&&window.EONOpen.ready()}catch(e){}
try{window.eonAndroid&&window.eonAndroid.mark&&window.eonAndroid.mark('app-first-paint')}catch(e){}
/* A real app tells you it has an update without being asked. Once per launch, after the first paint, and
   only where the wrapper can answer. Silence when there is nothing to say - the bar exists only when there is. */
try{if(window.eonAndroid&&window.eonAndroid.updateCheck){setTimeout(function(){try{window.__aethonOtaState.check()}catch(e){}},1500)}}catch(e){}}
loadLang(lang,function(){firstOpen();render();try{window.dispatchEvent(new Event('eon-lang'))}catch(e){};
/* The opening screen leaves when the app reports it is up. The report must not depend on a frame: during the
   Android launch hand-off the WebView stops producing frames while timers keep running, so a report that
   waits for two painted frames can arrive never - the mark then sits until the 8 s backstop, which looks like
   a hang. The frame callback still gives the accurate paint instant when frames do run; a timer is the floor,
   and it only fires if the frame path did not get there first. */
try{requestAnimationFrame(function(){requestAnimationFrame(function(){try{eonAnnounceUp()}catch(e){}})})}catch(e){}
setTimeout(function(){try{eonAnnounceUp()}catch(e){}},600);setTimeout(function(){try{firstOpen()}catch(e){}},140);/* The open used to cost four Function calls before the first paint: session, sync, version and the account's
   own identity read. The session numbers now ride with sync, sync waits until the person does something (or
   twenty seconds pass), and the version check runs five minutes in, not two and a half seconds. */
setTimeout(function(){try{otaCheck()}catch(e){}},3e5);setInterval(function(){try{otaCheck()}catch(e){}},216e5);(function(){var fired=0;function go(){if(fired)return;fired=1;firstTouch=true;try{if(tok())sync(true)}catch(e){}}
['pointerdown','keydown','touchstart'].forEach(function(t){window.addEventListener(t,go,{once:true,passive:true})});
setTimeout(go,2e4)})();document.addEventListener('visibilitychange',function(){if(!document.hidden&&Date.now()-(OTA.checkedAt||0)>6e5){try{otaCheck()}catch(e){}}})});
/* The floor: independent of the language pack and of painted frames. Timers keep running in the WebView while
   frames do not, so this is the one path that cannot be starved by the launch hand-off. */
try{setTimeout(function(){try{eonAnnounceUp()}catch(e){}},1500)}catch(e){}
try{document.addEventListener('DOMContentLoaded',function(){try{setTimeout(function(){try{eonAnnounceUp()}catch(e){}},0)}catch(e){}})}catch(e){}
window.__EON={DB:function(){return DB},create:createEntity,sign:sign,verify:verify};
/* offline support: web only (the Android and desktop apps already ship their files) */
if('serviceWorker' in navigator&&/^https?:$/.test(location.protocol)&&!window.eonAndroid&&!isDesk()){window.addEventListener('load',function(){navigator.serviceWorker.register('sw.js').catch(function(){})})}
})();
