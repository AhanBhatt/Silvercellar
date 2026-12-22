// SPDX-License-Identifier: GPL-3.0-only
// Serve build/site, then set SITE. All photos are generated on a canvas.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium,webkit}=require('playwright-core');
const wk=process.argv.includes('--webkit'),cpu=process.argv.includes('--cpu');
const site=(process.env.SITE||'http://127.0.0.1:7142/')+'?nosw'+(cpu?'&cpu':'');
const work=path.resolve('.cache/catalog-qa',wk?'webkit':'edge');
const photoDir=path.join(work,'photos');
fs.mkdirSync(path.join(photoDir,'sub'),{recursive:true});

async function exercise(browser){
  const ctx=await browser.newContext({viewport:wk?{width:390,height:844}:{width:1280,height:820},
    ...(wk?{isMobile:true,hasTouch:true}:{}),acceptDownloads:true});
  const p=await ctx.newPage(),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('request',r=>{if(r.method()!=='GET'||/^https?:/.test(r.url())&&!r.url().startsWith(process.env.SITE||'http://127.0.0.1:7142/'))errors.push(r.url());});
  const ready=()=>p.waitForFunction(()=>!document.querySelector('#export').disabled);
  const btn=(name)=>p.locator('#content').getByRole('button',{name,exact:true});
  const more=async name=>{await p.click('#more');await btn(name).click();};
  const close=()=>p.click('#close');
  const prep=async()=>{
    await p.goto(site);await ready();
    await p.waitForSelector('#frames [aria-label="Urban Street"]');
  };
  const set=async value=>p.locator('#track-exposure').evaluate((el,v)=>{
    el.value=v;el.dispatchEvent(new Event('input'));
  },value);
  const job=()=>p.locator('.scJob');
  const persisted=async()=>{
    const save=btn('Save now');
    await save.click();
    await p.locator('#content [role=status]').filter({hasText:'Saved on this device'}).waitFor();
  };
  try{
    await prep();
    assert.equal(await p.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('silvercellar.catalog.'))),false);
    const jpg=Buffer.from(await p.evaluate(()=>{
      const c=document.createElement('canvas');c.width=256;c.height=192;
      const g=c.getContext('2d');g.fillStyle='#b08051';g.fillRect(0,0,256,192);g.fillStyle='#a73';g.fillRect(0,0,92,92);
      return c.toDataURL('image/jpeg').split(',')[1];
    }),'base64');
    const a=path.join(photoDir,'Exposure.jpg'),b=path.join(photoDir,'sub','Second.jpg');
    fs.writeFileSync(a,jpg);fs.writeFileSync(b,jpg);
    if(!wk){
      const [picker]=await Promise.all([p.waitForEvent('filechooser'),more('Open folder')]);
      await picker.setFiles(photoDir);
    }else await p.locator('#file').setInputFiles([a,b]);
    await p.waitForFunction(()=>document.querySelectorAll('#frames .thumb').length===4);
    await ready();
    await p.click('#copy');await ready();
    await set(1.15);
    await p.locator('#secondFrame').setInputFiles(b);
    await p.click('#undo');await p.click('#redo');
    await more('Local catalog');
    await btn('Enable local catalog').click();
    await btn('Turn off and erase catalog').waitFor();
    await p.getByLabel('Recipe name').fill('Porch');
    await btn('Save look').click();
    await persisted();
    await btn('Light table').click();
    await p.waitForSelector('.scStrip');
    assert.equal(await p.locator('.scStrip').count(),4);
    await p.locator('.scPrint input').last().check();
    await p.getByLabel('Roll name').fill('Selection');
    await btn('Save selection').click();
    assert.equal(await p.locator('.scPrint input').count(),1);
    await btn('Development queue').click();await btn('Pause queue').click();
    await p.getByLabel('Queue selection').selectOption({index:1});
    await p.getByLabel('Queue file format').selectOption('tiff16');
    await btn('Add selection').click();
    assert.equal(await job().count(),2);
    const last=await job().last().locator('strong').innerText();
    await btn('Develop first').last().click();
    assert.equal(await job().first().locator('strong').innerText(),last);
    await btn('Cancel export').first().click();
    await btn('Retry').click();
    await close();
    await more('Local catalog');await persisted();
    await p.reload();await ready();
    assert.equal(await p.locator('#frames .thumb').count(),5);
    assert.equal(await p.inputValue('#track-exposure'),'1.15');
    await p.click('#undo');await p.click('#undo');
    assert.equal(await p.inputValue('#track-exposure'),'0');
    await p.click('#redo');await p.click('#redo');
    assert.equal(await p.inputValue('#track-exposure'),'1.15');
    await more('Local catalog');
    assert.ok((await p.innerText('#content')).includes('Porch'));
    await btn('Development queue').click();
    assert.ok((await p.getByLabel('Queue selection').innerText()).includes('Selection'));
    assert.equal(await job().count(),2);
    await btn('Resume queue').click();
    await btn('Save file').nth(1).waitFor();
    const [download]=await Promise.all([p.waitForEvent('download'),btn('Save file').first().click()]);
    assert.ok(download.suggestedFilename().endsWith('.tif'));
    const tif=fs.readFileSync(await download.path());
    assert.equal(tif.readUInt16LE(2),42);
    const [zip]=await Promise.all([p.waitForEvent('download'),btn('Save all as ZIP').click()]);
    assert.equal(fs.readFileSync(await zip.path()).readUInt32LE(0),0x04034b50);
    await close();
    await more('Local catalog');await persisted();
    await p.reload();await ready();
    await more('Development queue');
    assert.equal(await btn('Save file').count(),2);
    await btn('Clear finished').click();
    assert.equal(await job().count(),0);
    await close();
    await p.click('#export');await btn('Add to queue').click();
    await btn('Save file').waitFor();
    await close();
    await more('Local catalog');await btn('Turn off and erase catalog').click();
    await btn('Erase saved copies').click();await btn('Enable local catalog').waitFor();
    await p.reload();await ready();
    await p.waitForSelector('#frames [aria-label="Urban Street"]');
    assert.equal(await p.locator('#frames .thumb').count(),2);
    assert.deepEqual(errors,[]);
    console.log('PASS',wk?'mobile WebKit':'desktop Edge','catalog, versions, undo, named recipes and rolls, local TIFF queue, ZIP, recovery and erasure');
  }catch(e){
    console.error(errors,await p.locator('#notice').textContent(),(await p.locator('#content').innerText()).slice(0,800));
    await p.screenshot({path:path.join(work,'failure.png')});throw e;
  }finally{await ctx.close();}
}
(async()=>{
  const b=wk?await webkit.launch():await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
  try{await exercise(b);}finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
