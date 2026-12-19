// SPDX-License-Identifier: GPL-3.0-only
// Browser comparison against the native optical operator. Build the site first.
// Serve build/site at loopback port 7142 or set SITE to a URL ending in '/'.
const {chromium}=require('playwright-core');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const path=require('node:path');
const root=path.resolve(__dirname,'../../..');
const gpu=process.argv.includes('--gpu');
const url=process.env.SITE || 'http://127.0.0.1:7142/';
const python=process.env.PYTHON || path.join(root,'.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python');
const fixtures=String.raw`
import json,base64,sys
from dataclasses import asdict
from silvercellar import optics,imaging
from silvercellar.model import Settings
import numpy as np

w,h=(1117,101) if sys.argv[1]=='wide' else (207,145)
y,x=np.mgrid[:h,:w]
codes=np.stack([x*254//w,y*251//h,(x*4+y)%256],axis=2).astype('uint8')
codes[5:28,7:43]=255
codes[60:85,150:175]=0
depth=np.clip(31+x*200//w,0,255).astype('uint8')
depth[:,80:104]=128
optics.depth=lambda photo,s:s.focus_m/np.maximum(.05,depth.astype('f')/127.5)
linear=np.where(codes<=10,codes/3294.6,((codes/255+.055)/1.055)**2.4).astype('f')
def encode(a):return base64.b64encode(a.tobytes()).decode()
fixtures=[]
for spec in (
    dict(),dict(distortion=.12,ca=.7),dict(softness=.62,vignette=.7),
    dict(bokeh=.9,blades=6,swirl=.62),dict(lens='Helios 44-2',bokeh=.89),
    dict(lens='Canon FD',anamorphic=1.45,bokeh=.7),
    dict(lens='Super Takumar',flare=.36,ghosts=.47),
    dict(lens='Leica Summicron',distortion=-.18,vignette=-.36),
    dict(distortion=.5,ca=-.98),dict(ghosts=.95,flare=.84,anamorphic=2.2)
):
    s=Settings(**spec)
    p=8.
    expected=imaging.display(optics.lens(linear.copy(),s,p))
    fixtures.append(dict(description=spec,settings=asdict(s),expected=encode(expected),pitch=p))
print(json.dumps(dict(fixtures=fixtures,data=encode(codes),depth=encode(depth),w=w,h=h)))
`;

async function browserTest(input){
  const mod=await WebAssembly.compile(await (await fetch('./optics/lens.wasm')).arrayBuffer());
  if(WebAssembly.Module.imports(mod).length)throw Error('Unexpected WASM import');
  const names=WebAssembly.Module.exports(mod).map(e=>e.name);
  for (const name of ['memory','malloc','free','_initialize','lens']) {
    if(!names.includes(name)) throw Error('Missing WASM export '+name);
  }
  const {applyCPU}=await import('./optics/cpu.js');
  const {parameters}=await import('./optics/index.js');
  const device=input.gpu?await (await navigator.gpu.requestAdapter({powerPreference:'high-performance'})).requestDevice():null;
  const apply=input.gpu?async(image,params,z,cancel)=>
    (await import('./optics/gpu.js')).applyGPU(image,params,z,device,cancel):applyCPU;
  const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
  const {w,h}=input,data=decode(input.data),rgba=new Uint8ClampedArray(w*h*4);
  for(let i=0;i<w*h;i++) {
    for(let c=0;c<3;c++)rgba[i*4+c]=data[i*3+c];
    rgba[4*i+3]=input.gpu?255:i%256;
  }
  const image={width:w,height:h,data:rgba},depth={w,h,data:decode(input.depth)};
  const snapshot=rgba.slice(),out=[];
  let canceled=false;
  try {await apply(image,parameters(input.fixtures[0].settings,8),depth,()=>true);}
  catch(err){canceled=err.name==='AbortError';}
  if(!canceled)throw Error('Cancellation failed');
  for(const {description,settings,pitch,expected} of input.fixtures) {
    const start=performance.now(),result=await apply(image,parameters(settings,pitch),depth);
    const elapsed=performance.now()-start;
    if(result.data===rgba||result.width!==w||result.height!==h||rgba.some((v,i)=>v!==snapshot[i]))
      throw Error('Input changed or malformed result');
    const errors=decode(expected).map((v,i)=>Math.abs(v-result.data[4*Math.floor(i/3)+i%3]));
    for(let i=3;i<rgba.length;i+=4)if(rgba[i]!==result.data[i])throw Error('Alpha changed');
    errors.sort();
    out.push({description,mean:errors.reduce((a,b)=>a+b,0)/errors.length,
              p99:errors[Math.floor(errors.length*.99)],peak:errors.at(-1),ms:elapsed});
  }
  device?.destroy();
  return out;
}
(async()=>{
  const size=process.argv.includes('--wide')?'wide':'small';
  const data=JSON.parse(execFileSync(python,['-c',fixtures,size],{cwd:root,encoding:'utf8',maxBuffer:8e6}));
  const browser=await chromium.launch({channel:process.env.BROWSER || 'msedge'});
  try {
    const page=await browser.newPage({serviceWorkers:'block'});
    await page.goto(url,{waitUntil:'domcontentloaded'});
    const results=await page.evaluate(browserTest,{...data,gpu});
    console.log(results);
    assert.ok(results[0].peak<=(gpu?1:0));
    for(const v of results){
      // Half-float textures, broad anisotropic taps and driver-dependent
      // filtering can shift codes. Bound peaks to catch border outliers too.
      if(gpu)assert.ok(v.mean<.5&&v.p99<=3&&v.peak<=12,JSON.stringify(v));
      else assert.ok(v.mean<.1&&v.p99<=1&&v.peak<=5,JSON.stringify(v));
    }
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
