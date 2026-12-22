// SPDX-License-Identifier: GPL-3.0-only
// Exercise the real encoder and taps. Stand in for the iOS share sheet and gesture timeout.
const {chromium,webkit,devices}=require('playwright-core'),assert=require('node:assert/strict'),fs=require('node:fs');
const site=process.env.SITE||'http://127.0.0.1:7142/';
const wk=process.argv.includes('--webkit'),cpu=process.argv.includes('--cpu');

(async()=>{
  const browser=wk?await webkit.launch():await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
  try{
    const page=await browser.newPage(devices['iPhone 13']);
    const errors=[],downloads=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('download',d=>downloads.push(d.suggestedFilename()));
    await page.addInitScript(()=>{
      window.shared=[];
      Object.defineProperty(navigator,'userActivation',{value:{isActive:true}});
      Object.defineProperty(navigator,'canShare',{value:({files})=>files?.length===1&&files[0] instanceof File});
      Object.defineProperty(navigator,'share',{configurable:true,value:async({files})=>{
        window.shared.push(...files);
        if(window.cancelShare)throw new DOMException('Cancelled','AbortError');
      }});
    });
    const chart=Buffer.from(await page.evaluate(()=>{
      const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
      ctx.fillStyle='#da9756';ctx.fillRect(0,0,150,150);
      return canvas.toDataURL().split(',')[1];
    }),'base64');
    await page.route('**/demos/*.jpg',r=>r.fulfill({contentType:'image/png',body:chart}));
    const idle=()=>page.waitForFunction(()=>document.querySelector('#progress').hidden&&!document.querySelector('#export').disabled);
    await page.goto(site+'?nosw'+(cpu?'&cpu':''));await idle();
    await page.setInputFiles('#file',{name:'test.png',mimeType:'image/png',buffer:chart});
    await page.waitForFunction(()=>document.querySelector('#filename').textContent.includes('test.png'));
    await idle();await page.tap('#export');
    const button=name=>page.getByRole('button',{name,exact:true});
    const develop=button('Develop and save'),photos=button('Save to Photos'),files=button('Save to Files');
    const format=page.getByLabel('File format'),side=page.getByLabel('Print or negative');
    const shared=async(count,name,type)=>{
      await page.waitForFunction(n=>window.shared.length>=n,count);
      const data=await page.evaluate(async()=>{
        const file=window.shared.at(-1);
        return [window.shared.length,file.name,file.type,Array.from(new Uint8Array(await file.arrayBuffer()))];
      });
      assert.deepEqual(data.slice(0,3),[count,name,type]);
      return Buffer.from(data[3]);
    };
    await page.evaluate(()=>window.cancelShare=true);
    await develop.tap();
    const jpg=await shared(1,'test-aura.jpg','image/jpeg');
    assert.equal(jpg.toString('hex',0,3),'ffd8ff');
    await page.evaluate(()=>window.cancelShare=false);
    await photos.tap();
    assert.deepEqual(await shared(2,'test-aura.jpg','image/jpeg'),jpg);
    assert.deepEqual(downloads,[],'Cancelling or retrying must never save a duplicate to Files');

    await format.selectOption('png');
    assert.ok(await photos.isHidden()&&await files.isHidden());
    await page.evaluate(()=>navigator.userActivation.isActive=false);
    await develop.tap();await photos.waitFor();
    assert.equal(await page.evaluate(()=>window.shared.length),2,'Wait for a fresh tap after a slow render');
    await page.evaluate(()=>navigator.userActivation.isActive=true);
    await photos.tap();
    const png=await shared(3,'test-aura.png','image/png');
    assert.equal(png.toString('hex',0,8),'89504e470d0a1a0a');
    await side.selectOption('negative');
    assert.ok(await photos.isHidden()&&await files.isHidden());
    await develop.tap();
    const negative=await shared(4,'test-aura.png','image/png');
    assert.notDeepEqual(negative,png);
    const [download]=await Promise.all([page.waitForEvent('download'),files.tap()]);
    assert.deepEqual(fs.readFileSync(await download.path()),negative);

    await page.tap('#close');await page.tap('#stock');await page.tap('.originalChoice');await idle();
    await page.tap('#export');await photos.tap();
    assert.deepEqual(await shared(5,'test.png','image/png'),chart);
    await page.tap('#close');await page.tap('#resumePrint');await idle();
    await page.tap('#more');await button('Save view as PNG').tap();
    await photos.tap();
    assert.equal(await page.evaluate(()=>window.shared[5].type),'image/png');
    assert.match(await page.evaluate(()=>window.shared[5].name),/^Silvercellar-Strata-.*\.png$/);
    await button('Close').tap();
    await page.evaluate(()=>Object.defineProperty(navigator,'share',{value:undefined}));
    await page.tap('#export');await develop.tap();
    const preview=page.locator('#content img[src^="blob:"]');
    await preview.waitFor();await preview.evaluate(img=>img.decode());
    assert.equal(await preview.evaluate(img=>img.naturalWidth),300);
    await format.selectOption('png');
    assert.ok(await preview.isHidden());
    await page.evaluate(()=>{
      const button=document.querySelector('#content button.primary');
      button.click();
      document.querySelector('#close').click();
    });
    await page.tap('#export');
    // The export dialog opens asynchronously after the GPS controls load.
    await develop.waitFor();
    assert.ok(await develop.isEnabled()&&await preview.isHidden(),'Closing cancels unfinished exports');
    assert.deepEqual(downloads,['test-aura.png'],'Only an explicit Save to Files should download');
    assert.deepEqual(errors,[]);
    console.log('PASS',browser.browserType().name(),await page.innerText('#device'),'iPhone photo export, retry, gesture expiry, format, original and long-press fallback');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
