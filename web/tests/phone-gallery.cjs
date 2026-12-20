// SPDX-License-Identifier: GPL-3.0-only
// With a local build running, run node web/tests/phone-gallery.cjs, then
// python web/tests/tour.py --phone to encode the two animations.
// Capture the real editor in a fresh browser context using only the bundled demo.
const {chromium} = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const out = '.cache/phone-gallery';
const site = process.env.SITE || 'http://127.0.0.1:7142/';

async function recordSplit(page,touch) {
  const divider = page.locator('#divider');
  const box = await page.locator('#views').boundingBox();
  const middle = box.y + box.height/2;
  const frames = [], steps = 150;
  assert.equal(await page.innerText('#stockA strong'),'Chrome 640T');
  assert.equal(await page.innerText('#stockB strong'),'Original');
  await divider.press('Home');
  await touch('touchStart',[[box.x+3,middle]]);
  // Step the actual touch drag so slower screenshot capture never drops frames.
  for(let i=0;i<=steps;i++){
    const t=(1-Math.cos(Math.PI*i/steps))/2;
    await touch('touchMove',[[box.x+box.width*t,middle]]);
    await page.waitForFunction(x=>{
      const r=document.getElementById('divider').getBoundingClientRect();
      return Math.abs(r.x+r.width/2-x)<.6;
    },box.x+box.width*t,{timeout:2000});
    const file='split-'+i+'.png';
    await page.screenshot({path:path.join(out,file),scale:'css'});
    frames.push([i===0?900:i===steps?1100:40,file]);
  }
  await touch('touchEnd');
  fs.writeFileSync(path.join(out,'split.json'),JSON.stringify(frames));
  await divider.dblclick();
  assert.equal(await divider.getAttribute('aria-valuenow'),'50');
}

async function main() {
  fs.mkdirSync(out, {recursive:true});
  const browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL || 'msedge'});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844},
      deviceScaleFactor:2, isMobile:true, hasTouch:true});
    const dev = await page.context().newCDPSession(page);
    const touch = (type,points=[])=>dev.send('Input.dispatchTouchEvent',{
      type,touchPoints:points.map(([x,y],id)=>({x,y,id}))
    });
    const errors = [];
    page.on('pageerror', e=>errors.push(e.message));
    const ready = async () => {
      await page.waitForFunction(()=>document.querySelector('#progress').hidden &&
        !document.querySelector('#export').disabled);
      await page.evaluate(()=>window.scrollTo(0,0));
      await page.waitForTimeout(350);
    };
    const shoot = async name => {
      await ready();
      assert.match(await page.innerText('#filename'),/Hansaplatz/);
      await page.screenshot({path:path.join(out, name+'.png')});
    };
    await page.goto(site+'?nosw');
    await ready();
    assert.equal(await page.innerText('#stock strong'),'Chrome 640T');
    await shoot('phone-chrome');
    await page.tap('#stock');
    assert.equal(await page.locator('.libraryGrid > :first-child').innerText(),'Original');
    assert.deepEqual(await page.locator('.filmCard .ribbon').evaluateAll(labels=>
      labels.map(r=>r.parentElement.querySelector('strong').textContent)),
      ['Chrome 640T','Aura 640T','Arc 640T','Disposable']);
    await shoot('phone-library');
    await page.tap('#close');
    await page.tap('#compare');
    await shoot('compare-original');
    await recordSplit(page,touch);
    await page.tap('#stockB');
    await page.tap('button.stock[data-key="hp5"]');
    await shoot('compare-film');
    await page.tap('#compare');
    await shoot('phone-compare');
    await page.tap('#compare');
    await ready();
    assert.equal(await page.innerText('#stock strong'),'Chrome 640T');
    const frames = [];
    dev.on('Page.screencastFrame', ({sessionId,data,metadata})=>{
      const file = frames.length+'.jpg';
      frames.push([metadata.timestamp,file]);
      fs.writeFileSync(path.join(out,file),Buffer.from(data,'base64'));
      dev.send('Page.screencastFrameAck',{sessionId}).catch(()=>{});
    });
    await dev.send('Page.startScreencast',{format:'jpeg',quality:91,everyNthFrame:1});
    await page.waitForTimeout(850);
    await page.tap('#strata');
    await page.waitForFunction(()=>Number(document.querySelector('#a .volume').style.opacity)>.98);
    await ready();
    await page.tap('#scientific');
    await ready();
    await touch('touchStart',[[104,231]]);
    for(let i=1;i<=56;i++){
      const t=(1-Math.cos(i*Math.PI/56))/2;
      await touch('touchMove',[[104+180*t,231+105*t]]);
      await page.waitForTimeout(20);
    }
    await touch('touchEnd');
    await page.waitForTimeout(700);
    await page.selectOption('#mode','section');
    await shoot('phone-section');
    await page.waitForTimeout(1050);
    await page.selectOption('#mode','light');
    await ready();
    await page.waitForTimeout(1000);
    await shoot('phone-transport');
    await page.selectOption('#mode','auto');
    await page.tap('#fit');
    await ready();
    await dev.send('Page.stopScreencast');
    assert.ok(frames.length>20);
    fs.writeFileSync(path.join(out,'frames.json'),JSON.stringify(frames));
    console.log(frames.length,'frames over',frames.at(-1)[0]-frames[0][0],'s');
    assert.deepEqual(errors,[]);
    console.log('Captured Chrome, library, original, divider sweep, Silver and cross-section in',out);
  } finally {
    await browser.close();
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
