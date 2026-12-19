// SPDX-License-Identifier: GPL-3.0-only
import {plan} from '../engine/profile.js';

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
      const {p,s,stock,sourcePitch:sp,pitch,sampledWidth:w,sampledHeight:h}=a;
      const {x,y,width,height,sites}=job;
      const halo=Math.max(s.stock<=1?103:stock.native===4?65:50,...p.params.subarray(0,6));
      const pad=3+Math.ceil(1.9*a.cell/sp)+Math.min(128,Math.ceil(3*halo/sp))+
        Math.min(128,Math.ceil(3*p.params[9]/sp))+(a.paper?Math.min(128,Math.ceil(13.2*a.print_blur/sp)):0)+
        (s.diffusion?Math.min(384,Math.ceil(460/sp)):0);
      const left=a.x0+x*pitch,top=a.y0+y*pitch;
      const bounds=(start,len,limit)=>{
        const lo=Math.min(limit-1,Math.max(0,Math.floor(start/sp)-pad));
        const hi=Math.max(1,Math.min(limit,Math.ceil((start+len*pitch)/sp)+pad));
        return [lo,hi-lo];
      };
      const [x0,n]=bounds(left,width,w),[y0,m]=bounds(top,height,h);
      if(n*m>3600000 || width*height>2200000) throw new RangeError('Window exceeds the memory budget. Zoom in further.');
      const input=alloc(n*m*4), data=bytes(input,n*m*4);
      for(let j=0;j<m;j++){
        const i=((j+y0+image.oy)*image.width+image.ox+x0)*4;
        data.set(image.data.subarray(i,i+n*4),j*n*4);
      }
      const scan=a.scanner;
      let grade=s.grade;
      if(stock.mono||stock.positive) grade+=s.print_mode==='Cinema print'?.65:s.print_mode==='Photographic paper'?.08:0;
      const params=alloc(48*8),P=new Float64Array(memory(),params,48);
      P.set([left,top,pitch,sp,n,m,x0,y0,width,height,stock.native,a.layer,+a.paper,+a.preview,
        s.seed>>>0,a.exposure,a.wb,a.push,a.halation,a.grain,s.contrast,a.balance,a.cell,
        a.fog,s.cross_process,s.bleach,a.print_blur,+a.negative,s.hdr_ev,s.highlights,s.flash,s.diffusion,
        +(s.print_mode==='Slide projection'),grade,s.print_ev,
        ...(scan?scan.flat():Array(8).fill(0)),s.hdr_gain]);
      if(sites) P.set(sites.box,44);
      const arrays=[p.params,p.raw,p.curves,p.pre,p.sigma,a.table,p.neg];
      const pointers=arrays.map(arr=>{
        const ptr=alloc(arr.byteLength);
        new Float32Array(memory(),ptr,arr.length).set(arr);
        return ptr;
      });
      const output=sites?0:alloc(width*height*4);
      const base=sites?alloc(width*height*12):0,logs=sites?alloc(width*height*12):0;
      api.tile(params,input,output,...pointers,base,logs);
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
  function sampled(image,a) {
    const {sampledWidth:w,sampledHeight:h,sourceX:ox,sourceY:oy,sourceWidth,sourceHeight}=a;
    if(w===sourceWidth&&h===sourceHeight) return {...image,ox,oy};
    if(preview?.source===image&&preview.width===w&&preview.height===h&&preview.crop===sourceWidth)
      return preview;
    const c=new OffscreenCanvas(image.width,image.height);
    c.getContext('2d').putImageData(new ImageData(image.data,image.width,image.height),0,0);
    const dst=new OffscreenCanvas(w,h), ctx=dst.getContext('2d');
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(c,ox,oy,sourceWidth,sourceHeight,0,0,w,h);
    c.width=1;
    return preview={source:image,width:w,height:h,ox:0,oy:0,crop:sourceWidth,data:ctx.getImageData(0,0,w,h).data};
  }

  async function develop(image,settings,opts={}){
    const a=await plan(image,settings,opts);
    const {width,height,pitch,frameWidth,frameHeight,sourceWidth,sourceHeight,cell,layers,ev}=a;
    const src=sampled(image,a);
    const data=new Uint8ClampedArray(width*height*4);
    const guard=(a.scanner?Math.min(768,Math.ceil(4*a.scanner[0]/pitch)+Math.ceil(4*Math.max(.6,12/pitch))):0)+
        (a.s.print_mode==='Slide projection'?Math.min(384,Math.ceil(96/pitch)):0);
    const side=Math.min(512,Math.max(32,Math.floor(760*a.sourcePitch/pitch)));
    for(let y=0;y<height;y+=side){
      for(let x=0;x<width;x+=side){
        if(opts.cancel?.()) throw new DOMException('Superseded','AbortError');
        const left=Math.max(0,x-guard),top=Math.max(0,y-guard);
        const n=Math.min(width,x+side+guard)-left,m=Math.min(height,y+side+guard)-top;
        const tile=process(src,a,{x:left,y:top,width:n,height:m});
        for(let j=y;j<Math.min(y+side,height);j++){
          const i=((j-top)*n+x-left)*4;
          data.set(tile.subarray(i,i+Math.min(side,width-x)*4),(j*width+x)*4);
        }
        if(width>side||height>side) await new Promise(r=>setTimeout(r,0));
      }
      opts.progress?.(Math.min(1,(y+side)/height));
    }
    last={image,settings,meterEV:ev};
    return {data,width,height,pitch,frameWidth,frameHeight,sourceWidth,sourceHeight,cell,layers,ev};
  }

  async function sites({x,y,radius,stride=1}){
    const {image,settings}=last;
    const a=await plan(image,settings,{meterEV:last.meterEV});
    const {sourcePitch:sp,cell}=a;
    if(!Number.isFinite(x+y+radius+stride)||radius<=0||stride<1) throw new Error('Invalid location');
    const box=[x-radius,y-radius,x+radius,y+radius];
    const x0=Math.floor(box[0]/sp)-1,y0=Math.floor(box[1]/sp)-1;
    const width=Math.ceil(box[2]/sp)-x0+1,height=Math.ceil(box[3]/sp)-y0+1;
    while((Math.ceil(2*radius/cell/stride)+4)**2*a.layers>300000) stride*=2;
    const firstX=Math.floor(box[0]/cell/stride)*stride,firstY=Math.floor(box[1]/cell/stride)*stride;
    const nx=Math.ceil((box[2]/cell-firstX)/stride)+1,ny=Math.ceil((box[3]/cell-firstY)/stride)+1;
    return process(sampled(image,a),a,{x:x0,y:y0,width,height,sites:{box,firstX,firstY,nx,ny,stride}});
  }
  return {backend:'WebAssembly',develop,sites,destroy(){last=null;preview=null;}};
}
