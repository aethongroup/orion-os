const C="forge-v23600b0";
/* The device is not read (his rule, 2026-12-25): FORGE opens in its fixed default, English, so English is the
   only pack precached at install. A reader who chooses another language fetches that pack through the handler
   below on first use, and it is cached from then on. */
const BASE=["/","/icons/forge.svg","/icons/forge-192.png","/manifest.webmanifest","/fonts/plex-arabic-400.woff2","/fonts/plex-arabic-700.woff2","/datum-mark.svg","/datum-mark-mono-dark.svg"];
const LANGS=["/i18n/en.json"];
self.addEventListener("install",e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(BASE).then(()=>Promise.all(LANGS.map(u=>c.add(u).catch(()=>{})))).then(()=>self.skipWaiting())));});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener("fetch",e=>{
 const u=new URL(e.request.url);
 if(e.request.method!=="GET"||u.origin!==location.origin||u.pathname.startsWith("/api/"))return;
 e.respondWith(fetch(e.request).then(r=>{const c=r.clone();caches.open(C).then(x=>x.put(e.request,c));return r}).catch(()=>caches.match(e.request).then(r=>r||caches.match("/"))));
});
