// SPDX-License-Identifier: GPL-3.0-only
// Low-key matching on synthetic lights. Serve build/site, then run in Node
// with playwright-core and Edge. Pass --cpu for the WebAssembly worker.
const assert=require('node:assert/strict'),{chromium}=require('playwright-core');
const cpu=process.argv.includes('--cpu');
const site=new URL(process.env.SITE||'http://127.0.0.1:7142/');

async function experiment(cpu){
  const {catalog,meter}=await import('./engine/profile.js');
  const {Renderer}=await import('./ui/client.js');
  const {match,sample,descriptor,corresponding,correlation,lockGroups}=await import('./ui/tools.js');
  const library=await catalog(),renderer=new Renderer();
  // A black room lit by a shaded central lamp. The second frame has the
  // same wall and illumination but the shade is in a different position.
  const width=cpu?128:576,height=width*3/4;
  async function scene(x0,gain){
    const c=document.createElement('canvas');c.width=width;c.height=height;
    const ctx=c.getContext('2d'),im=ctx.createImageData(width,height);
    for(let j=0;j<height;j++)for(let i=0;i<width;i++){
      const x=i/width,y=j/height;
      const r=Math.hypot((x-x0)*.85,(y-.64)*1.6);
      const wall=Math.exp(-14*((x-.55)**2+(y-.64)**2));
      const signal=6+96*wall+118*Math.exp(-44*r*r)+27*(r<.18);
      for(let k=0;k<3;k++)im.data[4*(j*width+i)+k]=signal*gain[k];
      im.data[4*(j*width+i)+3]=255;
    }
    ctx.putImageData(im,0,0);
    return {blob:await new Promise(resolve=>c.toBlob(resolve))};
  }
  const source=await scene(.45,[1,.91,.80]);
  const original=await sample(source,448);
  const warmed=await sample(await scene(.45,[1.25,.73,.38]),448);
  const displaced=await sample(await scene(.64,[1.25,.73,.38]),448);
  const chilled=await sample(await scene(.64,[.44,.80,1.2]),448);
  const a=descriptor(original),b=descriptor(warmed),d=descriptor(displaced);
  const report={aligned:corresponding(a,b),displaced:corresponding(a,d),correlation:correlation(a,d)};
  const render=(input,recipe,opts)=>renderer.run(input,recipe,opts);
  // Independent check in encoded RGB. Measure red minus blue on exposed
  // tones, separate from the matcher's Lab and texture objective.
  function warmth({data}){
    let sum=0,n=0;
    for(let i=0;i<data.length;i+=4){
      const y=.299*data[i]+.587*data[i+1]+.114*data[i+2];
      if(y>45&&y<175){sum+=data[i]-data[i+2];n++;}
    }
    if(n<32)throw new Error('No exposed tones');
    return sum/n;
  }
  async function fit(target,settings,locks){
    const api={catalog:library,settings,current:source,meterEV:meter(original),render};
    const locked=new Set(locks.flatMap(g=>lockGroups[g]));
    const {ranked,skipped}=await match(api,target,locked,false,()=>{},{},()=>{});
    const saved=new Set(ranked.map(x=>JSON.stringify(x.recipe)));
    if(saved.size!==3||skipped)throw Error('Expected three distinct recipes and all requested films.');
    for(const {recipe,score} of ranked){
      if(!Number.isFinite(score)||!recipe.calibration.every(Number.isFinite))throw Error('Non-finite fit');
      for(const key of [...locked,'seed','format','softness','vignette','flare','ca','hdr_gain']){
        if(JSON.stringify(recipe[key])!==JSON.stringify(settings[key]))throw Error('Changed '+key);
      }
    }
    const before=await render(original,settings,{maxSize:width});
    const result=await render(original,ranked[0].recipe,{maxSize:width});
    return {before:warmth(before),after:warmth(result),target:warmth(target)};
  }
  try{
    const stock={...library.defaults,stock:4,seed:487};
    report.warm=await fit(displaced,stock,['Film']);
    report.cool=await fit(chilled,stock,['Film']);
    if(!library.lamplight)throw Error('Rebuild site with the Lamplight recipe.');
    const preset={...library.lamplight.settings,seed:487};
    await fit(displaced,preset,['Film','Print','Scanner','Development','Grain','Halation','Diffusion','Contrast','Color response']);
    report.backend=renderer.backend;
    return report;
  }finally{renderer.close();}
}

(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
  try{
    const page=await browser.newPage({serviceWorkers:'block'});
    // Expose internals only to this isolated test page.
    await page.route('**/ui/tools.js',async route=>{
      const response=await route.fetch();
      const body=await response.text()+'\nexport {match,lockGroups,descriptor,corresponding,correlation};';
      await route.fulfill({response,body});
    });
    const url=new URL('match-check.html',site);
    if(cpu)url.searchParams.set('cpu','1');
    await page.route(url.href,r=>r.fulfill({contentType:'text/html',body:'<!doctype html><title>Match test</title>'}));
    await page.goto(url.href);
    const report=await page.evaluate(experiment,cpu);
    console.log(report);
    assert.ok(report.aligned&&!report.displaced);
    assert.ok(report.correlation>.75,'The displaced control must pass the old correlation-only test');
    assert.equal(report.backend,cpu?'WebAssembly':'WebGPU');
    for(const {before,after,target} of [report.warm,report.cool])
      assert.ok(Math.abs(after-target)<Math.abs(before-target),'The fitted color cast should be closer to its reference');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
