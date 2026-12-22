// SPDX-License-Identifier: GPL-3.0-only
// Normalized RGB48 code values ↔ scene-linear RGB, matching motion_color.py.
const bt2020=[1.660491,-.587641,-.07285,-.12455,1.1328999,-.0083499,-.01815076,-.1005789,1.11872966];
const matrices=[null,null,null,bt2020,bt2020,
  [1.62676484,-.5400688,-.08685275,-.17834392,1.41787974,-.23943667,-.0444001,-.19592374,1.24039828],
  [1.61734195,-.53721545,-.08028311,-.07040252,1.33455233,-.26405072,-.02106408,-.22695949,1.24809828]];
const to2020=[.6274039,.32928304,.04331307,.06909729,.9195404,.01136232,.01639144,.08801331,.89559525];
const tables=new Map();
function decode(x,curve){
  switch(curve){
    case 0:return x<.081?x/4.5:((x+.099)/1.099)**(1/.45);
    case 1:return x;
    case 2:return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
    case 3:{
      const p=x**(32/2523);
      return (10000/203)*(Math.max(0,p-3424/4096)/(2413/128-2392/128*p))**(16384/2610);
    }
    case 4:return (x<=.5?4*x*x:Math.exp((x-.55991073)/.17883277)+.28466892)/3.17955;
    case 5:{
      const u=x*1023;
      return u>=171.2102946929?.19*10**((u-420)/261.5)-.01:(u-95)*.01125/(171.2102946929-95);
    }
    case 6:return x>.1496582?(10**((x-.385537)/.24719)-.052272)/5.555556:(x-.092809)/5.367655;
    default:throw Error('Unsupported source transfer.');
  }
}
export function linearize(code,curve){
  if(!tables.has(curve))tables.set(curve,Float32Array.from({length:65536},(_,i)=>decode(i/65535,curve)));
  const table=tables.get(curve),m=matrices[curve],rgb=new Float32Array(code.length);
  if(!m)for(let i=0;i<code.length;i++)rgb[i]=table[code[i]];
  else for(let i=0;i<code.length;i+=3){
    const r=table[code[i]],g=table[code[i+1]],b=table[code[i+2]];
    rgb[i]=m[0]*r+m[1]*g+m[2]*b;
    rgb[i+1]=m[3]*r+m[4]*g+m[5]*b;
    rgb[i+2]=m[6]*r+m[7]*g+m[8]*b;
  }
  return rgb;
}
function encode(x,curve){
  if(curve===0)return x<.018?x*4.5:1.099*x**.45-.099;
  if(curve===3){
    const y=(Math.max(0,x)*(203/10000))**(2610/16384);
    return ((3424/4096+2413/128*y)/(1+2392/128*y))**(2523/32);
  }
  if(curve===4){
    const y=Math.max(0,x)*3.17955;
    return y<=1?Math.sqrt(y)*.5:.17883277*Math.log(y-.28466892)+.55991073;
  }
  throw Error('Unsupported output transfer.');
}
export function encode48(rgb,curve){
  const m=to2020,code=new Uint16Array(rgb.length);
  for(let i=0;i<rgb.length;i+=3){
    const r=rgb[i],g=rgb[i+1],b=rgb[i+2];
    for(let k=0;k<3;k++){
      const x=curve===0?rgb[i+k]:m[3*k]*r+m[3*k+1]*g+m[3*k+2]*b;
      if(!Number.isFinite(x))throw Error('Nonfinite video sample.');
      code[i+k]=Math.max(0,Math.min(65535,encode(x,curve)*65535+.5));
    }
  }
  return code;
}
