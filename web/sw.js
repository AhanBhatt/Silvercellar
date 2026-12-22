// GPL-3.0-only. Cache only published files on this Pages site.
// No object URLs, imported photos, exports, requests to other origins or analytics.
const prefix='silvercellar-pages-v1-', version=prefix+'__REVISION__';
const scope=self.registration.scope;
const shell=/* SHELL */ {};
const films='silvercellar-tables-v1';
const registry='silvercellar-releases-v1', record=new URL('.release',scope);
const lazy=key=>key.startsWith('motion/ffmpeg-core.')||key.endsWith('.mp4');
const asset=(key,hash,cache='reload')=>new Request(new URL(key,scope),{cache,integrity:hash});

// Match the single-threaded ONNX Runtime 1.17.3 SIMD probe in subject-worker.
// Save the executable this browser will use for offline subject masking.
function unusedRuntime(){
  try{
    const simd=WebAssembly.validate(new Uint8Array([
      0,97,115,109,1,0,0,0,1,4,1,96,0,0,3,2,1,0,10,30,1,28,0,
      65,0,253,15,253,12,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,253,186,1,26,11
    ]));
    return simd?'studio/ort-wasm.wasm':'studio/ort-wasm-simd.wasm';
  }catch{return 'studio/ort-wasm-simd.wasm';}
}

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
    const needed=[],unused=unusedRuntime();
    for(const [key,hash] of Object.entries(shell)){
      if(key===unused)continue;
      const url=new URL(key,scope);
      const hit=prior&&last.assets[key]===hash&&await prior.match(url);
      if(hit)await cache.put(url,hit);
      else if(!lazy(key))needed.push(asset(key,hash,prior?'reload':'default'));
    }
    // First visit: reuse the page's HTTP downloads only if their integrity
    // matches this release. Retry a stale HTTP cache with a fresh fetch.
    try{await cache.addAll(needed);}
    catch(error){
      if(prior)throw error;
      await cache.addAll(needed.map(request=>new Request(request,{cache:'reload'})));
    }
    const meta=await (await cache.match(new URL('profiles/catalog.json',scope))).json();
    const tables=await caches.open(films);
    // Keep both samples and the import default available on the first offline visit.
    const initial=[meta.stocks.find(f=>f.key===meta.recommended[0]),...Object.values(meta.sampleStocks).map(i=>meta.stocks[i])];
    const defaults=new Set(initial.map(stock=>stock.profile));
    await Promise.all([...defaults].map(async profile=>{
      const url=new URL('profiles/'+meta.profiles[profile].file,scope);
      if(!await tables.match(url))await tables.add(url);
    }));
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
