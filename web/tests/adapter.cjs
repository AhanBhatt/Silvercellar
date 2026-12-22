// SPDX-License-Identifier: GPL-3.0-only
// Exercise actual hardware and an unavailable API with the same, clean browser.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const site=process.env.SITE||'http://127.0.0.1:7142/';

// Exercise combinations the test machine may not expose, e.g. two GPUs,
// a browser with full model names and a worker losing its device.
async function checkIdentity(page){
  await page.keyboard.press('Escape');
  await page.waitForSelector('#gpuDetails',{state:'hidden'});
  const result=await page.evaluate(async()=>{
    const {devicePanel}=await import('./ui/device.js');
    const {rendererName}=await import('./ui/adapter-name.js');
    const raw='ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 (0x2786) Direct3D11 vs_5_0 ps_5_0, D3D11)';
    const by=id=>document.getElementById(id);
    const work={views:[],visible(){return this.views;},frame:{},active:0};
    const update=devicePanel(work);
    const show=(...statuses)=>{
      work.views=statuses.map((status,id)=>({id,renderer:{status}}));
      update();
      return [by('gpu').dataset.state,by('gpuStats').innerText];
    };
    const hardware={backend:'WebGPU',adapter:{vendor:'nvidia',architecture:'ada'}};
    const other={backend:'WebGPU',adapter:{vendor:'amd',architecture:'rdna-3'}};
    const full={backend:'WebGPU',adapter:{vendor:'nvidia',description:'NVIDIA GeForce RTX 4080'}};
    const original=HTMLCanvasElement.prototype.getContext;
    let probes=0;
    HTMLCanvasElement.prototype.getContext=function(kind,...args){
      if(kind!=='webgl2')return original.call(this,kind,...args);
      probes++;
      return {getExtension:name=>name==='WEBGL_debug_renderer_info'?{}:null,getParameter:()=>raw};
    };
    try{
      show(hardware);
      const hidden=probes;
      by('gpuBox').onmouseenter();
      const partial=show(hardware);
      by('gpuBox').onmouseenter();
      const exact=show(full),opened=probes;
      const changed=show(other);
      const mixed=show(hardware,{backend:'WebAssembly'});
      const lost=show({backend:'Disconnected',reason:'Device lost'});
      const software=show({...hardware,software:true});
      return {hidden,partial,exact,opened,changed,mixed,lost,software,
        generic:rendererName('nvidia','NVIDIA'),softwareName:rendererName('nvidia','NVIDIA SwiftShader 3D')};
    }finally{HTMLCanvasElement.prototype.getContext=original;}
  });
  assert.equal(result.hidden,0);
  assert.equal(result.opened,1);
  assert.match(result.partial[1],/WebGPU model\s+Not reported by browser[\s\S]*Architecture\s+Ada/);
  assert.match(result.partial[1],/WebGL reports\s+NVIDIA GeForce RTX 4070\s+WebGPU may use a different adapter/);
  assert.match(result.exact[1],/Adapter\s+NVIDIA GeForce RTX 4080/);
  assert.doesNotMatch(result.exact[1],/WebGL|4070|Not reported/);
  assert.match(result.changed[1],/Vendor\s+AMD\s+Architecture\s+RDNA 3/);
  assert.doesNotMatch(result.changed[1],/WebGL|NVIDIA/);
  assert.equal(result.mixed[0],'mixed');
  assert.match(result.mixed[1],/Pane A\s+WebGPU[\s\S]*Pane B\s+CPU · WebAssembly/);
  assert.equal(result.lost[0],'off');
  assert.doesNotMatch(result.lost[1],/NVIDIA|WebGL/);
  assert.equal(result.software[0],'off');
  assert.doesNotMatch(result.software[1],/WebGL/);
  assert.equal(result.generic,'');
  assert.equal(result.softwareName,'');
}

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
    console.log(blocked?'No WebGPU':'Default',state,stats.slice(0,250));
    assert.doesNotMatch(stats,/storage binding|MiB/);
    if(blocked){
      assert.equal(state,'off');
      assert.match(stats,/CPU · WebAssembly/);
      assert.doesNotMatch(stats,/WebGL|WebGPU model|Architecture/);
    }else if(state==='on'){
      assert.match(stats,/GPU connected[\s\S]*WebGPU/);
      assert.match(stats,/WebGPU model\s+Not reported by browser|Adapter\s+\S/);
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
    if(!blocked)await checkIdentity(p);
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
