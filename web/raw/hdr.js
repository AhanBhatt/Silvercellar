// SPDX-License-Identifier: GPL-3.0-only
// Local Radiance RGBE and OpenEXR scanline readers. No display tone mapping.
import {check,dimensions,inflate} from './raster.js';

const ascii=new TextDecoder('ascii');
const halfValues=Float32Array.from({length:65536},(_,i)=>{
  const sign=i&32768?-1:1,exp=(i>>10)&31,m=i&1023;
  return exp===31?NaN:sign*(exp?1+m/1024:m/1024)*2**((exp||1)-15);
});

export function radiance(d){
  const header=ascii.decode(d.subarray(0,65536));
  const match=/\r?\n\r?\n([+-])Y (\d+) ([+-])X (\d+)\r?\n/.exec(header);
  check(match&&header.slice(0,match.index).includes('FORMAT=32-bit_rle_rgbe'),
    'Use a Radiance RGBE file with Y-major scanlines.');
  const width=+match[4],height=+match[2],row=new Uint8Array(4*Math.min(width,65536));
  dimensions(width,height);
  const rgb=new Float32Array(width*height*3);
  let i=match.index+match[0].length;
  for(let y=0;y<height;y++){
    check(i+4<=d.length);
    if(width>=8&&width<=32767&&d[i]===2&&d[i+1]===2&&!(d[i+2]&128)){
      check(width===256*d[i+2]+d[i+3]);i+=4;
      for(let c=0;c<4;c++){
        for(let x=0;x<width;){
          const n=d[i++],len=n>128?n-128:n;
          check(len>0&&len+x<=width&&i+(n>128?1:len)<=d.length);
          if(n>128){
            const v=d[i++];
            for(let t=0;t<len;t++)row[4*(x++)+c]=v;
          }else for(let t=0;t<len;t++)row[4*(x++)+c]=d[i++];
        }
      }
    }else{
      for(let x=0,shift=0;x<width;){
        check(i+4<=d.length);
        if(d[i]===1&&d[i+1]===1&&d[i+2]===1){
          const n=d[i+3]*2**shift;
          check(x>0&&shift<24&&x+n<=width);
          for(let k=0;k<n;k++,x++)for(let c=0;c<4;c++)row[4*x+c]=row[4*x+c-4];
          shift+=8;
        }else{
          row.set(d.subarray(i,i+4),4*x++);shift=0;
        }
        i+=4;
      }
    }
    const ty=match[1]==='-'?y:height-y-1;
    for(let x=0;x<width;x++){
      const p=3*(ty*width+(match[3]==='+'?x:width-x-1)),e=row[4*x+3];
      const gain=e?2**(e-136):0;
      for(let c=0;c<3;c++)rgb[p+c]=row[4*x+c]*gain;
    }
  }
  return {rgb,width,height};
}

async function unzip(data,expected,compression){
  if(data.length===expected)return data;
  check(data.length<expected&&compression!==0);
  let bytes;
  if(compression===1){
    bytes=new Uint8Array(expected);
    for(let i=0,p=0;p<expected;){
      const n=data[i++],count=n>=128?256-n:n+1;
      check(count<=expected-p&&i+(n>=128?count:1)<=data.length);
      if(n>=128){bytes.set(data.subarray(i,i+count),p);i+=count;}
      else bytes.fill(data[i++],p,p+count);
      p+=count;
    }
  }else bytes=await inflate(data,expected);
  // Reverse OpenEXR's byte predictor, then undo the even/odd shuffle.
  for(let i=1;i<bytes.length;i++)bytes[i]+=bytes[i-1]-128;
  const result=new Uint8Array(expected);
  for(let k=0,j=Math.ceil(expected/2);k<j;k++){
    result[2*k]=bytes[k];result[2*k+1]=bytes[k+j];
  }
  return result;
}

export async function exr(d){
  const v=new DataView(d.buffer,d.byteOffset,d.length);
  const u32=i=>v.getUint32(i,true),i32=i=>v.getInt32(i,true);
  const version=u32(4);
  check((version&~1024)===2,'Use a single-part scanline OpenEXR image.');
  let i=8;
  function name(){
    const start=i;
    while(i<d.length&&d[i]){check(i-start<255);i++;}
    check(i<d.length);
    return ascii.decode(d.subarray(start,i++));
  }
  const attrs=new Map();
  while(d[i]){
    const key=name(),type=name(),n=u32(i);i+=4;
    check(i+n<=d.length&&attrs.size<2048&&!attrs.has(key));
    attrs.set(key,{type,n,offset:i});i+=n;
  }
  check(d[i++]===0);
  function field(key,type,size){
    const a=attrs.get(key);
    check(a&&a.type===type&&(!size||a.n===size));
    return a.offset;
  }
  const window=field('dataWindow','box2i',16),ystart=i32(window+4);
  const width=i32(window+8)-i32(window)+1,height=i32(window+12)-ystart+1;
  dimensions(width,height);
  const compression=d[field('compression','compression',1)];
  check(compression<=3,'Use OpenEXR scanline compression None, RLE, ZIPS or ZIP.');
  const channels=[],table=i;
  i=field('channels','chlist');
  const end=i+attrs.get('channels').n;
  let stride=0;
  while(i<end&&d[i]){
    const key=name(),kind=u32(i),c=['R','G','B'].indexOf(key);
    check(i+16<=end&&kind<3&&i32(i+8)===1&&i32(i+12)===1&&channels.length<32,
      'Expected full-resolution EXR channels.');
    const size=kind===1?2:4;
    channels.push({c,kind,size});stride+=size*width;i+=16;
  }
  check([0,1,2].every(c=>channels.filter(t=>t.c===c).length===1),'OpenEXR requires R, G and B channels.');
  const rows=compression===3?16:1,chunks=Math.ceil(height/rows);
  check(table+8*chunks<=d.length);
  let xy;
  if(attrs.has('chromaticities')){
    const p=field('chromaticities','chromaticities',32);
    xy=Array.from({length:8},(_,c)=>v.getFloat32(p+4*c,true));
  }
  const rgb=new Float32Array(width*height*3);
  for(let j=0;j<chunks;j++){
    const k=u32(table+8*j);
    check(u32(table+8*j+4)===0&&k>=table+8*chunks&&i32(k)-ystart===j*rows);
    const bytes=u32(k+4),n=Math.min(rows,height-j*rows);
    check(k+8+bytes<=d.length);
    const block=await unzip(d.subarray(k+8,k+8+bytes),stride*n,compression);
    const view=new DataView(block.buffer,block.byteOffset,block.length);
    let p=0;
    for(let y=0;y<n;y++)for(const {c,kind,size} of channels){
      if(c<0){p+=size*width;continue;}
      let pos=3*(j*rows+y)*width+c;
      for(let x=0;x<width;x++,p+=size,pos+=3){
        rgb[pos]=kind===2?view.getFloat32(p,true):kind===1?halfValues[view.getUint16(p,true)]:view.getUint32(p,true);
      }
    }
  }
  return {width,height,rgb,xy};
}
