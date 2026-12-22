// SPDX-License-Identifier: GPL-3.0-only
// Shared geometry for both browser backends. Distances are micrometres.

const clipped = (n,lo,hi) => Math.max(lo,Math.min(n,hi));

export function sourceBounds(a,job) {
  const {s,p,stock,sourcePitch:sp,pitch,sampledWidth:w,sampledHeight:h}=a;
  const halo=Math.max(stock.native===7?520:stock.native===8?295:stock.native<=1?103:stock.native===4?65:50,...p.params.subarray(0,6));
  const pad=3+Math.ceil(1.9*a.cell/sp)+Math.min(128,Math.ceil(3*halo/sp))+
    Math.min(128,Math.ceil(3*p.params[9]/sp))+(a.paper?Math.min(128,Math.ceil(13.2*a.print_blur/sp)):0)+
    (s.diffusion?Math.min(384,Math.ceil(460/sp)):0);
  const left=a.x0+job.x*pitch,top=a.y0+job.y*pitch;
  function bounds(start,len,limit) {
    const first=clipped(Math.floor(start/sp)-pad,0,limit-1);
    const end=clipped(Math.ceil((start+len*pitch)/sp),1,limit);
    return [first,Math.min(limit,end+pad)-first];
  }
  const [x,width]=bounds(left,job.width,w),[y,height]=bounds(top,job.height,h);
  return {x,y,width,height,left,top};
}

export function siteBox(a,{x,y,radius,stride=1}) {
  const {sourcePitch:sp,cell}=a;
  if (!Number.isFinite(x+y+radius+stride)||radius<=0||stride<1||!Number.isInteger(stride)) {
    throw new RangeError('Invalid inspection window.');
  }
  const box=[x-radius,y-radius,x+radius,y+radius];
  if (box.some(v=>Math.abs(v/cell)>2**29)) throw new RangeError('Inspection outside supported bounds.');
  const x0=Math.floor(box[0]/sp)-1,y0=Math.floor(box[1]/sp)-1;
  const width=Math.ceil(box[2]/sp)-x0+1,height=Math.ceil(box[3]/sp)-y0+1;
  while ((Math.ceil(2*radius/cell/stride)+4)**2*a.layers>300000) stride*=2;
  const firstX=Math.floor(box[0]/cell/stride)*stride,firstY=Math.floor(box[1]/cell/stride)*stride;
  const nx=Math.ceil((box[2]/cell-firstX)/stride)+1,ny=Math.ceil((box[3]/cell-firstY)/stride)+1;
  return {x:x0,y:y0,width,height,sites:{firstX,firstY,nx,ny,stride,box}};
}

export async function compose(a,opts,maxSide,render,Output=opts.linear?Float32Array:Uint8ClampedArray) {
  const {width,height,pitch,frameWidth,frameHeight,sourceWidth,sourceHeight,cell,layers,ev}=a;
  const linear=!!opts.linear;
  const post=!a.negative && a.layer<0;
  let guard=post ? (a.scanner ? Math.min(768,Math.ceil(4*a.scanner[0]/pitch)+Math.ceil(4*Math.max(.6,12/pitch))) : 0)+
              (a.s.print_mode==='Slide projection' ? Math.min(384,Math.ceil(96/pitch)) : 0) : 0;
  if (pitch<a.sourcePitch*(1-1e-8) && width*height>1) guard=Math.min(128,guard);
  // A regional render needs neighboring samples beyond the visible rect.
  // Keep the requested sample lattice at physical film edges and clamp
  // only after applying the scanner, as in Field._scan_window on desktop.
  const bounds=(origin,length,physical)=>{
    if (!opts.region || !guard) return [0,length];
    const lo=Math.ceil(-origin/pitch-.5-1e-8),hi=Math.ceil((physical-origin)/pitch-.5-1e-8);
    return hi<=0||lo>=length||lo>=hi ? [0,length] : [lo,hi];
  };
  const [minX,maxX]=bounds(a.x0,width,frameWidth),[minY,maxY]=bounds(a.y0,height,frameHeight);
  const limit=Math.floor(maxSide+1.e-8);
  const fits=!opts.region && Math.max(width,height)<=limit;
  const side=Math.max(16,fits?limit:limit-2*guard);
  const channels=linear?3:4;
  const data=new Output(width*height*channels);
  for (let y=0;y<height;y+=side) {
    for (let x=0;x<width;x+=side) {
      if (opts.cancel?.()) throw new DOMException('Superseded','AbortError');
      const right=Math.min(width,x+side),bottom=Math.min(height,y+side);
      const left=Math.max(minX,Math.min(x,maxX-1)-guard);
      const top=Math.max(minY,Math.min(y,maxY-1)-guard);
      const n=Math.min(maxX,Math.max(right,minX+1)+guard)-left;
      const m=Math.min(maxY,Math.max(bottom,minY+1)+guard)-top;
      // Copy straight from mapped GPU memory or the WebAssembly heap while
      // the view is valid. Never retain a tile after unmap or arena release.
      function write(block) {
        if (left===0 && n===width && x===0 && right===width && top===y && m===bottom-y) {
          data.set(block,y*width*channels);
          return;
        }
        for (let j=y;j<bottom;j++) {
          const row=(clipped(j,minY,maxY-1)-top)*n;
          if (x>=minX && right<=maxX) {
            const i=(row+x-left)*channels;
            data.set(block.subarray(i,i+(right-x)*channels),(j*width+x)*channels);
          } else {
            for (let k=x;k<right;k++) {
              const i=(row+clipped(k,minX,maxX-1)-left)*channels;
              data.set(block.subarray(i,i+channels),(j*width+k)*channels);
            }
          }
        }
      }
      await render({x:left,y:top,width:n,height:m,linear,write});
      if (opts.cancel?.()) throw new DOMException('Superseded','AbortError');
      opts.progress?.((y*width+(bottom-y)*right)/(height*width));
    }
  }
  return {data,width,height,pitch,frameWidth,frameHeight,sourceWidth,sourceHeight,cell,layers,ev};
}
