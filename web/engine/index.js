// SPDX-License-Identifier: GPL-3.0-only
// Browser film developer. All camera pixels stay in this origin's memory.
// Inputs are immutable. A single engine processes one request at a time.
import {sourceBounds,compose,siteBox} from './tiles.js';
import {plan} from './profile.js';
import {film,project,inspect} from './film.js';
export {catalog, profile, meter, plan} from './profile.js';

const strideBytes=512;
const stages=['prepare','expose','convolve','spill','inhibit','develop','scan','printGrade','finish','sites'];
const triple = n => [n,n,n];
const clipped = (n,lo,hi) => Math.max(lo,Math.min(n,hi));

export async function createEngine() {
  if (!navigator.gpu) throw new Error('WebGPU is unavailable.');
  // A requested power preference can fail even when the browser's default
  // adapter works. Probe hardware before accepting a software implementation.
  let fallback, failure;
  for(const options of [{powerPreference:'high-performance'},{},{powerPreference:'low-power'},{featureLevel:'compatibility'}]){
    try{
      const a=await navigator.gpu.requestAdapter(options);
      if(!a)continue;
      const info=a.info||{};
      const name=[info.vendor,info.architecture,info.description].join(' ');
      if(info.isFallbackAdapter||a.isFallbackAdapter||/swiftshader|llvmpipe|software rasterizer|microsoft basic render|lavapipe/i.test(name)){
        fallback??=a;continue;
      }
      // Some drivers advertise a binding size they reject at device creation.
      // Subsequent preferences use the WebGPU baseline, including the same GPU.
      return await createDeveloper(a,false,!failure);
    }catch(e){failure=e;}
  }
  if(fallback)return createDeveloper(fallback,true,false);
  throw failure||new Error('The browser did not offer a WebGPU adapter.');
}
async function createDeveloper(adapter,software,allowLarge) {
  // Keep a 48 MP camera frame resident for desktop adjustments when
  // supported. A higher binding limit alone allocates no device memory.
  const mobile=/Mobi|iPad|iPhone|Android/i.test(navigator.userAgent||'');
  const roomy=!mobile&&(navigator.deviceMemory??8)>=8;
  const bytes=208*1024*1024;
  const large=allowLarge&&roomy&&adapter.limits.maxStorageBufferBindingSize>=bytes&&adapter.limits.maxBufferSize>=bytes;
  const device=await adapter.requestDevice(large?{requiredLimits:{maxStorageBufferBindingSize:bytes}}:{});
  const previewBudget=mobile?52e6:large?bytes:100e6;
  try {
    const shader=device.createShaderModule({label:'Silvercellar film',code:film+project+inspect});
    const compilation=await shader.getCompilationInfo();
    for (const message of compilation.messages) {
      if (message.type==='error') throw new Error('Film shader '+message.lineNum+': '+message.message);
    }
    const layout=device.createBindGroupLayout({
      entries:Array.from({length:9},(_,binding)=>({
        binding,visibility:GPUShaderStage.COMPUTE,
        buffer:binding===0 ? {type:'uniform',hasDynamicOffset:true,minBindingSize:strideBytes}
          : {type:[1,2,8].includes(binding)?'read-only-storage':'storage'}
      }))
    });
    const pipelineLayout=device.createPipelineLayout({bindGroupLayouts:[layout]});
    const pipelines=Object.fromEntries(await Promise.all(stages.map(async entryPoint=>[
      entryPoint, await device.createComputePipelineAsync({
        label:'Film '+entryPoint,layout:pipelineLayout,compute:{module:shader,entryPoint}
      })
    ])));
    const developer=new Developer(device,layout,pipelines,adapter.info,previewBudget);
    developer.software=software;
    return developer;
  } catch(error) {
    device.destroy();
    throw error;
  }
}

// Native scatter and interlayer kernels normalize over 128 samples before
// truncation at 3 sigma. Scanner kernels use OpenCV's 4 sigma support.
function gaussian(sigmas,scanner) {
  const x=sigmas.map(v=>scanner && v<.16 ? 0 : clipped(v,.01,scanner?96:Infinity));
  const radius=scanner ? Math.floor(Math.round(8*Math.max(...x)+1)/2) : Math.min(128,Math.ceil(3*Math.max(...x)));
  const weights=new Float32Array((radius+1)*4);
  for (let c=0;c<3;c++) {
    weights[c]=1;
    if (!x[c]) continue;
    let sum=1;
    for (let i=1;i<=(scanner ? radius : 128);i++) {
      const k=Math.exp(-.5*i*i/(x[c]*x[c]));
      sum+=2*k;
      if (i<=radius) weights[4*i+c]=k;
    }
    for (let i=0;i<=radius;i++) weights[4*i+c]/=sum;
  }
  return {radius,weights};
}

