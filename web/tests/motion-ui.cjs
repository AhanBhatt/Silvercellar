// SPDX-License-Identifier: GPL-3.0-only
// Serve build/site, set SITE, and run with playwright-core. Optional --webkit.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium,webkit}=require('playwright-core');
const site=process.env.SITE||'http://127.0.0.1:7142/';
const clip=path.resolve(__dirname,'../../docs/gallery/tutorials/motion-source.mp4');

async function check(p,phone){
  p.setDefaultTimeout(90000);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  const press=el=>phone?el.tap():el.click();
  const ui=p.locator('.motion');
  const button=name=>ui.getByRole('button',{name,exact:true});
  const hit=name=>press(button(name));
  const ready=()=>p.waitForFunction(()=>document.querySelector('.moStatus')?.textContent.includes('Editing the entire clip.'));
  const close=async()=>{await press(p.locator('#close'));await p.waitForSelector('#sheet:not(.motionShell)',{state:'attached'});};
  await p.goto(site+'?nosw');
  await p.waitForSelector('#export:enabled');
  for(const width of phone?[320,390,430,390]:[980,1130,1280,1440]){
    await p.setViewportSize({width,height:844});
    const obscured=await p.evaluate(()=>[...document.querySelectorAll('header button,#shortcuts button')].filter(b=>{
      const r=b.getBoundingClientRect();
      return r.width&&!b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    }).map(b=>b.id));
    assert.deepEqual(obscured,[],'obscured controls at '+width+': '+obscured);
  }
  if(phone){
    for(const [id,title] of [['match','Match a reference'],['proof','Print diagnostics'],['adjust','Local adjustments'],['suggest','Five developments']]){
      await press(p.locator('#'+id));await p.waitForSelector('#sheet[open]');
      assert.equal(await p.locator('#sheet .dialogHead h2').first().innerText(),title);
      await close();
    }
    await press(p.locator('#motion'));
  }else await p.keyboard.press('v');
  await hit(phone?'Three exposures':'Northern lights');await ready();
  const image=ui.locator('.motionImage');
  assert.match(await ui.locator('output').innerText(),phone?/72/:/90/);
  const ticks=await ui.locator('.moRuler span').allTextContents();
  assert.ok(ticks.length>1&&ticks.length===new Set(ticks).size);
  await image.evaluate(c=>{window.film=c.getContext('2d').getImageData(0,0,c.width,c.height).data;});
  await hit('Original');
  await p.waitForFunction(()=>{const c=document.querySelector('.motionImage');
    return c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((v,i)=>v!==window.film[i]);});
  await image.evaluate(c=>{window.original=c.getContext('2d').getImageData(0,0,c.width,c.height).data;});
  await hit('Split');await ui.locator('.wipe').waitFor();
  const matches=await image.evaluate(c=>{
    const pixels=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
    return pixels.every((v,i)=>v===((i>>2)%c.width<c.width/2?window.original:window.film)[i]);
  });
  assert.ok(matches,'same frame, exact original and developed halves');
  await hit('Play');await button('Pause').waitFor();
  await p.waitForFunction(()=>+document.querySelector('.moTrack input').value>0);
  await press(image);await button('Play').waitFor();
  await hit('Developed');await ui.locator('.wipe').waitFor({state:'hidden'});
  await hit('Add key');await hit('Next frame');
  const ev=ui.getByLabel('Exposure value',{exact:true});
  await ev.fill('0.45');await ev.blur();
  assert.equal(await ev.inputValue(),'0.45');
  await hit('Undo');assert.equal(await ev.inputValue(),'0.00');
  await hit('Redo');assert.equal(await ev.inputValue(),'0.45');
  for(const text of ['Source','Output']){
    await hit(text);
    await p.waitForFunction(label=>document.querySelector('.moJump [aria-pressed=true]').textContent===label,text);
  }
  await ui.getByLabel('Export split video').check();
  await ui.locator('.wipe').waitFor();
  assert.ok(await button('Export split').isVisible());
  const [download]=await Promise.all([p.waitForEvent('download'),hit('Save project')]);
  const saved=JSON.parse(fs.readFileSync(await download.path(),'utf8'));
  assert.ok(saved.split);assert.equal(saved.timeline.keys.length,2);
  if(phone)for(const [width,height] of [[844,390],[320,568],[390,844]]){
    await p.setViewportSize({width,height});
    assert.ok(await ui.evaluate(m=>[m,...m.querySelectorAll('.moTop,.moMonitor,.moTransport,.motionRail')].every(el=>el.scrollWidth<=el.clientWidth+1)),'overflow at '+width);
  }
  await close();
  await p.locator('#file').setInputFiles(clip);await ready();
  assert.equal(await ui.getByLabel('Export split video').isChecked(),false);
  assert.match(await ui.locator('output').innerText(),/72/);
  await close();
  assert.deepEqual(errors,[]);
  console.log('PASS',phone?'phone':'desktop','Motion access, timeline, split preview, pause, undo, project and reopen');
}
(async()=>{
  const browser=await (process.argv.includes('--webkit')?webkit.launch():
    chromium.launch(process.env.BROWSER_PATH?{executablePath:process.env.BROWSER_PATH}:{channel:'msedge'}));
  try{
    for(const phone of [true,false]){
      const p=await browser.newPage({isMobile:phone,hasTouch:phone,serviceWorkers:'block',
        viewport:{width:phone?390:1440,height:844}});
      await check(p,phone);await p.close();
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
