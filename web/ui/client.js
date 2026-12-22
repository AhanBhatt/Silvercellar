// Explicitly serialize work per engine. Reject stale replies even if an old GPU command finishes.
import {isRaw,isRaster} from '../raw/index.js';
// Some WebKit builds provide workers and WebGL but no OffscreenCanvas.
// Keep film development in the worker. Use a DOM canvas only for image I/O.
async function pixels(input){
  if(isRaster(input)){
    const raster=await (await import('../raw/raster.js')).decodeRaster(input);
    if(raster)return raster;
  }
  const {bitmap}=await import('./bitmap.js');
  const source=await bitmap(input),{width,height}=source;
  const canvas=document.createElement('canvas');
  try{
    if(width*height>128*1024*1024)throw new Error('This image exceeds the 128 MP browser limit.');
    canvas.width=width;canvas.height=height;
    const ctx=canvas.getContext('2d',{willReadFrequently:true,colorSpace:'srgb'});
    if(!ctx)throw new Error('This photograph exceeds the canvas limit on this device.');
    ctx.fillStyle='#000';ctx.fillRect(0,0,width,height);ctx.drawImage(source,0,0);
    return {width,height,data:ctx.getImageData(0,0,width,height).data};
  }finally{source.close();canvas.width=1;}
}
async function encode({width,height,data},opts){
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  try{
    const ctx=canvas.getContext('2d');
    if(!ctx)throw new Error('This device cannot encode a canvas of this size.');
    ctx.putImageData(new ImageData(data,width,height),0,0);
    const file=await new Promise(resolve=>canvas.toBlob(resolve,opts.mime,.967));
    if(!file?.size)throw new Error('Unable to save this photograph on this device.');
    return file;
  }finally{canvas.width=1;}
}
export class Renderer {
  sending=Promise.resolve();
  rev=0;
  id=0;
  pending=new Map();
  constructor(){
    this.worker=new Worker(new URL('./worker.js',import.meta.url),{type:'module'});
    this.worker.onmessage=({data})=>{
      if(data.deviceStatus){
        this.status=data.deviceStatus;
        this.onDevice?.(this.status);
        return;
      }
      const p=this.pending.get(data.id);
      if(!p) return;
      if(data.progress!==undefined){p.progress?.(data.progress);return;}
      this.pending.delete(data.id);
      this.backend=data.backend||this.backend;
      if(p.rev!==this.rev || data.aborted) p.reject(new DOMException('Replaced','AbortError'));
      else if(data.error)p.reject(new Error(data.error));
      else p.resolve(data.result);
    };
    this.worker.onerror=e=>{
      const reason=e.message||'Processing worker stopped';
      this.close(new Error(reason));
      this.status={backend:'Disconnected',reason};
      this.onDevice?.(this.status);
    };
  }
  run(frame,settings,opts={},type='develop',progress){
    if(this.dead)return Promise.reject(this.dead);
    const id=++this.id,rev=this.rev;
    const source=frame.blob||frame;
    const input=source===this.last?null:source;
    // Motion meters by shot. Keep that same reading for the overview,
    // viewport tiles, pixel probes and individual crystal requests.
    if(frame.meterEV!=null)opts={meterEV:frame.meterEV,...opts};
    this.last=source;
    return new Promise((resolve,reject)=>{
      this.pending.set(id,{resolve,reject,rev,progress});
      const msg={id,rev,type,input,settings,opts,masks:frame.masks,negativeScan:frame.negativeScan,depthMap:frame.depthMap,cpu:new URLSearchParams(location.search).has('cpu')};
      if(input||this.second!==frame.second){this.second=frame.second;msg.second=frame.second||null;}
      // A transient video frame is used by one worker only. Move its
      // full-resolution linear buffer to avoid retaining a second copy.
      if(input&&frame.transferLinear)this.worker.postMessage(msg,[input.linear.buffer]);
      else if(typeof OffscreenCanvas==='function')this.worker.postMessage(msg);
      else {
        // Don't let a subsequent edit overtake an asynchronous decode.
        this.sending=this.sending.then(async()=>{
          if(this.dead)return;
          const decode=input instanceof Blob&&!isRaw(input);
          if(decode)msg.input=await pixels(input);
          if(msg.second instanceof Blob&&!isRaw(msg.second))msg.second=await pixels(msg.second);
          if(type==='encode')msg.type='develop';
          if(!this.dead)this.worker.postMessage(msg,decode?[msg.input.data.buffer,...(msg.input.linear?[msg.input.linear.buffer]:[])]:[]);
        }).catch(err=>{this.pending.delete(id);reject(err);});
      }
    }).then(result=>type==='encode'&&!(result instanceof Blob)?encode(result,opts):result)
      .catch(e=>{if(input&&e.name!=='AbortError')this.last=null;throw e;});
  }
  // Interrupt only obsolete viewport tiles. Other work on the same
  // revision (export, RGB measurement and site requests) must survive.
  discardViewport(){this.worker.postMessage({discardViewport:this.id});}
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

