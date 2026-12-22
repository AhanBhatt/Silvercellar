// SPDX-License-Identifier: GPL-3.0-only
// Exercise the real toolbar, mouse divider and saved views on the bundled photo.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const site=process.env.SITE||'http://127.0.0.1:7142/';

async function cycle(browser,phone){
  const page=await browser.newPage(phone?
    {viewport:{width:375,height:812},hasTouch:true,isMobile:true,deviceScaleFactor:2}:
    {viewport:{width:1400,height:875}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const idle=async()=>{
    await page.waitForFunction(()=>!document.querySelector('#export').disabled&&document.querySelector('#progress').hidden);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  };
  const photo=id=>page.locator('#'+id+' .photo').evaluate(c=>c.toDataURL());
  const press=async name=>{
    const action=page.getByRole('button',{name,exact:true});
    if(phone)await action.tap();else await action.click();
    await idle();
  };
  const layout=async name=>{
    assert.equal(await page.innerText('#compare'),name);
    assert.equal(await page.isVisible('#divider'),name==='Compare');
    assert.equal(await page.isVisible('#sides'),name!=='Split');
    const [stage,a,b]=await Promise.all(['#views','#a','#b'].map(s=>page.locator(s).boundingBox()));
    if(name==='Split'){assert.equal(b,null);assert.deepEqual(a,stage);}
    if(name==='Compare'){assert.deepEqual(a,stage);assert.deepEqual(b,a);}
    if(name==='Default view'){
      assert.equal(a.width,stage.width/2);assert.equal(a.width,b.width);
      assert.equal(a.x+a.width,b.x);assert.equal(a.height,b.height);
    }
    return stage;
  };
  try{
    await page.goto(site+'?nosw'+(phone?'&cpu':''));
    await idle();await layout('Split');
    const print=await photo('a');
    await press('Split');
    const box=await layout('Compare');
    assert.ok(print!==await photo('b'),'the original should differ from the print');
    if(!phone){
      const y=box.y+box.height/2;
      await page.evaluate(()=>{
        window.repaints=0;
        for(const canvas of document.querySelectorAll('#views .photo')){
          const ctx=canvas.getContext('2d'),draw=ctx.drawImage.bind(ctx);
          ctx.drawImage=(...args)=>{window.repaints++;return draw(...args);};
        }
      });
      await page.mouse.move(box.x+box.width/2,y);
      await page.mouse.down();
      await page.mouse.move(box.x+.7*box.width,y,{steps:8});
      await page.mouse.up();
      assert.equal(await page.getAttribute('#divider','aria-valuenow'),'70');
      const hits=await page.evaluate(({x,width,y})=>[.6,.8].map(t=>
        document.elementFromPoint(x+width*t,y+60).closest('.pane').id),box);
      assert.deepEqual(hits,['a','b']);
      await idle();
      assert.equal(await page.evaluate(()=>window.repaints),0,'divider must reuse both panes');
      assert.ok(await photo('a')===print,'dragging must leave the print in place');
    }
    await press('Compare');await layout('Default view');
    await press('Default view');await layout('Split');
    assert.ok(await photo('a')===print,'must return to the same developed image');
    if(!phone){
      await page.keyboard.press('c');await idle();await layout('Compare');
      assert.equal(await page.getAttribute('#divider','aria-valuenow'),'70');
      await page.dblclick('#divider');
      assert.equal(await page.getAttribute('#divider','aria-valuenow'),'50');
      await page.click('#stockB');await page.click('button.stock[data-key=hp5]');await idle();
      await page.keyboard.press('c');await idle();await layout('Default view');
      await page.click('#more');
      const [file]=await Promise.all([page.waitForEvent('download'),page.getByText('Save frame with original',{exact:true}).click()]);
      await page.click('#close');await page.keyboard.press('c');await idle();await layout('Split');
      assert.ok(await photo('a')===print,'editing B must leave the print on A intact');
      await page.setInputFiles('#file',{name:'pair.silverframe',mimeType:'application/octet-stream',
        buffer:require('node:fs').readFileSync(await file.path())});
      await page.locator('#sides').waitFor();await idle();await layout('Default view');
      assert.equal(await page.innerText('#stockB strong'),'Silver 400');
      assert.equal(await page.getAttribute('#sideB','aria-pressed'),'true');
      await page.locator('.thumb').first().click();await idle();await layout('Split');
    }
    assert.deepEqual(errors,[]);
    console.log('PASS',phone?'touch':'mouse and keyboard','Split → Compare → Default view → developed print');
  }finally{await page.close();}
}
(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
  try{await cycle(browser,false);await cycle(browser,true);}
  finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
