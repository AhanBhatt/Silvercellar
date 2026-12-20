// SPDX-License-Identifier: GPL-3.0-only
// Original is a view of the frame. A round trip must preserve both the bytes and the print.
const {chromium,webkit}=require('playwright-core'),assert=require('node:assert/strict'),fs=require('node:fs');
const site=process.env.SITE||'http://127.0.0.1:7142/';
const wk=process.argv.includes('--webkit');

async function exercise(browser,phone){
  const page=await browser.newPage(phone?
    {viewport:{width:390,height:844},hasTouch:true,isMobile:true,deviceScaleFactor:2}:
    {viewport:{width:1400,height:875}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const idle=async()=>{
    await page.waitForFunction(()=>!document.querySelector('#export').disabled&&document.querySelector('#progress').hidden);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  };
  const press=async selector=>{
    if(phone)await page.tap(selector);else await page.click(selector);
    await idle();
  };
  const download=async name=>{
    const [file]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name,exact:true}).click()]);
    const bytes=fs.readFileSync(await file.path());
    await press('#close');
    return bytes;
  };
  const photo=(id='a')=>page.locator('#'+id+' .photo').evaluate(canvas=>canvas.toDataURL());
  const stock=()=>page.innerText('#stock strong');
  try{
    await page.goto(site+'?nosw'+(phone?'&cpu':''));
    await idle();
    assert.equal(await stock(),'Chrome 640T','bundled Hansaplatz uses its own stock');
    // Even an identical photo imported by the user should get the normal default.
    const input=fs.readFileSync('build/site/demos/night.jpg');
    await page.setInputFiles('#file',{name:'Hansaplatz.jpg',mimeType:'image/jpeg',buffer:input});
    await idle();
    assert.equal(await stock(),'Aura 640T');
    await page.locator('#track-exposure').evaluate(s=>{s.value='0.5';s.dispatchEvent(new Event('input'));});
    await idle();
    const print=await photo();
    await press('#compare');
    const source=await photo('b');
    assert.ok(source!==print);
    await press('#compare');await press('#compare');
    await press('#stock');
    const tile=page.locator('.libraryGrid .filmCard').first();
    assert.equal(await tile.innerText(),'Original');
    assert.equal(await tile.locator('button').count(),1);
    assert.equal(await tile.locator('button *').count(),0);
    const bounds=await tile.locator('button').boundingBox();
    const aura=await page.locator('button.stock[data-key=ember]').boundingBox();
    assert.ok(Math.abs(bounds.width-aura.width)<1&&bounds.height===aura.height);
    await press('.originalChoice');
    assert.equal(await stock(),'Original');
    assert.ok(await photo()===source,'Original should match the source in Split');
    assert.ok(await page.isHidden('#panel'));
    await press('#export');
    assert.ok(input.equals(await download('Save original')),'exact source bytes');
    await press('#undo');
    assert.ok(await photo()===print,'undo restores the edited print');
    await press('#redo');
    assert.ok(await photo()===source);
    await press('#more');
    const archive=await download('Save frame with original');
    await press('#resumePrint');
    assert.equal(await stock(),'Aura 640T');
    assert.equal(await page.inputValue('#track-exposure'),'0.5');
    assert.ok(await photo()===print);
    await page.setInputFiles('#file',{name:'street.silverframe',mimeType:'application/octet-stream',buffer:archive});
    await page.waitForFunction(()=>document.querySelector('#stock strong').textContent==='Original');
    await idle();
    assert.ok(await photo()===source,'restore source selection from saved frame');
    await press('#compare');
    assert.ok(await photo()===print&&await photo('b')===source,'Split restores the print alongside the source');
    await press('#stockA');await press('.originalChoice');
    assert.ok(await photo()===source&&await photo('b')!==source,'source on A, film on B');
    await press('#stockA');await press('button.stock[data-key=arc]');
    assert.equal(await page.innerText('#stockA strong'),'Arc 640T');
    assert.deepEqual(errors,[]);
    console.log('PASS',browser.browserType().name(),phone?'phone':'desktop','Original tile, source pixels, export bytes, history, recipe, archive and Split');
  }finally{await page.close();}
}

(async()=>{
  const browser=wk?await webkit.launch():await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
  try{if(!wk)await exercise(browser,false);await exercise(browser,true);}
  finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
