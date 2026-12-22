// SPDX-License-Identifier: GPL-3.0-only
// Explicitly requested coordinate transfer only. Never copy EXIF wholesale.
// Retain the four latitude/longitude fields from the first exposure, with
// no timestamps, maker notes, thumbnails, serial numbers, or secondary GPS.
const bytes=async(file,offset,length)=>new Uint8Array(await file.slice(offset,offset+length).arrayBuffer());
const view=b=>new DataView(b.buffer,b.byteOffset,b.byteLength);
const ascii=(b,i=0,n=4)=>String.fromCharCode(...b.subarray(i,i+n));
const prefix='Exif\0\0';

async function heifExif(file){
  if(file.size>128*1024*1024)return;
  const {default:open}=await import('../studio/heif.js');
  const api=open(),ctx=api._heif_context_alloc(),tmp=api._malloc(32),id=tmp+16,type=tmp+20;
  const failed=()=>api.HEAPU32[tmp>>>2]!==0;
  let handle,input,meta;
  try{
    if(!tmp||!ctx)return;
    input=api._malloc(file.size);if(!input)return;
    const data=new Uint8Array(await file.arrayBuffer());
    api.HEAPU8.set(data,input);
    // input stays allocated until the context is freed. Avoid a second
    // full-resolution copy while the export worker is still alive.
    api._heif_context_read_from_memory_without_copy(tmp,ctx,input,file.size,0);
    if(failed())return;
    api._heif_context_get_primary_image_handle(tmp,ctx,id);
    if(failed())return;
    handle=api.HEAPU32[id>>>2];
    api.HEAPU8.set([69,120,105,102,0],type);
    if(api._heif_image_handle_get_list_of_metadata_block_IDs(handle,type,id,1)!==1)return;
    const key=api.HEAPU32[id>>>2],n=api._heif_image_handle_get_metadata_size(handle,key);
    if(n<12||n>8*1024*1024)return;
    meta=api._malloc(n);if(!meta)return;
    api._heif_image_handle_get_metadata(tmp,handle,key,meta);
    if(failed())return;
    const block=api.HEAPU8.slice(meta,meta+n);
    return new Blob([block.subarray(4+view(block).getUint32(0))]);
  }finally{
    if(meta)api._free(meta);
    if(handle)api._heif_image_handle_release(handle);
    if(ctx)api._heif_context_free(ctx);
    if(input)api._free(input);
    if(tmp)api._free(tmp);
  }
}

async function exifBlock(file){
  const head=await bytes(file,0,16);
  if(ascii(head,4)==='ftyp')return heifExif(file);
  if(head[0]===0x49||head[0]===0x4d)return file; // TIFF or TIFF-based RAW
  const jpeg=head[0]===255&&head[1]===216,png=view(head).getUint32(0)===0x89504e47;
  if(!jpeg&&!png&&ascii(head,8)!=='WEBP')return;
  let pos=jpeg?2:png?8:12;
  for(let i=0;pos+8<=file.size&&i<512;i++){
    const block=await bytes(file,pos,12),d=view(block);
    if(jpeg){
      if(block[0]!==255||block[1]===218||block[1]===217)return;
      const n=d.getUint16(2);
      if(n<2||pos+n+2>file.size)return;
      if(block[1]===225&&ascii(block,4,6)===prefix)return file.slice(pos+10,pos+2+n);
      pos+=n+2;
    }else{
      const n=d.getUint32(png?0:4,!png);
      if(pos+8+n>file.size)return;
      if(ascii(block,png?4:0)===(png?'eXIf':'EXIF')){
        const start=pos+8;
        const skip=ascii(await bytes(file,start,6),0,6)===prefix?6:0;
        return file.slice(start+skip,start+n);
      }
      pos+=n+8+(png?4:n%2);
    }
  }
}

export async function coordinates(source){
  try{
    const file=await exifBlock(source);if(!file)return;
    const read=async(at,n)=>view(await bytes(file,at,n));
    const head=await read(0,8),order=head.getUint16(0),le=order===0x4949;
    if(!(le||order===0x4d4d)||head.getUint16(2,le)!==42)return;
    const ifd=async at=>{
      const count=(await read(at,2)).getUint16(0,le);
      if(count>4096)throw new RangeError();
      const data=await read(at+2,count*12);
      const values=new Map();
      for(let i=0;i<count*12;i+=12)values.set(data.getUint16(i,le),
        {type:data.getUint16(i+2,le),count:data.getUint32(i+4,le),ptr:data.getUint32(i+8,le),letter:String.fromCharCode(data.getUint8(i+8))});
      return values;
    };
    const gps=(await ifd(head.getUint32(4,le))).get(34853);
    if(gps?.type!==4||gps.count!==1)return;
    const tags=await ifd(gps.ptr),position=[];
    for(const tag of [2,4]){
      const ref=tags.get(tag-1),coords=tags.get(tag);
      if(ref?.type!==2||![1,2].includes(ref.count)||!(tag===2?'NS':'EW').includes(ref.letter)||
          coords?.type!==5||coords.count!==3)return;
      const d=await read(coords.ptr,24),values=[];
      let degrees=0;
      for(let k=0;k<3;k++){
        const n=d.getUint32(k*8,le),den=d.getUint32(k*8+4,le);
        if(!den||(k&&n/den>=60))return;
        degrees+=n/den/60**k;
        values.push([n,den]);
      }
      if(degrees>(tag===2?90:180))return;
      position.push({ref:ref.letter,values});
    }
    return position;
  }catch{return;} // Missing or invalid metadata always yields a clean print.
}

