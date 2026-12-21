// SPDX-License-Identifier: GPL-3.0-only
// Check the pose actually sent to the microscope after wheel and pinch gestures.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const site=process.env.SITE||'http://127.0.0.1:7142/';
const cpu=process.argv.includes('--cpu');

async function exercise(browser,phone){
  const page=await browser.newPage(phone?
    {viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2}:
    {viewport:{width:1200,height:800}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const press=id=>phone?page.tap(id):page.click(id);
  const driver=phone&&await page.context().newCDPSession(page);
  const touch=(type,points=[])=>driver.send('Input.dispatchTouchEvent',
    {type,touchPoints:points.map(([x,y],id)=>({x,y,id}))});
  const pose=()=>page.evaluate(()=>window.lastPose);
  const grains=()=>page.waitForFunction(()=>+document.querySelector('#a .volume').style.opacity>.99&&
    Math.abs(window.lastPose.pitch-.08)<.0001);
  try{
    await page.goto(site+'?nosw'+(cpu?'&cpu':''));
    await page.waitForFunction(()=>!document.querySelector('#export').disabled);
    const {ORIGIN,SECTION}=await page.evaluate(async()=>{
      const {Strata,ORIGIN,SECTION}=await import('./scope/strata.js');
      const draw=Strata.prototype.draw;
      Strata.prototype.draw=function(v){
        window.lastPose={rotation:v.rotation,pitch:v.pitch,z:v.center[2],scientific:v.scientific,mode:v.mode};
        return draw.call(this,v);
      };
      return {ORIGIN,SECTION};
    });
    await press('#strata');await grains();
    const first=await pose(),box=await page.locator('#a').boundingBox();
    const x=Math.round(box.x+box.width/2),y=Math.round(box.y+box.height/2);
    const orbit=async()=>{
      const before=await pose();
      if(phone){
        await touch('touchStart',[[x,y]]);
        await touch('touchMove',[[x+52,y+30]]);
        // Release at rest so a simulated fling doesn't swallow the next tap.
        await page.waitForTimeout(130);
        await touch('touchEnd');
      }else{
        await page.mouse.move(x,y);await page.mouse.down();
        await page.mouse.move(x+52,y+30,{steps:4});await page.mouse.up();
      }
      await page.waitForFunction(r=>window.lastPose.rotation.some((v,i)=>v!==r[i]),before.rotation);
    };
    const zoom=async out=>{
      if(phone){
        const fingers=d=>[[x-d,y],[x+d,y]];
        await touch('touchStart',fingers(out?100:25));
        await touch('touchMove',fingers(out?25:100));
        await touch('touchEnd');
      }else{
        await page.mouse.move(x,y);await page.mouse.wheel(0,out?450:-450);
        await page.waitForTimeout(150);
      }
    };
    await orbit();
    const tilted=await pose();
    await zoom(true);
    await page.waitForFunction(()=>window.lastPose.pitch>.27);
    assert.deepEqual((await pose()).rotation,tilted.rotation,'keep the angle within the grains');
    await zoom(true);
    await page.waitForFunction(()=>document.querySelector('#a .volume').style.opacity==='0');
    assert.ok(!await page.locator('#views.fitted').count(),'return to the print short of Fit');
    await zoom(false);await zoom(false);await grains();
    const back=await pose();
    assert.deepEqual(back.rotation,ORIGIN,'re-enter face-on');
    assert.equal(back.z,first.z);assert.equal(back.scientific,first.scientific);
    await orbit();await page.selectOption('#mode','section');
    await page.waitForFunction(()=>window.lastPose.rotation[5]===1);
    await orbit();await press('#fit');await page.waitForSelector('#views.fitted');
    await press('#strata');await grains();
    assert.deepEqual((await pose()).rotation,SECTION,'restore the edge-on section after Fit');
    await page.selectOption('#mode','auto');
    await page.waitForFunction(()=>window.lastPose.rotation[5]!==1);
    assert.deepEqual((await pose()).rotation,ORIGIN,'discard the pre-section orbit too');
    if(!phone){
      // Widen the field so Light transport runs out of sites at a pitch
      // where ordinary grains still show (the first wheel step above).
      await page.setViewportSize({width:2048,height:1080});
      await page.selectOption('#mode','light');
      await page.waitForFunction(()=>window.lastPose.mode==='light');
      await orbit();await zoom(true);
      await page.waitForFunction(()=>document.querySelector('#a .badge').textContent.includes('Zoom in for transmission'));
      await zoom(false);await grains();
      assert.deepEqual((await pose()).rotation,ORIGIN,'reset on returning from Light transport');
    }
    assert.deepEqual(errors,[]);
    console.log('PASS',phone?'pinch':'wheel',await page.innerText('#device'),'partial zoom, print, Fit and cross-section');
  }finally{await page.close();}
}
(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
  try{for(const phone of [false,true])await exercise(browser,phone);}
  finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
