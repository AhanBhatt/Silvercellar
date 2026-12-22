// SPDX-License-Identifier: GPL-3.0-only
// Browser-specific device recovery, software inspection and Windows studio tools.
// Uses only bundled sample photographs, profiles and synthetic data.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const site=process.env.SITE||'http://127.0.0.1:7142/';
async function exercise(browser){
  const p=await browser.newPage({viewport:{width:1366,height:768}});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('request',r=>{if(r.method()!=='GET'||/^https?:/.test(r.url())&&!r.url().startsWith(site))errors.push(r.url());});
  await p.addInitScript(()=>{
    const context=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(kind,...args){
      return kind==='webgl2'?null:context.call(this,kind,...args);
    };
  });
  const button=name=>p.getByRole('button',{name,exact:true});
  const ready=()=>p.waitForFunction(()=>!document.querySelector('#export').disabled&&document.querySelector('#progress').hidden);
  await p.goto(site+'?nosw&cpu');
  await ready();
  await p.hover('#gpu');
  assert.match(await p.innerText('#gpuDetails'),/GPU not connected[\s\S]*WebAssembly/);
  assert.equal(await p.locator('#gpu').getAttribute('data-state'),'off');
  await button('Retry GPU').click();await ready();
  await p.waitForFunction(()=>document.querySelector('#gpu').dataset.state!=='pending');
  assert.equal(new URL(p.url()).searchParams.has('cpu'),false);
  const backend=await p.textContent('#device');
  console.log('Retry',backend,await p.textContent('#gpuTitle'));
  await p.mouse.move(1,1);await p.keyboard.press('Escape');
  await p.click('#strata');
  const drawn=()=>p.waitForFunction(()=>+document.querySelector('#a .volume').style.opacity>.99);
  await drawn();
  async function sample(){
    return p.evaluate(()=>{
      const c=document.querySelector('#a .volume'),rgb=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
      let total=0;const levels=new Set();
      for(let i=0;i<rgb.length;i+=16){total+=rgb[i];levels.add(rgb[i]);}
      return [levels.size,total];
    });
  }
  const grains=await sample();assert.ok(grains[0]>50);
  for(const mode of ['section','light']){
    await p.selectOption('#mode',mode);
    await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
    await drawn();
    const values=await sample();
    assert.ok(values[0]>15,mode+' detail');assert.notEqual(values[1],grains[1]);
  }
  await p.click('#fit');await p.click('[data-tab=Process]');
  for(const key of ['pressure','scratches','leaks']){
    await p.locator('#track-'+key).evaluate(input=>{input.value=.5;input.dispatchEvent(new Event('input'));});
    await ready();
  }
  await p.click('[data-tab=Print]');
  await p.locator('#track-texture').evaluate(input=>{input.value=1;input.dispatchEvent(new Event('input'));});
  await ready();
  await p.click('#more');await button('RGB parade and soft proof').click();
  await button('Clipping').click();
  const profile=await p.evaluate(async()=>Array.from((await import('./ui/precision.js')).linearProfile));
  await p.locator('#content input[type=file]').setInputFiles({name:'proof.icc',mimeType:'application/vnd.iccprofile',buffer:Buffer.from(profile)});
  await p.waitForFunction(()=>document.querySelector('#content').textContent.includes('Proof · proof.icc'));
  await button('Clear proof').click();await p.click('#close');
  await p.click('#more');await button('Local adjustments').click();
  await p.selectOption('[aria-label="Selection type"]','Subject');
  await button('Detect subject · U²-Net').click();
  await p.waitForFunction(()=>document.querySelector('.local-preview').textContent.includes('U²-Net subject mask'));
  await p.getByLabel('Dodge / burn on print').check();await button('Apply').click();await ready();
  const stats=await p.evaluate(async()=>{
    const {Renderer}=await import('./ui/client.js'),{catalog}=await import('./engine/profile.js');
    const renderer=new Renderer(),get=async name=>(await fetch('demos/'+name+'.jpg')).blob();
    try{
      const f={blob:await get('night')},settings=(await catalog()).defaults;
      const run=(s,opts={})=>renderer.run(f,{...settings,...s},{maxSize:160,linear:true,...opts});
      const delta=(a,b)=>a.data.reduce((sum,x,i)=>sum+Math.abs(x-b.data[i]),0)/a.data.length;
      const base=await run({}),out={};
      for(const key of ['leaks','pressure','texture','scratches']){
        const a=await run({[key]:1}),b=await run({[key]:1});
        out[key]=delta(a,base);out[key+'Repeat']=delta(a,b);
      }
      f.second=await get('day');out.second=delta(base,await run({}));
      f.second=null;out.cleared=delta(base,await run({}));
      return out;
    }finally{renderer.close();}
  });
  for(const [key,value] of Object.entries(stats))assert.ok(key==='cleared'||key.endsWith('Repeat')?value===0:value>0,key+' '+value);
  assert.deepEqual(errors,[]);
  console.log('PASS software 3D, RGB parade, ICC, neural masks, material repeatability',stats);
  await p.close();
}
(async()=>{
  const b=await chromium.launch(process.env.BROWSER_PATH?{executablePath:process.env.BROWSER_PATH}:{channel:process.env.BROWSER_CHANNEL||'msedge'});
  try{await exercise(b);}finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
