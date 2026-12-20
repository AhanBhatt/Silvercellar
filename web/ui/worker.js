// One immutable source and one engine per viewport. Only local blobs cross this boundary.
import {isRaw,decodeRaw} from '../raw/index.js';
import {lighting,lamplight} from './lamplight.js';
import {catalog,profile} from '../engine/profile.js';
import {signature,applyLens} from '../optics/index.js';
import {createEngine,meter} from '../engine/index.js';
import {createCPU} from '../cpu/index.js';

let image,maskedBy,optics,engine,latest=0,discarded=0,lastSettings,source,queue=Promise.resolve();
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
async function handle({id,rev,type,input,settings,opts={},masks,negativeScan,depthMap,cpu}){
  const cancel=()=>latest>rev||!!opts.viewport&&id<=discarded;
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
    postMessage({id,backend:engine.backend,result:{width,height,data:copy}},[copy.buffer]);
    return;
  }
  const edits=negativeScan||masks?.length?JSON.stringify([negativeScan,masks]):'';
  if(!image||maskedBy!==edits){
    let prepared=source;
    if(edits){
      prepared={...source,data:source.data.slice()};
      if(negativeScan)(await import('./invert.js')).invert(prepared,negativeScan);
      if(masks?.length)(await import('./masks.js')).adjust(prepared,masks);
    }
    image=prepared;maskedBy=edits;lastSettings=null;optics=null;
  }
  let initial=null;
  if(type==='preview'&&opts.autoLight&&!edits&&!opts.negative&&opts.layer===-1){
    const light=lighting(source);
    if(light?.auto){
      const recipe=lamplight(await catalog(),settings,light);
      if(recipe){
        try{
          // On a partially cached offline install the normal film may be
          // available even when the optional tungsten table isn't.
          await profile(recipe.stock);
          initial=settings;settings=recipe;
        }catch(error){console.warn('Lamplight film unavailable',error.message);}
      }
    }
  }
  const preset=signature(settings,depthMap);
  if(preset&&optics?.key!==preset){
    optics=null;
    try{
      const data=await applyLens(image,settings,depthMap,engine.device,cancel);
      optics={data,key:preset};
    }catch(error){
      if(!initial||error.name==='AbortError')throw error;
      // Never let an automatic lens choice prevent opening a large frame.
      settings=initial;initial=null;
      console.warn('Using the standard development',error.message);
    }
    lastSettings=null;
  }
  if(!preset)optics=null;
  const camera=optics?.data??image;
  const meterEV=opts.meterEV??meter(image);
  async function compute(){
    const key=JSON.stringify([settings,meterEV]);
    if(type==='sites'){
      if(key!==lastSettings){
        await engine.develop(camera,settings,{maxSize:128,cancel,meterEV});
        lastSettings=key;
      }
      return engine.sites(opts);
    }
    const o={...opts,cancel,meterEV,meterSource:image,progress:value=>notify(id,{progress:type==='precision'?value*.8:value})};
    if(engine.backend==='WebAssembly' && o.maxSize && type==='preview') o.maxSize=Math.min(o.maxSize,560);
    const result=await engine.develop(camera,settings,o);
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
  if(initial)result.lamplight=settings;
  const backend=engine.backend;
  if(type==='precision'){
    const {encodePrecision}=await import('./precision.js');
    const file=await encodePrecision(result,opts.precision,{cancel,progress:value=>notify(id,{progress:.8+.2*value})});
    postMessage({id,backend,result:file});return;
  }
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
  if(data.discardViewport){discarded=Math.max(discarded,data.discardViewport);return;}
  latest=Math.max(latest,data.rev);
  queue=queue.then(()=>handle(data)).catch(e=>notify(data.id,{error:e.message,aborted:e.name==='AbortError'}));
};

