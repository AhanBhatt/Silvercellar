// SPDX-License-Identifier: GPL-3.0-only
// Physical scales and densities follow silvercellar/darkroom.py. Keep field
// coordinates stable across the preview, a regional inspection and export.
import {frameGeometry,displayRGB,catalog} from '../engine/profile.js';
import {adjust} from './masks.js';
const levels=Float32Array.from({length:256},(_,i)=>i<=10?i/3294.6:((i/255+.055)/1.055)**2.4);
function random(seed){
  return (a=0,b=1)=>{
    seed=seed+0x6d2b79f5|0;
    let n=Math.imul(seed^seed>>>15,1|seed);
    n^=n+Math.imul(n^n>>>7,n|61);
    return a+(b-a)*((n^n>>>14)>>>0)/4294967296;
  };
}
function channel(image,i,c){
  return image.linear?image.linear[3*i+c]:levels[image.data[i*4+c]];
}
function interpolate(image,u,v,c){
  const w=image.width,h=image.height;
  const x=Math.max(0,Math.min(w-1,u)),y=Math.max(0,Math.min(h-1,v));
  const i=Math.floor(x),j=Math.floor(y),a=i+j*w,b=i+1<w?a+1:a,row=j+1<h?w:0;
  return ((1-x+i)*channel(image,a,c)+(x-i)*channel(image,b,c))*(1-y+j)
    +((1-x+i)*channel(image,a+row,c)+(x-i)*channel(image,b+row,c))*(y-j);
}
export async function expose(base,s,second){
  const {width:w,height:h}=base,gate=(await catalog()).gates[s.format];
  const p=frameGeometry(w,h,s.format,gate).framePitch;
  const linear=new Float32Array(w*h*3),rand=random(s.seed^11689),gain=2**s.double_ev;
  const flip=s.leaks&&rand()>.5,falloff=rand(900,3100),angle=rand(-3,3);
  const arcs=s.pressure?Array.from({length:3},()=>[rand(.12,.88)*w*p,rand(.12,.88)*h*p]):[];
  const edge=Float32Array.from({length:w},(_,x)=>s.leaks*Math.exp(-(flip?w-.5-x:x+.5)*p/falloff));
  for(let j=0,i=0;j<h;j++){
    const y=(j+.5)*p,light=.55+.43*Math.cos(y/2350+angle);
    for(let k=0;k<w;k++,i++){
      const x=(flip?w-.5-k:k+.5)*p,leak=edge[k]*light;
      let mark=0;
      for(const [u,v] of arcs){
        if(y<=v||y-v>1600||Math.abs(x-u)>1600)continue;
        const d=(Math.hypot(x-u,y-v)-1100)/95;
        mark+=s.pressure*Math.exp(-d*d)*Math.min(1,(y-v)/1100);
      }
      for(let c=0;c<3;c++){
        let value=channel(base,i,c)+leak*[1,.23,.055][c]+mark*[.15,.1,.13][c];
        if(second)value+=gain*interpolate(second,(k+.5)*second.width/w-.5,(j+.5)*second.height/h-.5,c);
        linear[i*3+c]=value;
      }
    }
  }
  return {width:w,height:h,linear,data:displayRGB(linear)};
}
let textureSeed,tile;
function texture(seed){
  if(textureSeed===seed)return tile;
  const rand=random(seed^3051741);
  tile=new Float32Array(1024*1024);
  for(let i=0;i<tile.length;i+=2){
    const r=Math.sqrt(-2*Math.log(1-rand())),theta=rand()*Math.PI*2;
    tile[i]=r*Math.cos(theta);tile[i+1]=r*Math.sin(theta);
  }
  textureSeed=seed;return tile;
}
export async function finish(result,s,region,masks,linear){
  const {data,width:w,height:h,pitch:p,frameWidth,frameHeight}=result;
  const x0=region?region.x-w*p/2:0,y0=region?region.y-h*p/2:0;
  if(masks?.length){
    const view={width:w,height:h,linear:data,data:displayRGB(data),mapping:{x0,y0,p,frameWidth,frameHeight}};
    adjust(view,masks);
  }
  const period=64/(s.print_mode==='Contact print'?1:s.enlargement);
  const factor=.075*s.texture*Math.min(1,period/p);
  const t=s.texture?texture(s.seed):null;
  const scratches=new Float32Array(w).fill(1);
  if(s.scratches){
    const rand=random(s.seed^47731),width=(await catalog()).gates[s.format][0]*1000;
    for(let n=0;n<14;n++){
      const position=rand()*width,amount=rand(-.5,.58)*s.scratches*Math.min(1,6/p),sigma=Math.max(4,.45*p);
      for(let i=0;i<w;i++){
        const d=(x0+(i+.5)*p-position)/sigma;
        scratches[i]*=1+amount*Math.exp(-.5*d*d);
      }
    }
  }
  if(t||s.scratches)for(let j=0,i=0;j<h;j++){
    const y=(y0+(j+.5)*p)/period,b=Math.floor(y),dy=y-b,row=(b&1023)*1024,next=((b+1)&1023)*1024;
    for(let k=0;k<w;k++,i+=3){
      let gain=scratches[k];
      if(t){
        const x=(x0+(k+.5)*p)/period,a=Math.floor(x),dx=x-a,l=a&1023,r=(a+1)&1023;
        const value=((1-dx)*t[row+l]+dx*t[row+r])*(1-dy)+((1-dx)*t[next+l]+dx*t[next+r])*dy;
        gain*=1+factor*value;
      }
      data[i]*=gain;data[i+1]*=gain;data[i+2]*=gain;
    }
  }
  if(!linear)result.data=displayRGB(data);
  return result;
}
