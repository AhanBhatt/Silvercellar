// SPDX-License-Identifier: GPL-3.0-only
// Exercise the actual editor, including history, project files and paired Strata.
const {chromium}=require('playwright-core'),fs=require('node:fs');
const assert=require('node:assert/strict');
const site=process.env.SITE||'http://127.0.0.1:7142/',cpu=process.argv.includes('--cpu');
const folder='.cache/lens-'+(cpu?'touch':'desktop');
fs.mkdirSync(folder,{recursive:true});
(async()=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
 try{
  const p=await browser.newPage(cpu?{viewport:{width:390,height:844},deviceScaleFactor:2,hasTouch:true,isMobile:true}:
    {viewport:{width:1400,height:925}});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(/Using the CPU for this lens|Retried on the CPU/.test(m.text()))errors.push(m.text());});
  const download=async action=>{
    const [file]=await Promise.all([p.waitForEvent('download'),action()]);return file;
  };
  const idle=async()=>{
    await p.waitForFunction(()=>!document.getElementById('export').disabled&&document.getElementById('progress').hidden);
    await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  };
  const photo=()=>p.locator('#a .photo').evaluate(c=>c.toDataURL());
  const shot=name=>p.screenshot({path:folder+'/'+name+'.png'});
  await p.goto(site+'?nosw'+(cpu?'&cpu':''));
  await idle();
  const [photoURL,mapURL]=await p.evaluate(async()=>{
    const c=document.createElement('canvas'),ctx=c.getContext('2d');
    c.width=540;c.height=360;
    const img=new Image();img.src='demos/day.jpg';await img.decode();
    ctx.drawImage(img,0,0,c.width,c.height);
    const photo=c.toDataURL();
    ctx.fillStyle='white';ctx.fillRect(0,0,270,360);
    ctx.fillStyle='black';ctx.fillRect(270,0,270,360);
    return [photo,c.toDataURL()];
  });
  const file=(name,url)=>({name,mimeType:'image/png',buffer:Buffer.from(url.split(',')[1],'base64')});
  const source=file('landscape.png',photoURL);
  await p.setInputFiles('#file',source);await idle();
  await p.click('[data-tab="Process"]');
  const photos=new Set([await photo()]);
  for(const lens of ['Canon FD','Leica Summicron','Super Takumar','Helios 44-2']){
    await p.selectOption('#choice-lens',lens);await idle();
    photos.add(await photo());
  }
  assert.equal(photos.size,5);
  await p.click('#lensControls summary');
  await p.evaluate(()=>{
    for(const [key,value] of Object.entries({bokeh:.9,focus_m:1,blades:6,aperture:2,anamorphic:1.4})){
      const n=document.getElementById('track-'+key);
      n.value=value;n.dispatchEvent(new Event('input'));
    }
  });
  await p.waitForTimeout(150);await idle();
  const estimated=await photo();
  assert.ok(!photos.has(estimated));
  await p.setInputFiles('#depthMap',file('distance.png',mapURL));
  await p.getByRole('button',{name:'Replace depth map'}).waitFor();
  await idle();
  const custom=await photo();assert.notEqual(custom===estimated,true);
  await shot('lens');
  await p.click('#undo');await idle();assert.ok(await photo()===estimated,'undo custom depth');
  await p.click('#redo');await idle();assert.ok(await photo()===custom,'redo custom depth');
  await p.click('#more');
  const project=await download(()=>p.getByRole('button',{name:'Save frame with original'}).click());
  const path=folder+'/depth.silverframe';await project.saveAs(path);
  const bytes=fs.readFileSync(path),json=JSON.parse(bytes.subarray(16,bytes.length-source.buffer.length));
  assert.equal(json.a.settings.lens,'Helios 44-2');
  assert.equal(json.depthMap.data.length,540*360);
  await p.reload();await idle();await p.setInputFiles('#file',path);
  await p.waitForFunction(()=>document.getElementById('choice-lens').value==='Helios 44-2');await idle();
  assert.ok(await photo()===custom,'reopened lens and depth');
  assert.equal(await p.innerText('#device'),cpu?'WebAssembly':'WebGPU');
  await p.click('#export');await p.locator('#content select').first().selectOption('png');
  const png=await download(()=>p.click('#content button.primary'));
  await png.saveAs(folder+'/export.png');
  const result=fs.readFileSync(folder+'/export.png');
  assert.deepEqual([result.readUInt32BE(16),result.readUInt32BE(20)],[540,360]);
  await p.click('#close');await p.click('#compare');await idle();
  await p.click('#stockB');await p.locator('#content button.stock[data-key=hp5]').click();await idle();
  await p.click('#strata');
  await p.waitForFunction(()=>[...document.querySelectorAll('.volume')].every(c=>+c.style.opacity>.99));
  await idle();await shot('paired');
  assert.deepEqual(errors,[]);
  console.log('PASS',cpu?'WebAssembly touch layout':'WebGPU desktop','4 lenses, 2 depth sources, history, frame, PNG, paired Strata');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