function parameters(a,job,tile) {
  const {p,s,stock,sourcePitch:sp,pitch,cell}=a;
  const u=new Float32Array(strideBytes/4);
  const {x,y,width,height,left,top}=tile;
  const ox=(left+pitch/2)/cell, oy=(top+pitch/2)/cell;
  const rx=a.sourceWidth/a.sampledWidth,ry=a.sourceHeight/a.sampledHeight;
  const sx=Math.floor(x*rx),sy=Math.floor(y*ry);
  const sw=Math.min(a.sourceWidth,Math.ceil((x+width)*rx))-sx;
  const sh=Math.min(a.sourceHeight,Math.ceil((y+height)*ry))-sy;
  let grade=s.grade;
  if (stock.mono||stock.positive) grade+=s.print_mode==='Cinema print' ? .65 : s.print_mode==='Photographic paper' ? .08 : 0;
  u.set([width,height,x,y,job.width,job.height,sp,pitch,cell,a.layer,stock.native,+a.preview,
    a.exposure,a.wb,a.push,a.grain,s.contrast,a.balance,a.halation,a.fog,
    +a.paper,a.print_blur,s.cross_process,s.bleach]);
  new Uint32Array(u.buffer).set([s.seed>>>0,a.table.byteOffset/4,p.neg.byteOffset/4,+a.negative,
    ...[p.raw,p.curves,p.pre,p.sigma].map(t=>t.byteOffset/4)],24);
  u.set([2**s.hdr_ev,s.highlights,s.flash*.018,s.hdr_gain,
    Math.floor(ox),Math.floor(oy),ox-Math.floor(ox),oy-Math.floor(oy),
    (left+pitch/2)/sp-.5-x,(top+pitch/2)/sp-.5-y,pitch/sp,a.ambient,
    sw,sh,sx+a.sourceX,sy+a.sourceY,
    rx,ry,x*rx-sx,y*ry-sy,
    2**((grade-2)*.20),2**s.print_ev,+(s.print_mode==='Slide projection'),+!!job.linear],32);
  if (a.scanner) {
    const [,sharpen,dmax,gamma,gains,sat]=a.scanner;
    u.set([sharpen,10**(-dmax),gamma,sat,...gains,1],56);
  }
  u[80]=.43*s.diffusion;
  u[83]=a.blueLight;
  // The site pass reuses this slot after exposure. Blur flags change between passes.
  u.set([a.sampledWidth,a.sampledHeight],72);
  if (s.calibration?.length) {
    u[81]=1;
    s.calibration.forEach((v,i)=>u[84+4*Math.floor(i/3)+i%3]=v);
  }
  return u;
}

