// SPDX-License-Identifier: GPL-3.0-only
// Camera-independent image readers. All offsets are relative to the supplied
// bytes. Bound allocations before expanding a compressed strip or scanline.
import {displayRGB} from '../engine/profile.js';

const ascii=new TextDecoder('ascii');
export function check(ok,message='Damaged or unsupported high-precision image.'){
  if(!ok)throw new Error(message);
}
export function dimensions(w,h){
  check(w>0&&h>0&&w<=65536&&h<=65536&&w*h<=64*1024*1024,
    'High precision inputs are limited to 64 Mi pixels and 65,536 pixels per side.');
}
export async function inflate(source,size,exact=true){
  const result=new Uint8Array(size);
  const reader=new Blob([source]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  let offset=0;
  try {
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      check(value.length<=size-offset,'Compressed data exceeds the image dimensions.');
      result.set(value,offset);offset+=value.length;
    }
  }finally{await reader.cancel();}
  check(!exact||offset===size);
  return result.subarray(0,offset);
}
export function matrix(rgb,m){
  for(let i=0;i<rgb.length;i+=3){
    const r=rgb[i],g=rgb[i+1],b=rgb[i+2];
    rgb[i]=r*m[0]+g*m[1]+b*m[2];
    rgb[i+1]=r*m[3]+g*m[4]+b*m[5];
    rgb[i+2]=r*m[6]+g*m[7]+b*m[8];
  }
}
// xy chromaticities to normalized primaries, then XYZ to linear sRGB.
function normalized([rx,ry,gx,gy,bx,by,wx,wy]){
  const r=[rx,ry,1-rx-ry],g=[gx,gy,1-gx-gy],b=[bx,by,1-bx-by],w=[wx/wy,1,(1-wx-wy)/wy];
  const det=([a,b,c],[d,e,f],[g,h,i])=>a*(e*i-f*h)+b*(f*g-d*i)+c*(d*h-e*g);
  const d=det(r,g,b);
  check(Math.abs(d)>1e-7&&wy>0,'Invalid image chromaticities.');
  const gain=[det(w,g,b)/d,det(r,w,b)/d,det(r,g,w)/d];
  const toRGB=[3.24097,-1.537383,-.498611,-.969244,1.875968,.041555,.05563,-.203977,1.056972];
  return toRGB.map((_,i)=>{
    const row=3*Math.floor(i/3),col=i%3;
    return gain[col]*[r,g,b][col].reduce((sum,v,j)=>sum+v*toRGB[row+j],0);
  });
}
export function primaries(rgb,xy){
  const standard=[.64,.33,.30,.60,.15,.06,.3127,.329];
  if(xy&&!xy.every((v,i)=>Math.abs(v-standard[i])<1e-6))matrix(rgb,normalized(xy));
}

async function icc(rgb,profile){
  const {linearProfile}=await import('../ui/precision.js');
  if(profile.length===linearProfile.length&&profile.every((v,i)=>v===linearProfile[i]))return;
  // Open the profile using LittleCMS and send normalized floats in small
  // blocks. Passing through the monitor encoding would clip wide-gamut RGB.
  const {instantiate,TYPE_RGB_DBL}=await import('../studio/lcms.min.js');
  // lcms-wasm exports only the DBL code. LittleCMS encodes 32-bit floats
  // with the same float flag and an explicit four-byte sample width.
  const TYPE_RGB_FLT=TYPE_RGB_DBL|4;
  const cms=await instantiate({locateFile:name=>new URL('../studio/'+name,import.meta.url).href});
  let src,dst,transform;
  try{
    src=cms.cmsOpenProfileFromMem(profile,profile.byteLength);
    dst=cms.cmsOpenProfileFromMem(linearProfile,linearProfile.byteLength);
    check(src&&dst&&cms.cmsGetColorSpaceASCII(src)==='RGB','This embedded profile does not describe RGB.');
    transform=cms.cmsCreateTransform(src,TYPE_RGB_FLT,dst,TYPE_RGB_FLT,1,0);
    check(transform,'Unable to convert the embedded image profile to linear sRGB.');
    for(let start=0;start<rgb.length;start+=196608){
      const block=rgb.subarray(start,start+196608);
      rgb.set(cms.cmsDoTransform(transform,block,block.length/3),start);
    }
  }finally{
    if(transform)cms.cmsDeleteTransform(transform);
    if(dst)cms.cmsCloseProfile(dst);
    if(src)cms.cmsCloseProfile(src);
  }
}

