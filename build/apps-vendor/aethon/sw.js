const V="datum-site-4278039d012d",SHELL=["/","/aethon-splash.js","/favicon.svg","/favicon.ico","/icons/datum-mark.svg","/icons/datum-mark-192.png","/icons/datum-mark-512.png","/manifest.webmanifest"];
self.addEventListener("install",e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting()))});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys().then(k=>{const old=k.filter(x=>(x.startsWith("datum-site-")||x.startsWith("aethon-site-"))&&x!==V);return Promise.all(old.map(x=>caches.delete(x))).then(()=>self.clients.claim()).then(()=>{if(old.length)self.clients.matchAll({type:"window"}).then(cs=>cs.forEach(c=>{c.navigate(c.url).catch(()=>{})}))})}).catch(()=>{}))});
/* A stalled connection (common after a phone was idle) must never leave the page blank: after 4s we answer from cache while the network request finishes in the background. */
function put(r,x){if(x&&x.ok){const y=x.clone();caches.open(V).then(c=>c.put(r,y)).catch(()=>{})}return x}
function timed(p,ms){return Promise.race([p,new Promise(res=>setTimeout(()=>res(null),ms))])}
self.addEventListener("fetch",e=>{const r=e.request;if(r.method!=="GET")return;const u=new URL(r.url);if(u.origin!==location.origin||r.headers.has("range")||u.pathname.endsWith(".mp4"))return;
 if(r.mode==="navigate"){const net=fetch(r).then(x=>put(r,x));e.waitUntil(net.catch(()=>{}));
  e.respondWith((async()=>{let x=null;try{x=await timed(net,4000)}catch(_){}if(x)return x;const m=(await caches.match(r))||(await caches.match("/"));return m||net})());return}
 if(u.pathname.startsWith("/i18n/")||u.pathname.startsWith("/install/i18n/")||u.pathname.startsWith("/icons/")||u.pathname.startsWith("/fonts/")){
  e.respondWith((async()=>{const m=await caches.match(r);const net=fetch(r).then(x=>put(r,x));e.waitUntil(net.catch(()=>{}));if(m)return m;let x=null;try{x=await timed(net,8000)}catch(_){}return x||net})())}});
