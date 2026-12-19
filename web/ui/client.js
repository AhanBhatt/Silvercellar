// Explicitly serialize work per engine. Reject stale replies even if an old GPU command finishes.
export class Renderer {
  rev=0;
  id=0;
  pending=new Map();
  constructor(){
    this.worker=new Worker(new URL('./worker.js',import.meta.url),{type:'module'});
    this.worker.onmessage=({data})=>{
      const p=this.pending.get(data.id);
      if(!p) return;
      if(data.progress!==undefined){p.progress?.(data.progress);return;}
      this.pending.delete(data.id);
      this.backend=data.backend||this.backend;
      if(p.rev!==this.rev || data.aborted) p.reject(new DOMException('Replaced','AbortError'));
      else if(data.error)p.reject(new Error(data.error));
      else p.resolve(data.result);
    };
    this.worker.onerror=e=>this.close(new Error(e.message||'Processing worker stopped'));
  }
  run(frame,settings,opts={},type='develop',progress){
    if(this.dead)return Promise.reject(this.dead);
    const id=++this.id,rev=this.rev;
    const source=frame.blob||frame;
    const input=source===this.last?null:source;
    this.last=source;
    return new Promise((resolve,reject)=>{
      this.pending.set(id,{resolve,reject,rev,progress});
      this.worker.postMessage({id,rev,type,input,settings,opts,cpu:new URLSearchParams(location.search).has('cpu')});
    }).catch(e=>{if(input&&e.name!=='AbortError')this.last=null;throw e;});
  }
  invalidate(){this.rev++;this.last=null;}
  close(error=new DOMException('Closed','AbortError')){
    this.worker.terminate();
    this.dead=error;
    for(const p of this.pending.values())p.reject(error);
    this.pending.clear();
  }
}

export function save(blob,name){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}

