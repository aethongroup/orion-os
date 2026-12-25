/* REDLINE site i18n: English and Arabic written by hand; other languages machine-translated, loaded on demand. House engine, same pattern as the AETHON site. */
const WL="en ar es fr de pt it nl sv da no fi pl cs sk hu ro bg el hr sr sl uk ru be lt lv et tr az ka hy he fa ur ps ku hi bn pa gu mr ta te kn ml si ne zh-CN zh-TW ja ko th vi id ms tl my km lo mn kk uz ky tg sw am ha yo ig zu xh af so sn mg ny rw ht ceb haw sm la eo is ga cy mt sq mk bs ca eu gl lb fy yi sd".split(" ");
const RTLS=["ar","he","fa","ur","ps","ku","sd","yi"];
/* Which language this device opens in. A stored choice wins, so anyone who picked a language keeps it. With no
   stored choice the device decides: the exact tag first (zh-CN, pt-BR), then the base tag (ar-EG finds ar), and
   English only when nothing matches. Before this the variable started at "en", so a phone set to Arabic opened the
   site in English with 99 dictionaries sitting unused. */
function pickLang(){
  var tags=[];
  try{tags=(navigator.languages&&navigator.languages.length)?Array.prototype.slice.call(navigator.languages):[navigator.language||"en"]}catch(e){tags=["en"]}
  for(var i=0;i<tags.length;i++){var t=String(tags[i]||"");if(WL.includes(t))return t;var b=t.split("-")[0];if(WL.includes(b))return b}
  return "en";
}
let TL="";try{TL=new URLSearchParams(location.search).get("tl")||localStorage.getItem("redline-tl")||pickLang()}catch(e){TL="en"}
const $=(s)=>document.querySelector(s),$$=(s)=>[...document.querySelectorAll(s)];
function lname(c){try{const n=new Intl.DisplayNames([c],{type:"language"}).of(c);return n.charAt(0).toUpperCase()+n.slice(1)}catch(e){return c}}
const I18N=(function(){
var AT=["placeholder","aria-label","title","alt"],D=null,N=new WeakMap(),A=new WeakMap(),obs=null,q=[],qt=0,miss={};
function norm(s){return s.replace(/\s+/g," ").trim()}
function skip(n){var p=n.nodeType===1?n:n.parentNode;if(!p||!p.closest)return true;return !!p.closest("select,script,style,textarea,pre,code,[translate=no],#ltip")}
function conv(s){var m=s.match(/^(\s*)([\s\S]*?)(\s*)$/),k=norm(m[2]);if(!k||!/[A-Za-z]{2}/.test(k))return null;var v=D[k];if(v==null){var ds=[],t=k.replace(/\d+/g,function(x){ds.push(x);return"QN"+ds.length+"Z"});if(ds.length&&D[t]!=null){v=D[t].replace(/QN(\d+)Z/g,function(_,i){return ds[i-1]})}}if(v==null){miss[k]=1;return null}return m[1]+v+m[3]}
function doText(n){var r=N.get(n),src=n.data;if(r&&n.data===r.t)src=r.o;var host=n.parentNode&&n.parentNode.closest?n.parentNode.closest('[data-i]'):null;var id=host?host.getAttribute('data-i'):null;var v=null;if(id&&D&&D[id]!=null)v=D[id];if(v==null)v=conv(src);if(v==null){if(r&&n.data===r.t){n.data=r.o}N.delete(n);return}if(n.data!==v){N.set(n,{o:src,t:v});n.data=v}}
function doAttr(e,a){var r=A.get(e),key=a+":"+e.getAttribute(a);var src=e.getAttribute(a);if(r&&r[a]&&e.getAttribute(a)===r[a].t)src=r[a].o;var v=conv(src);if(v==null)return;var o=r||{};o[a]={o:src,t:v};A.set(e,o);e.setAttribute(a,v)}
function walk(root){var w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT,{acceptNode:function(n){return skip(n)?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT}});var n;while(n=w.nextNode())doText(n);if(root.querySelectorAll)$$("body *").forEach(function(e){if(skip(e))return;AT.forEach(function(a){if(e.hasAttribute&&e.hasAttribute(a))doAttr(e,a)})})}
function flush(){qt=0;if(!D)return;var nodes=q;q=[];nodes.forEach(function(m){m.addedNodes&&m.addedNodes.forEach(function(n){if(n.nodeType===3)doText(n);else if(n.nodeType===1&&!skip(n)){var w=document.createTreeWalker(n,NodeFilter.SHOW_TEXT);var x;while(x=w.nextNode())if(!skip(x))doText(x);AT.forEach(function(a){if(n.hasAttribute&&n.hasAttribute(a))doAttr(n,a)})}})})}
function start(){if(obs||!D)return;obs=new MutationObserver(function(ms){ms.forEach(function(m){q.push(m)});if(!qt)qt=setTimeout(flush,30)});obs.observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:AT})}
function load(c){return fetch("i18n/"+c+".json",{cache:"force-cache"}).then(function(r){if(!r.ok)throw new Error("http "+r.status);return r.json()}).then(function(d){D=d;miss={};obs&&obs.disconnect();walk(document.body);var t=conv(document.title);if(t)document.title=t;var md=document.querySelector('meta[name=description]');if(md){var dm=conv(md.getAttribute("content"));if(dm)md.setAttribute("content",dm)}document.documentElement.lang=c;document.documentElement.dir=RTLS.includes(c)?"rtl":"ltr";start()})}
function off(){D=null;obs&&obs.disconnect();obs=null}
return{load:load,off:off,miss:function(){return Object.keys(miss)}}
})();
function buildLsel(){const sel=$("#lsel");if(!sel||sel.options.length>1)return;fetch("i18n/index.json").then(r=>r.ok?r.json():["en","ar"]).catch(()=>["en","ar"]).then(av=>{const o=["en","ar"].concat(av.filter(c=>c!=="en"&&c!=="ar"&&WL.includes(c)).map(c=>[c,lname(c)]).sort((a,b)=>a[1].localeCompare(b[1])).map(x=>x[0]));sel.innerHTML='<option value="" hidden>🌐</option>'+o.map(c=>`<option value="${c}">${lname(c)}</option>`).join("");sel.value=TL||"en"})}
document.addEventListener("DOMContentLoaded",()=>{
  buildLsel();
  const sel=$("#lsel");
  sel.onchange=()=>{const c=sel.value;try{localStorage.setItem("redline-tl",c)}catch(e){}TL=c;if(c==="en"){I18N.off();location.reload()}else I18N.load(c).catch(()=>{})};
  if(TL&&TL!=="en"&&WL.includes(TL))I18N.load(TL).catch(()=>{});
});
