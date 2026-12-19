// SPDX-License-Identifier: GPL-3.0-only
// Wheel or pinch into every corner of the developed image. Read the film
// coordinate from the same navigator a photographer sees, in millimetres.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {chromium}=require('playwright-core');
const url=process.env.SITE||'http://127.0.0.1:7142/';
const cases=[['8mm',4.8,3.2],['35mm',36,24],['6x6',56,56],['8x10',245,245/1.5]];
const path='.cache/browser-anchors';
fs.mkdirSync(path,{recursive:true});
async function check(browser,touch){
  const name=touch?'pinch':'wheel',failures=[];
  const ctx=await browser.newContext({hasTouch:touch,isMobile:touch,deviceScaleFactor:touch?2:1,
    viewport:touch?{width:390,height:844}:{width:1440,height:920}});
  const page=await ctx.newPage(),driver=touch?await ctx.newCDPSession(page):null;
  const idle=()=>page.waitForFunction(()=>document.querySelector('#progress').hidden&&!document.querySelector('#export').disabled);
  const visible=show=>page.waitForFunction(s=>s?+document.querySelector('#a .volume').style.opacity>.99:
    +document.querySelector('#a .volume').style.opacity===0,show);
  const point=()=>page.innerText('#location');
  page.on('pageerror',e=>failures.push(e.message));
  await page.goto(url+'?nosw');await idle();
  await page.setInputFiles('#file','build/site/demos/day.jpg');await idle();
  const rows=[];
  for(const [format,w,h] of cases){
    await page.click('[data-tab="Film"]');
    await page.selectOption('#choice-format',format);await idle();
    await page.click('[data-tab="Strata"]');
    for(const [u,v] of [[.1,.1],[.9,.1],[.9,.9],[.1,.9]]){
      await page.click('#fit');await visible(false);await idle();
      const box=await page.locator('#a').evaluate(el=>{
        const r=el.getBoundingClientRect();
        return {cx:r.left+r.width/2,cy:r.top+r.height/2,width:el.clientWidth,height:el.clientHeight};
      });
      const gap=touch?12:30,fit=Math.max(w/(box.width-gap),h/(box.height-gap));
      const x=Math.round(box.cx+(u-.5)*w/fit),y=Math.round(box.cy+(v-.5)*h/fit);
      if(touch){
        const pinch=(type,d)=>driver.send('Input.dispatchTouchEvent',{type,touchPoints:!d?[]:[{x:x-d,y,id:0},{x:x+d,y,id:1}]});
        for(let i=0;i<8;i++){
          await pinch('touchStart',7);
          for(const d of [12,19,28])await pinch('touchMove',d);
          await pinch('touchEnd',0);
        }
      }else{
        await page.mouse.move(x,y);
        for(let i=0;i<8;i++){await page.mouse.wheel(0,-450);await page.waitForTimeout(135);}
      }
      await visible(true);await idle();await page.waitForTimeout(200);
      const reading=await point(),[fx,fy,um]=reading.match(/[0-9.]+/g).map(Number);
      // At finite magnification the anchor is offset from the viewport center.
      const error=Math.max(Math.abs(fx-(w/2+(fit-um/1000)*(x-box.cx))),
        Math.abs(fy-(h/2+(fit-um/1000)*(y-box.cy))));
      const row={format,u,v,reading,anchorErrorMicrons:+(1000*error).toFixed(3)};
      console.log(name,row);
      assert.ok(error<.001,JSON.stringify(row));
      await page.locator('#mode').selectOption('photo');await visible(false);
      assert.equal(await point(),reading);
      await page.locator('#mode').selectOption('auto');await visible(true);
      assert.equal(await point(),reading);
      rows.push(row);
      if(format==='35mm')await page.locator('#a').screenshot({path:path+'/'+name+'-'+u+'-'+v+'.png'});
    }
  }
  assert.deepEqual(failures,[]);
  const backend=await page.innerText('#device');
  await ctx.close();
  return {name,backend,rows};
}
(async()=>{
 const b=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
 try{
   const report={url,edge:b.version(),runs:[]};
   for(const touch of [false,true])report.runs.push(await check(b,touch));
   fs.writeFileSync(path+'/results.json',JSON.stringify(report,null,2)+'\n');
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
