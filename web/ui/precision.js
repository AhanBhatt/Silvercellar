// SPDX-License-Identifier: GPL-3.0-only
// Direct worker exports. No canvas, display conversion, source EXIF or external codecs.
// Input is the film engine's interleaved linear sRGB Float32 result.
const ascii=s=>new TextEncoder().encode(s);
const decode64=s=>Uint8Array.from(atob(s),ch=>ch.charCodeAt(0));
// Little CMS built-ins generated with imagecodecs.cms_profile, as in imaging.py.
// Both embed "No copyright, use freely". PNG uses zlib.compress(SRGB) in iCCP.
const sRGB=decode64('eJx1kbtLw1AUxn+tiqLVDhYRccig4mBBFMRRKthFHWoFX0sT+xDSGpIUKa6Ci0PBQXTxNfgf6Cq4KgiCIoi4uftaROK5baFF6g0358d373c4+QL+adPIOo0TkM25diwa0RYWl7TmV9rooIt2QgnDsWbmpuL8u77u8al6F1a9/r9Xd7WtJh0DfC3CY4Zlu8IyDdMbrqV4RzhkZBKrwkfCQ7YMKHytdL3ML4rTZf5QbMdjk+BXPbV0Des1bGTsrPCgcF/WzBuVedSXBJK5+TmpPbJ7cYgRJYKGTp41TFzCUnOSWX3fcMk3y7p4DHlbFLDFkSYj3iFR89I1KTUlelIek4LK/W+eTmp0pNw9EIGmZ89774fmXfgpet73sef9nEDDE1zmqv51yWn8U/RiVes7hOAWnF9VNX0PLrah+9FK2ImS1CDbn0rB2xm0L0LnLbQul7OqnHP6APFN+UU3sH8AA3I/uPIL/O1oCA==');
const linear=decode64('AAACNGxjbXMEQAAAbW50clJHQiBYWVogB+cACwAOABYADQAUYWNzcE1TRlQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPbWAAEAAAAA0y1sY21zAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAALZGVzYwAAAQgAAAAwY3BydAAAATgAAABMd3RwdAAAAYQAAAAUY2hhZAAAAZgAAAAsclhZWgAAAcQAAAAUYlhZWgAAAdgAAAAUZ1hZWgAAAewAAAAUclRSQwAAAgAAAAAQZ1RSQwAAAgAAAAAQYlRSQwAAAgAAAAAQY2hybQAAAhAAAAAkbWx1YwAAAAAAAAABAAAADGVuVVMAAAAUAAAAHABMAGkAbgBlAGEAcgAgAFIARwBCbWx1YwAAAAAAAAABAAAADGVuVVMAAAAwAAAAHABOAG8AIABjAG8AcAB5AHIAaQBnAGgAdAAsACAAdQBzAGUAIABmAHIAZQBlAGwAeVhZWiAAAAAAAAD21gABAAAAANMtc2YzMgAAAAAAAQxCAAAF3v//8yUAAAeTAAD9kP//+6H///2iAAAD3AAAwG5YWVogAAAAAAAAb6AAADj1AAADkFhZWiAAAAAAAAAknwAAD4QAALbDWFlaIAAAAAAAAGKXAAC3hwAAGNlwYXJhAAAAAAAAAAAAAQAAY2hybQAAAAAAAwAAAACj1wAAVHsAAEzNAACZmgAAJmYAAA9c');

const littleEndian=new Uint8Array(new Uint16Array([1]).buffer)[0]===1;
export {linear as linearProfile};
const chunkSize=1024*1024;
function u32(n,le=true) {
  const a=new Uint8Array(4);
  new DataView(a.buffer).setUint32(0,n,le);
  return a;
}
function join(...items) {
  const a=new Uint8Array(items.reduce((v,i)=>v+i.length,0));
  let offset=0;
  for(const item of items){a.set(item,offset);offset+=item.length;}
  return a;
}
function invalid() {
  throw new RangeError('The developed image contains a non-finite channel.');
}

const crcTable=Uint32Array.from({length:256},(_,c)=>{
  for(let k=0;k<8;k++) c=(c&1 ? 0xedb88320 : 0)^(c>>>1);
  return c;
});
function pngChunk(name,...parts) {
  const id=ascii(name);
  let crc=-1, n=0;
  for(const part of [id,...parts]){
    for(let i=0;i<part.length;i++)crc=crcTable[(crc^part[i])&255]^(crc>>>8);
    n+=part.length;
  }
  return new Blob([u32(n-4,false),id,...parts,u32(~crc,false)]);
}

