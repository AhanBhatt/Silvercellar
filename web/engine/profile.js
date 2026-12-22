// SPDX-License-Identifier: GPL-3.0-only
// Shared by WebGPU and WebAssembly. See silvercellar/engine.py and darkroom.py.

const root = new URL('../profiles/', import.meta.url);
const profiles = new Map();
let catalogRequest;

// Recipes and frame archives keep the original key so older versions can
// still read them. Downloads and LUT titles use the name on the canister.
export const filmSlug = film => film.key==='ember' ? 'aura' : film.key;

async function fetchProfileAsset(name) {
  const response = await fetch(new URL(name, root));
  if (!response.ok) throw new Error('Unable to load ' + name + ' (' + response.status + ')');
  return response;
}

export function catalog() {
  if (!catalogRequest) {
    catalogRequest = fetchProfileAsset('catalog.json').then(r => r.json()).catch(e => {
      catalogRequest = null;
      throw e;
    });
  }
  return catalogRequest;
}

async function unpack(spec) {
  const source = await (await fetchProfileAsset(spec.file)).arrayBuffer();
  const bytes = new Uint8Array(source, 0, 2);
  // A host may already have unwrapped gzip via Content-Encoding.
  const binary = bytes[0] === 31 && bytes[1] === 139 ?
    await new Response(new Blob([source]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : source;
  if (binary.byteLength !== spec.size) throw new Error('Invalid film table size.');
  if (globalThis.crypto?.subtle) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', binary));
    const hash = Array.from(digest, value => value.toString(16).padStart(2, '0')).join('');
    if (hash !== spec.sha256) throw new Error('Film table checksum failed.');
  }
  return Object.fromEntries(Object.entries(spec.tables).map(([key,[offset,n]]) =>
    [key, new Float32Array(binary, offset*4, n)]));
}

export async function profile(stockIndex) {
  const library = await catalog();
  const stock = library.stocks[stockIndex];
  if (!stock) throw new RangeError('Unknown film stock.');
  const key = stock.profile;
  if (!profiles.has(key)) {
    if (profiles.size >= 3) profiles.delete(profiles.keys().next().value);
    const pending = unpack(library.profiles[key]).catch(e => {
      if (profiles.get(key) === pending) profiles.delete(key);
      throw e;
    });
    profiles.set(key, pending);
  }
  return profiles.get(key);
}

export const srgb = Float32Array.from({length:256}, (_, i) => {
  const v=i/255;
  return v<=.04045 ? v/12.92 : ((v+.055)/1.055)**2.4;
});
// A display proxy is useful for the Original view, thumbnails and masks. It
// never supplies film samples when scene-linear RGB is available.
let displayTable;
export function displayRGB(linear){
  displayTable??=Uint8ClampedArray.from({length:65536},(_,i)=>{
    const x=i/65535;
    return 255*(x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055);
  });
  const data=new Uint8ClampedArray(linear.length/3*4);
  for(let i=0,j=0;i<linear.length;){
    for(let c=0;c<3;c++){
      const x=linear[i++];
      data[j++]=x<=0?0:x>=1?255:displayTable[(x*65535+.5)|0];
    }
    data[j++]=255;
  }
  return data;
}
const metered = new WeakMap();
const clamp = (n,a,b) => Math.max(a,Math.min(n,b));

export function meter(image) {return metering(image).ev;}

function metering(image) {
  const {width,height,data,linear} = image;
  const cached = metered.get(image);
  if (cached && cached.data===(linear??data)) return cached;
  // Preserve double precision and sorted summation order. A typed numeric
  // sort avoids a JS comparison callback for each pair on every video frame.
  const dx=Math.max(1,width>>8),dy=Math.max(1,height>>8);
  const samples=new Float64Array(Math.ceil(width/dx)*Math.ceil(height/dy));
  let count=0;
  let blue=0;
  for (let y=0; y<height; y+=dy) {
    for (let x=0; x<width; x+=dx) {
      const i=(linear?3:4)*(y*width+x);
      const r=linear?linear[i]:srgb[data[i]],g=linear?linear[i+1]:srgb[data[i+1]],b=linear?linear[i+2]:srgb[data[i+2]];
      const light=.2126*r+.7152*g+.0722*b;
      samples[count++]=light;
      blue+=clamp((b-Math.max(r,g)-.006)/(light+.032)||0,0,1);
    }
  }
  samples.sort();
  const quantile = q => {
    const i = q*(samples.length-1), n = Math.floor(i);
    return samples[n]+(samples[Math.ceil(i)]-samples[n])*(i-n);
  };
  const median = quantile(.5), white = quantile(.992);
  const ev = white<=.001 ? 0 : clamp(.3*Math.log2(.18/Math.max(median,.01)) +
    .7*Math.log2(.94/white),-1.55,median<.04 ? .52 : 1.2);
  // Match engine.aura_light on the full image, before any preview or tile.
  let sum=0;
  for(let i=0;i<samples.length;i++)sum+=Math.min(1,samples[i]/.45);
  const coverage=sum/samples.length;
  const t=clamp((coverage-.29)/.315,0,1);
  const u=clamp((blue/samples.length-.004)/.014,0,1);
  const result={data:linear??data,ev,ambient:t*t*(3-2*t),blueLight:u*u*(3-2*u)};
  metered.set(image,result);
  return result;
}

// Match Python's ties-to-even round() when a preview dimension lands on a half.
function nearest(n) {
  const floor=Math.floor(n);
  return n-floor===.5 ? floor+(floor&1) : Math.round(n);
}

// Use the same framing for the untreated source and the developed print.
export function frameGeometry(w,h,format,gate) {
  const square=format==='6x6', n=Math.min(w,h);
  const sourceWidth=square?n:w, sourceHeight=square?n:h;
  const sourceX=Math.floor((w-sourceWidth)/2), sourceY=Math.floor((h-sourceHeight)/2);
  const framePitch=square ? 56000/n : Math.min(1000*gate[0]/Math.max(w,h),1000*gate[1]/n);
  const frameWidth=framePitch*sourceWidth, frameHeight=framePitch*sourceHeight;
  return {sourceWidth,sourceHeight,sourceX,sourceY,framePitch,frameWidth,frameHeight};
}

export async function plan(image,settings={},opts={}) {
  const library=await catalog(), s={...library.defaults,...settings};
  const stock=library.stocks[s.stock], gate=library.gates[s.format];
  if (!stock || !gate || !library.scanners.includes(s.scanner) || !library.prints.includes(s.print_mode)) {
    throw new RangeError('Invalid film, format, print or scanner.');
  }
  const {width:w,height:h,data,linear}=image, region=opts.region;
  if (![w,h].every(v=>Number.isInteger(v)&&v>0) ||
      (linear?!(linear instanceof Float32Array)||linear.length!==w*h*3:
        data?.BYTES_PER_ELEMENT!==1||data.length!==w*h*4))
    throw new TypeError('Expected linear RGB32F or sRGB RGBA8 pixels.');
  const {sourceWidth,sourceHeight,sourceX,sourceY,framePitch,frameWidth,frameHeight}=frameGeometry(w,h,s.format,gate);
  const max=Math.max(sourceWidth,sourceHeight);
  // Only the interactive viewport can request a reduced camera grid for
  // a region. Choose a level no coarser than its aperture. Grains stay
  // addressed in film space. Native, probes, sites and exports use level 0.
  const viewport=region&&opts.viewport;
  const level=viewport ? Math.max(0,Math.floor(2*Math.log2(region.pitch/framePitch))) : 0;
  const scale=viewport ? 2**(-level/2) :
    !region && opts.maxSize>0 && opts.maxSize<max ? opts.maxSize/max : 1;
  const sampledWidth=Math.max(1,nearest(sourceWidth*scale)), sampledHeight=Math.max(1,nearest(sourceHeight*scale));
  const sourcePitch=framePitch*max/Math.max(sampledWidth,sampledHeight);
  const pitch=region ? region.pitch : sourcePitch;
  const width=region ? region.width : sampledWidth, height=region ? region.height : sampledHeight;
  const x0=region ? region.x-width*pitch/2 : 0, y0=region ? region.y-height*pitch/2 : 0;
  if (![width,height].every(v=>Number.isInteger(v)&&v>=1) || !(pitch>=.001 && pitch<=1e6) ||
      !Number.isFinite(x0+y0) || width*height>128*1024*1024) throw new RangeError('Invalid render geometry.');
  if (s.calibration?.length && (s.calibration.length!==30 ||
      !s.calibration.every(v=>Number.isFinite(v)&&Math.abs(v)<=16))) {
    throw new Error('Invalid personal color response.');
  }
  const p=await profile(s.stock);
  const meterSource=opts.meterSource??image;
  const ev=opts.meterEV ?? opts.meterEv ?? meter(meterSource);
  const {ambient,blueLight}=stock.native===8?metering(meterSource):{ambient:0,blueLight:0};
  const age=s.age*2**((s.storage_c-20)/10);
  const fog=Math.min(.45,.004*age);
  const push=clamp(s.push+1.5*Math.log2((1-.8*s.exhaustion)*2**(s.temperature/10)),-3,3);
  const grain=s.grain*(stock.native===7?3.55:stock.native===8?2.30:stock.native===9?2.85:1)*(1+fog*.8);
  const compensated=ev-Math.min(4,.028*age)-Math.log2(Math.max(1,s.seconds))*(1-1/stock.reciprocity);
  const exposure=2**(compensated+s.exposure+stock.exposure)*([0,1,7,8].includes(stock.native) ? 500/640 : 1);
  const wb=2**(.60*s.wb), balance=2**(.48*s.balance), halation=s.halation*stock.halation;
  const paper=s.print_mode==='Standard' ? !!s.paper : s.print_mode!=='Slide projection';
  const print_blur=s.print_mode==='Contact print' ? .08 :
    Math.max(.1,(s.enlarger_f/8)*((1+s.enlargement)/s.enlargement)/(9/8));
  const cinema=stock.native<=3||stock.native===7||stock.native===8;
  const other=(cinema && s.print_mode==='Photographic paper') ||
              (!cinema && s.print_mode==='Cinema print');
  const table=paper ? (other && p.other ? p.other : p.paper) : stock.positive ? p.view : p.status;
  const layer=opts.layer??-1;
  if (![exposure,wb,grain,push,fog,halation,balance,print_blur,ev].every(Number.isFinite) ||
      ![-1,0,1,2].includes(layer)) throw new RangeError('Invalid development parameters.');
  return {s,stock,p,ev,ambient,blueLight,exposure,wb,balance,push,grain,halation,fog,paper,print_blur,table,
    sourceWidth,sourceHeight,sourceX,sourceY,sampledWidth,sampledHeight,sourcePitch,framePitch,
    frameWidth,frameHeight,width,height,pitch,x0,y0,cell:stock.cell,layers:stock.mono?1:3,
    preview:!!((opts.maxSize&&!region)||level>0||opts.preview||pitch>1000), negative:!!opts.negative && layer<0,layer,
    scanner:library.devices[s.scanner]};
}
