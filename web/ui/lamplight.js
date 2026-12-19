// SPDX-License-Identifier: GPL-3.0-only
// Artistic starting point. Assess a bounded grid of the unedited sRGB input.
// Midtone hue is more reliable here than a global average over black pixels.
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
export function lighting({data,width,height}){
  const dx=Math.max(1,Math.floor(width/160)),dy=Math.max(1,Math.floor(height/160));
  let n=0,dark=0,lit=0,mid=0,warm=0,amber=0;
  for(let j=0;j<height;j+=dy)for(let i=0;i<width;i+=dx){
    const k=4*(j*width+i),r=data[k],g=data[k+1],b=data[k+2];
    const y=.2126*r+.7152*g+.0722*b;
    n++;
    if(y<30)dark++;
    else if(y>205)lit++;
    else if(y>=35&&y<=185){
      mid++;warm+=(r-b)/(r+b+16);
      if(r>b+15&&r>g&&g>=b)amber++;
    }
  }
  if(!n||mid<.10*n)return null;
  dark/=n;lit/=n;warm/=mid;amber/=mid;
  if(dark<.32||lit<.002||lit>.13||amber<.55||warm<.14||warm>.49)return null;
  // Reserve automatic changes for strong evidence. Borderline cases can
  // still audition the recipe with Suggest five developments.
  return {dark,lit,warm,amber,auto:dark>=.44&&dark<=.82&&lit>=.005&&lit<=.09&&
    amber>=.75&&warm>=.17&&warm<=.41};
}
export function lamplight(library,settings,light){
  if(!light||!library.lamplight)return null;
  const {dark,lit,warm}=light;
  const {film,settings:base}=library.lamplight;
  const stock=library.stocks.findIndex(f=>f.key===film);
  if(stock<0)return null;
  // Preserve optical spread in physical units with a smaller film gate.
  // Trim exposure for larger pools of light and ease contrast in deep shade.
  const offset=clamp(.25*Math.log2(.033/lit)+(dark-.61)*.75,-.35,.35);
  return {...base,stock,seed:settings.seed,calibration:settings.calibration,
    exposure:Math.round(20*(base.exposure+offset))/20,
    wb:Math.round(100*(base.wb+clamp((.27-warm)*1.4,-.36,0)))/100,
    grade:base.grade-(dark>.72?.5:0),vignette:base.vignette-(dark>.7?.4:0)};
}
