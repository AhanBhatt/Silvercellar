// GPL-3.0-only. Cache only published files on this Pages site.
// No object URLs, imported photos, exports, requests to other origins or analytics.
const prefix='silvercellar-pages-v1-', version=prefix+'__REVISION__';
const scope=self.registration.scope;
const shell=/* SHELL */ {};
const films='silvercellar-tables-v1';
const registry='silvercellar-releases-v1', record=new URL('.release',scope);
const lazy=key=>key.startsWith('motion/ffmpeg-core.')||key.endsWith('.mp4');
const asset=(key,hash)=>new Request(new URL(key,scope),{cache:'reload',integrity:hash});

async function lastRelease(){
  const state=await caches.match(record,{cacheName:registry});
  if(state)return state.json();
  // Migration from the original cache-first worker.
  const current=(await caches.keys()).filter(k=>k.startsWith(prefix)&&k!==version).at(-1);
  return {current,pinned:{},assets:{}};
}

async function install(){
  const last=await lastRelease();
  const cache=await caches.open(version);
  const prior=last.current&&await caches.open(last.current);
  try{
    // Reuse verified files (including the large offline runtimes). A stale CDN
    // response, even HTTP 200, must never activate a partially updated app.
    const needed=[];
    for(const [key,hash] of Object.entries(shell)){
      const url=new URL(key,scope);
      const hit=prior&&last.assets[key]===hash&&await prior.match(url);
      if(hit)await cache.put(url,hit);
      else if(!lazy(key))needed.push(asset(key,hash));
    }
    await cache.addAll(needed);
    const meta=await (await cache.match(new URL('profiles/catalog.json',scope))).json();
    const tables=await caches.open(films);
    // Keep both samples and the import default available on the first offline visit.
    const initial=[meta.stocks.find(f=>f.key===meta.recommended[0]),...Object.values(meta.sampleStocks).map(i=>meta.stocks[i])];
    for(const profile of new Set(initial.map(stock=>stock.profile))){
      const url=new URL('profiles/'+meta.profiles[profile].file,scope);
      if(!await tables.match(url))await tables.add(url);
    }
  }catch(error){
    if(last.current!==version&&!Object.values(last.pinned).includes(version))await caches.delete(version);
    throw error;
  }
  await self.skipWaiting();
}

let clientsByVersion;
async function activate(){
  const last=await lastRelease(),pinned={};
  // Leave active editors and their workers on their original modules until
  // the next navigation. Persist the mapping across service worker restarts.
  if(last.current){
    for(const client of await self.clients.matchAll({type:'all',includeUncontrolled:true})){
      if(client.url.startsWith(scope))pinned[client.id]=last.pinned[client.id]||last.current;
    }
  }
  const state=await caches.open(registry);
  await state.put(record,Response.json({current:version,pinned,assets:shell}));
  clientsByVersion=Promise.resolve(pinned);
  await self.clients.claim();
  const keep=new Set([version,...Object.values(pinned)]);
  for(const key of await caches.keys())if(key.startsWith(prefix)&&!keep.has(key))await caches.delete(key);
}

self.addEventListener('install',event=>event.waitUntil(install()));
self.addEventListener('activate',event=>event.waitUntil(activate()));
self.addEventListener('message',event=>{
  if(event.data==='revision')event.ports[0]?.postMessage(version.slice(prefix.length));
});
self.addEventListener('fetch',event=>{
  const req=event.request;
  if(req.method!=='GET'||!req.url.startsWith(scope))return;
  const key=req.url.slice(scope.length).split('?')[0]||'index.html';
  const table=/^profiles\/[a-z0-9_-]+-[a-f0-9]{16}\.bin\.gz$/i.test(key);
  if(!Object.hasOwn(shell,key)&&!table)return;
  event.respondWith((async()=>{
    const url=new URL(key,scope);
    let name=table?films:version;
    if(!table&&req.mode!=='navigate'&&event.clientId){
      clientsByVersion??=lastRelease().then(state=>state.pinned);
      const pins=await clientsByVersion;
      name=pins[event.clientId]||version;
      if(name!==version&&event.resultingClientId)pins[event.resultingClientId]=name;
    }
    const cache=await caches.open(name);
    const hit=await cache.match(url);
    if(hit)return hit;
    const response=await fetch(table?url:asset(key,shell[key]));
    if(response.ok&&response.type==='basic'){
      try{await cache.put(url,response.clone());}catch{/* A full cache must not block the editor. */}
    }
    return response;
  })());
});