function commands(a,job,tile,u,reuse) {
  const {p,s,sourcePitch:sp,stock}=a;
  const {width:w,height:h}=tile;
  const {width:ow,height:oh}=job;
  const uniform=new Uint8Array(strideBytes*40), weights=new Float32Array(4096*4);
  const steps=[];
  let offset=0;
  const words=new Uint32Array(u.buffer);
  function step(stage,x=w,y=h,z=1) {
    uniform.set(new Uint8Array(u.buffer),steps.length*strideBytes);
    steps.push([stage,Math.ceil(x/8),Math.ceil(y/8),z]);
  }
  function blur(sigmas,from,to,gain=[1,1,1],add=false,view=false,sourceFilter=false) {
    const [x,y]=view ? [ow,oh] : [w,h];
    const {radius,weights:values}=gaussian(sigmas,view||sourceFilter);
    weights.set(values,offset*4);
    const temp=view?0:3;
    if (radius && values.subarray(4,7).some(v=>v!==0)) {
      words.set([from,temp,radius,offset],64);
      u.set([1,1,1,0],68);
      words.set([x,y],78);
      u[82]=0;
      step('convolve',x,y);
      from=temp;
    }
    words.set([from,to,from===temp?radius:0,offset],64);
    u.set([...gain,+add],68);
    words.set([x,y],78);
    u[82]=1;
    step('convolve',x,y);
    offset+=radius+1;
  }
  if (!reuse) {
    step('prepare');
    if (s.diffusion) {
      // Diffusion convolves decoded light before spectral exposure.
      blur(triple(30/sp),0,1,triple(.7),false,false,true);
      blur(triple(115/sp),0,1,triple(.3),true,false,true);
    }
    step('expose');
    const spread=stock.native===7?16:stock.native===8?34:stock.native===9?17:0;
    const scales=i=>Array.from(p.params.subarray(i,i+3),v=>(spread?Math.hypot(v,spread):v)/sp);
    const scatter=Array.from(p.params.subarray(6,9));
    blur(scales(0),0,1,scatter.map(v=>1-v));
    blur(scales(3),0,1,scatter,true);
    if (a.halation>0) {
      const arc=stock.native===7,ember=stock.native===8;
      const primary=arc?[.025,.15,.31]:ember?[.55,.14,.045]:
        stock.native<=1?[.28,.059,.007]:stock.mono?triple(.015):[.015,.005,0];
      const gain=v=>v*a.halation;
      blur(triple((arc?92:ember?83:stock.native===4?65:50)/sp),0,1,primary.map(gain),true);
      if (stock.native<=1||arc||ember) {
        step('spill');
        const widths=arc?[195,395,520]:ember?[295,180,125]:[103,80,65];
        const spill=arc?[.115,1.17,2.65]:ember?[.92,.22,.035]:[.28*1.65,.059*.8,0];
        blur(widths.map(v=>v/sp),0,1,spill.map(gain),true);
      }
    }
    step('inhibit');
    if (!stock.mono) blur(triple(p.params[9]/sp),2,1);
    step('develop');
    if (a.paper && sp<13*a.print_blur) {
      blur((stock.mono?triple(4):[4.2,4,4.4]).map(v=>v*a.print_blur/sp),2,1);
    }
  }
  if (job.sites) {
    const {firstX,firstY,nx,ny,stride}=job.sites;
    u.set([firstX,firstY,stride,a.layers],72);
    words.set([nx,ny],76);
    step('sites',nx,ny,a.layers);
  } else {
    step('scan',ow,oh);
    if (!a.negative && a.layer<0) {
      if (u[54]) blur(triple(24/a.pitch),3,2,undefined,false,true);
      if (u[54]||u[52]!==1||u[53]!==1) step('printGrade',ow,oh);
      if (a.scanner) {
        blur(triple(a.scanner[0]/a.pitch),3,2,undefined,false,true);
        blur(triple(Math.max(.6,12/a.pitch)),2,1,undefined,false,true);
      }
    }
    step('finish',ow,oh);
  }
  return {steps,uniform:uniform.subarray(0,steps.length*strideBytes),weights:weights.subarray(0,offset*4)};
}

function cameraPixels(image,u) {
  const [w,h,ox,oy]=u.subarray(44,48);
  const src=image.linear??image.data,c=image.linear?3:4;
  if (w===image.width && ox===0) return src.subarray(c*oy*w,c*(oy+h)*w);
  const cropped=image.linear?new Float32Array(w*h*3):new Uint8Array(w*h*4);
  for (let j=0;j<h;j++) {
    const start=c*((j+oy)*image.width+ox);
    cropped.set(src.subarray(start,start+w*c),j*w*c);
  }
  return cropped;
}

function cacheKey(a) {
  return [a.s.stock,a.sourcePitch,a.sampledWidth,a.sampledHeight,a.sourceX,a.sourceY,a.exposure,
          a.wb,a.halation,a.push,a.fog,a.paper,a.print_blur,a.s.cross_process,a.s.bleach,
          a.s.hdr_ev,a.s.highlights,a.s.flash,a.s.diffusion].join('|');
}

