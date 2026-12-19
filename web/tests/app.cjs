// GPL-3.0-only. Run against the built site or SITE=https://owner.github.io/Silvercellar/
const {chromium}=require('playwright-core'),fs=require('fs'),assert=require('node:assert/strict');
const url=process.env.SITE||'http://127.0.0.1:7142/';
const cpu=process.argv.includes('--cpu');
const work='.cache/browser-'+(cpu?'cpu':'gpu');
fs.mkdirSync(work,{recursive:true});
async function test(b,mobile){
  const viewport=mobile?{width:390,height:844}:{width:1440,height:920};
  const ctx=await b.newContext({viewport,deviceScaleFactor:mobile?2:1,hasTouch:mobile,isMobile:mobile});
  const p=await ctx.newPage(),errors=[],badRequests=[];
  p.setDefaultTimeout(30000);
  const label=mobile?'touch':'desktop';
  const shot=name=>p.screenshot({path:work+'/'+label+'-'+name+'.png'});
  const click=key=>mobile?p.locator(key).tap():p.locator(key).click();
  const ready=()=>p.waitForFunction(()=>!document.getElementById('export').disabled&&document.getElementById('progress').hidden);
  const scope=(id='a')=>p.waitForFunction(id=>parseFloat(document.querySelector('#'+id+' .volume').style.opacity)>.94,id);
  const place=()=>p.locator('#location').textContent();
  ctx.on('request',r=>{
    if(r.method()!=='GET'||(/^https?:/.test(r.url())&&!r.url().startsWith(url)))badRequests.push(r.method()+' '+r.url());
  });
  p.on('pageerror',e=>{errors.push(e.message);console.error(e);});
  p.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,180));});
  try{
    await p.goto(url+(cpu?'?cpu':''),{waitUntil:'domcontentloaded'});
    await ready();
    const backend=await p.locator('#device').textContent();
    assert.equal(backend,cpu?'WebAssembly':'WebGPU');
    await p.waitForFunction(()=>!!navigator.serviceWorker.controller,undefined,{timeout:90000});
    await shot('start');
    await p.locator('#file').setInputFiles('build/site/demos/day.jpg');
    await ready();
    assert.match(await p.locator('#filename').textContent(),/day/);
    const size=await p.locator('#dimensions').textContent();
    await click('#stock');
    assert.equal(await p.locator('#content button.stock').count(),56);
    await p.locator('#content button.stock[data-key="5203"]').click();
    await ready();
    await p.locator('#track-exposure').evaluate(n=>{n.value='0.55';n.dispatchEvent(new Event('input'));});
    await ready();
    await shot('print');
    const a=await p.locator('#a').boundingBox(),x=Math.round(a.x+a.width*.617),y=Math.round(a.y+a.height*.466);
    if(mobile){
      const dev=await ctx.newCDPSession(p);
      const pinch=(type,d)=>dev.send('Input.dispatchTouchEvent',{type,touchPoints:!d?[]:[{x:x-d,y,id:0},{x:x+d,y,id:1}]});
      for(let i=0;i<5;i++){
        await pinch('touchStart',19);
        for(let d of [26,39,64,91])await pinch('touchMove',d);
        await pinch('touchEnd',0);
      }
    }else{
      await p.mouse.move(x,y);
      for(let i=0;i<5;i++){await p.mouse.wheel(0,-450);await p.waitForTimeout(130);}
    }
    await scope();await ready();await p.waitForTimeout(225);
    const zoom=await place();
    console.log(label,backend,size,zoom);
    assert.ok(parseFloat(zoom)>18);
    await shot('grains');
    await p.locator('#mode').selectOption('photo');
    await p.waitForFunction(()=>+document.querySelector('#a .volume').style.opacity===0);
    const same=await place();
    assert.equal(same,zoom);
    await p.locator('#mode').selectOption('grains');
    await scope();assert.equal(await place(),zoom);
    await click('#scientific');
    await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+61,y+43,{steps:8});await p.mouse.up();
    await p.waitForTimeout(200);await shot('orbit');
    await p.locator('#mode').selectOption('section');await p.waitForTimeout(200);await shot('section');
    await p.locator('#mode').selectOption('auto');
    const nav=await p.locator('#navmap').boundingBox();
    await p.mouse.click(nav.x+nav.width*.19,nav.y+nav.height*.6);
    await p.waitForTimeout(300);await scope();await ready();
    const moved=await place();
    assert.ok(parseFloat(moved)<12,moved);
    await click('#compare');await ready();
    assert.equal(await p.innerText('#stockB strong'),'Original');
    await click('#stockB');await p.locator('#content button.stock[data-key=hp5]').click();
    await scope('b');await ready();await shot('pair');
    await click('#compare');await ready();await shot('side-by-side');
    await click('#compare');await click('#fit');
    await click('#one');await ready();await click('#fit');
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await click('#export');
    await p.locator('#content select').first().selectOption('png');
    const [file]=await Promise.all([p.waitForEvent('download',{timeout:90000}),click('#content button.primary')]);
    const path=work+'/'+label+'-export.png';
    await file.saveAs(path);
    const data=fs.readFileSync(path);
    assert.equal(data.toString('ascii',1,4),'PNG');
    assert.equal(data.readUInt32BE(16)+' × '+data.readUInt32BE(20),size);
    await click('#close');
    await ctx.setOffline(true);
    await p.reload({waitUntil:'domcontentloaded'});await ready();
    await click('#strata');await scope();await ready();
    assert.equal(await p.locator('#device').textContent(),backend);
    assert.deepEqual(errors,[]);assert.deepEqual(badRequests,[]);
    return {viewport,simulatedTouch:mobile,deviceScaleFactor:mobile?2:1,backend,zoom,moved,
      size,exportBytes:data.length,modePositionRetained:same===zoom,offlineReopenAndScope:true,unexpectedRequests:badRequests};
  }catch(e){console.error(await p.locator('#notice').innerText({timeout:1000}).catch(()=>''),await place());await shot('failed');throw e;}
  finally{await ctx.close();}
}
(async()=>{
  const b=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
  try{
    const result={browser:b.version(),host:new URL(url).host,cases:[]};
    for(const mobile of [false,true])result.cases.push(await test(b,mobile));
    fs.writeFileSync(work+'/ui.json',JSON.stringify(result,null,2)+'\n');console.log('PASS',work);
  }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
