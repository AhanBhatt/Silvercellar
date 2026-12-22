// SPDX-License-Identifier: GPL-3.0-only
// Serve build/site, set SITE to the origin or project URL, run this with Node.
// Generated fixtures only. See raw.cjs for comparison against native camera data.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const site=process.env.SITE||'http://127.0.0.1:7142/';
async function exercise(cpu){
  const {decodeRaster}=await import('./raw/raster.js');
  const {encodePrecision}=await import('./ui/precision.js');
  const {Renderer}=await import('./ui/client.js');
  const {meter,catalog,displayRGB}=await import('./engine/profile.js');
  const {applyLens}=await import('./optics/index.js');
  const {adjust}=await import('./ui/masks.js');
  const {invert}=await import('./ui/invert.js');
  const width=96,height=72,n=width*height;
  const rgb=Float32Array.from({length:n*3},(_,i)=>i%11===0?-.005:(i%1300)/1100);
  const zeros=new Uint8ClampedArray(n*4);
  const high=Float32Array.from({length:n*3},(_,i)=>i%3===1?1.5:2.5);
  const scene={width,height,linear:high,data:displayRGB(high)};
  const diff=(a,b)=>a.reduce((peak,x,i)=>Math.max(peak,Math.abs(x-b[i])),0);
  const assert=(v,msg)=>{if(!v)throw new Error(msg)};
  const result={};
  const library=await catalog(),settings={...library.defaults,grain:0,exposure:-1};
  const renderer=new Renderer();
  try{
    const original=await renderer.run(scene,settings,{linear:true,meterEV:0});
    assert(original.data instanceof Float32Array,'Expected linear render');
    const hidden=await renderer.run({width,height,data:zeros,linear:high},settings,{linear:true,meterEV:0});
    assert(!diff(original.data,hidden.data),'Display proxy affected film response');
    const clipped=await renderer.run({width,height,data:scene.data},settings,{linear:true,meterEV:0});
    result.highlight=diff(original.data,clipped.data);
    assert(result.highlight>.01,'Clipped above-white response');
    assert(meter(scene)!==meter({width,height,data:scene.data}),'Clipped above-white meter');
    const opts={maxSize:32,linear:true,meterEV:0};
    const reduced=await renderer.run(scene,settings,opts);
    const reduced8=await renderer.run({width,height,data:scene.data},settings,opts);
    assert(diff(reduced.data,reduced8.data)>.01,'Reduced frame lost dynamic range');
    const lens=await applyLens(scene,{...settings,softness:.12,bokeh:.1},{w:1,h:1,data:Uint8Array.of(128)});
    assert(diff(lens.linear,high)<.0001,'Lens clipped input');
    adjust(lens,[{enabled:true,kind:'Frame',ev:-1,opacity:1,warmth:0,saturation:0,a:[0,0],b:[1,1],radius:1}]);
    assert(Math.abs(lens.linear[3]-1.25)<.0001,'Linear mask clipped input');
    invert(lens,{version:1,exposure:0,contrast:1,wb:0,balance:0,restore:0,base:null});
    assert(lens.linear[3]<.1,'Linear scan remained unchanged');
    for(const kind of ['png16','tiff16','tiff32','exr']){
      const float=['tiff32','exr'].includes(kind);
      const data=float?rgb:Float32Array.from(rgb,x=>Math.min(1,Math.max(0,x)));
      const file=await encodePrecision({width,height,data},kind);
      const read=await decodeRaster(file);
      result[kind]=diff(read.linear,data);
      assert(result[kind]<(float?1e-8:5e-5),kind+' roundtrip error '+result[kind]);
      const a=await renderer.run(file,settings,{linear:true,meterEV:0});
      const b=await renderer.run(read,settings,{linear:true,meterEV:0});
      assert(diff(a.data,b.data)<1e-6,kind+' lost precision in the worker');
    }
    const hdr=await decodeRaster(new Blob(['#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 1 +X 1\n',Uint8Array.of(160,64,32,130)]));
    assert(hdr.linear[0]===2.5&&hdr.linear[1]===1&&hdr.linear[2]===.5,'RGBE read');
    result.backend=renderer.backend;
    return result;
  }finally{renderer.close()}
}
(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
  try{
    for(const cpu of [true,false]){
      const page=await browser.newPage();
      page.on('console',m=>{if(m.type()==='warning'||m.type()==='error')console.log(m.text())});
      await page.goto(site+'?nosw'+(cpu?'&cpu':''));
      const stats=await page.evaluate(exercise,cpu);
      console.log(stats);assert.equal(stats.backend,cpu?'WebAssembly':'WebGPU');
      await page.close();
    }
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
