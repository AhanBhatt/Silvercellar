// SPDX-License-Identifier: GPL-3.0-only
// Keep one export dialog open across changes. Check the downloaded bytes, not just the labels.
const {chromium,webkit}=require('playwright-core'),assert=require('node:assert/strict'),fs=require('node:fs');
const site=process.env.SITE||'http://127.0.0.1:7142/';
const cpu=process.argv.includes('--cpu'),wk=process.argv.includes('--webkit'),fallback=process.argv.includes('--fallback');

(async()=>{
  const browser=wk?await webkit.launch():await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    page.setDefaultTimeout(90000);
    const errors=[],downloads=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('download',d=>downloads.push(d.suggestedFilename()));
    await page.addInitScript(forceFallback=>{
      Object.defineProperty(navigator,'canShare',{value:()=>true});
      Object.defineProperty(navigator,'share',{value:async({files:[file]})=>{window.shared=[file.name,file.type];}});
      if(forceFallback){
        // Exercise the DOM encoder and a browser which substitutes PNG for unsupported WebP.
        window.OffscreenCanvas=undefined;
        const encode=HTMLCanvasElement.prototype.toBlob;
        HTMLCanvasElement.prototype.toBlob=function(done,type,quality){
          encode.call(this,done,type==='image/webp'?'image/png':type,quality);
        };
      }
    },fallback);
    const idle=()=>page.waitForFunction(()=>document.querySelector('#progress').hidden&&!document.querySelector('#export').disabled);
    const chart=Buffer.from(await page.evaluate(()=>{
      const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
      ctx.fillStyle='#d49267';ctx.fillRect(0,0,150,150);
      return canvas.toDataURL().split(',')[1];
    }),'base64');
    // Keep startup fast on the CPU path by using the same small frame for the samples.
    await page.route('**/demos/*.jpg',r=>r.fulfill({contentType:'image/png',body:chart}));
    await page.goto(site+'?nosw'+(cpu?'&cpu':''));await idle();
    await page.setInputFiles('#file',{name:'test.png',mimeType:'image/png',buffer:chart});
    await page.waitForFunction(()=>document.querySelector('#filename').textContent.includes('test.png'));
    await idle();await page.tap('#export');
    const format=page.locator('#content select').first(),side=page.locator('#content select').last();
    const button=name=>page.getByRole('button',{name,exact:true});
    const develop=button('Develop and save'),repeat=button('Save again'),share=button('Share photo');
    const reset=async()=>{
      assert.ok(await develop.isVisible()&&await develop.isEnabled(),'A change must allow a fresh export');
      assert.ok(await repeat.isHidden()&&await share.isHidden(),'A change must clear the saved file');
    };
    const save=async(ext,action=develop)=>{
      const [file]=await Promise.all([page.waitForEvent('download'),action.tap()]);
      assert.ok(file.suggestedFilename().endsWith('.'+ext),file.suggestedFilename());
      const bytes=fs.readFileSync(await file.path());
      const signature={jpg:'ffd8ff',png:'89504e470d0a1a0a',webp:'52494646',tif:'49492a00',exr:'762f3101'}[ext];
      assert.equal(bytes.toString('hex',0,signature.length/2),signature);
      if(ext==='webp')assert.equal(bytes.toString('ascii',8,12),'WEBP');
      return bytes;
    };
    const jpeg=await save('jpg');
    assert.deepEqual(await save('jpg',repeat),jpeg);
    await format.selectOption('webp');await reset();
    const webp=!fallback&&await page.evaluate(()=>document.createElement('canvas').toDataURL('image/webp').startsWith('data:image/webp'));
    if(webp){
      await save('webp');await share.tap();
      assert.deepEqual(await page.evaluate(()=>window.shared),[downloads.at(-1),'image/webp']);
    }else{
      await develop.tap();
      await page.locator('#content small').filter({hasText:/WebP/i}).waitFor();
      await reset();assert.equal(downloads.length,2);
    }
    await format.selectOption('png');await reset();
    const print=await save('png');assert.equal(print[24],8);
    await side.selectOption('negative');await reset();
    assert.notDeepEqual(await save('png'),print);
    await format.selectOption('png16');await reset();
    assert.equal((await save('png'))[24],16);
    await format.selectOption('tiff32');await reset();await save('tif');
    await format.selectOption('exr');await reset();await save('exr');

    // Start an export and replace it before the worker can answer.
    await side.selectOption('print');await reset();
    await develop.evaluate(node=>{
      node.click();
      if(!node.disabled)throw new Error('Expected a pending export');
      const select=document.querySelector('#content select');
      select.value='jpeg';select.dispatchEvent(new Event('change'));
    });
    await reset();await save('jpg');await share.tap();
    assert.deepEqual(await page.evaluate(()=>window.shared),[downloads.at(-1),'image/jpeg']);
    assert.equal(downloads.length,webp?9:8);
    assert.deepEqual(errors,[]);
    console.log({backend:await page.innerText('#device'),wk,fallback,webp,downloads});
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
