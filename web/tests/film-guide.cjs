// SPDX-License-Identifier: GPL-3.0-only
// Edge desktop and phone emulation. Pass --webkit for mobile WebKit.
const {chromium,webkit}=require('playwright-core'),assert=require('node:assert/strict');
const site=process.env.SITE||'http://127.0.0.1:7142/';
const wk=process.argv.includes('--webkit'),cpu=process.argv.includes('--cpu');
const picks=['ember','chrome','arc','disposable'];

async function exercise(browser,mobile){
  const page=await browser.newPage(mobile?{
    viewport:{width:320,height:640},isMobile:true,hasTouch:true,deviceScaleFactor:2
  }:{viewport:{width:1280,height:800}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const idle=()=>page.waitForFunction(()=>document.querySelector('#progress').hidden&&!document.querySelector('#export').disabled,null,{timeout:90000});
  const press=locator=>mobile?locator.tap():locator.click();
  const stock=key=>page.locator('button.stock[data-key="'+key+'"]');
  const info=key=>page.locator('.filmCard').filter({has:stock(key)}).locator('button.filmInfo');
  const keys=()=>page.locator('.filmCard button.stock').evaluateAll(nodes=>nodes.map(n=>n.dataset.key));
  const dialog=page.locator('#filmInfo'),sheet=page.locator('#sheet');
  const driver=mobile&&!wk?await page.context().newCDPSession(page):null;
  async function hold(key,move=false){
    const button=stock(key);
    await button.evaluate(b=>b.scrollIntoView({block:'center',behavior:'instant'}));
    const box=await button.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
    // WebKit's Playwright touchscreen supports only taps. Dispatch touch pointers
    // for held gestures there. Chromium exercises browser scrolling and click synthesis.
    const touch=(type,offset=0)=>driver?
      driver.send('Input.dispatchTouchEvent',{type:'touch'+type,touchPoints:type==='End'?[]:[{x,y:y-offset,id:1}]}):
      button.dispatchEvent({Start:'pointerdown',Move:'pointermove',End:'pointerup'}[type],{
        pointerType:'touch',pointerId:1,isPrimary:true,buttons:type==='End'?0:1,clientX:x,clientY:y-offset
      });
    await touch('Start');
    if(move)await touch('Move',48);
    await page.waitForTimeout(680);
    await touch('End',move?48:0);
    assert.equal(await dialog.isVisible(),!move,move?'movement must cancel a hold':'hold opens the guide');
    assert.ok(await sheet.isVisible(),'holding must leave the library open');
  }
  await page.goto(site+'?nosw'+(cpu?'&cpu':''));
  await idle();
  const stocks=await page.evaluate(async()=>(await (await import('./engine/profile.js')).catalog()).stocks);
  const name=key=>stocks.find(f=>f.key===key).name;
  const active=side=>page.innerText('#stock'+side+' strong');
  async function checkGuide(key,escape=false){
    await dialog.waitFor();
    const text=await dialog.innerText(),film=stocks.find(f=>f.key===key);
    assert.equal(film.guide.length,2);
    assert.equal(await page.innerText('#infoTitle'),film.name);
    for(const line of film.guide)assert.ok(line&&text.includes(line),key+' missing '+line);
    assert.ok(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth),'guide fits the display');
    if(escape)await page.keyboard.press('Escape');
    else await press(page.locator('#infoClose'));
    await dialog.waitFor({state:'hidden'});
  }

  assert.equal(await page.innerText('#filename'),'Hansaplatz');
  assert.equal(await active(''),'Chrome 640T');
  assert.equal(await page.getAttribute('#stockInfo','aria-label'),'About Chrome 640T');
  const title=await page.locator('#stock strong').boundingBox(),icon=await page.locator('#stockInfo').boundingBox();
  assert.ok(icon.x>=title.x+title.width-1&&icon.y<title.y+title.height&&icon.y+icon.height>title.y,
    'information button sits to the right of the film name');
  await press(page.locator('#stockInfo'));await checkGuide('chrome');
  assert.ok(await sheet.isHidden());
  await press(page.locator('#stock strong'));
  const ordered=await keys();
  assert.equal(ordered.length,56);
  assert.deepEqual(ordered,[...picks,...stocks.map(f=>f.key).filter(k=>!picks.includes(k))]);
  const ribbons=page.locator('.filmCard .ribbon:visible');
  assert.deepEqual(await ribbons.allTextContents(),picks.map(()=>'Recommended'));
  for(const key of picks)assert.ok(await stock(key).locator('.ribbon').isVisible());
  assert.equal(name('portra'),'Portrait 400');
  assert.equal(await stock('portra').locator('.ribbon').count(),0);
  const category=page.getByRole('combobox',{name:'Film category'});
  await category.selectOption('Recommended');
  assert.deepEqual(await keys(),picks);
  assert.equal(await page.locator('.originalChoice').count(),0);
  await page.fill('#search','Chrome');
  assert.deepEqual(await keys(),['chrome']);
  await category.selectOption('All films');
  await page.fill('#search','5219');
  assert.ok((await keys()).includes('5219'),'stock codes are searchable');
  for(const query of ['Aura 640T','Equinox 640T','Ember 640T','Amber 640T']){
    await page.fill('#search',query);
    assert.deepEqual(await keys(),['ember']);
  }
  await page.fill('#search','');
  assert.equal(await page.locator('.filmCard button.filmInfo:visible').count(),mobile?0:56);
  assert.ok(await sheet.evaluate(d=>d.scrollWidth<=d.clientWidth),'library fits the display');

  if(!mobile){
    await page.fill('#search','Silvercellar');
    assert.deepEqual(await keys(),[...picks,'night']);
    await info('ember').press('Enter');await checkGuide('ember',true);
    assert.ok(await sheet.isVisible());
    assert.ok(await info('ember').evaluate(b=>b===document.activeElement),'Escape restores focus');
    await stock('arc').press('Shift+F10');await checkGuide('arc',true);
    assert.equal(await page.inputValue('#search'),'Silvercellar');
    assert.equal(await active(''),'Chrome 640T');
    await page.fill('#search','');
    await page.selectOption('#content select','Monochrome');
    assert.deepEqual(await keys(),stocks.filter(f=>f.category==='Monochrome').map(f=>f.key));
    assert.equal(await ribbons.count(),0);
    await page.selectOption('#content select','All films');
    for(const key of ordered){
      await info(key).click();await checkGuide(key);
    }
  }else{
    for(const [width,height] of [[390,844],[844,390],[320,640]]){
      await page.setViewportSize({width,height});
      assert.equal(await page.locator('.filmCard .filmInfo:visible').count(),0);
      assert.ok(await page.locator('.holdHint').isVisible());
      assert.ok(await sheet.evaluate(d=>d.scrollWidth<=d.clientWidth&&
        [...d.querySelectorAll('.ribbon')].every(r=>r.getBoundingClientRect().bottom<=
          r.parentElement.querySelector('strong').getBoundingClientRect().top)),
        'ribbons clear film names and library fits at '+width);
    }
    await hold('ember',true);
    await hold('disposable');await checkGuide('disposable');
    assert.equal(await active(''),'Chrome 640T');
    assert.equal(await stock('chrome').getAttribute('aria-pressed'),'true');
  }
  await press(stock('arc'));await idle();
  assert.equal(await active(''),'Arc 640T');
  assert.equal(await page.getAttribute('#stockInfo','aria-label'),'About Arc 640T');
  await press(page.locator('#stockInfo'));await checkGuide('arc');
  await press(page.locator('#compare'));await idle();
  assert.equal(await active('B'),'Original');
  for(const [side,key] of [['B','ember'],['A','disposable']]){
    await press(page.locator('#stock'+side));
    assert.deepEqual(await keys(),ordered);
    if(mobile)await hold(key);
    else await info(key).click();
    await checkGuide(key);
    assert.equal(await active('A'),'Arc 640T');
    assert.equal(await active('B'),side==='B'?'Original':'Aura 640T');
    await press(stock(key));await idle();
    assert.equal(await active(side),name(key),'a fresh tap after a hold selects the film');
  }
  assert.equal(await active('B'),'Aura 640T');
  assert.deepEqual(errors,[]);
  console.log('PASS',browser.browserType().name(),mobile?'phone':'desktop',await page.innerText('#device'),'film guide, ribbons, default, A/B');
  await page.close();
}

(async()=>{
  const browser=wk?await webkit.launch():await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
  try{
    if(!wk)await exercise(browser,false);
    await exercise(browser,true);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
