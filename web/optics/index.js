// SPDX-License-Identifier: GPL-3.0-only
// The parameters below mirror silvercellar/optics.py. Only the focal length
// and nominal f-number are specification inputs. Rendering coefficients are estimates.
import {catalog} from '../engine/profile.js';
const glass={
  'None':[50,1,8,0,0,0,0,0,0],
  'Helios 44-2':[58,2,8,.82,10,10,.16,.12,1.2],
  'Canon FD':[50,1.4,8,.24,6,6,.09,.05,.77],
  'Leica Summicron':[50,2,10,.13,4,3,.04,.02,.52],
  'Super Takumar':[50,1.4,8,.36,7.5,7,.12,.07,.95]
};
export const lenses=Object.keys(glass);
export const controls=[
 ['aperture','Aperture  ƒ',1,22,.1],['blades','Blades · 0 auto',0,16,1],
 ['focus_m','Focus',.25,100,.25,' m'],['bokeh','Defocus',0,1,.05],
 ['swirl','Swirl',0,1,.05],['anamorphic','Anamorphic',1,2.4,.1],
 ['softness','Softness',0,1,.05],['ca','Lateral CA',-1,1,.05],
 ['vignette','Vignette',-3,3,.1,' EV'],['flare','Flare',0,1,.05],
 ['ghosts','Ghosts',0,1,.05],['distortion','Distortion',-.5,.5,.01]
];
export function signature(s,depth){
  if((!s.lens||s.lens==='None')&&!s.bokeh&&!s.swirl&&!s.softness&&!s.ca&&!s.vignette&&!s.flare&&!s.ghosts&&!s.distortion&&(s.anamorphic??1)===1)return '';
  return [s.lens,s.format,depth?.id,...controls.map(([key])=>s[key])].join('/');
}
export function parameters(s,pitch){
  const [f,min,blades,sw,soft,ca,flare,ghost,vig]=glass[s.lens];
  const n=Math.max(min,s.aperture),open=min/n;
  return {pitch,f,n,blades:s.blades||blades,swirl:Math.min(.96,sw*open+s.swirl),
    soft:soft||s.softness?Math.hypot(.235*n,soft*open**1.6+14*s.softness)/pitch:0,
    ca:(ca+16*s.ca)/pitch,distortion:s.distortion,flare:flare+s.flare,ghost:ghost+s.ghosts,
    vig:vig*open**1.3+s.vignette,focus:s.focus_m,
    amount:s.bokeh||(s.swirl||s.anamorphic!==1?.55:0),ratio:s.anamorphic};
}
export function square(image){
  const {width:w,height:h,data,linear}=image,n=Math.min(w,h);
  if(w===h)return image;
  const x=Math.floor((w-n)/2),y=Math.floor((h-n)/2);
  const pixels=new Uint8ClampedArray(n*n*4);
  const light=linear?new Float32Array(n*n*3):undefined;
  for(let row=0;row<n;row++){
    const start=4*((y+row)*w+x);
    pixels.set(data.subarray(start,start+n*4),row*n*4);
    if(light){
      const i=3*((y+row)*w+x);
      light.set(linear.subarray(i,i+n*3),row*n*3);
    }
  }
  return {width:n,height:n,data:pixels,linear:light};
}
export async function proximity(image){
  const {thumbnail,subject}=await import('../ui/masks.js');
  const small=thumbnail(image,300),{w,h}=small;
  const principal=subject(small,[.5,.5],.21);
  const data=new Uint8Array(w*h);
  for(let j=0,i=0;j<h;j++){
    const plane=.04+1.16*j/Math.max(1,h-1);
    for(let x=0;x<w;x++,i++){
      data[i]=Math.round(127.5*(plane+(1-plane)*Math.min(1,1.3*principal[i])));
    }
  }
  return {data,w,h};
}
export async function applyLens(image,settings,depthMap,device,cancel){
  const [gw,gh]=(await catalog()).gates[settings.format];
  if(settings.format==='6x6')image=square(image);
  const {width,height}=image;
  const pitch=1000*Math.min(gw/Math.max(width,height),gh/Math.min(width,height));
  const p=parameters(settings,pitch);
  const depth=p.amount?(depthMap||await proximity(image)):{w:1,h:1,data:new Uint8Array([128])};
  if(cancel?.())throw new DOMException('Superseded','AbortError');
  // Several transient float surfaces are needed for a wide pupil and the two
  // PSF widths. Fall back to channel-wise processing on memory-constrained GPUs.
  const mobile=/Mobi|iPhone|iPad|Android/i.test(navigator.userAgent);
  // The WebGPU pupil samples half-float textures. A 16-bit camera requires
  // all the mantissa bits through focus, PSF and flare. Use the float32
  // optical pass before returning to the chosen film processor.
  if(!image.linear&&device&&Math.max(width,height)<=device.limits.maxTextureDimension2D&&
      width*height<=(mobile?13e6:34e6)){
    try{return await (await import('./gpu.js')).applyGPU(image,p,depth,device,cancel);}
    catch(e){
      if(e.name==='AbortError')throw e;
      console.warn('Using the CPU for this lens',e.message);
    }
  }
  return (await import('./cpu.js')).applyCPU(image,p,depth,cancel);
}
