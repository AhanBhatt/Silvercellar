// One immutable source and one engine per viewport. Only local blobs cross this boundary.
import {isRaw,decodeRaw} from '../raw/index.js';
import {createEngine} from '../engine/index.js';
import {createCPU} from '../cpu/index.js';

let image,maskedBy,engine,latest=0,lastSettings,source,queue=Promise.resolve();
async function decode(blob){
  if(blob.data instanceof Uint8ClampedArray) return blob;
  if(isRaw(blob))return decodeRaw(blob);
  let bitmap;
  try{bitmap=await createImageBitmap(blob,{imageOrientation:'from-image'});}
  catch{throw new Error('This browser cannot decode the file. Try a JPEG, PNG, AVIF or WebP.');}
  const {width,height}=bitmap;
  if(width*height>128*1024*1024) { bitmap.close();throw new Error('This image exceeds the 128 MP browser limit.'); }
  const canvas=new OffscreenCanvas(width,height);
  const ctx=canvas.getContext('2d',{willReadFrequently:true,colorSpace:'srgb'});
  if(!ctx) throw new Error('Image exceeds this device’s canvas limit.');
  ctx.fillStyle='#000';ctx.fillRect(0,0,width,height);ctx.drawImage(bitmap,0,0);bitmap.close();
  const data=ctx.getImageData(0,0,width,height).data;
  canvas.width=1;
  return {width,height,data};
}
const notify=(id,update)=>postMessage({id,...update});
async function handle({id,rev,type,input,settings,opts={},masks,cpu}){
  const cancel=()=>latest>rev;
  if(cancel()&&!input) throw new DOMException('Canceled','AbortError');
  if(!engine){
    if(!cpu) try{engine=await createEngine();}catch(err){console.warn('WebGPU unavailable',err.message);}
    engine??=await createCPU();
  }
  if(input){source=null;source=await decode(input);image=null;}
  if(cancel()) throw new DOMException('Canceled','AbortError');
  if(!source) throw new Error('Open a photo first.');

  if(type==='original'){
    const {width,height,data}=source;
    const copy=data.slice();
    postMessage({id,result:{width,height,data:copy}},[copy.buffer]);
    return;
  }
  const edits=masks?.length?JSON.stringify(masks):'';
  if(!image||maskedBy!==edits){
    let prepared=source;
    if(edits){
      const {adjust}=await import('./masks.js');
      prepared={...source,data:source.data.slice()};
      adjust(prepared,masks);
    }
    image=prepared;maskedBy=edits;lastSettings=null;
  }
  async function compute(){
    const key=JSON.stringify(settings);
    if(type==='sites'){
      if(key!==lastSettings){
        await engine.develop(image,settings,{maxSize:128,cancel});
        lastSettings=key;
      }
      return engine.sites(opts);
    }
    const o={...opts,cancel,progress:value=>notify(id,{progress:value})};
    if(engine.backend==='WebAssembly' && o.maxSize && type==='preview') o.maxSize=Math.min(o.maxSize,560);
    const result=await engine.develop(image,settings,o);
    lastSettings=key;
    return result;
  }
  let result;
  try {result=await compute();}
  catch(e){
    if(e.name==='AbortError'||engine.backend==='WebAssembly'||e.message.includes('fetch')) throw e;
    console.warn('Retried on the CPU',e.message);
    engine.destroy();engine=await createCPU();lastSettings=null;
    result=await compute();
  }
  if(cancel()&&!input) throw new DOMException('Canceled','AbortError');
  const backend=engine.backend;
  if(type==='encode'){
    const {width,height,data}=result;
    const canvas=new OffscreenCanvas(width,height);
    const ctx=canvas.getContext('2d');
    if(!ctx) throw new Error('This device cannot encode a canvas of this size.');
    ctx.putImageData(new ImageData(data,width,height),0,0);
    const file=await canvas.convertToBlob({type:opts.mime,quality:.967});
    if(!file.size) throw new Error('The browser returned an empty file.');
    postMessage({id,backend,result:file});
    return;
  }
  const dst=type==='sites'?result:result.data;
  postMessage({id,result,backend},[dst.buffer]);
}
onmessage=({data})=>{
  latest=Math.max(latest,data.rev);
  queue=queue.then(()=>handle(data)).catch(e=>notify(data.id,{error:e.message,aborted:e.name==='AbortError'}));
};

