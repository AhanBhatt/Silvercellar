// One immutable source and one engine per viewport. Only local blobs cross this boundary.
import {isRaw,isRaster,decodeRaw} from '../raw/index.js';
import {lighting,lamplight} from './lamplight.js';
import {catalog,profile,displayRGB} from '../engine/profile.js';
import {signature,applyLens} from '../optics/index.js';
import {createEngine,meter} from '../engine/index.js';
import {createCPU} from '../cpu/index.js';

let image,maskedBy,optics,engine,latest=0,discarded=0,lastSettings,source,queue=Promise.resolve();
async function decode(blob){
  if(blob.linear instanceof Float32Array){
    if(blob.linear.length!==blob.width*blob.height*3)throw new RangeError('Invalid linear RGB frame.');
    if(!blob.data)blob.data=displayRGB(blob.linear);
    return blob;
  }
  if(blob.data instanceof Uint8ClampedArray) return blob;
  if(isRaw(blob))return decodeRaw(blob);
  if(isRaster(blob)){
    const raster=await (await import('../raw/raster.js')).decodeRaster(blob);
    if(raster)return raster;
  }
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
function deviceStatus(reason=''){
  const {backend,info,device,software}=engine;
  // Copy only the fields exposed for this worker's chosen WebGPU device.
  // The storage binding limit is requested by Silvercellar and says nothing about VRAM.
  const gpu=device?.adapterInfo??info;
  const adapter=gpu&&{vendor:gpu.vendor,architecture:gpu.architecture,description:gpu.description};
  postMessage({deviceStatus:{backend,software,reason,adapter}});
}
let extra,secondImage,exposure;
async function handle({id,rev,type,input,settings,opts={},masks,negativeScan,depthMap,cpu,second}){
  if(second!==undefined){extra=second;secondImage=exposure=lastSettings=null;}
  const cancel=()=>latest>rev||!!opts.viewport&&id<=discarded;
  if(cancel()&&!input) throw new DOMException('Canceled','AbortError');
  if(!engine){
    let reason=cpu?'CPU mode was selected for this session.':'';
    if(!cpu) try{engine=await createEngine();}catch(err){reason=err.message;console.warn('WebGPU unavailable',reason);}
    engine??=await createCPU();
    deviceStatus(reason);
    const active=engine;
    active.device?.lost.then(info=>{
      if(engine===active&&info.reason!=='destroyed')
        postMessage({deviceStatus:{backend:'Disconnected',reason:info.message||'The browser lost the WebGPU device.'}});
    });
  }
  if(input){
    // The previous lens pass, composite and mask cache can each retain
    // an entire float frame. Release them before decoding a replacement.
    source=image=optics=exposure=lastSettings=null;
    source=await decode(input);
  }
  if(cancel()) throw new DOMException('Canceled','AbortError');
  if(!source) throw new Error('Open a photo first.');

  if(type==='original'){
    const {width,height,data}=source;
    const copy=data.slice();
    postMessage({id,backend:engine.backend,result:{width,height,data:copy}},[copy.buffer]);
    return;
  }
  const printMasks=masks?.filter(m=>m.print&&m.enabled);
  masks=masks?.filter(m=>!m.print);
  const edits=negativeScan||masks?.length?JSON.stringify([negativeScan,masks]):'';
  if(!image||maskedBy!==edits){
    let prepared=source;
    if(edits){
      prepared={...source,data:source.data.slice(),linear:source.linear?.slice()};
      if(negativeScan)(await import('./invert.js')).invert(prepared,negativeScan);
      if(masks?.length)(await import('./masks.js')).adjust(prepared,masks);
    }
    image=prepared;maskedBy=edits;lastSettings=null;optics=exposure=null;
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
  let camera=optics?.data??image;
  if(extra||settings.leaks||settings.pressure){
    const key=[settings.double_ev,settings.leaks,settings.pressure,settings.seed,settings.format].join('/');
    if(exposure?.key!==key||exposure.base!==camera){
      const {expose}=await import('./material.js');
      if(extra&&!secondImage)secondImage=await decode(extra);
      exposure={base:camera,key,data:await expose(camera,settings,secondImage)};
    }
    camera=exposure.data;
  }else exposure=null;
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
    const finish=!o.negative&&!(o.layer>=0)&&(settings.texture||settings.scratches||printMasks?.length);
    if(finish)o.linear=true;
    const result=await engine.develop(camera,settings,o);
    if(finish)await (await import('./material.js')).finish(result,settings,o.region,printMasks,opts.linear);
    lastSettings=key;
    return result;
  }
  let result;
  try {result=await compute();}
  catch(e){
    if(e.name==='AbortError'||engine.backend==='WebAssembly'||e.message.includes('fetch')) throw e;
    console.warn('Retried on the CPU',e.message);
    engine.destroy();engine=await createCPU();lastSettings=null;
    deviceStatus(e.message);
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

