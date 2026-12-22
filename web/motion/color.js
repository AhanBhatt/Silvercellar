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
function inputTable(curve){
  const table=new Float32Array(65536);
  for(let i=0;i<table.length;i++)table[i]=decode(i/65535,curve);
  return table;
}
export function linearize(code,curve){
  if(!tables.has(curve))tables.set(curve,inputTable(curve));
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
  throw Error('Unsupported output transfer.');
}
function encodeHLG(x){
  if(!Number.isFinite(x))throw Error('Nonfinite video sample.');
  const y=Math.max(0,x)*3.17955;
  const value=y<=1?Math.sqrt(y)*.5:.17883277*Math.log(y-.28466892)+.55991073;
  return Math.min(65535,value*65535+.5);
}
const outputTables=new Map();
function outputTable(curve){
  let table=outputTables.get(curve);
  if(!table){
    // PQ needs more samples in the shadows. Uniform steps in the fourth
    // root cover scene-linear levels from black to 10,000 nits.
    table=new Float64Array((curve===3?3*32768:65536)+1);
    for(let i=0;i<table.length;i++){
      const x=curve===3?(i/32768)**4:i/65536;
      table[i]=encode(x,curve)*65535+.5;
    }
    outputTables.set(curve,table);
  }
  return table;
}
function encodeSample(x,curve,table){
  if(!Number.isFinite(x))throw Error('Nonfinite video sample.');
  if(x<=0)return 0;
  let pos;
  if(curve===0){
    if(x>=1)return 65535;
    if(x<.018)return x*4.5*65535+.5;
    pos=x*65536;
    if(pos<Math.ceil(.018*65536))return encode(x,curve)*65535+.5;
  }else{
    if(x>=10000/203)return 65535;
    if(x<1/4096)return encode(x,curve)*65535+.5;
    pos=Math.sqrt(Math.sqrt(x))*32768;
  }
  const i=pos|0,lo=table[i],v=lo+(table[i+1]-lo)*(pos-i);
  // Interpolation error <= max|f''| * step² / 8. Above the Rec. 709
  // knee this gives <.00027 code. For PQ in t=x^(1/4) >= 1/8, the
  // log slope A=t*f'/f <= 2.36 and |t*A'| <= .638*A, so
  // |f''| <= (2.36²+1.638*2.36)*64 and the error is <.0047 code.
  // Near either rounding boundary use the exact transfer instead.
  const k=v|0;
  return v-k<.005||v-k>.995?encode(x,curve)*65535+.5:k;
}
export function encode48(rgb,curve){
  const code=new Uint16Array(rgb.length),m=to2020;
  if(curve===0){
    const table=outputTable(0);
    for(let i=0;i<rgb.length;i++)code[i]=encodeSample(rgb[i],0,table);
  }else if(curve===3){
    const table=outputTable(3);
    for(let i=0;i<rgb.length;i+=3){
      const r=rgb[i],g=rgb[i+1],b=rgb[i+2];
      for(let k=0;k<3;k++){
        const x=m[3*k]*r+m[3*k+1]*g+m[3*k+2]*b;
        code[i+k]=encodeSample(x,3,table);
      }
    }
  }else if(curve===4){
    for(let i=0;i<rgb.length;i+=3){
      const r=rgb[i],g=rgb[i+1],b=rgb[i+2];
      code[i]=encodeHLG(m[0]*r+m[1]*g+m[2]*b);
      code[i+1]=encodeHLG(m[3]*r+m[4]*g+m[5]*b);
      code[i+2]=encodeHLG(m[6]*r+m[7]*g+m[8]*b);
    }
  }else throw Error('Unsupported output transfer.');
  return code;
}