// Cache the 65,535 true half-code thresholds. The maximum OETF slope (12.92)
// moves less than one 16-bit code across a 2^-20 linear interval, so a single
// threshold comparison resolves the exact nearest code even near black.
let bins,thresholds;
function prepareCodes() {
  if (bins) return;
  const edges=Float64Array.from({length:65536},(_,i)=>{
    const v=(i+.5)/65535;
    return v<=.04045 ? v/12.92 : ((v+.055)/1.055)**2.4;
  });
  const table=new Uint16Array(1<<20);
  for(let j=0,c=0;j<table.length;j++) {
    if(j/table.length>=edges[c]) c++;
    table[j]=c;
  }
  bins=table;thresholds=edges;
}
function code(v) {
  if (!Number.isFinite(v)) invalid();
  if (v<=0) return 0;
  if (v>=1) return 65535;
  const i=bins[(v*1048576)|0];
  return i+(v>=thresholds[i]);
}

async function png16({width,height,data},step) {
  prepareCodes();
  const parts=[Uint8Array.of(137,80,78,71,13,10,26,10),
    pngChunk('IHDR',u32(width,false),u32(height,false),Uint8Array.of(16,2,0,0,0)),
    pngChunk('iCCP',ascii('sRGB\0\0'),sRGB)];
  const stride=width*6+1,rows=Math.max(1,Math.floor(chunkSize/stride));
  let row=0;
  const src=new ReadableStream({
    async pull(controller){
      const end=Math.min(height,row+rows),buf=new Uint8Array((end-row)*stride);
      for(let at=0,i=row*width*3;row<end;row++) {
        const next=at+stride;
        buf[at++]=1; // PNG Sub, bytewise against the matching component to the left
        const first=at;
        while(at<next){
          const c=code(data[i++]);
          buf[at++]=c>>>8;buf[at++]=c;
        }
        // Work backwards so the previous pixel still contains original bytes.
        for(let k=next-1;k>=first+6;k--)buf[k]-=buf[k-6];
      }
      await step(row);
      controller.enqueue(buf);
      if(row===height)controller.close();
    }
  });
  if (typeof CompressionStream==='undefined') throw new Error('This browser requires CompressionStream for 16-bit PNG.');
  const reader=src.pipeThrough(new CompressionStream('deflate')).getReader();
  let blocks=[],size=0;
  for(;;){
    const {done,value}=await reader.read();
    if(!done){blocks.push(value);size+=value.byteLength;}
    if((done||size>=chunkSize)&&size){
      parts.push(pngChunk('IDAT',...blocks));
      blocks=[];size=0;
    }
    if(done)break;
  }
  parts.push(pngChunk('IEND'));
  return new Blob(parts,{type:'image/png'});
}

async function tiff({width,height,data},step,integer) {
  // Classic TIFF, little endian, contiguous RGB. Use the same profile and
  // nearest sRGB code as PNG16. Float strips stay linear and bit-exact.
  const bits=integer?16:32,format=integer?1:3;
  let profile=linear;
  if(integer){
    prepareCodes();
    const stream=new Blob([sRGB]).stream().pipeThrough(new DecompressionStream('deflate'));
    profile=new Uint8Array(await new Response(stream).arrayBuffer());
  }
  const rows=Math.min(height,Math.max(1,Math.floor(chunkSize/(bits/8*3*width))));
  const strips=Math.ceil(height/rows);
  const tags=14,ifdEnd=8+2+12*tags+4;
  const header=new Uint8Array(ifdEnd+profile.length+8*strips+64);
  const view=new DataView(header.buffer);
  const put16=(at,x)=>view.setUint16(at,x,true),put32=(at,x)=>view.setUint32(at,x,true);
  put16(0,0x4949);put16(2,42);put32(4,8);put16(8,tags);
  let i=10,next=ifdEnd;
  function tag(key,type,n,val){
    put16(i,key);put16(i+2,type);put32(i+4,n);
    const bytes=n*(type===4?4:type===3?2:1);
    const offset=bytes>4?next:i+8;
    if(bytes>4){put32(i+8,next);next+=(bytes+3)&~3;}
    if(typeof val==='number') put32(offset,val);
    else if(val) header.set(val,offset);
    i+=12;
    return offset;
  }
  tag(256,4,1,width);tag(257,4,1,height);
  tag(258,3,3,Uint8Array.of(bits,0,bits,0,bits,0));
  tag(259,3,1,1);tag(262,3,1,2);
  const offsets=tag(273,4,strips);
  tag(274,3,1,1);tag(277,3,1,3);tag(278,4,1,rows);
  const sizes=tag(279,4,strips);
  tag(284,3,1,1);
  const software=ascii('Silvercellar\0');
  tag(305,2,software.length,software);
  tag(339,3,3,Uint8Array.of(format,0,format,0,format,0));
  tag(34675,7,profile.length,profile);
  const parts=[header.subarray(0,next)];
  for(let k=0;k<strips;k++){
    const row=k*rows,end=Math.min(height,row+rows);
    const src=data.subarray(row*width*3,end*width*3);
    const block=integer?new Uint16Array(src.length):src;
    if(integer){for(let j=0;j<src.length;j++)block[j]=code(src[j]);}
    else for(let j=0;j<block.length;j++)if(!Number.isFinite(block[j]))invalid();
    put32(offsets+4*k,next);
    put32(sizes+4*k,block.byteLength);
    next+=block.byteLength;
    if (littleEndian) parts.push(new Blob([block]));
    else {
      const bytes=new DataView(new ArrayBuffer(block.byteLength));
      if(integer)for(let j=0;j<block.length;j++)bytes.setUint16(2*j,block[j],true);
      else for(let j=0;j<block.length;j++)bytes.setFloat32(4*j,block[j],true);
      parts.push(new Blob([bytes]));
    }
    await step(end);
  }
  return new Blob(parts,{type:'image/tiff'});
}

