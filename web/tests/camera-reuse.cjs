// SPDX-License-Identifier: GPL-3.0-only
// Serve build/site, then run with playwright-core and SITE set to the server.
const {chromium}=require('playwright-core');
const site=process.env.SITE||'http://127.0.0.1:7142/';

async function verify(){
  const {createEngine}=await import('./engine/index.js');
  const engine=await createEngine();
  const check=(ok,message)=>{if(!ok)throw Error(message);};
  let uploads=0;
  const write=GPUQueue.prototype.writeBuffer;
  GPUQueue.prototype.writeBuffer=function(buffer,...args){
    if(buffer.label==='Silvercellar camera')uploads++;
    return write.call(this,buffer,...args);
  };
  const photo=(width,height,linear)=>{
    const data=linear?new Float32Array(width*height*3):new Uint8ClampedArray(width*height*4);
    for(let i=0;i<data.length;i++)data[i]=((i*71+(i>>>7))%251)/(linear?180:1);
    return linear?{width,height,linear:data}:{width,height,data};
  };
  try{
    // A large source exercises integer offsets outside float32's exact range.
    for(const image of [photo(5120,3840,false),photo(483,357,true)]){
      const stock=4,settings={stock,seed:812};
      const before=uploads;
      engine.tileSize=1600;
      const view=await engine.develop(image,settings,{maxSize:320});
      check(uploads===before+1,'Expected one upload for each new source');
      const pitch=view.frameWidth/image.width;
      const tile=image.linear?{linear:true}:{region:{width:143,height:97,
        x:(image.width-110)*pitch,y:(image.height-80)*pitch,pitch}};
      engine.tileSize=157;
      const cached=await engine.develop(image,settings,tile);
      check(uploads===before+1,'A contained subregion was uploaded again');
      engine.cache=null;engine.uploaded=null;
      const fresh=await engine.develop(image,settings,tile);
      check(uploads>before+1,'Fresh pass should require a camera upload');
      check(cached.data.length===fresh.data.length&&cached.data.every((v,i)=>v===fresh.data[i]),
        'The resident camera crop changed the image');
      check(cached.data.some(v=>v>0),'Empty render');
    }
    return engine.info?.vendor;
  }finally{GPUQueue.prototype.writeBuffer=write;engine.destroy();}
}

(async()=>{
  const browser=await chromium.launch(process.env.BROWSER_PATH?{executablePath:process.env.BROWSER_PATH}:{channel:'msedge'});
  try{
    const page=await browser.newPage({serviceWorkers:'block'});
    const url=site+'?camera-reuse';
    await page.route(url,r=>r.fulfill({contentType:'text/html',body:'<!doctype html>'}));
    await page.goto(url);
    console.log('PASS camera upload reuse, cropped RGBA8 and tiled linear RGB',await page.evaluate(verify));
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
