// Exercise the user-facing library download. This fetches about 162 MiB.
const {chromium}=require('playwright-core'), assert=require('node:assert/strict'),fs=require('fs');
const site=process.env.SITE||'http://127.0.0.1:7142/';
(async()=>{
  const b=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
  try{
    const p=await b.newPage(),errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.goto(site);
    await p.waitForFunction(()=>!!navigator.serviceWorker.controller&&!document.getElementById('export').disabled,null,{timeout:90000});
    // The bundled night photo has its own stock available before the full download.
    await p.context().setOffline(true);await p.reload({waitUntil:'domcontentloaded'});
    await p.waitForFunction(()=>!document.getElementById('export').disabled);
    assert.equal(await p.innerText('#stock strong'),'Chrome 640T');
    await p.context().setOffline(false);
    await p.click('#more');await p.getByText('Offline library',{exact:true}).click();
    assert.match(await p.innerText('#content'),/Save all 56 films/);
    await p.getByText('Download all films',{exact:true}).click();
    const status=p.getByText('All film tables loaded.',{exact:true});
    await status.waitFor({timeout:540000});
    await p.context().setOffline(true);await p.reload({waitUntil:'domcontentloaded'});
    await p.waitForFunction(()=>!document.getElementById('export').disabled);
    const result=await p.evaluate(async()=>{
      const {catalog,profile}=await import('./engine/profile.js');
      const {stocks,profiles}=await catalog();
      for(let i=0;i<stocks.length;i++)await profile(i);
      return {stocks:stocks.length,unique: Object.keys(profiles).length,compressed:Object.values(profiles).reduce((n,p)=>n+p.compressed,0),
        checked:!!crypto.subtle,offline:!navigator.onLine};
    });
    assert.equal(result.stocks,56);assert.ok(result.checked&&result.offline);
    // Pan F Plus uses a table outside the bundled set even when new films are appended.
    await p.click('#stock');await p.getByText('Pan F Plus',{exact:true}).click();
    await p.waitForFunction(()=>document.getElementById('progress').hidden);
    await p.click('#strata');await p.waitForFunction(()=>+document.querySelector('#a .volume').style.opacity>.99);
    assert.deepEqual(errors,[]);
    const report={site,browser:b.version(),...result,loadedStock:await p.innerText('#stock strong'),enteredMicroscope:true};
    console.log(report);fs.writeFileSync('.cache/browser-library.json',JSON.stringify(report,null,2)+'\n');
  } finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
