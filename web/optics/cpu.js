// SPDX-License-Identifier: GPL-3.0-only
// A fresh reactor per frame releases its linear memory after each lens pass.
// Cache compiled code only. No filesystem, WASI shims or browser canvas.
let compiled;
async function moduleForLens() {
  if(!compiled){
    compiled=(async()=>{
      const response=await fetch(new URL('./lens.wasm',import.meta.url));
      if(!response.ok)throw Error('The local lens processor could not be loaded.');
      return WebAssembly.compile(await response.arrayBuffer());
    })().catch(error=>{compiled=undefined;throw error;});
  }
  return compiled;
}

export async function applyCPU(image,params,depth,cancel) {
  const {width:w,height:h,data,linear}=image;
  const check=()=>{if(cancel?.())throw new DOMException('Lens canceled','AbortError');};
  check();
  const {pitch,f,n,blades,swirl,soft,ca,distortion,flare,ghost,vig,focus,amount,ratio}=params;
  const values=Float32Array.of(pitch,f,n,blades,swirl,soft,ca,distortion,flare,ghost,vig,focus,amount,ratio);
  if(!values.every(Number.isFinite)||pitch<=0||f<=0||n<1||focus*1000<=f||ratio<1||ratio>2.4||
     amount<0||amount>1||soft<0||Math.abs(distortion)>1||Math.abs(ca)>1e5)
    throw new RangeError('Invalid optical parameters.');
  const {w:dw,h:dh,data:z}=depth??{w:1,h:1,data:Uint8Array.of(128)};
  for(const dim of [w,h,dw,dh]){
    if(!Number.isInteger(dim)||dim<1||dim>131072)throw new RangeError('Invalid lens image size.');
  }
  if(data.length!==w*h*4||data.BYTES_PER_ELEMENT!==1||z.length!==dw*dh||z.BYTES_PER_ELEMENT!==1||
     (linear&&(!(linear instanceof Float32Array)||linear.length!==w*h*3)))
    throw new RangeError('Invalid lens image or depth plane.');
  const scatter=!!(flare||ghost||ratio!==1);
  const scale=Math.min(1,1024/Math.max(w,h));
  const sw=Math.max(1,Math.round(w*scale)),sh=Math.max(1,Math.round(h*scale));
  const pixels=w*h,planes=soft?3:2,lighting=scatter?16*sw*sh:0;
  const size=4*pixels*(1+planes)+lighting+z.length+values.byteLength;
  const budget='Lens processing needs more memory. Reduce the image size or disable the lens.';
  if(size>765*1024*1024)throw new RangeError(budget);
  const api=new WebAssembly.Instance(await moduleForLens()).exports;
  api._initialize();
  const ptr=api.malloc(size);
  if(!ptr)throw new RangeError(budget);
  try {
    const buffer=api.memory.buffer;
    const raw=ptr+values.byteLength;
    const work=raw+4*pixels,lights=work+4*pixels*planes,map=lights+lighting;
    new Float32Array(buffer,ptr,values.length).set(values);
    const rgba=new Uint8ClampedArray(buffer,raw,data.length);
    rgba.set(data);
    new Uint8Array(buffer,map,z.length).set(z);
    const stages=[0,...(amount?[1]:[]),...(soft?[2,3,4,5]:[]),6,...(scatter?[7]:[]),8];
    let last=performance.now();
    const output=linear?new Float32Array(linear.length):undefined;
    // Reuse the alternate PSF buffer as the unmapped input to stage 0 and
    // the final float output of stage 8. This keeps peak WASM memory fixed.
    const inputPlane=new Float32Array(buffer,work+(amount?4*pixels:0),pixels);
    const outputPlane=new Float32Array(buffer,work+4*pixels,pixels);
    for(let c=0;c<3;c++) for(const stage of stages){
      if(linear&&stage===0)for(let i=0;i<pixels;i++)inputPlane[i]=linear[i*3+c];
      const rows=stage===7?h:Math.max(1,Math.floor((stage===1?16000:250000)/w));
      for(let y=0;y<h;y+=rows){
        if(performance.now()-last>30){
          await new Promise(resolve=>setTimeout(resolve,0));
          last=performance.now();
        }
        check();
        api.lens(stage,c,y,Math.min(h,y+rows),w,h,sw,sh,raw,map,dw,dh,ptr,work,scatter?lights:0,+!!linear);
      }
      if(linear&&stage===8)for(let i=0;i<pixels;i++)output[i*3+c]=outputPlane[i];
    }
    const out=rgba.slice();
    if(amount)for(let i=3;i<data.length;i+=4)out[i]=data[i];
    return {width:w,height:h,data:out,linear:output};
  } finally {api.free(ptr);}
}
