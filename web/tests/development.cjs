// SPDX-License-Identifier: GPL-3.0-only
// Run after building the site. Set SITE for a different local server.
// NODE_PATH should include playwright-core. --cpu selects WASM at phone size.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const phone=process.argv.includes('--cpu');
const dest=path.resolve('.cache/browser-development',phone?'phone':'desktop');
fs.mkdirSync(dest,{recursive:true});

(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true});
  const page=await browser.newPage(phone?
    {viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2}:
    {viewport:{width:1340,height:920}});
  const site=new URL(process.env.SITE||'http://127.0.0.1:7142/');
  site.searchParams.set('nosw','1');
  if(phone)site.searchParams.set('cpu','1');
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  // Observe the real worker input and immutable seed, without replacing the
  // engine, its source data, or any worker reply.
  await page.addInitScript(()=>{
    window.jobs=[];
    const post=Worker.prototype.postMessage;
    Worker.prototype.postMessage=function(message,...args){
      if(message.type==='preview'&&message.input&&!window.sweepOriginal)
        window.sweepOriginal={blob:message.input,masks:message.masks};
      if(message.type==='preview')window.recipe={...message.settings};
      if(message.type==='develop')window.jobs.push({settings:{...message.settings},opts:{...message.opts}});
      return post.call(this,message,...args);
    };
  });
  const click=name=>page.getByRole('button',{name,exact:true}).click();
  const slider=page.getByLabel('Sweep value',{exact:true});
  const view=page.getByLabel('Sweep view',{exact:true});
  const variable=page.getByLabel('Sweep control',{exact:true});
  const ready=()=>page.waitForFunction(()=>document.querySelector('#content canvas')?.getAttribute('aria-busy')==='false',null,{timeout:45000});
  async function scrub(target,...values){
    await target.evaluate((control,values)=>{
      for(const value of values){control.value=value;control.dispatchEvent(new Event('input',{bubbles:true}));}
    },values);
  }
  async function launch(){
    await page.locator('#more').click();
    await click('Development sweep');await ready();
    assert.ok(await page.getByRole('button',{name:'Apply step'}).isDisabled());
  }
  const shot=async name=>{
    assert.ok(await page.locator('#sheet').evaluate(el=>el.scrollWidth<=el.clientWidth));
    await page.screenshot({path:path.join(dest,name+'.png')});
  };
  // Render again from the source with an independent worker. Compare the
  // actual on-screen pixels and infer D directly from the unencoded samples.
  async function verify(mode,key,value){
    const check=await page.evaluate(async ({mode,key,value})=>{
      const {Renderer}=await import('./ui/client.js');
      const renderer=new Renderer(),canvas=document.querySelector('#content canvas');
      const opts={maxSize:Math.max(canvas.width,canvas.height)};
      const linear=typeof mode==='number';
      if(linear)Object.assign(opts,{linear:true,layer:mode});
      if(mode==='negative')opts.negative=true;
      try{
        const recipe={...window.initial,[key]:value};
        const reference=await renderer.run(window.sweepOriginal,recipe,opts);
        const {width,height,data}=reference,observed=canvas.getContext('2d').getImageData(0,0,width,height).data;
        let total=0,maxError=0;
        for(let p=0;p<width*height;p++){
          if(linear){
            const t=data[3*p];total+=t;
            const code=Math.min(255,Math.round(255*(t<=.0031308?12.92*t:1.055*t**(1/2.4)-.055)));
            for(let c=0;c<3;c++)maxError=Math.max(maxError,Math.abs(code-observed[4*p+c]));
          }else for(let c=0;c<4;c++)maxError=Math.max(maxError,Math.abs(data[4*p+c]-observed[4*p+c]));
        }
        const mean=total/(width*height);
        return {maxError,backend:renderer.backend,width,height,
          mean:linear?mean.toFixed(4):null,D:linear?(-Math.log10(mean)).toFixed(4):null};
      }finally{renderer.close();}
    },{mode,key,value});
    console.log(mode,key,value,JSON.stringify(check));
    assert.ok(check.maxError<=1);
    if(phone)assert.equal(check.backend,'WebAssembly');
    if(typeof mode==='number'){
      const body=await page.locator('#content').innerText();
      assert.ok(body.includes('T/base '+check.mean)&&body.includes('D '+check.D),body);
    }
  }

  try{
    await page.goto(site.href);
    await page.waitForFunction(()=>window.sweepOriginal&&window.recipe&&!document.getElementById('export').disabled&&document.getElementById('progress').hidden);
    await scrub(page.locator('#track-push'),.35);
    await page.waitForFunction(()=>window.recipe.push===.35&&document.getElementById('progress').hidden);
    const source=await page.evaluate(()=>window.initial={...window.recipe});
    await launch();
    assert.equal(+await slider.inputValue(),.35);
    await verify('photo','push',.35);
    const n=await page.evaluate(()=>window.jobs.length);
    await scrub(slider,-1,.7,.3,-.95,1.35);await ready();
    const batch=await page.evaluate(n=>window.jobs.slice(n),n);
    assert.ok(batch.length<=2,'Fast drags should replace queued jobs');
    assert.deepEqual(batch.at(-1).settings,{...source,push:1.35});
    await verify('photo','push',1.35);
    await page.getByLabel('Recipe on left').check();
    await shot('split');
    await page.getByLabel('Recipe on left').uncheck();
    await view.selectOption('negative');await ready();
    await verify('negative','push',1.35);
    await view.selectOption('0');await ready();
    await verify(0,'push',1.35);
    await shot('transmission');
    await click('Play');
    await page.waitForFunction(()=>Number(document.querySelector('[aria-label="Sweep value"]').value)>1.5);
    await click('Pause');await ready();
    const paused=await slider.inputValue();await page.waitForTimeout(420);
    assert.equal(await slider.inputValue(),paused);
    await variable.selectOption('temperature');
    await scrub(slider,-2.25);await ready();
    await verify(0,'temperature',-2.25);
    await variable.selectOption('exhaustion');
    await scrub(slider,.65);await ready();
    await verify(0,'exhaustion',.65);
    await view.selectOption('photo');await ready();
    await variable.selectOption('exposure');
    await scrub(slider,.55);await ready();
    await verify('photo','exposure',.55);
    await click('Recipe');await ready();
    assert.equal(+await slider.inputValue(),source.exposure);
    await scrub(slider,.75);await ready();
    await click('Apply step');
    await page.waitForFunction(()=>window.recipe.exposure===.75&&!document.querySelector('#sheet').open);
    assert.deepEqual(await page.evaluate(()=>window.recipe),{...source,exposure:.75});
    await page.locator('#undo').click();
    await page.waitForFunction(()=>window.recipe.exposure===window.initial.exposure);
    assert.deepEqual(await page.evaluate(()=>window.recipe),source);
    await launch();await click('Play');await page.locator('#close').click();
    const count=await page.evaluate(()=>window.jobs.length);
    await page.waitForTimeout(600);
    assert.equal(await page.evaluate(()=>window.jobs.length),count);
    assert.deepEqual(await page.evaluate(()=>window.recipe),source);
    // Select the single-record silver stock on B.
    await page.locator('#compare').click();
    await page.click('#stockB');await page.locator('#content button.stock[data-key=hp5]').click();
    await page.waitForFunction(()=>window.recipe.stock===5&&document.getElementById('progress').hidden);
    assert.equal(await page.getAttribute('#sideB','aria-pressed'),'true');
    const other=await page.evaluate(()=>window.initial={...window.recipe});
    await launch();
    assert.deepEqual(await view.locator('option').allTextContents(),
      ['Developed photo','Negative','Silver transmission']);
    await view.selectOption('0');await ready();
    await scrub(slider,-1.5);await ready();
    await verify(0,'push',-1.5);
    await page.getByLabel('Recipe on left').check();
    await shot('silver');
    await click('Apply step');
    await page.waitForFunction(()=>window.recipe.push===-1.5);
    assert.deepEqual(await page.evaluate(()=>window.recipe),{...other,push:-1.5});
    await page.locator('#sideA').click();
    assert.equal(+await page.locator('#track-push').inputValue(),source.push);
    assert.deepEqual(errors,[]);
    console.log('Playback, pause, real renders, rapid scrubbing, split view, apply, undo and cancellation passed.');
  }catch(e){
    await page.screenshot({path:path.join(dest,'failure.png')});
    console.error('Page errors',errors,'Content',await page.locator('#content').innerText());throw e;
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