function srgb(x){return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;}
function pq(x){
  const p=x**(32/2523);
  return (Math.max(0,p-3424/4096)/(2413/128-2392/128*p))**(16384/2610)*10000/203;
}
function hlg(x){return (x<=.5?4*x*x:Math.exp((x-.55991073)/.17883277)+.28466892)/3.17955;}
function coded(rgb,[p,t,m,r]){
  check(!m&&r===1,'Only full-range RGB cICP images are supported.');
  if(p===2)p=1;
  const rec709=x=>x<.081?x/4.5:((x+.099)/1.099)**(1/.45);
  const transfer={1:rec709,2:srgb,4:x=>x**2.2,5:x=>x**2.8,6:rec709,8:x=>x,
    13:srgb,14:rec709,15:rec709,16:pq,18:hlg}[t];
  check(transfer&&[1,9,12].includes(p),'Unsupported cICP color space.');
  for(let i=0;i<rgb.length;i++)rgb[i]=transfer(rgb[i]);
  if(p===9)primaries(rgb,[.708,.292,.17,.797,.131,.046,.3127,.329]);
  if(p===12)primaries(rgb,[.68,.32,.265,.69,.15,.06,.3127,.329]);
}
async function color({width,height,rgb,alpha,profile,xy,transfer=srgb,cicp,orientation=1}){
  if(profile)await icc(rgb,profile);
  else if(cicp)coded(rgb,cicp);
  else{
    if(transfer)for(let i=0;i<rgb.length;i++)rgb[i]=transfer(rgb[i]);
    primaries(rgb,xy);
  }
  if(alpha)for(let j=0;j<rgb.length;j++)rgb[j]*=alpha[Math.floor(j/3)];
  if(orientation>1){
    const result=new Float32Array(rgb.length),transpose=orientation>=5;
    const w=transpose?height:width,h=transpose?width:height;
    const flipX=[2,3,6,7].includes(orientation),flipY=[3,4,7,8].includes(orientation);
    for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++){
      const sx=flipX?w-1-x:x,sy=flipY?h-1-y:y,k=3*(transpose?sx*width+sy:sy*width+sx);
      result[i++]=rgb[k];result[i++]=rgb[k+1];result[i++]=rgb[k+2];
    }
    rgb=result;width=w;height=h;
  }
  check(rgb.every(Number.isFinite),'Non-finite channel in the input image.');
  return {width,height,linear:rgb,data:displayRGB(rgb)};
}

