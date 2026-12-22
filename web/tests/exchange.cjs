// SPDX-License-Identifier: GPL-3.0-only
// Exercise the installed-app launch consumer with synthetic TIFFs. Use an
// origin-private directory for destination checks. Never invoke a host editor.
const assert=require('node:assert/strict'),{chromium}=require('playwright-core');
const site=process.env.SITE||'http://127.0.0.1:7142/';
(async()=>{
  const b=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
  const p=await b.newPage();
  p.setDefaultTimeout(60000);
  try{
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.addInitScript(()=>{
      Object.defineProperty(window,'launchQueue',{value:{setConsumer(fn){window.launch=async(...files)=>
        fn({files:files.map(file=>({getFile:async()=>file}))});}}});
    });
    await p.goto(site+'?nosw&cpu');
    const ready=()=>p.waitForFunction(()=>!document.querySelector('#export').disabled);
    const button=name=>p.locator('#content').getByRole('button',{name,exact:true});
    await ready();
    await p.evaluate(async()=>{
      const {encodePrecision}=await import('./ui/precision.js');
      const width=128,height=96,data=Float32Array.from({length:3*width*height},(_,i)=>(i%350)/400);
      window.source=new File([await encodePrecision({width,height,data},'tiff16')],'Host.tif',{type:'image/tiff'});
      window.dir=await navigator.storage.getDirectory();
      window.showDirectoryPicker=async()=>window.dir;
      await launch(source);
    });
    await p.waitForFunction(()=>document.querySelector('#filename').textContent==='Host.tif');await ready();
    await p.locator('#track-exposure').evaluate(n=>{n.value='0.35';n.dispatchEvent(new Event('input'));});
    await p.click('#more');await button('External editor').click();
    await button('Prepare 16-bit TIFF').click();
    const save=button('Save pair to folder');
    await save.click();
    await p.locator('#content [role=status]').filter({hasText:'Saved both files'}).waitFor();
    await save.click();
    await p.locator('#content [role=status]').filter({hasText:'(2).tif'}).waitFor();
    await p.click('#close');
    const result=await p.evaluate(async()=>{
      const {checkCopy}=await import('./ui/exchange.js');
      const {fileDigest}=await import('./ui/frame.js');
      const read=async ext=> (await dir.getFileHandle('Host - Silvercellar.'+ext)).getFile();
      const edited=await read('tif'),project=await read('silverframe');
      await checkCopy(edited);
      const print=await fileDigest(edited);
      const changed=await fileDigest(source);
      await launch(project,source);
      const mismatch=document.querySelector('#notice').textContent;
      await launch(project,edited);
      const names=[];
      for await(const name of dir.keys())names.push(name);
      return {mismatch,count:names.length,newOutput:print!==changed};
    });
    assert.equal(result.count,4);assert.ok(result.newOutput);assert.match(result.mismatch,/do not match/);
    await p.waitForFunction(()=>document.querySelectorAll('#frames .thumb').length===4);await ready();
    assert.equal(await p.inputValue('#track-exposure'),'0.35');
    assert.deepEqual(errors,[]);
    console.log('PASS TIFF launch, tagged 16-bit output, sidecar restoration, pair mismatch, collision-safe sibling names');
  }catch(e){
    console.error(await p.locator('#notice').textContent(),await p.locator('#content').innerText());
    throw e;
  }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
