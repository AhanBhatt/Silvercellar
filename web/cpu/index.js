// SPDX-License-Identifier: GPL-3.0-only
import {sourceBounds,compose,siteBox} from '../engine/tiles.js';
import {plan,srgb} from '../engine/profile.js';

// The reactor has no filesystem, clock, network or thread privileges.
export async function createCPU() {
  const unavailable = () => 52; // WASI ENOSYS
  const imports = {wasi_snapshot_preview1: {
    fd_write:unavailable, fd_seek:unavailable, fd_close:unavailable, poll_oneoff:unavailable
  }};
  const url = new URL('../film.wasm', import.meta.url);
  const module = await WebAssembly.instantiate(await (await fetch(url)).arrayBuffer(),imports);
  const api = module.instance.exports;
  api._initialize();
  const memory = () => api.memory.buffer;
  const bytes = (ptr,n) => new Uint8Array(memory(),ptr,n);
  let last;
  function arena(action) {
    const blocks=[];
    function alloc(n){
      const ptr=api.malloc(n);
      if(!ptr) throw new RangeError('Browser memory exhausted. Try a smaller photograph.');
      blocks.push(ptr);
      return ptr;
    }
    try { return action(alloc); }
    finally { for (const ptr of blocks.reverse()) api.free(ptr); }
  }

  // Construct a halo-padded window without duplicating the decoded full frame in WASM.
  function process(image,a,job) {
    return arena(alloc=>{
      const {p,s,stock,sourcePitch:sp,pitch}=a;
      const {width,height,sites}=job;
      const {left,top,x:x0,y:y0,width:n,height:m}=sourceBounds(a,job);
      if(n*m>3600000 || width*height>2200000) throw new RangeError('Window exceeds the memory budget. Zoom in further.');
      const channels=image.reduced?3:4;
      const input=alloc(n*m*(image.reduced?12:4));
      const data=image.reduced ? new Float32Array(memory(),input,n*m*3) : bytes(input,n*m*4);
      for(let j=0;j<m;j++){
        const i=((j+y0+image.oy)*image.width+image.ox+x0)*channels;
        data.set(image.data.subarray(i,i+n*channels),j*n*channels);
      }
      const scan=a.scanner;
      let grade=s.grade;
      if(stock.mono||stock.positive) grade+=s.print_mode==='Cinema print'?.65:s.print_mode==='Photographic paper'?.08:0;
      const params=alloc(85*8),P=new Float64Array(memory(),params,85);
      P.set([left,top,pitch,sp,n,m,x0,y0,width,height,stock.native,a.layer,+a.paper,+a.preview,
        s.seed>>>0,a.exposure,a.wb,a.push,a.halation,a.grain,s.contrast,a.balance,a.cell,
        a.fog,s.cross_process,s.bleach,a.print_blur,+a.negative,s.hdr_ev,s.highlights,s.flash,s.diffusion,
        +(s.print_mode==='Slide projection'),grade,s.print_ev,
        ...(scan?scan.flat():Array(8).fill(0)),s.hdr_gain]);
      if(sites) P.set(sites.box,44);
      // Finish writing parameters BEFORE allocating profile memory. A
      // WebAssembly memory.grow detaches all existing JS typed arrays.
      P[48]=+!!job.linear;
      P[49]=+!!image.reduced;
      P[50]=+!!s.calibration?.length;
      if(P[50]) P.set(s.calibration,51);
      P.set([a.sampledWidth,a.sampledHeight,a.ambient,a.blueLight],81);
      const arrays=[p.params,p.raw,p.curves,p.pre,p.sigma,a.table,p.neg];
      const pointers=arrays.map(arr=>{
        const ptr=alloc(arr.byteLength);
        new Float32Array(memory(),ptr,arr.length).set(arr);
        return ptr;
      });
      const output=sites?0:alloc(width*height*(job.linear?12:4));
      const base=sites?alloc(width*height*12):0,logs=sites?alloc(width*height*12):0;
      api.tile(params,input,output,...pointers,base,logs);
      if(!sites&&job.linear) return new Float32Array(memory(),output,width*height*3).slice();
      if(!sites) return new Uint8ClampedArray(bytes(output,width*height*4));
      const {firstX,firstY,nx,ny,stride}=sites;
      const cap=nx*ny*a.layers;
      if(cap>360000) throw new RangeError('Too many sites');
      const ptr=alloc(cap*72);
      const count=api.sites(params,base,logs,pointers[4],ptr,firstX,firstY,nx,ny,stride,a.layers,+stock.positive,cap);
      if(count<0) throw new Error('Invalid site count');
      return new Float32Array(memory(),ptr,count*18).slice();
    });
  }
  let preview;
  function sampled(image,a,window) {
    const {sampledWidth:w,sampledHeight:h,sourceX:ox,sourceY:oy,sourceWidth,sourceHeight}=a;
    if(w===sourceWidth&&h===sourceHeight) return image.linear?
      {width:image.width,height:image.height,ox,oy,data:image.linear,reduced:true}:{...image,ox,oy};
    if(preview?.source===image&&preview.width===w&&preview.height===h&&preview.crop===sourceWidth)
      return preview;
    // Integrate source light before the response curves. Filtering an sRGB
    // preview in a canvas is biased at edges and clips to eight bits.
    const rx=sourceWidth/w,ry=sourceHeight/h;
    // For an intermediate zoom only integrate the padded camera tile. A
    // full-frame float pyramid can exceed the memory of a phone by itself.
    const {x:x0,y:y0,width,height}=window??{x:0,y:0,width:w,height:h};
    const data=new Float32Array(width*height*3);
    const linear=image.linear,src=linear??image.data,channels=linear?3:4;
    for(let j=y0;j<y0+height;j++){
      const top=oy+j*ry,bottom=Math.min(oy+sourceHeight,oy+(j+1)*ry);
      for(let i=x0;i<x0+width;i++){
        const left=ox+i*rx,right=Math.min(ox+sourceWidth,ox+(i+1)*rx);
        let r=0,g=0,b=0;
        for(let y=Math.floor(top);y<bottom;y++){
          const fy=Math.min(y+1,bottom)-Math.max(y,top);
          let k=channels*(y*image.width+Math.floor(left));
          for(let x=Math.floor(left);x<right;x++,k+=channels){
            const weight=fy*(Math.min(x+1,right)-Math.max(x,left));
            r+=(linear?src[k]:srgb[src[k]])*weight;
            g+=(linear?src[k+1]:srgb[src[k+1]])*weight;
            b+=(linear?src[k+2]:srgb[src[k+2]])*weight;
          }
        }
        const dst=((j-y0)*width+i-x0)*3;
        data[dst]=r/(rx*ry);
        data[dst+1]=g/(rx*ry);
        data[dst+2]=b/(rx*ry);
      }
    }
    if(window)return {width,height,ox:-x0,oy:-y0,reduced:true,data};
    return preview={source:image,width:w,height:h,ox:0,oy:0,crop:sourceWidth,reduced:true,data};
  }

  async function develop(image,settings,opts={}){
    const a=await plan(image,settings,opts);
    const src=opts.viewport&&opts.region&&a.sampledWidth<a.sourceWidth?null:sampled(image,a);
    const side=Math.min(512,Math.max(32,Math.floor(760*a.sourcePitch/a.pitch)));
    const result=await compose(a,opts,side,async job=>{
      const block=process(src??sampled(image,a,sourceBounds(a,job)),a,job);
      if(a.width>side||a.height>side) await new Promise(r=>setTimeout(r,0));
      return block;
    });
    last={image,settings:a.s,meterEV:a.ev};
    return result;
  }

  async function sites(opts){
    if(!last) throw new Error('Develop an image before inspecting sites.');
    const {image,settings}=last;
    const a=await plan(image,settings,{meterEV:last.meterEV});
    return process(sampled(image,a),a,siteBox(a,opts));
  }
  return {backend:'WebAssembly',develop,sites,destroy(){last=null;preview=null;}};
}
