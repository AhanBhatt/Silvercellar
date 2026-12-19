// SPDX-License-Identifier: GPL-3.0-only
// The overview is a fast first print, not the sampling grid of the camera.
// Compare the actual overview aperture to a backing-store pixel, not a CSS
// pixel. A phone can have three times as many display samples on each axis.
export function viewport(v,x,y,pitch,w,h,native,moving,phone){
  const a=v.info,sp=a.frameWidth/a.sourceWidth;
  const {width:W,height:H}=v.photo;
  if(native){
    return {x:(Math.round(x/sp-W/2)+W/2)*sp,y:(Math.round(y/sp-H/2)+H/2)*sp,
      width:W,height:H,pitch:sp};
  }
  const cpu=v.renderer.backend==='WebAssembly';
  const movingBudget=cpu?420:phone?960:1280;
  const settledBudget=cpu?900:phone?1800:2400;
  const budget=moving?movingBudget:settledBudget;
  const scale=Math.min(W/w,H/h,budget/Math.max(w,h));
  const sample=Math.max(.001,pitch/scale);
  if(sample>=a.pitch*(cpu&&moving ? .65 : 1))return null;
  // Symmetric overscan keeps the centre sample fixed. Even a settled
  // print needs a margin for the first instant of the next pan.
  const margin=cpu ? (moving ? .09 : .025) : (moving ? .18 : .06);
  const size=n=>Math.ceil(n*scale)+2*Math.ceil(n*scale*margin);
  return {x,y,width:size(w),height:size(h),pitch:sample};
}

export function covers(z,x,y,width,height){
  return Math.abs(z.x-x)*2+width<=z.width*z.pitch+1e-6 &&
         Math.abs(z.y-y)*2+height<=z.height*z.pitch+1e-6;
}

// Pinches can move several octaves between worker replies. Crop to visible
// samples with a filter apron before scaling. Keep texture coordinates small
// even at the far edge of sheet film. Successive linear 2x reconstructions
// round off the corners of coarse texels until actual film samples arrive.
// Never add display noise or filter the native 1:1 inspection.
const scratch=[];
export function paint(ctx,image,left,top,width,height){
  const dx=width/image.width,dy=height/image.height;
  const x=Math.max(0,Math.floor(-left/dx)-2),y=Math.max(0,Math.floor(-top/dy)-2);
  const w=Math.min(image.width,Math.ceil((ctx.canvas.width-left)/dx)+2)-x;
  const h=Math.min(image.height,Math.ceil((ctx.canvas.height-top)/dy)+2)-y;
  if(w<=0||h<=0)return;
  let sx=x,sy=y,sw=w,sh=h,pass=0;
  while(Math.min(dx,dy)/2**pass>2.4 && Math.max(sw,sh)<=768 && pass<3){
    const stage=scratch[pass%2]??=document.createElement('canvas');
    if(stage.width<2*sw)stage.width=Math.ceil(sw/64)*128;
    if(stage.height<2*sh)stage.height=Math.ceil(sh/64)*128;
    const tmp=stage.getContext('2d');
    tmp.clearRect(0,0,stage.width,stage.height);
    tmp.drawImage(image,sx,sy,sw,sh,0,0,sw*2,sh*2);
    sx=sy=0;sw*=2;sh*=2;image=stage;pass++;
  }
  ctx.imageSmoothingEnabled=true;
  ctx.imageSmoothingQuality='high';
  ctx.drawImage(image,sx,sy,sw,sh,left+x*dx,top+y*dy,w*dx,h*dy);
}
