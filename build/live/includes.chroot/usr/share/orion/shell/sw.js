/* ORION service worker: versioned cache, network-first shell */
const V='orion-web-v473';
const CORE=['./','./index.html','./version.json','./manifest.webmanifest','./orion-tile-96.png','./orion-mark-96.png','./orion-bar-glyph-96.png','./orion-taskbar-orbs-48.png','./icon-256.png','./favicon-32.png','./apple-touch-icon.png','./wallmotion.js','./motion.html','./orion-icons.js','./assets/1/about-d.svg','./assets/1/about-l.svg','./assets/1/arc-d.svg','./assets/1/arc-l.svg','./assets/1/browse-d.svg','./assets/1/browse-l.svg','./assets/1/calc-d.svg','./assets/1/calc-l.svg','./assets/1/cam-d.svg','./assets/1/cam-l.svg','./assets/1/clock-d.svg','./assets/1/clock-l.svg','./assets/1/cortex-d.svg','./assets/1/cortex-l.svg','./assets/1/edit-d.svg','./assets/1/edit-l.svg','./assets/1/eon-d.svg','./assets/1/eon-l.svg','./assets/1/files-d.svg','./assets/1/files-l.svg','./assets/1/forge-d.svg','./assets/1/forge-l.svg','./assets/1/legal-d.svg','./assets/1/legal-l.svg','./assets/1/lucid-d.svg','./assets/1/lucid-l.svg','./assets/1/media-d.svg','./assets/1/media-l.svg','./assets/1/mon-d.svg','./assets/1/mon-l.svg','./assets/1/net-d.svg','./assets/1/net-l.svg','./assets/1/notes-d.svg','./assets/1/notes-l.svg','./assets/1/pdf-d.svg','./assets/1/pdf-l.svg','./assets/1/prism-d.svg','./assets/1/prism-l.svg','./assets/1/prod-d.svg','./assets/1/prod-l.svg','./assets/1/redline-d.svg','./assets/1/redline-l.svg','./assets/1/sentrix-d.svg','./assets/1/sentrix-l.svg','./assets/1/set-d.svg','./assets/1/set-l.svg','./assets/1/shot-d.svg','./assets/1/shot-l.svg','./assets/1/store-d.svg','./assets/1/store-l.svg','./assets/1/term-d.svg','./assets/1/term-l.svg','./assets/1/view-d.svg','./assets/1/view-l.svg','./assets/1/weather-d.svg','./assets/1/weather-l.svg'];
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
  if(/\/assets\/[0-9a-z]+\/[a-z0-9]+-[ld]\.svg$/.test(new URL(r.url).pathname)){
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
