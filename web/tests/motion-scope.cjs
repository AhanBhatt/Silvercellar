// SPDX-License-Identifier: GPL-3.0-only
// Serve build/site and set SITE and NODE_PATH (playwright-core) as in motion.cjs.
const path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const site=process.env.SITE||'http://127.0.0.1:7142/';
const source=path.resolve(__dirname,'../../docs/gallery/tutorials/motion-source.mp4');

async function test(p,phone){
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(60000);
  // Observe the actual commands between Motion and the dedicated photo renderer.
  // A fresh measurement, a draft render or a changed seed breaks the match.
  await p.addInitScript(()=>{
    const send=Worker.prototype.postMessage;
    const scopes=new WeakMap();
    window.framesInspected=[];
    let latest;
    Worker.prototype.postMessage=function(message,...rest){
      if(message.type==='inspect'){
        const listener=({data})=>{
          if(data.type!=='inspect'||message.id!==data.id)return;
          this.removeEventListener('message',listener);
          latest={n:data.n,seed:data.settings.seed,ev:data.meterEV,requests:[]};
          window.framesInspected.push(latest);
        };
        this.addEventListener('message',listener);
      }
      if(message.input?.linear&&latest)scopes.set(this,latest);
      if(scopes.has(this)&&message.opts)scopes.get(this).requests.push({
        type:message.type,seed:message.settings.seed,ev:message.opts.meterEV,limit:message.opts.maxSize
      });
      return send.call(this,message,...rest);
    };
  });
  const scope=p.locator('.motionScope'),motion=p.locator('.motion');
  const button=(el,name)=>el.getByRole('button',{name,exact:true});
  const press=async(el,name)=>phone?button(el,name).tap():button(el,name).click();
  const frame=async n=>{
    await scope.waitFor({state:'detached'});
    await p.waitForFunction(()=>document.querySelector('.motion [role=status]')?.textContent.includes('Editing the entire clip.'));
    assert.match(await motion.locator('.motionStage output').textContent(),new RegExp('Frame '+n+' / 72'));
  };
  const grains=()=>p.waitForFunction(()=>+document.querySelector('.motionScope .volume')?.style.opacity>.95);
  await p.goto(site+'?nosw'+(process.argv.includes('--cpu')?'&cpu':''));
  await p.waitForSelector('#export:enabled');
  const still=await p.locator('#stock').textContent();
  if(phone)await p.tap('#motion');else await p.click('#motion');
  await motion.locator('input[type=file]').setInputFiles(source);
  await frame(1);
  await press(motion,'Zoom');
  await scope.getByText('2.0×',{exact:true}).waitFor();
  await press(scope,'Zoom in');
  await p.waitForFunction(()=>parseFloat(document.querySelector('.scopeZoom').textContent)>3);
  await press(scope,'Fit frame');
  await scope.getByText('1.0×',{exact:true}).waitFor();
  const view=scope.locator('.scopeViews'),reading=scope.locator('.scopeReading');
  if(phone)await view.tap();else await view.click();
  await reading.waitFor();
  assert.match(await reading.textContent(),/Pixel/);
  await reading.click();
  await press(scope,'Strata');
  await grains();
  const modes=scope.getByLabel('Strata view'),rendering=scope.getByLabel('Strata rendering');
  assert.equal(await rendering.inputValue(),'scientific');
  await rendering.selectOption('optical');
  await modes.selectOption('section');
  await press(scope,'Microscope settings');
  await scope.getByLabel('Separation').fill('3');
  await p.keyboard.press('Escape');
  await scope.locator('.scopeMenu').waitFor({state:'hidden'});
  assert(await scope.isVisible());
  await p.keyboard.press('Escape');
  await frame(1);
  await press(motion,'Strata');
  await grains();
  assert.equal(await modes.inputValue(),'auto');
  assert.equal(await rendering.inputValue(),'scientific');
  assert(await scope.locator('.scopeBar').evaluate(el=>el.scrollWidth<=el.clientWidth));
  // Frame navigation tears down the microscope but leaves the editor open.
  await press(motion,'Next frame');
  await frame(2);
  await press(motion,'Zoom');
  await scope.getByText('2.0×',{exact:true}).waitFor();
  await press(scope,'Back to Motion');
  await frame(2);
  const records=await p.evaluate(()=>window.framesInspected);
  assert.deepEqual(records.map(r=>r.n),[0,0,1]);
  assert.equal(records[0].seed,records[1].seed);
  assert.notEqual(records[1].seed,records[2].seed);
  for(const {n,seed,ev,requests} of records){
    assert(requests.some(r=>r.type==='preview'&&!r.limit));
    if(!n)assert(requests.some(r=>r.type==='sites'));
    assert(requests.every(r=>r.seed===seed&&r.ev===ev));
  }
  await p.click('#close');
  assert.equal(await p.locator('#stock').textContent(),still);
  await p.click('#strata');
  await p.waitForFunction(()=>+document.querySelector('#a .volume').style.opacity>.95);
  assert.deepEqual(errors,[]);
  console.log((phone?'Phone':'Desktop')+' Motion zoom, Strata, handoff and photo isolation passed.');
}

(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
  try{
    for(const phone of [false,true]){
      const p=await browser.newPage({viewport:phone?{width:390,height:844}:{width:1380,height:920},isMobile:phone,hasTouch:phone});
      try{await test(p,phone);}
      catch(e){console.error(await p.locator('.motion [role=status]').textContent({timeout:500}).catch(()=>''));throw e;}
      finally{await p.close();}
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
