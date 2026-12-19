// SPDX-License-Identifier: GPL-3.0-only
// Run like tungsten.cjs with or without --cpu. Use synthetic lights only.
const {chromium,webkit}=require('playwright-core'),assert=require('node:assert/strict');
const site=process.env.SITE||'http://127.0.0.1:7142/',wk=process.argv.includes('--webkit');
const cpu=wk||process.argv.includes('--cpu');

async function exercise(cpu){
  const {catalog,createEngine}=await import('./engine/index.js');
  const stock=(await catalog()).stocks.findIndex(f=>f.key==='ember');
  const engine=cpu?await (await import('./cpu/index.js')).createCPU():await createEngine();
  // Match the WASM tile size. The white point straddles four export tiles.
  if(!cpu)engine.tileSize=512;
  const settings={stock,format:'35mm',seed:417,grain:0};
  function chart(mixed){
    const width=600,height=800,data=new Uint8ClampedArray(width*height*4);
    function fill(x,y,w,h,rgb){
      const color=[...rgb,255];
      for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)data.set(color,4*(j*width+i));
    }
    fill(0,0,width,height,[20,16,10]);
    fill(45,320,72,44,[210,138,66]);
    fill(49,334,64,16,[255,238,181]);
    if(mixed){
      fill(150,144,260,212,[38,43,69]);
      fill(150,305,260,12,[255,255,255]);
      fill(428,145,96,150,[201,60,80]);
      for(let x=170;x<400;x+=16)fill(x,405,8,3,[20,66,144]);
      fill(508,508,8,8,[255,255,255]);
    }
    return {width,height,data};
  }
  function rgb(image,x,y){
    const i=4*(y*image.width+x);
    return Array.from(image.data.subarray(i,i+3));
  }
  try{
    const source=chart(true);
    const print=await engine.develop(source,settings);
    const {pitch}=print,region={x:512*pitch,y:512*pitch,width:64,height:64,pitch};
    const crop=await engine.develop(source,settings,{region});
    const off=await engine.develop(source,{...settings,halation:0},{region});
    let peak=0;
    for(let j=0;j<64;j++)for(let i=0;i<4*64;i++){
      const k=4*((480+j)*print.width+480)+i;
      peak=Math.max(peak,Math.abs(print.data[k]-crop.data[j*4*64+i]));
    }
    // Also check a 3:2 crop preview. Center-crop the input, never stretch it.
    const portrait={width:534,height:800,data:new Uint8ClampedArray(534*800*4)};
    for(let y=0;y<800;y++){
      const offset=4*(y*600+33);
      portrait.data.set(source.data.subarray(offset,offset+534*4),y*534*4);
    }
    const smaller=await engine.develop(portrait,settings,{maxSize:400});
    const lamp=await engine.develop(chart(false),settings);
    return {backend:engine.backend,size:[print.width,print.height],peak,
      sky:rgb(print,281,230),preview:rgb(smaller,124,115),key:rgb(print,174,406),
      red:rgb(print,466,200),light:rgb(print,512,512),halo:rgb(crop,39,32),
      off:rgb(off,39,32),lamp:rgb(lamp,78,327)};
  }finally{engine.destroy();}
}

(async()=>{
  const browser=wk?await webkit.launch():await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
  try{
    const page=await browser.newPage();
    await page.goto(site+'mark.svg');
    const result=await page.evaluate(exercise,cpu);
    console.log(result);
    const {backend,size,peak,sky,preview,key,red,light,halo,off,lamp}=result;
    assert.equal(backend,cpu?'WebAssembly':'WebGPU');
    assert.deepEqual(size,[600,800],'keep original framing');
    for(const color of [sky,preview,key]){
      assert.ok(color[2]>color[0]+20&&color[2]>color[1],'screen and keys retain blue light');
    }
    assert.ok(red[0]>red[2]+25&&red[0]>red[1]+25,'red stays red');
    assert.ok(Math.min(...light)>180,'keep a bright core');
    assert.ok(halo[0]>halo[2]+8&&halo[0]>off[0]+8,'warm spill responds to Halation');
    assert.ok(lamp[0]>lamp[1]+25&&lamp[1]>lamp[2]+25,'isolated lamp keeps its copper color');
    assert.ok(peak<=1,'the same light in a single region and across tile boundaries');
    console.log('PASS Aura mixed lights, lamp, preview and tiled print');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
