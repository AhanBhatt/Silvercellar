// SPDX-License-Identifier: GPL-3.0-only
// Exercise a fresh phone session, then take it offline and import a second
// generated photograph. No personal images, file paths or browser profiles.
const {chromium} = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const site = process.env.SITE || 'http://127.0.0.1:7142/';

async function main() {
  const browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL || 'msedge'});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844},
      isMobile:true, hasTouch:true, deviceScaleFactor:2});
    const context = page.context();
    const errors = [];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('websocket',()=>errors.push('Unexpected WebSocket'));
    await page.goto(site);
    const ready = () => page.waitForFunction(()=>navigator.serviceWorker.controller &&
      document.querySelector('#progress').hidden && !document.querySelector('#export').disabled,
      null,{timeout:90000});
    await ready();
    assert.equal(await page.innerText('#stock strong'),'Chrome 640T','Hansaplatz sample');
    // After the app and default tables are loaded, requests during import and
    // development must be bodyless reads of known static files only.
    const assets = new Set(await page.evaluate(async()=>{
      const files = await Promise.all((await caches.keys()).map(async key=>
        (await (await caches.open(key)).keys()).map(r=>r.url)));
      return files.flat();
    }));
    assets.add(site);
    context.on('request',r=>{
      const url = r.url();
      // Edge renders its own download shelf in this browser context.
      if(/^(blob|data|edge|chrome):/.test(url))return;
      if(!url.startsWith(site) || !assets.has(url) || r.method()!=='GET' || r.postDataBuffer())
        errors.push(r.method()+' '+url);
    });
    for(const offline of [false,true]){
      await context.setOffline(offline);
      if(offline){await page.reload({waitUntil:'domcontentloaded'});await ready();}
      assert.equal(await page.evaluate(()=>navigator.onLine),!offline);
      const name=offline?'offline-local':'online-local';
      const buffer=Buffer.from(await page.evaluate(color=>{
        const c=document.createElement('canvas');
        c.width=363;c.height=241;
        const ctx=c.getContext('2d');
        ctx.fillStyle=color;ctx.fillRect(0,0,363,241);
        ctx.fillStyle='white';ctx.fillRect(100,40,8,100);
        return c.toDataURL().split(',')[1];
      },offline?'#652816':'#206695'),'base64');
      await page.setInputFiles('#file',{name:name+'.png',mimeType:'image/png',buffer});
      await page.waitForFunction(n=>document.querySelector('#filename').textContent.includes(n),name);
      await ready();
      assert.equal(await page.innerText('#stock strong'),'Aura 640T');
      await page.tap('#export');
      await page.getByLabel('File format').selectOption('png');
      const [download]=await Promise.all([page.waitForEvent('download'),
        page.getByText('Develop and save',{exact:true}).tap()]);
      assert.equal(download.suggestedFilename(),name+'-aura.png');
      const png=fs.readFileSync(await download.path());
      assert.equal(png.toString('hex',0,8),'89504e470d0a1a0a');
      assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[363,241]);
      assert.notDeepEqual(png,buffer);
      await page.tap('#close');
    }
    await context.setOffline(false);
    await page.waitForTimeout(500);
    assert.deepEqual(errors,[]);
    console.log('PASS online and offline local imports and PNG exports, only static GETs observed');
  } finally {
    await browser.close();
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
