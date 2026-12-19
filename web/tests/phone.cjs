// SPDX-License-Identifier: GPL-3.0-only
// Touch emulation only. Uses the bundled photograph and actual editor, camera and workers.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict'),fs=require('node:fs');
const site=process.env.SITE||'http://127.0.0.1:7142/',cpu=process.argv.includes('--cpu');
const path='.cache/phone-compare/'+(cpu?'wasm':'gpu');
fs.mkdirSync(path,{recursive:true});
(async()=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
 const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:2,hasTouch:true,isMobile:true});
 const driver=await page.context().newCDPSession(page),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 const touch=(type,points=[])=>driver.send('Input.dispatchTouchEvent',{type,touchPoints:points.map(([x,y],id)=>({x,y,id}))});
 const drag=async(x,y,toX,toY)=>{
   await touch('touchStart',[[x,y]]);
   for(let i=1;i<=8;i++)await touch('touchMove',[[x+(toX-x)*i/8,y+(toY-y)*i/8]]);
   // Release at rest so Chromium doesn't suppress the next tap after a synthetic fling.
   await page.waitForTimeout(130);
   await touch('touchEnd');
   await page.waitForTimeout(400);
 };
 const idle=async()=>{
   await page.waitForFunction(()=>document.querySelector('#progress').hidden&&!document.querySelector('#export').disabled);
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
 };
 const shot=name=>page.screenshot({path:path+'/'+name+'.png'});
 const split=async()=>Number(await page.getAttribute('#divider','aria-valuenow'));
 const current=side=>page.innerText('#stock'+side+' strong');
 const photo=side=>page.locator('#'+side+' .photo').evaluate(c=>c.toDataURL());
 const select=async(side,stock)=>{
   await page.tap('#stock'+side);
   await page.locator('#content button.stock').first().waitFor({timeout:4000});
   assert.equal(await page.locator('#content button.stock').count(),56);
   await page.locator(`#content button.stock[data-key="${stock}"]`).tap();await idle();
 };
 const resetPage=async()=>{await page.waitForTimeout(400);await page.evaluate(()=>scrollTo(0,0));await page.waitForTimeout(100);};
 try{
   await page.goto(site+'?nosw'+(cpu?'&cpu':''));await idle();
   const originalA=await page.innerText('#stock strong');
   const before=await photo('a');
   await page.tap('#compare');await idle();
   assert.equal(await current('B'),'Original');
   const first=await photo('a'),original=await photo('b');
   assert.ok(before===first&&first!==original);
   assert.equal(await split(),50);
   await page.keyboard.down('Space');await idle();
   await page.waitForFunction(()=>document.querySelector('#a .photo').toDataURL()===document.querySelector('#b .photo').toDataURL());
   await page.keyboard.up('Space');await idle();await shot('original');
   for(const [width,height] of [[320,640],[375,812],[430,932],[844,390],[390,844]]){
     await page.setViewportSize({width,height});await idle();
     const layout=await page.evaluate(()=>{
       const a=document.getElementById('a').getBoundingClientRect(),b=document.getElementById('b').getBoundingClientRect();
       const panel=document.querySelector('#panel');
       return {
         same:a.x===b.x&&a.y===b.y&&a.width===b.width&&a.height===b.height,
         documentScroll:document.documentElement.scrollHeight>innerHeight&&document.documentElement.scrollWidth<=innerWidth,
         panelExpanded:panel.scrollHeight<=panel.clientHeight,
         canDrag:document.getElementById('divider').offsetWidth>0
       };
     });
     assert.ok(Object.values(layout).every(Boolean),width+' '+JSON.stringify(layout));
   }
   const box=await page.locator('#views').boundingBox(),cy=box.y+box.height/2;
   await drag(110,cy+110,110,cy-90);
   assert.ok(await page.evaluate(()=>scrollY>75),'vertical swipe over the fitted photo scrolls the document');
   await resetPage();
   const control=await page.locator('#track-wb').boundingBox();
   const wb=await page.inputValue('#track-wb');
   await drag(175,control.y+10,175,control.y-171);
   assert.equal(await page.inputValue('#track-wb'),wb,'scrolling over sliders must not change settings');
   assert.ok(await page.evaluate(()=>scrollY>75&&document.querySelector('#panel').scrollTop===0),'controls scroll with the page');
   await resetPage();
   await drag(195,cy,304,cy);
   assert.equal(await split(),78);assert.equal(await page.evaluate(()=>scrollY),0);
   assert.ok(await photo('a')===first&&await photo('b')===original,'wipe must preserve both canvases');
   await page.focus('#divider');await page.keyboard.press('ArrowLeft');assert.equal(await split(),77);
   await page.keyboard.press('Home');assert.equal(await split(),0);
   await drag(4,cy,195,cy);assert.equal(await split(),50);
   await select('B','hp5');await shot('silver');
   assert.equal(await current('B'),'Silver 400');assert.equal(await current('A'),originalA);
   assert.equal(await page.getAttribute('#sideB','aria-pressed'),'true');
   const silver=await photo('b');
   assert.ok(first===await photo('a')&&silver!==original,'B stock leaves A unchanged');
   await page.tap('#export');assert.match(await page.innerText('#content p'),/^B · Silver 400/);await page.tap('#close');
   await select('A','5203');
   assert.equal(await current('A'),'Daylight 50D');assert.ok(await photo('b')===silver);
   await page.tap('#sideB');assert.equal(await page.getAttribute('#sideB','aria-pressed'),'true');
   await page.tap('#stockB');await page.tap('.originalChoice');await idle();
   assert.equal(await current('B'),'Original');assert.ok(await photo('b')===original);
   await page.tap('#undo');await idle();assert.equal(await current('B'),'Silver 400');
   await page.tap('#redo');await idle();assert.equal(await current('B'),'Original');
   await drag(195,cy,93,cy);assert.equal(await split(),24);
   await page.tap('#more');
   const [project]=await Promise.all([page.waitForEvent('download'),page.getByText('Save frame with original',{exact:true}).tap()]);
   const archive=path+'/wipe.silverframe';await project.saveAs(archive);
   await page.reload();await idle();await page.setInputFiles('#file',archive);
   await page.locator('#sides').waitFor();await idle();
   assert.equal(await split(),24);assert.equal(await current('B'),'Original');
   assert.equal(await current('A'),'Daylight 50D');
   await page.tap('#sideB');await page.locator('#content button.stock[data-key=hp5]').tap();await idle();
   await drag(93,cy,195,cy);
   for(let i=0;i<5;i++){
     await touch('touchStart',[[176,cy],[214,cy]]);
     for(const d of [26,39,64,91])await touch('touchMove',[[195-d,cy],[195+d,cy]]);
     await touch('touchEnd');
   }
   await page.waitForFunction(()=>[...document.querySelectorAll('.volume')].every(v=>+v.style.opacity>.99));
   await idle();assert.equal(await split(),50);await shot('grains');
   const pos=await page.innerText('#location');
   await drag(195,cy,261,cy);assert.equal(await split(),67);
   assert.equal(await page.innerText('#location'),pos);
   assert.deepEqual(errors,[]);
   console.log('PASS',await page.innerText('#device'),pos,'fit scroll, panel scroll, split, original, independent films, export target, undo, redo, archive and two-pane pinch');
 }catch(error){
   await shot('failure');console.error(errors);throw error;
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
