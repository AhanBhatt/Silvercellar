// Browser wall clock across normal user actions. Run after the Python fixture builder.
const {chromium}=require('playwright-core'),fs=require('node:fs'),assert=require('node:assert/strict');
const root='.cache/browser-latency/';
const url=process.env.SITE||'https://ahanbhatt.github.io/Silvercellar/';
async function test(browser,mp){
  const page=await browser.newPage({viewport:{width:1440,height:920}});
  const errors=[];
  page.setDefaultTimeout(120000);
  page.on('pageerror',e=>errors.push(e.message));
  try{
    await page.goto(url);
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller&&!document.querySelector('#export').disabled);
    await page.context().setOffline(true);
    await page.evaluate(()=>{
      document.addEventListener('change',e=>{
        if(e.target.id==='file')window.start=performance.now();
      },true);
    });
    const filename=root+mp+'.jpg';
    await page.setInputFiles('#file',filename);
    const data=await page.evaluate(async()=>{
      const $=id=>document.getElementById(id),ctrl=$('track-exposure');
      const wait=async()=>{
        while($('export').disabled||!$('progress').hidden)await new Promise(requestAnimationFrame);
        // Give the presentation a full compositor opportunity.
        await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);
        return +(performance.now()-window.start).toFixed(2);
      };
      const result={open_ms:await wait(),backend:$('device').textContent,
        stock:$('stock').querySelector('strong').textContent,dimensions:$('dimensions').textContent,edits_ms:[]};
      for(let i=0;i<12;i++){
        ctrl.value=(i%2?.1:-.1).toString();
        window.start=performance.now();
        ctrl.dispatchEvent(new Event('input',{bubbles:true}));
        if($('progress').hidden)throw new Error('Missing edit');
        result.edits_ms.push(await wait());
      }
      return result;
    });
    assert.equal(data.backend,'WebGPU');
    await page.click('#export');
    const start=performance.now();
    const [file]=await Promise.all([page.waitForEvent('download'),page.click('#content button.primary')]);
    await file.saveAs(root+mp+'-output.jpg');
    data.jpeg_ms=+(performance.now()-start).toFixed(2);
    assert.deepEqual(errors,[]);
    console.log(mp,data);
    return data;
  }finally{await page.context().close();}
}
(async()=>{
  const b=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
  try{
    const result={browser:b.version(),url,viewport:[1440,920],cases:{}};
    for(const mp of [12,24,48])result.cases[mp]=await test(b,mp);
    fs.writeFileSync(root+'timings.json',JSON.stringify(result,null,2)+'\n');
  }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