function floats(...values){
  const bytes=new Uint8Array(values.length*4),view=new DataView(bytes.buffer);
  values.forEach((v,i)=>view.setFloat32(i*4,v,true));
  return bytes;
}
async function exr({width,height,data},step){
  // OpenEXR version 2, scanline storage, uncompressed B,G,R float channels.
  const attr=(name,type,payload)=>join(ascii(name+'\0'+type+'\0'),u32(payload.length),payload);
  const channel=n=>join(ascii(n+'\0'),u32(2),u32(0),u32(1),u32(1));
  const box=join(u32(0),u32(0),u32(width-1),u32(height-1));
  const header=join(u32(20000630),u32(2),
    attr('channels','chlist',join(channel('B'),channel('G'),channel('R'),Uint8Array.of(0))),
    attr('compression','compression',Uint8Array.of(0)),
    attr('dataWindow','box2i',box),attr('displayWindow','box2i',box),
    attr('lineOrder','lineOrder',Uint8Array.of(0)),
    attr('pixelAspectRatio','float',floats(1)),
    attr('screenWindowCenter','v2f',floats(0,0)),attr('screenWindowWidth','float',floats(1)),
    attr('chromaticities','chromaticities',floats(.64,.33,.30,.60,.15,.06,.3127,.329)),
    Uint8Array.of(0));
  const offsets=new DataView(new ArrayBuffer(height*8));
  const stride=8+12*width,rows=Math.max(1,Math.floor(chunkSize/stride));
  const parts=[header,offsets];
  for(let start=0;start<height;start+=rows){
    const end=Math.min(height,start+rows);
    const block=new DataView(new ArrayBuffer((end-start)*stride));
    for(let row=start;row<end;row++){
      // The validated size bound keeps all file offsets below 2^32.
      offsets.setUint32(8*row,header.length+offsets.byteLength+stride*row,true);
      let dst=(row-start)*stride;
      block.setUint32(dst,row,true);block.setUint32(dst+4,stride-8,true);dst+=8;
      for(let c=2;c>=0;c--){
        let i=row*width*3+c;
        for(let x=0;x<width;x++,i+=3,dst+=4){
          if(!Number.isFinite(data[i])) invalid();
          block.setFloat32(dst,data[i],true);
        }
      }
    }
    parts.push(new Blob([block]));
    await step(end);
  }
  return new Blob(parts,{type:'image/x-exr'});
}

export async function encodePrecision(image,kind,{progress,cancel}={}) {
  const {width,height,data}=image;
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||
     width>131072||height>131072||width*height>128*1024*1024||
     !(data instanceof Float32Array)||data.length!==width*height*3){
    throw new RangeError('Precision export requires three linear float channels per pixel.');
  }
  const encoder=kind==='png16'?png16:kind==='tiff16'||kind==='tiff32'?tiff:kind==='exr'?exr:null;
  if(!encoder)throw new TypeError('Unknown precision export type.');
  const check=()=>{if(cancel?.())throw new DOMException('Export canceled','AbortError');};
  check();
  let last=performance.now();
  async function step(row) {
    check();
    if(row<height) progress?.(row/height);
    if(performance.now()-last>32) {
      await new Promise(resolve=>setTimeout(resolve,0));
      last=performance.now();
      check();
    }
  }
  const result=await encoder(image,step,kind==='tiff16');
  check();
  progress?.(1);
  return result;
}
