// SPDX-License-Identifier: GPL-3.0-only
// Diagnostics are display-only. Always measure pre-proof pixels.
import {el,button,row} from './tools.js';

export async function proofRGB(rgba,bytes){
  if(bytes.length<128||bytes.length>16*1024*1024)throw Error('Choose an ICC or ICM profile up to 16 MiB.');
  const {instantiate,TYPE_RGB_8,cmsFLAGS_SOFTPROOFING,INTENT_RELATIVE_COLORIMETRIC:intent}=await import('../studio/lcms.min.js');
  const cms=await instantiate();
  const profile=cms.cmsOpenProfileFromMem(bytes,bytes.length);
  if(!profile)throw Error('Unable to read the selected color profile.');
  const srgb=cms.cmsCreate_sRGBProfile();
  let transform;
  try{
    transform=cms.cmsCreateProofingTransform(srgb,TYPE_RGB_8,srgb,TYPE_RGB_8,profile,intent,intent,cmsFLAGS_SOFTPROOFING);
    if(!transform)throw Error('This profile cannot be used for soft proofing.');
    const rgb=new Uint8Array(rgba.length/4*3);
    for(let i=0,j=0;i<rgba.length;i+=4){rgb[j++]=rgba[i];rgb[j++]=rgba[i+1];rgb[j++]=rgba[i+2];}
    const out=cms.cmsDoTransform(transform,rgb,rgb.length/3),copy=rgba.slice();
    for(let i=0,j=0;i<copy.length;i+=4){copy[i]=out[j++];copy[i+1]=out[j++];copy[i+2]=out[j++];}
    return copy;
  }finally{
    if(transform)cms.cmsDeleteTransform(transform);
    cms.cmsCloseProfile(profile);cms.cmsCloseProfile(srgb);
  }
}
function parade(canvas,{data,width,height}){
  const w=256,h=160;
  canvas.width=w*3;canvas.height=h;
  const counts=new Float32Array(w*h*3);
  for(let i=0,y=0;y<height;y++)for(let x=0;x<width;x++,i+=4){
    const bin=Math.floor(x*w/width);
    for(let c=0;c<3;c++)counts[(h-1-Math.floor(data[i+c]*h/256))*w*3+w*c+bin]++;
  }
  const ctx=canvas.getContext('2d'),img=ctx.createImageData(w*3,h);
  for(let i=0;i<counts.length;i++){
    const c=Math.floor(i/w)%3,shade=Math.min(255,45*Math.sqrt(counts[i]));
    const grid=Math.floor(i/(3*w))%40===0||i%w===0?36:0;
    for(let k=0;k<3;k++)img.data[i*4+k]=grid+14+shade*(k===c?1:.29);
    img.data[i*4+3]=255;
  }
  ctx.putImageData(img,0,0);
}
export function diagnostics(show,image){
  const body=show('Print diagnostics',true),stage=el('canvas'),scope=el('canvas'),status=el('small'),file=el('input');
  stage.width=image.width;stage.height=image.height;
  stage.style.cssText='width:100%;max-height:44dvh;object-fit:contain;background:#101113';
  scope.style.cssText='width:100%;max-height:20dvh';
  file.type='file';file.accept='.icc,.icm';file.hidden=true;
  const clipping=button('Clipping',()=>{clip=!clip;refresh();});
  const load=button('Soft proof…',()=>file.click()),clear=button('Clear proof',()=>{proof=null;refresh();});
  let clip=false,proof=null;
  function refresh(){
    clipping.setAttribute('aria-pressed',String(clip));
    clear.disabled=!proof;
    const copy=new ImageData((proof?.data??image.data).slice(),image.width,image.height),d=copy.data;
    let low=0,high=0;
    for(let i=0;i<d.length;i+=4){
      const white=Math.max(d[i],d[i+1],d[i+2])>=255,black=Math.min(d[i],d[i+1],d[i+2])<=0;
      if(white)high++;
      if(black)low++;
      if(clip&&(white||black)){d[i]=white?255:0;d[i+1]=0;d[i+2]=white?0:255;}
    }
    stage.getContext('2d').putImageData(copy,0,0);
    const pct=n=>(400*n/d.length).toFixed(2)+'%';
    status.textContent=(proof?'Proof · '+proof.name:'sRGB preview')+'  ·  Blue shadows '+pct(low)+'  ·  Red highlights '+pct(high);
  }
  file.onchange=async()=>{
    const f=file.files[0];if(!f)return;
    file.value='';load.disabled=clear.disabled=true;
    try{
      if(f.size>16*1024*1024)throw Error('Profile exceeds 16 MiB.');
      proof={name:f.name,data:await proofRGB(image.data,new Uint8Array(await f.arrayBuffer()))};refresh();
    }catch(e){status.textContent=e.message;}
    finally{load.disabled=false;clear.disabled=!proof;}
  };
  body.append(stage,row(clipping,load,clear,file),status,el('strong','RGB parade'),scope,
    el('small','The parade measures the developed preview before proofing. Clipping flags the displayed channel limits. Relative colorimetric proofing and warnings affect this preview only.'));
  parade(scope,image);refresh();
}