function tag(d,i,id,type,count,value){
  d.setUint16(i,id,true);d.setUint16(i+2,type,true);
  d.setUint32(i+4,count,true);d.setUint32(i+8,value,true);
}
function gpsDirectory(position,offset){
  const b=new Uint8Array(114),d=view(b);
  d.setUint16(0,5,true);
  tag(d,2,0,1,4,0x302);
  for(let i=0;i<2;i++){
    const {ref,values}=position[i],at=66+24*i;
    tag(d,14+i*24,1+i*2,2,2,ref.charCodeAt(0));
    tag(d,26+i*24,2+i*2,5,3,offset+at);
    values.forEach(([n,den],j)=>{d.setUint32(at+8*j,n,true);d.setUint32(at+8*j+4,den,true);});
  }
  return b;
}
function exif(position){
  const b=new Uint8Array(140),d=view(b);
  b.set([73,73,42,0,8,0,0,0,1,0]);
  tag(d,10,34853,4,1,26);
  b.set(gpsDirectory(position,26),26);
  return b;
}
function pngChunk(data){
  const b=new Uint8Array(12+data.length),d=view(b);
  d.setUint32(0,data.length);b.set([101,88,73,102],4);b.set(data,8);
  let crc=-1;
  for(const n of b.subarray(4,-4)){
    crc^=n;
    for(let j=0;j<8;j++)crc=crc&1?(crc>>>1)^0xedb88320:crc>>>1;
  }
  d.setUint32(b.length-4,~crc);
  return b;
}

// Output containers come exclusively from our own metadata-free encoders.
export async function withGPS(source,print){
  const position=await coordinates(source);
  if(!position)return print;
  const wrap=parts=>new Blob(parts,{type:print.type});
  if(print.type==='image/tiff'){
    // Append a copy of the directory with an extra entry. Strip offsets,
    // ICC payload and all original sample bits remain exactly as encoded.
    const header=await bytes(print,0,8),head=view(header),at=head.getUint32(4,true);
    const count=view(await bytes(print,at,2)).getUint16(0,true);
    const start=print.size+(print.size%2),table=new Uint8Array(6+12*(count+1)),d=view(table);
    d.setUint16(0,count+1,true);table.set(await bytes(print,at+2,12*count),2);
    tag(d,2+12*count,34853,4,1,start+table.length);
    head.setUint32(4,start,true);
    return wrap([header,print.slice(8),new Uint8Array(start-print.size),table,gpsDirectory(position,start+table.length)]);
  }
  const data=exif(position);
  if(print.type==='image/png')return wrap([print.slice(0,33),pngChunk(data),print.slice(33)]);
  if(print.type==='image/jpeg'){
    const b=await bytes(print,0,6);
    const start=view(b).getUint16(2)===0xffe0?4+view(b).getUint16(4):2;
    return wrap([print.slice(0,start),Uint8Array.of(255,225,0,data.length+8),prefix,data,print.slice(start)]);
  }
  if(print.type==='image/webp'){
    const h=await bytes(print,0,30),v=view(h),extended=ascii(h,12)==='VP8X';
    // VP8X is required before any WebP EXIF chunk. The canvas encoder
    // supplies only RGB pixels, with either a simple VP8/VP8L or VP8X header.
    if(!extended){
      const lossless=ascii(h,12)==='VP8L',wh=v.getUint32(21,true);
      const width=lossless?(wh&16383):(v.getUint16(26,true)&16383)-1;
      const height=lossless?((wh>>>14)&16383):(v.getUint16(28,true)&16383)-1;
      h.set([86,80,56,88],12);v.setUint32(16,10,true);v.setUint32(20,0,true);
      v.setUint16(24,width,true);h[26]=0;v.setUint16(27,height,true);h[29]=0;
    }
    h[20]|=8;
    v.setUint32(4,print.size+(extended?0:18)+data.length,true);
    return wrap([h,print.slice(extended?30:12),'EXIF',Uint8Array.of(data.length,0,0,0),data]);
  }
  return print;
}

export function gpsControl(){
  const label=document.createElement('label'),box=document.createElement('input');
  box.type='checkbox';box.checked=true;
  label.className='row';label.append(box,'Remove GPS metadata');
  return {label,box,retain:()=>!label.hidden&&!box.checked,
    configure:kind=>{
      label.hidden=['original','exr'].includes(kind);
      if(label.hidden)box.checked=true;
    }};
}