function paeth(a,b,c){
  const p=a+b-c,l=Math.abs(p-a),u=Math.abs(p-b),d=Math.abs(p-c);
  return l<=u&&l<=d?a:u<=d?b:c;
}
async function taggedJPEG(blob){
  // Remove APP2 ICC fragments before native JPEG decompression. Canvas
  // would otherwise apply a second transform and clip P3 primaries.
  const bytes=new Uint8Array(await blob.slice(0,8*1024*1024).arrayBuffer());
  const parts=[],compressed=[];
  let count=0,start=0,total=0;
  for(let i=2;i+4<=bytes.length&&bytes[i]===255;){
    const marker=i;
    while(bytes[i]===255)i++;
    const id=bytes[i++];
    if(id===218||id===217)break;
    const n=bytes[i]*256+bytes[i+1];
    if(n<2||i+n>bytes.length)return null;
    if(id===226&&n>=16&&ascii.decode(bytes.subarray(i+2,i+14))==='ICC_PROFILE\0'){
      const index=bytes[i+14]-1;
      count=count||bytes[i+15];
      check(index>=0&&index<count&&count===bytes[i+15]&&!parts[index],'Invalid JPEG color profile.');
      parts[index]=bytes.subarray(i+16,i+n);
      total+=n-16;
      check(total<=4*1024*1024,'Oversized JPEG profile.');
      compressed.push(blob.slice(start,marker));
      start=i+n;
    }
    i+=n;
  }
  if(!count)return null;
  const profile=new Uint8Array(total);
  for(let i=0,offset=0;i<count;i++){
    check(parts[i],'Incomplete JPEG profile.');
    profile.set(parts[i],offset);offset+=parts[i].length;
  }
  // Let the browser handle CMYK or grayscale images.
  if(ascii.decode(profile.subarray(16,20))!=='RGB ')return null;
  const clean=new Blob([...compressed,blob.slice(start)],{type:'image/jpeg'});
  const bitmap=await createImageBitmap(clean,{imageOrientation:'from-image',colorSpaceConversion:'none'});
  const {width,height}=bitmap;
  let canvas;
  try{
    dimensions(width,height);
    canvas=typeof OffscreenCanvas!=='undefined'?new OffscreenCanvas(width,height):document.createElement('canvas');
    canvas.width=width;canvas.height=height;
    const ctx=canvas.getContext('2d',{willReadFrequently:true,colorSpace:'srgb'});
    check(ctx,'This photograph exceeds the canvas limit on this device.');
    ctx.drawImage(bitmap,0,0);
    const pixels=ctx.getImageData(0,0,width,height).data;
    const rgb=new Float32Array(width*height*3);
    for(let i=0,j=0;i<pixels.length;i+=4){
      rgb[j++]=pixels[i]/255;rgb[j++]=pixels[i+1]/255;rgb[j++]=pixels[i+2]/255;
    }
    return color({width,height,rgb,profile});
  }finally{bitmap.close();if(canvas)canvas.width=1;}
}
async function png(d,v){
  const width=v.getUint32(16),height=v.getUint32(20),ch={0:1,2:3,4:2,6:4}[d[25]];
  const step=d[24]/8;
  dimensions(width,height);
  check(ch&&d[26]===0&&d[27]===0&&d[28]<=1,'Unsupported 16-bit PNG layout.');
  let profile,xy,cicp,transparent,transfer=srgb,standard=false,orientation=1;
  const blocks=[];
  for(let i=8;i+12<=d.length;){
    const n=v.getUint32(i),name=ascii.decode(d.subarray(i+4,i+8));
    check(n<=d.length-i-12);
    const chunk=d.subarray(i+8,i+8+n);
    if(name==='IDAT')blocks.push(chunk);
    if(name==='iCCP'){
      const k=chunk.indexOf(0);
      check(k>0&&k<=79&&chunk[k+1]===0);
      profile=await inflate(chunk.subarray(k+2),4*1024*1024,false);
    }
    if(name==='sRGB')standard=true;
    if(name==='tRNS'&&ch%2&&n===ch*2)transparent=Array.from({length:ch},(_,c)=>v.getUint16(i+8+c*2));
    if(name==='gAMA'&&n===4){
      const gamma=v.getUint32(i+8)/100000;
      check(gamma>0);
      transfer=x=>x**(1/gamma);
    }
    if(name==='cICP'&&n===4)cicp=chunk;
    if(name==='cHRM'&&n===32)xy=Array.from({length:8},(_,c)=>v.getUint32(i+8+4*((c+2)%8))/100000);
    if(name==='eXIf'&&n>=8)orientation=directory(chunk).get(274)?.[0]??1;
    i+=12+n;
    if(name==='IEND')break;
  }
  if(step===1&&!profile&&!cicp)return null;
  const passes=d[28]?[[0,0,8,8],[4,0,8,8],[0,4,4,8],[2,0,4,4],[0,2,2,4],[1,0,2,2],[0,1,1,2]]:[[0,0,1,1]];
  const filters=passes.reduce((sum,[x,y,,dy])=>sum+(x<width&&y<height?Math.ceil((height-y)/dy):0),0);
  const raw=await inflate(new Blob(blocks),width*height*ch*step+filters);
  const rgb=new Float32Array(width*height*3),alpha=ch%2?null:new Float32Array(width*height);
  const bpp=step*ch,get=step===1?i=>raw[i]/255:i=>(256*raw[i]+raw[i+1])/65535;
  let i=0;
  for(const [x0,y0,dx,dy] of passes){
    if(x0>=width)continue;
    const stride=1+bpp*Math.ceil((width-x0)/dx);
    for(let y=y0;y<height;y+=dy){
      const filter=raw[i++],start=i;
      check(filter<=4);
      for(let x=x0;x<width;x+=dx){
        const k=i;
        for(let c=0;c<bpp;c++,i++){
          const a=i-start<bpp?0:raw[i-bpp],b=y===y0?0:raw[i-stride];
          const corner=y===y0||i-start<bpp?0:raw[i-stride-bpp];
          raw[i]+=filter===1?a:filter===2?b:filter===3?(a+b)>>1:filter===4?paeth(a,b,corner):0;
        }
        const p=y*width+x;
        rgb[3*p]=get(k);rgb[3*p+1]=get(k+(ch<3?0:step));rgb[3*p+2]=get(k+(ch<3?0:step*2));
        if(alpha)alpha[p]=get(k+bpp-step);
        if(transparent&&transparent.every((code,c)=>code===(step===1?raw[k+c]:256*raw[k+c*2]+raw[k+c*2+1])))
          rgb.fill(0,3*p,3*p+3);
      }
    }
  }
  return color({width,height,rgb,alpha,profile,xy:standard?null:xy,transfer:standard?srgb:transfer,cicp,orientation});
}

