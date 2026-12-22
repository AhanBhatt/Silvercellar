// SPDX-License-Identifier: GPL-3.0-only
// Run against build/site with playwright-core. Optional --webkit.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium,webkit}=require('playwright-core');
const site=process.env.SITE||'http://127.0.0.1:7142/';
const movie=name=>path.resolve(__dirname,'../../docs/gallery/tutorials/motion-'+name+'.mp4');
async function check(p,phone){
  p.setDefaultTimeout(30000);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  const press=el=>phone?el.tap():el.click();
  const ui=p.locator('.motion'),picker=p.locator('#motionFilms');
  const hit=name=>press(ui.getByRole('button',{name,exact:true}));
  const card=key=>picker.locator('.stock[data-key="cine-'+key+'"]');
  const grade=()=>ui.locator('.moSelect strong').innerText();
  const rate=ui.getByLabel('Output FPS');
  const input=file=>ui.locator('input[type=file]').setInputFiles(file);
  const ready=()=>ui.getByText('Editing the entire clip.').waitFor({timeout:90000});
  const clip=movie('split-source');
  await p.goto(site+'?nosw');
  await p.waitForSelector('#export:enabled');
  await press(p.locator('#motion'));
  await input(clip);await ready();
  const encoder=ui.getByLabel('Encoder',{exact:true});
  const preferred=await encoder.locator('option[value="5"]').count();
  assert.equal(await encoder.inputValue(),preferred?'5':'0');
  assert.equal(await ui.getByLabel('Keep export checkpoints on this device').isDisabled(),!!preferred);
  assert.equal(await grade(),'16mm · Eastman 7247');
  await press(ui.locator('.moStock .filmInfo'));
  assert.match(await p.innerText('#infoBody'),/1980s/);
  await press(p.locator('#infoClose'));
  await hit('Film library');
  const cards=picker.locator('.filmCard'),category=picker.getByLabel('Film category');
  assert.equal(await cards.first().innerText(),'Original');
  assert.equal(await card('7247').getAttribute('aria-pressed'),'true');
  assert.equal(await picker.locator('.ribbon').count(),10);
  assert.deepEqual(await picker.locator('.stock').evaluateAll(all=>all.map((b,i)=>b.querySelector('.ribbon')?i:-1).filter(i=>i>=0)),
    Array.from({length:10},(_,i)=>i));
  assert.equal(await picker.locator('.filmInfo:visible').count(),phone?0:66);
  await category.selectOption({label:'Recommended'});
  assert.equal(await cards.count(),10);
  await p.fill('#motionSearch','Super16');
  assert.equal(await cards.count(),2);
  await p.fill('#motionSearch','super-8');
  assert.equal(await cards.count(),4);
  const reversal=card('7294');
  if(phone){
    await reversal.scrollIntoViewIfNeeded();
    const touch=type=>reversal.dispatchEvent(type,{pointerId:1,pointerType:'touch',isPrimary:true,clientX:60,clientY:150});
    await touch('pointerdown');await p.waitForSelector('#filmInfo[open]');await touch('pointerup');
  }else await press(picker.getByLabel('About Super 8 · Ektachrome 100D'));
  assert.match(await p.innerText('#infoBody'),/18 fps/);
  await press(p.locator('#infoClose'));
  assert.equal(await grade(),'16mm · Eastman 7247');
  await press(reversal);
  assert.equal(await grade(),'Super 8 · Ektachrome 100D');
  await hit('Reset grade');
  assert.equal(await grade(),'Super 8 · Ektachrome 100D');
  await hit('Film library');await press(picker.locator('.originalChoice'));
  assert.equal(await ui.getByRole('button',{name:'Original',exact:true}).getAttribute('aria-pressed'),'true');
  await hit('Film library');await p.fill('#motionSearch','7219');await press(card('7219'));
  assert.equal(await ui.getByRole('button',{name:'Developed',exact:true}).getAttribute('aria-pressed'),'true');
  await hit('Undo');assert.equal(await grade(),'Super 8 · Ektachrome 100D');
  await hit('Output');
  assert.equal(await rate.inputValue(),'0');
  const options=await rate.locator('option').allTextContents();
  assert.equal(options[0],'Source · 20 fps');
  assert.ok(options.slice(1).every(label=>parseFloat(label)<20));
  await rate.selectOption('18');
  const [download]=await Promise.all([p.waitForEvent('download'),hit('Save project')]);
  const buffer=fs.readFileSync(await download.path()),{timeline}=JSON.parse(buffer);
  assert.equal(timeline.output_fps,18);
  assert.equal(JSON.parse(timeline.base).format,'Super 8');
  await input(movie('source'));await ready();
  assert.equal(await grade(),'16mm · Eastman 7247');
  assert.equal(await rate.inputValue(),'0');
  assert.equal(await rate.locator('option[value="18"]').count(),0);
  await input({name:'grade.scmotion',mimeType:'application/json',buffer});
  await ui.getByText(/Select the matching source/).waitFor();
  await input(clip);await ready();
  assert.equal(await grade(),'Super 8 · Ektachrome 100D');
  assert.equal(await rate.inputValue(),'18');
  await press(p.locator('#close'));
  assert.equal(await p.innerText('#stock strong'),'Chrome 640T');
  assert.deepEqual(errors,[]);
  console.log('PASS',phone?'phone':'desktop','Motion rolls, guide, source FPS cap, restore, photo isolation');
}
(async()=>{
  const browser=await (process.argv.includes('--webkit')?webkit.launch():
    chromium.launch(process.env.BROWSER_PATH?{executablePath:process.env.BROWSER_PATH}:{channel:'msedge'}));
  try{
    for(const phone of [false,true]){
      const p=await browser.newPage({isMobile:phone,hasTouch:phone,serviceWorkers:'block',
        viewport:{width:phone?390:1440,height:844}});
      await check(p,phone);await p.close();
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
