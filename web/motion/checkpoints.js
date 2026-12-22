// SPDX-License-Identifier: GPL-3.0-only
// Recovery is opt-in. Store only verified, developed video fragments and
// the project, never the source video or a persistent file-system handle.
const name='silvercellar-motion-v1';
async function transaction(mode,action){
  const db=await new Promise((resolve,reject)=>{
    const request=indexedDB.open(name,1);
    request.onupgradeneeded=()=>request.result.createObjectStore('export');
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>resolve(request.result);
  });
  try{
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('export',mode),store=tx.objectStore('export');
      const request=action(store);
      tx.oncomplete=()=>resolve(request?.result);
      tx.onabort=()=>reject(tx.error||Error('Could not save the checkpoint on this device.'));
    });
  }finally{db.close();}
}
export const checkpoint=key=>transaction('readonly',store=>store.get(key));
export const clear=()=>transaction('readwrite',store=>store.clear());
export const begin=job=>transaction('readwrite',store=>{store.clear();store.put(job,'job');});
export const put=(id,item)=>transaction('readwrite',store=>store.put(item,id));
export async function digest(blob){
  // Bound memory on long clips. Larger files use a digest of 32 MiB chunk
  // digests. Short clips have the same source digest as desktop projects.
  const sha=bytes=>crypto.subtle.digest('SHA-256',bytes);
  const block=32*1024*1024;
  let bytes;
  if(blob.size<=block*4)bytes=await blob.arrayBuffer();
  else{
    const parts=[];
    for(let i=0;i<blob.size;i+=block)parts.push(await sha(await blob.slice(i,i+block).arrayBuffer()));
    bytes=await new Blob(parts).arrayBuffer();
  }
  return Array.from(new Uint8Array(await sha(bytes)),x=>x.toString(16).padStart(2,'0')).join('');
}
