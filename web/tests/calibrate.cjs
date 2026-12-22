// SPDX-License-Identifier: GPL-3.0-only
// Pair browser-developed photographs with synthetic scans of known response.
// These check the implementation, not the spectral accuracy of a real film.
const {chromium}=require('playwright-core');
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const mobile=process.argv.includes('--cpu');
const dir=path.resolve('.cache/browser-calibration',mobile?'phone':'desktop');
fs.mkdirSync(dir,{recursive:true});

(async()=>{
  // Expected values generated independently with colour 0.4.7, unit factors.
  const {de00}=await import('../ui/calibrate.js');
  const checks=[[45,4,-60,54,-3,-52,9.390797542629535],[17,0,0,18,2,-1,3.0282426597241168],
    [86,21,-8,85,23,0,5.299394028290295],[12,-25,42,11,-30,45,2.1990020112306237],
    [91,2,0,25,-2,0,60.0268302495575]];
  for(const r of checks)for(const [a,b] of [[0,3],[3,0]])
    assert.ok(Math.abs(de00(r.slice(a,a+3),r.slice(b,b+3))-r[6])<1e-10);
  // Optional plain-text supplementary pairs supplied by Sharma, Wu and Dalal.
  // https://hajim.rochester.edu/ece/sites/gsharma/ciede2000/
  if(process.env.CIEDE2000_PAIRS){
    const pairs=fs.readFileSync(process.env.CIEDE2000_PAIRS,'utf8').trim().split(/\r?\n/);
    assert.equal(pairs.length,34);
    for(const line of pairs){
      const row=line.trim().split(/\s+/).map(Number);
      assert.ok(Math.abs(de00(row.slice(0,3),row.slice(3,6))-row[6])<=.00005);
    }
  }
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true});
  const page=await browser.newPage(mobile?{viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true}:
    {viewport:{width:1300,height:940}});
  const url=new URL(process.env.SITE||'http://127.0.0.1:7142/');
  url.searchParams.set('nosw','1');
  if(mobile)url.searchParams.set('cpu','1');
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const click=name=>page.getByRole('button',{name,exact:true}).click();
  const sheet=page.locator('#sheet');
  const field=name=>sheet.getByLabel(name,{exact:true});
  const upload=(name,input)=>field(name).setInputFiles(input);
  const fit='Matching positive scan',source='Second digital photograph',validation='Second positive scan';
  const dialog=async()=>{
    // The synthetic calibration scans below were made with Portrait 400.
    if(await page.innerText('#stock strong')!=='Portrait 400'){
      await page.click('#stock');await page.locator('#content button.stock[data-key=portra]').click();
      await page.waitForFunction(()=>document.getElementById('progress').hidden);
    }
    await page.locator('#more').click();await click('Calibrate a profile');
    await field(fit).waitFor({state:'visible'});
  };
  const run=async regex=>{
    await click('Fit and validate');
    await page.waitForFunction(()=>!Array.from(document.querySelectorAll('#sheet button')).find(b=>b.textContent==='Fit and validate')?.disabled,null,{timeout:85000});
    const outcome=await sheet.getByRole('status').innerText();
    assert.match(outcome,regex);
    console.log(outcome);
  };
  const snapshot=async name=>{
    assert.ok(await sheet.evaluate(el=>el.scrollWidth<=el.clientWidth+1),name);
    await page.screenshot({path:path.join(dir,name+'.png')});
  };
  const save=async name=>{
    const [item]=await Promise.all([page.waitForEvent('download'),click('Save profile')]);
    const target=path.join(dir,name+'.silver');await item.saveAs(target);
    return JSON.parse(fs.readFileSync(target,'utf8'));
  };
  try{
    await page.goto(url.href);
    await page.waitForFunction(()=>!document.getElementById('export').disabled&&document.getElementById('progress').hidden);
    const assets=await page.evaluate(async()=>{
      const {fitResponse}=await import('./ui/calibrate.js');
      const {Renderer}=await import('./ui/client.js');
      const {catalog}=await import('./engine/profile.js');
      const library=await catalog(),renderer=new Renderer();
      const x=[],y=[],target=([r,g,b])=>[r*1.18+.004,g*.89+.002,b*1.12+.004];
      for(let i=0;i<8;i++)for(let j=0;j<8;j++)for(let k=0;k<8;k++){
        const p=[i*.1,j*.1,k*.1];x.push(p);y.push(target(p));
      }
      const known=fitResponse([{x,y}]);
      let error=0;
      for(let i=0;i<x.length;i++){
        const [r,g,b]=x[i],l=.2126*r+.7152*g+.0722*b;
        const terms=[1,r,g,b,Math.sqrt(r*g),Math.sqrt(g*b),Math.sqrt(b*r),Math.sqrt(l),l*l,l**3];
        for(let j=0;j<3;j++) error+=Math.abs(x[i][j]+terms.reduce((s,n,k)=>s+n*known[3*k+j],0)-y[i][j]);
      }
      let flatRejected=false;
      try{fitResponse([{x:x.map(()=>[.1,.1,.1]),y}]);}catch{flatRejected=true;}
      const coefficients=Array(30).fill(0);
      coefficients.splice(0,3,.004,.002,.004);
      coefficients[3]=.18;coefficients[7]=-.11;coefficients[11]=.12;
      const canvas=(w,h)=>{const el=document.createElement('canvas');el.width=w;el.height=h;return el;};
      const chart=canvas(480,320),paint=chart.getContext('2d');
      for(let i=0;i<24;i++){
        const level=236-38*(i-18);
        paint.fillStyle=i<18?'hsl('+i*130+' 55% '+(28+((7*i)%50))+'%)':'rgb('+[level,level,level].join(' ')+')';
        paint.fillRect((i%6)*80,Math.floor(i/6)*80,80,80);
      }
      const chartBlob=await new Promise(resolve=>chart.toBlob(resolve));
      const night=await (await fetch('demos/night.jpg')).blob(),day=await (await fetch('demos/day.jpg')).blob();
      const scan=async(blob,ev=0,polarity=1,offset=false)=>{
        const s={...library.defaults,stock:4,seed:417,grain:0,hdr_gain:0,exposure:ev,calibration:coefficients.map(v=>v*polarity)};
        const {data,width,height}=await renderer.run({blob},s,{maxSize:512});
        const picture=canvas(width,height);
        picture.getContext('2d').putImageData(new ImageData(data,width,height),0,0);
        if(!offset)return picture.toDataURL().split(',')[1];
        const result=canvas(width,height),ctx=result.getContext('2d');
        ctx.translate(width/2+7,height/2-4);ctx.rotate(.01);ctx.scale(1.025,1.025);
        ctx.drawImage(picture,-width/2,-height/2);
        return result.toDataURL().split(',')[1];
      };
      try{
        return {night:await scan(night),day:await scan(day),moved:await scan(day,0,1,true),
           wrong:await scan(day,0,-1),bracket:await scan(night,1),chart:chart.toDataURL().split(',')[1],
           card:await scan(chartBlob),backend:renderer.backend,solverMAE:error/(x.length*3),flatRejected};
      }finally{renderer.close();}
    });
    console.log(assets.backend,'solver mean absolute error',assets.solverMAE);
    assert.ok(assets.solverMAE<.002&&assets.flatRejected);
    const png=name=>({name:name+'.png',mimeType:'image/png',buffer:Buffer.from(assets[name],'base64')});
    const jpeg=async name=>({name:name+'.jpg',mimeType:'image/jpeg',buffer:await (await page.request.get(new URL('demos/'+name+'.jpg',url).href)).body()});
    const day=await jpeg('day'),night=await jpeg('night');
    await dialog();
    await upload(fit,png('night'));await upload(source,day);await upload(validation,png('day'));
    await run(/Validation error decreased/);
    const report=await sheet.innerText();
    assert.ok(report.includes('bootstrap interval')&&report.includes('ΔE76'));
    const [,before,after]=report.match(/mean ΔE76\s+([0-9.]+) → ([0-9.]+)/);
    assert.ok(+after<.4*+before,report);
    console.log('Held-out ΔE76',before,'to',after);
    await snapshot('fit');
    const [record]=await Promise.all([page.waitForEvent('download'),click('Save report')]);
    const file=path.join(dir,'report.json');await record.saveAs(file);
    const stats=JSON.parse(fs.readFileSync(file,'utf8')).validation;
    assert.equal(stats.deltaE76.meanBefore.toFixed(2),before);
    assert.equal(stats.deltaE76.meanAfter.toFixed(2),after);
    assert.ok(stats.deltaE2000.meanAfter<stats.deltaE2000.meanBefore);
    assert.ok(stats.pairedBlockDeltaE76.bootstrap95[0]>0);
    const profile=await save('fitted');
    assert.equal(profile.silvercellar,2);assert.equal(profile.settings.seed,0);
    assert.equal(profile.settings.calibration.length,30);
    assert.ok(profile.settings.calibration.every(v=>Number.isFinite(v)&&Math.abs(v)<=16));
    assert.equal(profile.settings.grain,1);
    await upload(validation,png('moved'));
    await run(/Validation error decreased/);
    assert.deepEqual((await save('moved')).settings.calibration,profile.settings.calibration,
      'Changing validation geometry must never change fitted coefficients');
    await upload(validation,png('wrong'));
    await run(/Validation did not improve/);
    assert.equal(await page.getByRole('button',{name:'Apply profile'}).count(),0);
    await upload(validation,{...png('night'),name:'renamed.png'});
    await run(/validation scan repeats/);
    await upload(validation,png('day'));await upload(source,night);
    await run(/validation source repeats/);
    await upload(source,day);await upload(fit,png('day'));
    await run(/Alignment failed|Frame shapes differ/);
    await upload(fit,png('night'));
    await click('Add fitting pair');
    await upload('Digital photograph',png('chart'));
    await upload('Positive scan',png('card'));
    await run(/Validation error decreased/);
    const [multiple]=await Promise.all([page.waitForEvent('download'),click('Save report')]);
    const multi=path.join(dir,'multiple.json');await multiple.saveAs(multi);
    assert.equal(JSON.parse(fs.readFileSync(multi,'utf8')).fitting.length,2);
    await upload('Digital photograph',day);await upload('Positive scan',png('day'));
    await run(/validation source repeats/);
    await click('Remove pair');
    await sheet.locator('summary').first().click();
    await upload('Additional bracket scan',png('night'));
    await run(/bracket repeats/);
    await upload('Additional bracket scan',png('bracket'));
    await run(/Validation error decreased/);
    await sheet.locator('summary').last().click();
    assert.ok((await sheet.innerText()).includes('Fit 2'));
    await click('Apply profile');
    await page.locator('#more').click();
    await page.getByRole('button',{name:'Remove fitted color response'}).waitFor({state:'visible'});
    await page.locator('#close').click();await page.locator('#undo').click();
    await page.locator('#file').setInputFiles(png('chart'));
    await page.waitForFunction(()=>document.getElementById('filename').textContent.includes('chart.png')&&!document.getElementById('export').disabled);
    await dialog();
    await upload(fit,png('card'));await upload(source,day);await upload(validation,png('day'));
    await sheet.locator('summary').first().click();await field('Fit a tightly cropped 6 × 4 chart').check();
    await run(/Validation error decreased/);
    await sheet.locator('summary').last().click();
    assert.ok((await sheet.innerText()).includes('24 chart patches'));
    await snapshot('chart');
    await upload(fit,png('night'));
    await run(/Chart check failed/);
    assert.deepEqual(errors,[]);
    console.log('Calibration, validation isolation, duplicate rejection, alignment, brackets, chart and apply passed.');
  }catch(e){
    await page.screenshot({path:path.join(dir,'failure.png')});
    console.error('Page errors',errors,'Dialog',await sheet.innerText());throw e;
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
