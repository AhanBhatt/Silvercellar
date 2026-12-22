// GPL-3.0-only. The cache is restricted to release assets on this Pages site.
// No object URLs, imported photos, exports, requests to other origins or analytics.
const prefix='silvercellar-pages-v1-', version=prefix+'__REVISION__';
const scope=self.registration.scope;
const shell=/* SHELL */ [];
const allow=new Set(shell);
const films='silvercellar-tables-v1';
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(version);
  // Publish a complete shell. Let active tabs finish with their original engine.
  await cache.addAll(shell.filter(key=>!key.startsWith('motion/ffmpeg-core.')&&!key.endsWith('.mp4')).map(key=>new Request(new URL(key,scope),{cache:'reload'})));
  const meta=await (await cache.match(new URL('profiles/catalog.json',scope))).json();
  const tables=await caches.open(films);
  // Keep both samples and the import default available on the first offline visit.
  const initial=[meta.stocks.find(f=>f.key===meta.recommended[0]),...Object.values(meta.sampleStocks).map(i=>meta.stocks[i])];
  for(const profile of new Set(initial.map(stock=>stock.profile))){
    const url=new URL('profiles/'+meta.profiles[profile].file,scope);
    if(!await tables.match(url))await tables.add(url);
  }
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==version)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const req=event.request;
  if(req.method!=='GET'||!req.url.startsWith(scope))return;
  const key=req.url.slice(scope.length).split('?')[0]||'index.html';
  const table=/^profiles\/[a-z0-9_-]+-[a-f0-9]{16}\.bin\.gz$/i.test(key);
  if(!allow.has(key)&&!table)return;
  event.respondWith((async()=>{
    const url=new URL(key,scope);
    const cache=await caches.open(table?films:version);
    const hit=await cache.match(url);
    if(hit)return hit;
    const response=await fetch(url);
    if(response.ok&&response.type==='basic'){
      try{await cache.put(url,response.clone());}catch{/* A full cache must not block the editor. */}
    }
    return response;
  })());
});
