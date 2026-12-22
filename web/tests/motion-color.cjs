// SPDX-License-Identifier: GPL-3.0-only
// Compare actual tiled WebGPU RGB48 exports with the CPU output transfer.
// Serve build/site, then run with playwright-core and SITE set to the server.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const site=process.env.SITE||'http://127.0.0.1:7142/';

async function verify(bench){
  const {createEngine,catalog}=await import('./engine/index.js');
  const {encode48}=await import('./motion/color.js');
  const engine=await createEngine();
  const {motionRolls,defaults}=await catalog();
  const source=(width,height)=>{
    const linear=new Float32Array(width*height*3);
    for(let y=0,i=0;y<height;y++)for(let x=0;x<width;x++){
      linear[i++]=(x/width)**4*3;
      linear[i++]=(y/height)**3;
      linear[i++]=((x*23+y*47)%256)/255;
    }
    return {width,height,linear};
  };
  const opts={linear:true,meterEV:0},measurements=[];
  const settings={...defaults,stock:motionRolls[0].stock,format:motionRolls[0].format,seed:42};
  try{
    const size=engine.tileSize;
    engine.tileSize=127; // force odd-sized tiles, uneven edges and a partial row
    const image=source(300,180);
    const reference=(await engine.develop(image,settings,opts)).data;
    for(const videoCurve of [0,3,4]){
      const expected=encode48(reference,videoCurve);
      const {data}=await engine.develop(image,settings,{...opts,videoCurve});
      if(!(data instanceof Uint16Array)||data.length!==expected.length)
        throw Error('Invalid RGB48 result');
      let peak=0,sum=0;
      for(let i=0;i<data.length;i++){
        const delta=Math.abs(data[i]-expected[i]);
        peak=Math.max(peak,delta);sum+=delta;
      }
      measurements.push({videoCurve,peak,mean:sum/data.length});
    }
    const normal=(await engine.develop(image,settings,opts)).data;
    if(!(normal instanceof Float32Array)||!normal.every((v,i)=>v===reference[i]))
      throw Error('Linear readback changed after RGB48 export');
    const timings=[];
    if(bench){
      engine.tileSize=size;
      const hd=source(1920,1080);
      for(const videoCurve of [0,3,4]){
        const gpu=[],cpu=[];
        for(let i=0;i<4;i++){
          const start=performance.now();
          const {data}=await engine.develop({...hd},settings,opts);
          encode48(data,videoCurve);
          const middle=performance.now();
          await engine.develop({...hd},settings,{...opts,videoCurve});
          const end=performance.now();
          if(i){cpu.push(middle-start);gpu.push(end-middle);}
        }
        const median=a=>Math.round(a.sort((x,y)=>x-y)[1]);
        timings.push({videoCurve,filmThenJSms:median(cpu),filmWithGPUTransferMs:median(gpu)});
      }
    }
    return {vendor:engine.info?.vendor,software:engine.software,measurements,timings};
  }finally{engine.destroy();}
}

(async()=>{
  const browser=await chromium.launch(process.env.BROWSER_PATH?{executablePath:process.env.BROWSER_PATH}:{channel:'msedge'});
  try{
    const page=await browser.newPage({serviceWorkers:'block'});
    const url=site+'?motion-color';
    await page.route(url,route=>route.fulfill({contentType:'text/html',body:'<!doctype html>'}));
    await page.goto(url);
    const result=await page.evaluate(verify,process.argv.includes('--bench'));
    console.log(result);
    for(const {videoCurve,peak} of result.measurements){
      // 1 step in RGB48 for SDR, < 1/8 step at 10-bit output for HDR.
      assert.ok(peak<=(videoCurve===0?1:7),'Output transfer error '+peak+' for curve '+videoCurve);
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
