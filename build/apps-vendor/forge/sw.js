const C="forge-v4daeeb8";
/* A dictionary that only arrives when the network does is not in the app: an installed app opened offline
   would fall back to English for a person whose device is Arabic. English and the device's base language
   are precached at install, so the first offline run still speaks the person's language. */
const BASE=["/","/icons/forge.svg","/icons/forge-192.png","/manifest.webmanifest","/fonts/plex-arabic-400.woff2","/fonts/plex-arabic-700.woff2","/datum-mark.svg","/datum-mark-mono-dark.svg"];
const LANGS=(function(){try{var l=(self.navigator&&self.navigator.language)||"en";var b=String(l).split("-")[0].toLowerCase();var o=["/i18n/en.json"];if(b&&b!=="en")o.push("/i18n/"+b+".json");return o}catch(e){return["/i18n/en.json"]}})();
self.addEventListener("install",e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(BASE).then(()=>Promise.all(LANGS.map(u=>c.add(u).catch(()=>{})))).then(()=>self.skipWaiting())));});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener("fetch",e=>{
 const u=new URL(e.request.url);
 if(e.request.method!=="GET"||u.origin!==location.origin||u.pathname.startsWith("/api/"))return;
 e.respondWith(fetch(e.request).then(r=>{const c=r.clone();caches.open(C).then(x=>x.put(e.request,c));return r}).catch(()=>caches.match(e.request).then(r=>r||caches.match("/"))));
});
