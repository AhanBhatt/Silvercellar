// SPDX-License-Identifier: GPL-3.0-only
// One transaction per edit group. Blob keys are shared by versions, undo states
// and pending jobs. Changing a slider never rewrites the original photograph.
const name='silvercellar.catalog.v1.'+new URL('../',import.meta.url).pathname;
const request=req=>new Promise((resolve,reject)=>{
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error);
});
const commit=tx=>new Promise((resolve,reject)=>{
  tx.oncomplete=()=>resolve();
  tx.onabort=()=>reject(tx.error||new Error('The local catalog could not be saved.'));
});

export function localStore(snapshot,notify){
  let db,release,keys=new Set(),blobs=new WeakMap(),timer,pending,warning='',dirty=false,blocked=false;
  let storeBytes=false,erasing=false;
  const status=()=>blocked?'Another tab owns this catalog. Changes here are temporary.':
    warning||(!db?'Only this tab':dirty||pending?'Saving on this device…':'Saved on this device');
  const fail=e=>{
    warning=e?.name==='QuotaExceededError'?'Out of space. Save a frame or free storage and try again.':
      'Catalog save failed. Save a frame before closing this tab. '+(e?.message||'');
    notify(warning,9000);
  };
  async function open(){
    // Only one tab can modify the roll or claim queued work. A second tab still
    // has a private editing session without access to the other tab's files.
    if(db)return;
    if(!navigator.locks)throw new Error('Local catalogs require browser support for Web Locks.');
    await new Promise((acquired,denied)=>{
      navigator.locks.request(name,{ifAvailable:true},lock=>{
        if(!lock){blocked=true;denied(new Error(status()));return;}
        return new Promise(resolve=>{release=resolve;acquired();});
      }).catch(denied);
    });
    try{
      const req=indexedDB.open(name,1);
      req.onupgradeneeded=()=>req.result.createObjectStore('data');
      db=await request(req);
      // WebKit in private sessions can reject Blob writes. Probe the whole
      // transaction, as a successful put request alone does not imply commit.
      const tx=db.transaction('data','readwrite'),probe=tx.objectStore('data');
      const complete=commit(tx);
      try{
        probe.put(new File(['test'],'test'),'probe');probe.delete('probe');
        await complete;storeBytes=false;
      }catch{complete.catch(()=>{});storeBytes=true;}
      blocked=false;
    }catch(e){release();throw e;}
  }
  function stop(){
    clearTimeout(timer);dirty=false;
    db?.close();db=null;release?.();
    keys=new Set();blobs=new WeakMap();warning='';
  }
  function flush(){
    if(!db||!dirty)return pending;
    clearTimeout(timer);dirty=false;
    const used=new Set(),fresh=[];
    const ref=file=>{
      if(!file)return null;
      if(!blobs.has(file))blobs.set(file,crypto.randomUUID());
      const id=blobs.get(file);
      if(!keys.has(id)&&!used.has(id))fresh.push([id,file]);
      used.add(id);return id;
    };
    const record=snapshot(ref);
    const target=db;
    async function write(){
      if(storeBytes)for(const entry of fresh){
        const file=entry[1];
        entry[1]={type:file.type,name:file.name,lastModified:file.lastModified,bytes:await file.arrayBuffer()};
      }
      if(target!==db)return;
      // No interleaving with File reads once the transaction is open.
      const tx=db.transaction('data','readwrite'),store=tx.objectStore('data');
      const finished=commit(tx);
      try{
        for(const [key,file] of fresh)store.put(file,key);
        for(const key of keys)if(!used.has(key))store.delete(key);
        store.put(record,'session');
      }catch(e){tx.abort();finished.catch(()=>{});throw e;}
      await finished;
      if(target===db)keys=used;
    }
    const current=write().then(()=>{
      if(pending===current){warning='';pending=null;}
    },e=>{
      if(pending===current)pending=null;
      throw e;
    });
    pending=current;
    return current;
  }
  function save(){
    if(!db||erasing||!dirty)return;
    if(pending){pending.then(save,save);return;}
    try{flush()?.catch(fail);}catch(e){fail(e);}
  }
  function changed(delay=100){
    if(!db||erasing)return;
    if(!dirty||!delay){clearTimeout(timer);timer=setTimeout(save,delay);}
    dirty=true;
  }
  async function now(){
    while(pending)await pending;
    if(!db||erasing)return;
    dirty=true;await flush();
  }
  function loadOrSaveOnHide(){
    if(document.visibilityState==='hidden')save();
  }
  document.addEventListener('visibilitychange',loadOrSaveOnHide);
  window.addEventListener('pagehide',e=>{
    // Locks and connections are intentionally retained across BFCache. If
    // the document is discarded, the browser releases both after this task.
    if(!e.persisted){save();release?.();}
  });
  return {
    get enabled(){return !!db;},get blocked(){return blocked;},
    changed,status,now,
    async load(){
      try{if(localStorage.getItem(name)!=='on')return;}catch{return;}
      try{
        await open();
        const store=db.transaction('data').objectStore('data');
        const [ids,entries]=await Promise.all([request(store.getAllKeys()),request(store.getAll())]);
        const files=new Map(ids.map((id,i)=>[id,entries[i]]));
        const record=files.get('session');
        files.delete('session');
        for(const [id,item] of files){
          const file=item instanceof Blob?item:item.name===undefined?
            new Blob([item.bytes],{type:item.type}):new File([item.bytes],item.name,{type:item.type,lastModified:item.lastModified});
          files.set(id,file);keys.add(id);blobs.set(file,id);
        }
        if(!record){stop();localStorage.removeItem(name);return;}
        return {record,get:key=>{
          if(key&&!files.has(key))throw new Error('A stored photograph is missing.');
          return key?files.get(key):null;
        }};
      }catch(e){stop();throw e;}
    },
    async enable(){
      if(localStorage.getItem(name)==='on'&&!db)
        throw new Error('A catalog already exists. Reopen Silvercellar to load it.');
      await open();
      try{
        localStorage.setItem(name,'on');
        await now();
      }catch(e){stop();localStorage.removeItem(name);throw e;}
    },
    async clear(){
      if(!db||erasing)return;
      // A queue worker may finish during erasure. Never let that callback
      // schedule another commit behind the clear transaction.
      erasing=true;
      try{
        clearTimeout(timer);dirty=false;
        while(pending)await pending.catch(()=>{});
        const tx=db.transaction('data','readwrite');
        tx.objectStore('data').clear();
        await commit(tx);
        stop();localStorage.removeItem(name);
      }finally{erasing=false;}
    },
    stop
  };
}