function directory(bytes){
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.length),le=bytes[0]===73;
  const u16=i=>v.getUint16(i,le),u32=i=>v.getUint32(i,le);
  check(u16(0)===(le?0x4949:0x4d4d)&&u16(2)===42,'Expected a classic TIFF directory.');
  const at=u32(4),count=u16(at),tags=new Map();
  const needed=new Set([256,257,258,259,262,273,274,277,278,279,284,317,338,339,34675]);
  check(count<=4096);
  for(let i=at+2;i<at+2+count*12;i+=12){
    const id=u16(i),type=u16(i+2),n=u32(i+4);
    if(!needed.has(id))continue;
    const size={1:1,3:2,4:4,7:1}[type];
    check(size&&!tags.has(id)&&n>0&&n<=(id===34675?4*1024*1024:65536));
    const p=size*n<=4?i+8:u32(i+8);
    check(p+size*n<=bytes.length);
    const values=size===1?bytes.subarray(p,p+n):Uint32Array.from({length:n},(_,j)=>
      size===2?u16(p+2*j):u32(p+4*j));
    tags.set(id,values);
  }
  return tags;
}

function lzw(src,length){
  const dst=new Uint8Array(length),prefix=new Uint16Array(4096),suffix=new Uint8Array(4096),stack=new Uint8Array(4096);
  let n=258,bits=9,last=-1,head=0,offset=0,index=0;
  while(index<length){
    check(offset+bits<=src.length*8);
    const i=offset>>>3,word=(src[i]<<16)|(src[i+1]<<8)|src[i+2];
    const code=(word>>>(24-bits-(offset&7)))&((1<<bits)-1);
    offset+=bits;
    if(code===256){n=258;bits=9;last=-1;continue;}
    check(code!==257&&code<=n&&(last>=0||code<256));
    let top=0,k=code;
    if(k===n){stack[top++]=head;k=last;}
    while(k>=258){stack[top++]=suffix[k];k=prefix[k];}
    stack[top++]=head=k;
    check(top<=length-index);
    while(top)dst[index++]=stack[--top];
    if(last>=0&&n<4096){
      prefix[n]=last;suffix[n++]=head;
      if(bits<12&&n===(1<<bits)-1)bits++;
    }
    last=code;
  }
  return dst;
}
async function tiff(d){
  const tags=directory(d),tag=(n,def)=>tags.get(n)?.[0]??def;
  const width=tag(256),height=tag(257),samples=tag(277,1),bits=tag(258,1);
  const compression=tag(259,1),offsets=tags.get(273),sizes=tags.get(279);
  const rows=tag(278,height),prediction=tag(317,1),encoding=tag(339,1),photo=tag(262);
  const unassociated=tag(338)!==1,le=d[0]===73;
  dimensions(width,height);
  check((bits===32&&encoding===3||[8,16].includes(bits)&&encoding===1)&&
    tags.get(258)?.every(n=>n===bits)&&tag(284,1)===1&&
    ((samples===3||samples===4)&&photo===2||(samples===1||samples===2)&&photo===1)&&
    offsets&&sizes&&offsets.length===Math.ceil(height/rows)&&sizes.length===offsets.length,
    'Use a striped RGB or grayscale TIFF with contiguous 8/16-bit integer or 32-bit float channels.');
  check([1,5,8,32946].includes(compression)&&(prediction===1||prediction===2&&encoding===1),
    'TIFF supports uncompressed, LZW and Deflate strips with optional integer differencing.');
  const rgb=new Float32Array(width*height*3),alpha=samples%2?null:new Float32Array(width*height);
  const max=bits===16?65535:255,previous=new Uint32Array(samples);
  for(let k=0,p=0;k<offsets.length;k++){
    const pixels=width*Math.min(rows,height-k*rows),size=pixels*samples*(bits/8);
    const end=offsets[k]+sizes[k];
    check(end<=d.length);
    const src=d.subarray(offsets[k],end);
    const bytes=compression===1?src:compression===5?lzw(src,size):await inflate(src,size);
    check(bytes.length===size);
    const v=new DataView(bytes.buffer,bytes.byteOffset,size);
    for(let j=0,i=0;j<pixels;j++,p++){
      for(let c=0;c<samples;c++,i+=bits/8){
        let value=bits===32?v.getFloat32(i,le):bits===16?v.getUint16(i,le):bytes[i];
        if(prediction===2){
          if(j%width)value=(value+previous[c])&max;
          previous[c]=value;
        }
        if(bits!==32)value/=max;
        if(alpha&&c===samples-1)alpha[p]=value;
        else if(samples<3)rgb[3*p]=rgb[3*p+1]=rgb[3*p+2]=value;
        else rgb[3*p+c]=value;
      }
      if(alpha&&!unassociated&&alpha[p]>0)for(let c=0;c<3;c++)rgb[3*p+c]/=alpha[p];
    }
  }
  return color({width,height,rgb,alpha,profile:tags.get(34675),transfer:bits===32?null:srgb,orientation:tag(274,1)});
}

