// SPDX-License-Identifier: GPL-3.0-only
// Exercise actual hardware and an unavailable API with the same, clean browser.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const site=process.env.SITE||'http://127.0.0.1:7142/';
async function run(blocked){
  const opts=process.env.BROWSER_PATH?{executablePath:process.env.BROWSER_PATH}:{channel:'msedge'};
  const browser=await chromium.launch(opts);
  try{
    const p=await browser.newPage({viewport:{width:1440,height:840},serviceWorkers:'block'});
    const errors=[];p.on('pageerror',e=>errors.push(e.message));
    // Hide WebGPU only inside the test worker. Do not change user GPU settings.
    if(blocked)await p.route('**/ui/worker.js*',async route=>{
      const response=await route.fetch();
      await route.fulfill({response,body:'Object.defineProperty(navigator,"gpu",{value:undefined});\n'+await response.text()});
    });
    await p.goto(site+'?nosw');
    const ready=()=>p.waitForFunction(()=>!document.querySelector('#export').disabled&&
      document.querySelector('#progress').hidden&&document.querySelector('#gpu').dataset.state!=='pending');
    await ready();
    await p.hover('#gpu');
    const state=await p.getAttribute('#gpu','data-state');
    const stats=await p.innerText('#gpuDetails');
    console.log(blocked?'No WebGPU':'Default',state,stats.slice(0,120));
    if(blocked){
      assert.equal(state,'off');
      assert.match(stats,/CPU · WebAssembly/);
    }else if(state==='on'){
      assert.match(stats,/GPU connected[\s\S]*WebGPU/);
      assert.equal(await p.locator('#gpu .fan').first().evaluate(el=>el.getAnimations().length),1);
      const requests=await p.evaluate(async()=>{
        const {createEngine}=await import('./engine/index.js');
        const gpu=navigator.gpu,request=gpu.requestAdapter.bind(gpu),requests=[];
        gpu.requestAdapter=options=>{
          requests.push(options);
          if(requests.length===1)throw Error('Power preference unavailable');
          return request(options);
        };
        try{(await createEngine()).destroy();return requests;}
        finally{delete gpu.requestAdapter;}
      });
      assert.deepEqual(requests.slice(0,2),[{powerPreference:'high-performance'},{}]);
    }
    await p.click('#gpu');
    await p.mouse.move(0,0);assert.ok(await p.isVisible('#gpuDetails'));
    await p.keyboard.press('Escape');
    await p.waitForSelector('#gpuDetails',{state:'hidden'});
    for(const width of [1440,1280,1231,1100,1051,1024,950,900,881,820,768,390]){
      await p.setViewportSize({width,height:800});
      assert.equal(await p.isVisible('#gpu'),width>760);
      assert.equal(await p.isVisible('#device'),width>760);
      const overlap=await p.evaluate(()=>{
        const boxes=['header .center','header .end','#open'].map(x=>document.querySelector(x).getBoundingClientRect());
        const [center,right,left]=boxes;
        return right.right>innerWidth+1||center.width>0&&(right.left<center.right-1||left.right>center.left+1);
      });
      assert.equal(overlap,false,'header overlap at '+width);
    }
    await p.setViewportSize({width:1280,height:800});
    await p.keyboard.press('1');await ready();
    const film=await p.textContent('#stock strong');
    assert.equal(film,'Aura 640T');
    await p.click('#gpu');await p.click('#gpuRetry');await ready();
    assert.equal(await p.textContent('#stock strong'),film);
    assert.equal(await p.getAttribute('#gpu','data-state'),state);
    assert.deepEqual(errors,[]);
    const phone=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    await phone.goto(site+'?nosw'+(blocked?'&cpu':''));
    await phone.waitForFunction(()=>!document.querySelector('#export').disabled&&
      /WebGPU|WebAssembly/.test(document.querySelector('#device').textContent));
    for(const viewport of [{width:390,height:844},{width:844,height:390}]){
      await phone.setViewportSize(viewport);
      assert.equal(await phone.isVisible('#gpuBox'),false);
      assert.equal(await phone.isVisible('#device'),false);
      assert.ok(await phone.isVisible('#filename')&&await phone.isVisible('#dimensions'));
    }
    console.log('Phone renderer active, status hidden in both orientations:',await phone.textContent('#device'));
  }finally{await browser.close();}
}
run(false).then(()=>run(true)).catch(e=>{console.error(e);process.exitCode=1;});
