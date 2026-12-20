/* ORBIT service worker: versioned cache, network-first shell */
const V='2fc9bf0a35c6';
const CORE=['./','./index.html','./version.json','./manifest.webmanifest','./orion-tile-96.png','./orion-mark-96.png','./orion-bar-glyph-96.png','./icon-256.png','./favicon-32.png','./apple-touch-icon.png','./wallmotion.js','./motion.html','./orion-icons.js','./assets/1/about-d.svg','./assets/1/about-l.svg','./assets/1/arc-d.svg','./assets/1/arc-l.svg','./assets/1/browse-d.svg','./assets/1/browse-l.svg','./assets/1/calc-d.svg','./assets/1/calc-l.svg','./assets/1/cam-d.svg','./assets/1/cam-l.svg','./assets/1/clock-d.svg','./assets/1/clock-l.svg','./assets/1/cortex-d.svg','./assets/1/cortex-l.svg','./assets/1/edit-d.svg','./assets/1/edit-l.svg','./assets/1/eon-d.svg','./assets/1/eon-l.svg','./assets/1/files-d.svg','./assets/1/files-l.svg','./assets/1/forge-d.svg','./assets/1/forge-l.svg','./assets/1/legal-d.svg','./assets/1/legal-l.svg','./assets/1/lucid-d.svg','./assets/1/lucid-l.svg','./assets/1/media-d.svg','./assets/1/media-l.svg','./assets/1/mon-d.svg','./assets/1/mon-l.svg','./assets/1/net-d.svg','./assets/1/net-l.svg','./assets/1/notes-d.svg','./assets/1/notes-l.svg','./assets/1/pdf-d.svg','./assets/1/pdf-l.svg','./assets/1/prism-d.svg','./assets/1/prism-l.svg','./assets/1/prod-d.svg','./assets/1/prod-l.svg','./assets/1/redline-d.svg','./assets/1/redline-l.svg','./assets/1/sentrix-d.svg','./assets/1/sentrix-l.svg','./assets/1/set-d.svg','./assets/1/set-l.svg','./assets/1/shot-d.svg','./assets/1/shot-l.svg','./assets/1/store-d.svg','./assets/1/store-l.svg','./assets/1/term-d.svg','./assets/1/term-l.svg','./assets/1/view-d.svg','./assets/1/view-l.svg','./assets/1/weather-d.svg','./assets/1/weather-l.svg','./assets/face-win/about-d.svg','./assets/face-win/about-l.svg','./assets/face-win/arc-d.svg','./assets/face-win/arc-l.svg','./assets/face-win/browse-d.svg','./assets/face-win/browse-l.svg','./assets/face-win/calc-d.svg','./assets/face-win/calc-l.svg','./assets/face-win/cam-d.svg','./assets/face-win/cam-l.svg','./assets/face-win/clock-d.svg','./assets/face-win/clock-l.svg','./assets/face-win/edit-d.svg','./assets/face-win/edit-l.svg','./assets/face-win/files-d.svg','./assets/face-win/files-l.svg','./assets/face-win/media-d.svg','./assets/face-win/media-l.svg','./assets/face-win/mon-d.svg','./assets/face-win/mon-l.svg','./assets/face-win/net-d.svg','./assets/face-win/net-l.svg','./assets/face-win/notes-d.svg','./assets/face-win/notes-l.svg','./assets/face-win/pdf-d.svg','./assets/face-win/pdf-l.svg','./assets/face-win/prod-d.svg','./assets/face-win/prod-l.svg','./assets/face-win/set-d.svg','./assets/face-win/set-l.svg','./assets/face-win/shot-d.svg','./assets/face-win/shot-l.svg','./assets/face-win/store-d.svg','./assets/face-win/store-l.svg','./assets/face-win/term-d.svg','./assets/face-win/term-l.svg','./assets/face-win/view-d.svg','./assets/face-win/view-l.svg','./assets/face-win/weather-d.svg','./assets/face-win/weather-l.svg','./assets/face-mac/about-d.svg','./assets/face-mac/about-l.svg','./assets/face-mac/arc-d.svg','./assets/face-mac/arc-l.svg','./assets/face-mac/browse-d.svg','./assets/face-mac/browse-l.svg','./assets/face-mac/calc-d.svg','./assets/face-mac/calc-l.svg','./assets/face-mac/cam-d.svg','./assets/face-mac/cam-l.svg','./assets/face-mac/clock-d.svg','./assets/face-mac/clock-l.svg','./assets/face-mac/edit-d.svg','./assets/face-mac/edit-l.svg','./assets/face-mac/files-d.svg','./assets/face-mac/files-l.svg','./assets/face-mac/media-d.svg','./assets/face-mac/media-l.svg','./assets/face-mac/mon-d.svg','./assets/face-mac/mon-l.svg','./assets/face-mac/net-d.svg','./assets/face-mac/net-l.svg','./assets/face-mac/notes-d.svg','./assets/face-mac/notes-l.svg','./assets/face-mac/pdf-d.svg','./assets/face-mac/pdf-l.svg','./assets/face-mac/prod-d.svg','./assets/face-mac/prod-l.svg','./assets/face-mac/set-d.svg','./assets/face-mac/set-l.svg','./assets/face-mac/shot-d.svg','./assets/face-mac/shot-l.svg','./assets/face-mac/store-d.svg','./assets/face-mac/store-l.svg','./assets/face-mac/term-d.svg','./assets/face-mac/term-l.svg','./assets/face-mac/view-d.svg','./assets/face-mac/view-l.svg','./assets/face-mac/weather-d.svg','./assets/face-mac/weather-l.svg','./assets/face-linux/about-d.svg','./assets/face-linux/about-l.svg','./assets/face-linux/arc-d.svg','./assets/face-linux/arc-l.svg','./assets/face-linux/browse-d.svg','./assets/face-linux/browse-l.svg','./assets/face-linux/calc-d.svg','./assets/face-linux/calc-l.svg','./assets/face-linux/cam-d.svg','./assets/face-linux/cam-l.svg','./assets/face-linux/clock-d.svg','./assets/face-linux/clock-l.svg','./assets/face-linux/edit-d.svg','./assets/face-linux/edit-l.svg','./assets/face-linux/files-d.svg','./assets/face-linux/files-l.svg','./assets/face-linux/media-d.svg','./assets/face-linux/media-l.svg','./assets/face-linux/mon-d.svg','./assets/face-linux/mon-l.svg','./assets/face-linux/net-d.svg','./assets/face-linux/net-l.svg','./assets/face-linux/notes-d.svg','./assets/face-linux/notes-l.svg','./assets/face-linux/pdf-d.svg','./assets/face-linux/pdf-l.svg','./assets/face-linux/prod-d.svg','./assets/face-linux/prod-l.svg','./assets/face-linux/set-d.svg','./assets/face-linux/set-l.svg','./assets/face-linux/shot-d.svg','./assets/face-linux/shot-l.svg','./assets/face-linux/store-d.svg','./assets/face-linux/store-l.svg','./assets/face-linux/term-d.svg','./assets/face-linux/term-l.svg','./assets/face-linux/view-d.svg','./assets/face-linux/view-l.svg','./assets/face-linux/weather-d.svg','./assets/face-linux/weather-l.svg','./assets/face-android/about-d.svg','./assets/face-android/about-l.svg','./assets/face-android/arc-d.svg','./assets/face-android/arc-l.svg','./assets/face-android/browse-d.svg','./assets/face-android/browse-l.svg','./assets/face-android/calc-d.svg','./assets/face-android/calc-l.svg','./assets/face-android/cam-d.svg','./assets/face-android/cam-l.svg','./assets/face-android/clock-d.svg','./assets/face-android/clock-l.svg','./assets/face-android/edit-d.svg','./assets/face-android/edit-l.svg','./assets/face-android/files-d.svg','./assets/face-android/files-l.svg','./assets/face-android/media-d.svg','./assets/face-android/media-l.svg','./assets/face-android/mon-d.svg','./assets/face-android/mon-l.svg','./assets/face-android/net-d.svg','./assets/face-android/net-l.svg','./assets/face-android/notes-d.svg','./assets/face-android/notes-l.svg','./assets/face-android/pdf-d.svg','./assets/face-android/pdf-l.svg','./assets/face-android/prod-d.svg','./assets/face-android/prod-l.svg','./assets/face-android/set-d.svg','./assets/face-android/set-l.svg','./assets/face-android/shot-d.svg','./assets/face-android/shot-l.svg','./assets/face-android/store-d.svg','./assets/face-android/store-l.svg','./assets/face-android/term-d.svg','./assets/face-android/term-l.svg','./assets/face-android/view-d.svg','./assets/face-android/view-l.svg','./assets/face-android/weather-d.svg','./assets/face-android/weather-l.svg'];
/* Precache, one entry at a time. cache.addAll is atomic: a single missing file rejected the whole batch,
   the catch below threw the reason away, and the install still succeeded - so the shell went offline
   with almost nothing cached and nothing anywhere said so. Per-entry adds cost nothing and one bad
   entry now costs only itself; whatever is missing is named on the console and readable from a client. */
