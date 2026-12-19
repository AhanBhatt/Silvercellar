// SPDX-License-Identifier: GPL-3.0-only
// No user images. A synthetic step chart exercises fresh imports, undo,
// comparison, saved projects and a first visit without the tungsten table.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const site=process.env.SITE||'http://127.0.0.1:7142/',cpu=process.argv.includes('--cpu');
const dir='.cache/lamplight-'+(cpu?'wasm':'gpu');
fs.mkdirSync(dir,{recursive:true});
function scene(dark=6100,lit=330,mid=[144,114,82]){
  const data=new Uint8ClampedArray(40000);
  for(let i=0;i<10000;i++){
    const rgb=i<dark?[14,14,14]:i<10000-lit?mid:[255,237,192];
    data.set([...rgb,255],i*4);
  }
  return {width:100,height:100,data};
}
(async()=>{
  const {lighting,lamplight}=await import('../ui/lamplight.js');
  const library=JSON.parse(fs.readFileSync('build/site/profiles/catalog.json'));
  const stock=library.stocks.findIndex(f=>f.key==='night');
  const expected=JSON.parse(fs.readFileSync('silvercellar/data/Lamplight.silver'));
  assert.deepEqual(library.lamplight,expected);
  assert.ok(lighting(scene()).auto);
  for(const rgb of [[120,120,120],[85,100,160],[220,95,20],[160,75,110]]){
    assert.equal(lighting(scene(6100,330,rgb)),null);
  }
  assert.equal(lighting(scene(3500)).auto,false);
  for(const [d,l] of [[3000,300],[4000,2000],[7000,1],[8500,800]])assert.equal(lighting(scene(d,l)),null);
  const recipe=light=>lamplight(library,{seed:71,calibration:[]},light);
  const normal=recipe(lighting(scene()));
  assert.deepEqual(normal,{...expected.settings,seed:71,stock});
  assert.ok(recipe(lighting(scene(7500,50))).grade<normal.grade);
  assert.ok(recipe(lighting(scene(6100,850))).exposure<normal.exposure);
  assert.ok(recipe(lighting(scene(6100,330,[170,110,60]))).wb<normal.wb);
  const b=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
  try{
    const page=await b.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    const idle=async()=>{
      await page.waitForFunction(()=>document.querySelector('#progress').hidden&&!document.querySelector('#export').disabled);
      await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    };
    const film=()=>page.locator('#stock strong').textContent();
    const name=library.stocks[stock].name;
    const open=async f=>{await page.setInputFiles('#file',f);await idle();};
    const capture=()=>page.locator('#a .photo').evaluate(c=>c.toDataURL());
    const archive=async file=>{
      await page.tap('#more');
      const [d]=await Promise.all([page.waitForEvent('download'),page.getByText('Save frame with original',{exact:true}).tap()]);
      await d.saveAs(file);
      if(await page.isVisible('#close'))await page.tap('#close');
      const data=fs.readFileSync(file);
      return JSON.parse(data.subarray(16,16+data.readUInt32BE(12)));
    };
    // Night and Equinox share a cached table. Give Night a separate cache
    // identity during the failure case so only its optional download fails.
    const manifest=site+'profiles/catalog.json';
    const url=site+'profiles/'+library.profiles[library.stocks[stock].profile].file+'?optional';
    await page.route(manifest,async route=>{
      const response=await route.fetch(),json=await response.json(),night=json.stocks[stock];
      const table=json.profiles[night.profile];
      json.profiles.optional={...table,file:table.file+'?optional'};
      night.profile='optional';
      await route.fulfill({response,json});
    });
    await page.goto(site+'?nosw'+(cpu?'&cpu':''));await idle();
    const buffer=await page.evaluate(pixels=>{
      const c=document.createElement('canvas');c.width=100;c.height=100;
      c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels),100,100),0,0);
      return c.toDataURL().split(',')[1];
    },Array.from(scene().data));
    const file={name:'chart.png',mimeType:'image/png',buffer:Buffer.from(buffer,'base64')};
    await open(file);
    assert.equal(await film(),'Equinox 640T','even warm new photos start with the default');
    await page.tap('#more');await page.check('#autoLight');await page.tap('#close');
    let attempted=false;
    await page.route(url,r=>{attempted=true;return r.abort();});
    await open(file);
    assert.ok(attempted,'the optional film fetch must have failed');
    assert.equal(await film(),'Equinox 640T','optional stock missing');
    await page.unroute(url);await page.unroute(manifest);
    await page.reload();await idle();
    await open(file);
    assert.equal(await film(),name);
    assert.equal(await page.inputValue('#choice-format'),'16mm');
    assert.equal(await page.innerText('#device'),cpu?'WebAssembly':'WebGPU');
    const developed=await capture();
    await page.tap('#undo');await idle();
    assert.equal(await film(),'Equinox 640T');assert.equal(await page.inputValue('#choice-format'),'35mm');
    assert.ok(developed!==await capture());
    const baseline=dir+'/undone.silverframe';
    await archive(baseline);
    await page.tap('#redo');await idle();
    assert.equal(await film(),name);
    assert.ok(developed===await capture());
    await page.tap('#compare');await idle();
    assert.equal(await page.innerText('#stockB strong'),'Original');
    // A stock chosen directly after an automatic print should start clean.
    // Compare and the initial undo/redo must preserve that choice.
    const automatic=await capture();
    await page.tap('#stockA');await page.fill('#search','Ember 640T');
    await page.locator('#content button.stock').tap();await idle();
    assert.equal(await page.innerText('#stockA strong'),'Equinox 640T');
    assert.equal(await page.innerText('#stockB strong'),'Original');
    assert.equal(await page.inputValue('#choice-format'),'35mm');
    const ember=await archive(dir+'/ember.silverframe');
    assert.equal(ember.a.film,'ember');assert.equal(ember.bOriginal,true);
    assert.deepEqual(ember.a.settings,{...library.defaults,
      stock:library.stocks.findIndex(f=>f.key==='ember'),seed:ember.b.settings.seed});
    assert.ok(automatic!==await capture());
    await page.tap('#undo');await idle();
    assert.equal(await page.innerText('#stockA strong'),name);
    assert.equal(await page.inputValue('#choice-format'),'16mm');
    assert.ok(automatic===await capture(),'one undo must restore the exact Lamplight print');
    const path=dir+'/light.silverframe';
    const meta=await archive(path);
    assert.equal(meta.a.settings.seed,meta.b.settings.seed);
    assert.deepEqual(meta.a.settings,{...normal,seed:meta.a.settings.seed});
    assert.equal(meta.bOriginal,true);
    await page.reload();await idle();await open(path);
    assert.equal(await page.innerText('#stockA strong'),name);
    assert.equal(await page.innerText('#stockB strong'),'Original');
    await open(baseline);
    assert.equal(await film(),'Equinox 640T','reopening an edit must not reapply Lamplight');
    assert.deepEqual(errors,[]);
    console.log('PASS',cpu?'WASM':'WebGPU','adaptive night print, missing stock, clean Equinox controls, one-step undo, seed, B and project replay');
  }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
