const V="datum-site-348e2ce3325c",SHELL=["/","/aethon-splash.js","/favicon.svg","/favicon.ico","/icons/datum-mark.svg","/icons/datum-mark-192.png","/icons/datum-mark-512.png","/manifest.webmanifest"];
self.addEventListener("install",e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(SHELL)).catch(()=>{}).then(()=>self.skipWaiting()))});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys().then(k=>{const old=k.filter(x=>(x.startsWith("datum-site-")||x.startsWith("aethon-site-"))&&x!==V);return Promise.all(old.map(x=>caches.delete(x))).then(()=>self.clients.claim()).then(()=>{if(old.length)self.clients.matchAll({type:"window"}).then(cs=>cs.forEach(c=>{c.navigate(c.url).catch(()=>{})}))})}).catch(()=>{}))});
/* Three kinds of request, three rules, and the rule is chosen by what a wrong answer costs.

   A page: the build the server is serving. The cache answers only a failed request: a slow
   connection waits for the real page instead of quietly getting yesterday's. 12s is where a stalled
   request stops being worth waiting for, not where the cache wins.

   A language pack (/i18n/, /install/i18n/): the same rule as a page, and for a sharper reason. A
   person who opens the site after a language fix and sees the old string does not conclude that the
   copy was one build behind, they conclude it was never fixed. One load of yesterday's strings is
   not a small staleness on a site whose promise is the languages. The cache still answers a failed
   request, so the offline case shows the page rather than nothing. 8s, because a pack is small and a
   stalled pack should not hold the page.

   Art and type (/icons/, /fonts/): cache first. They change rarely, they are the expensive part of a
   load on a phone, and a stale icon is not a wrong answer. */
const NET_FIRST=["/i18n/","/install/i18n/"],CACHE_FIRST=["/icons/","/fonts/"];
function under(p,list){return list.some(function(x){return p.indexOf(x)===0})}
function put(r,x){if(x&&x.ok){const y=x.clone();caches.open(V).then(c=>c.put(r,y)).catch(()=>{})}return x}
function timed(p,ms){return Promise.race([p,new Promise(res=>setTimeout(()=>res(null),ms))])}
self.addEventListener("fetch",e=>{const r=e.request;if(r.method!=="GET")return;const u=new URL(r.url);if(u.origin!==location.origin||r.headers.has("range")||u.pathname.endsWith(".mp4"))return;if(u.pathname.indexOf("/api/")===0)return;/* live state: never cache, never answer an OAuth callback from cache */
 if(r.mode==="navigate"){
  e.respondWith((async()=>{let x=null;try{x=await timed(fetch(r).then(y=>put(r,y)),12000)}catch(_){}
   if(x)return x;const m=(await caches.match(r))||(await caches.match("/"));return m||Response.error()})());return}
 if(under(u.pathname,NET_FIRST)){
  e.respondWith((async()=>{let x=null;try{x=await timed(fetch(r).then(y=>put(r,y)),8000)}catch(_){}
   if(x)return x;const m=await caches.match(r);return m||Response.error()})());return}
 if(under(u.pathname,CACHE_FIRST)){
  e.respondWith((async()=>{const m=await caches.match(r);const net=fetch(r).then(x=>put(r,x));e.waitUntil(net.catch(()=>{}));if(m)return m;let x=null;try{x=await timed(net,8000)}catch(_){}return x||net})())}});