class Developer {
  constructor(device,layout,pipelines,info,previewBudget) {
    this.previewBudget=previewBudget;
    this.device=device;
    this.layout=layout;
    this.pipelines=pipelines;
    this.backend='WebGPU';
    this.info=info;
    this.buffers=new Map();
    this.limit=Math.min(device.limits.maxStorageBufferBindingSize,device.limits.maxBufferSize);
    this.mobile=!!navigator.userAgent?.match(/Mobi|iPad|iPhone|Android/i);
    this.tileSize=this.mobile ? 960 : 1600;
    device.lost.then(details=>{this.failure=new Error(details.message||'GPU connection lost.');});
  }
  destroy() {
    for (const b of this.buffers.values()) b.destroy();
    this.buffers.clear();
    this.device.destroy();
    this.last=this.cache=this.profileBuffer=this.uploaded=null;
  }
  buffer(name,size,usage=GPUBufferUsage.STORAGE) {
    const existing=this.buffers.get(name);
    size=Math.max(16,Math.ceil(size/16)*16);
    if (existing?.size>=size) return existing;
    if (size>this.limit) throw new RangeError('GPU tile exceeds the storage buffer limit.');
    existing?.destroy();
    const buffer=this.device.createBuffer({label:'Silvercellar '+name,size,usage});
    this.buffers.set(name,buffer);
    return buffer;
  }
  async run(image,a,job) {
    const device=this.device;
    if (this.failure) throw this.failure;
    const tile=sourceBounds(a,job);
    const key=cacheKey(a);
    const cached=this.cache;
    let reuse=false;
    if (cached && cached.image===image && cached.key===key) {
      const hit=cached.tile;
      if (hit.x<=tile.x && hit.y<=tile.y && hit.x+hit.width>=tile.x+tile.width &&
          hit.y+hit.height>=tile.y+tile.height) {
        Object.assign(tile,{x:hit.x,y:hit.y,width:hit.width,height:hit.height});
        reuse=true;
      }
    }
    const u=parameters(a,job,tile);
    u[124]=+!!image.linear;
    u[125]=job.videoCurve??-1;
    // A preview can leave the whole immutable camera frame resident. Address
    // later zoom and export tiles inside it without slicing and uploading the
    // overlapping halos again. Keep the tile-local resampling grid unchanged.
    const [width,height,x,y]=u.subarray(44,48),src=this.uploaded;
    const resident=src?.image===image&&x>=src.x&&y>=src.y&&
      x+width<=src.x+src.width&&y+height<=src.y+src.height;
    // Preserve all offset bits on photographs larger than 16 MP.
    new Uint32Array(u.buffer).set(resident?[src.width,(y-src.y)*src.width+x-src.x]:[width,0],126);
    const srcBytes=u[44]*u[45]*(image.linear?12:4);
    const outBytes=job.sites ? job.sites.nx*job.sites.ny*a.layers*72 :
                      job.width*job.height*(job.videoCurve!==undefined?8:job.linear?12:4);
    const capacity=Math.max(job.width*job.height,tile.width*tile.height)*16;
    if (Math.max(capacity,srcBytes,outBytes)>this.limit) throw new RangeError('GPU tile size limit exceeded.');
    const usage=GPUBufferUsage;
    const upload=usage.STORAGE|usage.COPY_DST;
    const stages=['raw','signal','dye','scratch'];
    if (this.buffers.get('raw')?.size<capacity) reuse=false;
    const {uniform,weights,steps}=commands(a,job,tile,u,reuse);
    const compiled=a.p.raw.buffer;
    const resources=[
      this.buffer('uniform',uniform.length,usage.UNIFORM|usage.COPY_DST),
      this.buffer('profile',compiled.byteLength,upload),
      this.buffer('camera',srcBytes,upload),
      ...stages.map(name=>this.buffer(name,capacity)),
      this.buffer('output',outBytes,usage.STORAGE|usage.COPY_SRC),
      this.buffer('filters',weights.byteLength,upload)
    ];
    const readable=this.buffer('readback',outBytes,usage.MAP_READ|usage.COPY_DST);
    const bind=device.createBindGroup({layout:this.layout,
      entries:resources.map((buffer,binding)=>({binding,resource:binding ? {buffer} : {buffer,size:strideBytes}}))});
    const q=device.queue;
    q.writeBuffer(resources[0],0,uniform);
    if (this.profileBuffer!==compiled) {
      q.writeBuffer(resources[1],0,compiled);
      this.profileBuffer=compiled;
    }
    // Most adjustments reuse the same crop. Keep immutable camera bytes
    // on the adapter, even when the emulsion must be developed again.
    if (!reuse&&!resident) {
      q.writeBuffer(resources[2],0,cameraPixels(image,u));
      this.uploaded={image,width,height,x,y};
    }
    if (weights.length) q.writeBuffer(resources[8],0,weights);
    const encoder=device.createCommandEncoder();
    const pass=encoder.beginComputePass();
    for (let i=0;i<steps.length;i++) {
      const [name,x,y,z]=steps[i];
      pass.setPipeline(this.pipelines[name]);
      pass.setBindGroup(0,bind,[i*strideBytes]);
      pass.dispatchWorkgroups(x,y,z);
    }
    pass.end();
    encoder.copyBufferToBuffer(resources[7],0,readable,0,outBytes);
    q.submit([encoder.finish()]);
    this.cache=null;
    await readable.mapAsync(GPUMapMode.READ,0,outBytes);
    try {
      const bytes=readable.getMappedRange(0,outBytes);
      // Scanner convolution borrows the log-exposure and density buffers.
      if (!a.scanner && a.s.print_mode!=='Slide projection') this.cache={image,key,tile};
      if (job.videoCurve!==undefined) {
        const rgba=new Uint16Array(bytes),rgb=new Uint16Array(job.width*job.height*3);
        for (let i=0,j=0;i<rgba.length;i+=4) {
          if (rgba[i+3]) throw Error('Nonfinite video sample.');
          rgb[j++]=rgba[i];rgb[j++]=rgba[i+1];rgb[j++]=rgba[i+2];
        }
        return job.write(rgb);
      }
      if(job.sites)return new Float32Array(bytes.slice(0));
      job.write(job.linear?new Float32Array(bytes):new Uint8ClampedArray(bytes));
    } finally {
      readable.unmap();
    }
  }
  async execute(image,a,job) {
    this.device.pushErrorScope('out-of-memory');
    this.device.pushErrorScope('validation');
    try {
      return await this.run(image,a,job);
    } finally {
      const validation=await this.device.popErrorScope();
      const allocation=await this.device.popErrorScope();
      if (validation||allocation) {
        this.cache=this.profileBuffer=this.uploaded=null;
        throw new Error(validation?.message||allocation?.message||'GPU allocation failed.');
      }
    }
  }
  async develop(image,settings,opts={}) {
    const {videoCurve}=opts;
    if (videoCurve!==undefined && (!opts.linear||![0,3,4].includes(videoCurve)))
      throw new RangeError('Unsupported video output transfer.');
    const a=await plan(image,settings,opts);
    const srcFactor=Math.max(a.sourceWidth/a.sampledWidth,a.sourceHeight/a.sampledHeight);
    // Exports and microscope crops retain the small tiled working set.
    const maxUpload=Math.min(this.limit,a.preview?this.previewBudget:this.mobile?52e6:100e6);
    const sampleBytes=image.linear?12:4;
    const inputBudget=a.sourceWidth*a.sourceHeight*sampleBytes<=maxUpload ?
      Math.max(a.sampledWidth,a.sampledHeight) : Math.sqrt(maxUpload/sampleBytes)/srcFactor;
    // Keep shader dispatch duration bounded on coarse, high-area apertures.
    const cost=a.preview||!a.grain ? 12 : Math.max(12,a.pitch/a.cell);
    const maxSide=Math.min(this.tileSize,Math.max(32,this.tileSize*24/cost),
               Math.min(inputBudget,this.tileSize)*a.sourcePitch/a.pitch);
    const result=await compose(a,opts,maxSide,job=>this.execute(image,a,{...job,videoCurve}),
      videoCurve!==undefined?Uint16Array:undefined);
    this.last={image,settings:a.s,ev:a.ev};
    return result;
  }
  async sites({x,y,radius,stride=1}) {
    if (!this.last) throw new Error('Develop an image before inspecting sites.');
    const {image,settings,ev}=this.last;
    const a=await plan(image,settings,{meterEV:ev});
    const {cell}=a;
    const job=siteBox(a,{x,y,radius,stride}),{box}=job.sites;
    const data=await this.execute(image,a,job);
    // Compare unrounded positions at the edge. A packed f32 position can
    // cross a pixel boundary on sheet film. Preserve every hash bit.
    const bits=new Uint32Array(data.buffer);
    let target=0;
    for (let i=0;i<data.length;i+=18) {
      const seed=bits[i+16];
      const cx=(data[i+14]+((seed&255)+.5)/256)*cell;
      const cy=(data[i+15]+(((seed>>>8)&255)+.5)/256)*cell;
      if (cx>=box[0]&&cx<box[2]&&cy>=box[1]&&cy<box[3]) {
        if (target!==i) bits.copyWithin(target,i,i+18);
        target+=18;
      }
    }
    return data.slice(0,target);
  }
}