self.addEventListener('message',e=>{
  if(e.data!=='precache')return;
  const rep=self.__orionPrecache||null;
  try{ if(e.ports&&e.ports[0])e.ports[0].postMessage({orionPrecache:rep});
       else if(e.source)e.source.postMessage({orionPrecache:rep}); }catch(_){}
});
self.addEventListener('install',e=>{
  e.waitUntil((async()=>{
    const ok=[],miss=[];
    let c=null;
    try{c=await caches.open(V)}catch(err){miss.push('cache open: '+(err&&err.message||err))}
    if(c)for(const u of CORE){
      try{
        const r=await fetch(u,{cache:'no-store'});
        if(!r.ok){miss.push(u+' -> HTTP '+r.status);continue}
        await c.put(u,r.clone());ok.push(u);
      }catch(err){miss.push(u+' -> '+(err&&err.message||err))}
    }
    self.__orionPrecache={total:CORE.length,cached:ok.length,missing:miss};
    try{
      if(miss.length)console.error('orion sw: precached '+ok.length+' of '+CORE.length+' - missing: '+miss.join('; '));
      else console.log('orion sw: precached '+ok.length+' of '+CORE.length);
    }catch(_){}
    try{await self.skipWaiting()}catch(_){}
  })());
});
self.addEventListener('activate',e=>{
  e.waitUntil((async()=>{
    try{const ks=await caches.keys();await Promise.all(ks.filter(k=>k!==V).map(k=>caches.delete(k)))}catch(_){}
    try{await self.clients.claim()}catch(_){}
  })());
});
self.addEventListener('fetch',e=>{
  const r=e.request;
  if(r.method!=='GET')return;
  // Same-origin only: a cross-origin GET is the network's business, never ours to cache or answer.
  let u;try{u=new URL(r.url)}catch(_){return}
  if(u.origin!==self.location.origin)return;
  // /api/* is live state: the OAuth callback and every other function route must reach the network even
  // when the request looks like a navigation or a cacheable asset. Answering one from cache signed a
  // real user out on 2026-12-08 - the callback was served from the cached shell, the function never ran.
  if(u.pathname==='/api'||u.pathname.indexOf('/api/')===0)return;
  const isNav=r.mode==='navigate'||((r.headers.get('accept')||'').indexOf('text/html')>=0);
  if(isNav){
    e.respondWith((async()=>{
      try{
        const n=await fetch(r,{cache:'no-store'});
        try{const c=await caches.open(V);c.put('./index.html',n.clone())}catch(_){}
        return n;
      }catch(_){
        try{const c=await caches.open(V);const m=await c.match('./index.html');if(m)return m}catch(_){}
        return Response.error();
      }
    })());
    return;
  }
  if(/\/assets\/[0-9a-z-]+\/[a-z0-9]+-[ld]\.svg$/.test(new URL(r.url).pathname)){
    e.respondWith((async()=>{
      try{
        const c=await caches.open(V);const m=await c.match(r);if(m)return m;
        const n=await fetch(r);try{if(n&&n.ok)c.put(r,n.clone())}catch(_){}return n;
      }catch(_){return fetch(r)}
    })());
    return;
  }
  if(/\/version\.json$/.test(new URL(r.url).pathname)){
    e.respondWith(fetch(r,{cache:'no-store'}).catch(()=>caches.match(r)));
  }
});
