// SPDX-License-Identifier: GPL-3.0-only
// Right click and hold a filmstrip thumbnail. Use --webkit for mobile WebKit.
const {chromium,webkit}=require('playwright-core'),assert=require('node:assert/strict');
const site=process.env.SITE||'http://127.0.0.1:7142/',wk=process.argv.includes('--webkit');

async function exercise(browser,mobile){
  const page=await browser.newPage(mobile?{isMobile:true,hasTouch:true,viewport:{width:360,height:740}}:{});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const driver=mobile&&!wk?await page.context().newCDPSession(page):null;
  const press=b=>mobile?b.tap():b.click();
  const idle=()=>page.waitForFunction(()=>document.querySelector('#progress').hidden&&!document.querySelector('#export').disabled,null,{timeout:90000});
  const thumb=i=>page.locator('.thumb').nth(i),menu=page.locator('#frameMenu');
  async function options(i,move=false){
    const button=thumb(i),name=await button.getAttribute('aria-label');
    await button.scrollIntoViewIfNeeded();
    if(!mobile)await button.click({button:'right'});
    else{
      const r=await button.boundingBox(),x=r.x+r.width/2,y=r.y+r.height/2;
      // Chromium handles native scrolling and click synthesis. Playwright for
      // WebKit only exposes taps, so exercise its long press with pointer events.
      const touch=(type,offset=0)=>driver?
        driver.send('Input.dispatchTouchEvent',{type:'touch'+type,touchPoints:type==='End'?[]:[{x:x+offset,y,id:1}]}):
        button.dispatchEvent({Start:'pointerdown',Move:'pointermove',End:'pointerup'}[type],{
          pointerType:'touch',pointerId:1,isPrimary:true,buttons:type==='End'?0:1,clientX:x+offset,clientY:y
        });
      await touch('Start');
      if(move)await touch('Move',42);
      await page.waitForTimeout(680);
      await touch('End',move?42:0);
      if(move){assert.ok(await menu.isHidden(),'drag must cancel long press');return;}
    }
    await menu.waitFor();
    assert.equal(await page.innerText('#frameTitle'),name);
    const r=await menu.boundingBox();
    assert.ok(r.x>=0&&r.y>=0&&r.x+r.width<=page.viewportSize().width&&r.y+r.height<=page.viewportSize().height);
  }
  const remove=async i=>{
    await options(i);await press(page.locator('#deleteFrame'));
    await menu.waitFor({state:'hidden'});
  };
  const verify=async(count,name)=>{
    assert.equal(await page.innerText('#count'),count);
    assert.equal(await page.innerText('#filename'),name);
    assert.equal(await page.getAttribute('.thumb[aria-pressed=true]','aria-label'),name);
  };
  await page.goto(site+'?nosw'+(process.argv.includes('--cpu')?'&cpu':''));
  await idle();await thumb(1).waitFor();
  if(mobile)await options(1,true);
  else{
    await thumb(1).press('Shift+F10');await menu.waitFor();await page.keyboard.press('Escape');
    await menu.waitFor({state:'hidden'});
  }
  await options(1);
  await verify('1 / 2','Hansaplatz');
  if(mobile)await page.touchscreen.tap(8,8);else await page.mouse.click(8,8);
  await menu.waitFor({state:'hidden'});
  await options(1);
  await press(page.locator('#keepFrame'));
  await verify('1 / 2','Hansaplatz');
  await press(thumb(1));await idle();
  await verify('2 / 2','Urban Street');
  await press(page.locator('#copy'));await idle();
  const copy=await page.innerText('#filename');
  await press(thumb(1));await idle();
  await remove(1);await idle();await verify('2 / 2',copy);
  await remove(0);await verify('1 / 1',copy);
  await press(page.locator('#compare'));await idle();
  await remove(0);
  assert.ok(await page.isVisible('#empty'));
  assert.ok(await page.isDisabled('#export'));
  assert.ok(await page.isDisabled('#copy'));
  assert.equal(await page.innerText('#count'),'0 / 0');
  assert.equal(await page.innerText('#filename'),'');
  assert.equal(await page.locator('.thumb').count(),0);
  assert.equal(await page.innerText('#compare span'),'Split');
  const sample=await page.request.get(site+'demos/day.jpg');
  await page.setInputFiles('#file',{name:'Street.jpg',mimeType:'image/jpeg',buffer:await sample.body()});
  await idle();await verify('1 / 1','Street.jpg');
  assert.ok(await page.isHidden('#empty'));
  assert.ok(await page.isEnabled('#copy'));
  await press(page.locator('#more'));
  await press(page.getByRole('button',{name:'Remove frame',exact:true}));
  await menu.waitFor();
  assert.equal(await page.innerText('#frameTitle'),'Street.jpg');
  await press(page.locator('#deleteFrame'));
  assert.ok(await page.isVisible('#empty'));
  assert.deepEqual(errors,[]);
  console.log('PASS',browser.browserType().name(),mobile?'phone':'desktop','filmstrip delete, cancel, neighbors, empty state and reopen');
  await page.close();
}
(async()=>{
  const browser=wk?await webkit.launch():await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
  try{
    if(!wk)await exercise(browser,false);
    await exercise(browser,true);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