export async function decodeRaster(blob){
  const head=new Uint8Array(await blob.slice(0,32).arrayBuffer());
  if(head.length<8)return null;
  const magic=new DataView(head.buffer).getUint32(0,true);
  if(head[0]===255&&head[1]===216)return taggedJPEG(blob);
  if(ascii.decode(head.subarray(4,8))==='ftyp'){
    check(blob.size<=256*1024*1024,'HEIF inputs are limited to 256 MiB.');
    const {heif}=await import('./heif.js');
    return color(heif(new Uint8Array(await blob.arrayBuffer())));
  }
  if(magic===0x474e5089&&head[24]!==16&&!(head[24]===8&&[2,6].includes(head[25])))return null;
  const hdr=ascii.decode(head).startsWith('#?RADIANCE')||ascii.decode(head).startsWith('#?RGBE');
  if(!hdr&&![0x474e5089,0x002a4949,0x2a004d4d,20000630].includes(magic))return null;
  check(blob.size<=1024*1024*1024,'High precision image files must fit within 1 GiB.');
  const buf=await blob.arrayBuffer(),bytes=new Uint8Array(buf);
  if(magic===0x474e5089)return png(bytes,new DataView(buf));
  if(hdr||magic===20000630){
    const {radiance,exr}=await import('./hdr.js');
    return color({...(hdr?radiance(bytes):await exr(bytes)),transfer:null});
  }
  return tiff(bytes);
}
