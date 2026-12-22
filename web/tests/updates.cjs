// SPDX-License-Identifier: GPL-3.0-only
// Build first. Run with node web/tests/updates.cjs.
// Simulate successive Pages deployments in one clean browser context. No site data resets.
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {createHash}=require('node:crypto');
const {chromium}=require('playwright-core');
const root=path.resolve('build/site'),scope='/Silvercellar/';
const read=key=>fs.readFileSync(path.join(root,key),'utf8');
const types={'.js':'text/javascript','.html':'text/html','.css':'text/css','.json':'application/json',
  '.wasm':'application/wasm','.jpg':'image/jpeg','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};

// The cache-first v1 behaviour from 8519f60, reduced to the two old entry
// points. The legacy page knows nothing about update messages or revision tags.
const legacy={
  'sw.js':`
    const version='silvercellar-pages-v1-8519f60176c401c1',scope=self.registration.scope;
    self.addEventListener('install',event=>event.waitUntil(
      caches.open(version).then(cache=>cache.addAll(['index.html','ui/app.js']))
    ));
    self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
    self.addEventListener('fetch',event=>{
      const key=event.request.url.slice(scope.length).split('?')[0]||'index.html';
      event.respondWith(caches.open(version).then(async cache=>await cache.match(key)||fetch(event.request)));
    });`,
  'index.html':'<!doctype html><input id="edit"><script type="module" src="ui/app.js"></script>',
  'ui/app.js':"navigator.serviceWorker.register('./sw.js',{scope:'./'});"
};
const integrity=body=>'sha256-'+createHash('sha256').update(body).digest('base64');
const worker=read('sw.js'),index=read('index.html'),app=read('ui/app.js');
const revision=index.match(/name="silvercellar-revision" content="([a-f0-9]{16})"/)?.[1];
assert.ok(revision&&worker.includes(revision),'Build the site with matching app and worker revisions first');
function release(id){
  const js=app.replaceAll(revision,id)+'\nwindow.deployment="'+id+'";';
  const html=index.replaceAll(revision,id).replaceAll(integrity(app),integrity(js));
  return {
    'sw.js':worker.replaceAll(revision,id).replaceAll(integrity(index),integrity(html)).replaceAll(integrity(app),integrity(js)),
    'index.html':html,'ui/app.js':js
  };
}
const nextId='2222222222222222',next=release(nextId);
const mixed={...release('3333333333333333'),'ui/app.js':next['ui/app.js']};
const broken=release('4444444444444444');
let live=legacy,stale=false,interrupted=false,cold,offline=false;
const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost').pathname;
  const key=url.slice(scope.length)||'index.html',file=path.resolve(root,key);
  if(offline){res.writeHead(503);res.end();return;}
  if(cold)cold.push(key);
  if(!url.startsWith(scope)||!file.startsWith(root+path.sep)||!fs.statSync(file,{throwIfNoEntry:false})?.isFile()){
    res.writeHead(404);res.end();return;
  }
  if(live===mixed&&key==='ui/app.js')stale=true;
  if(live===broken&&key==='index.html'){
    interrupted=true;res.writeHead(503);res.end();return;
  }
  res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Cache-Control':'max-age=600'});
  if(Object.hasOwn(live,key))res.end(live[key]);
  else fs.createReadStream(file).pipe(res);
});

// A normal visit should discover a new release while another tab is editing.
// Only the deliberate failure cases use an explicit browser update check.
async function update(page,release,expected='activated'){
  await page.evaluate(async()=>{
    const reg=await navigator.serviceWorker.ready;
    window.upgrade='checking';
    reg.addEventListener('updatefound',()=>{
      const worker=reg.installing;
      const report=()=>window.upgrade=worker.state;
      worker.addEventListener('statechange',report);report();
    },{once:true});
  });
  live=release;
  let visit;
  if(expected==='activated'){
    visit=await page.context().newPage();
    await visit.goto(page.url(),{waitUntil:'commit'});
  }else await page.evaluate(async()=>{await (await navigator.serviceWorker.ready).update();});
  await page.waitForFunction(()=>['activated','redundant'].includes(window.upgrade),null,{polling:100});
  assert.equal(await page.evaluate(()=>window.upgrade),expected);
  await visit?.close();
}
async function ready(page,count){
  await page.waitForFunction(n=>navigator.serviceWorker.controller&&
    document.querySelectorAll('#frames .thumb').length===n&&!document.querySelector('#export').disabled&&
    document.querySelector('#progress').hidden,count);
}
async function checkNext(page){
  const versions=await page.evaluate(()=>[document.querySelector('meta[name=silvercellar-revision]')?.content,window.deployment]);
  assert.deepEqual(versions,[nextId,nextId],'HTML and app module must update together');
  await ready(page,3); // Both the localStorage opt-in and the IndexedDB roll survived.
  assert.equal(await page.inputValue('#track-exposure'),'1.25');
}
const fetchApp=page=>page.evaluate(async()=>(await fetch('ui/app.js')).text());

async function main(){
  const browser=await chromium.launch(process.env.BROWSER_PATH?{executablePath:process.env.BROWSER_PATH}:{channel:'msedge'});
  try{
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const site='http://127.0.0.1:'+server.address().port+scope+'?cpu';
    const context=await browser.newContext(),errors=[];
    context.on('weberror',e=>errors.push(e.error().message));
    const old=await context.newPage();
    await old.goto(site);
    await old.waitForFunction(()=>navigator.serviceWorker.controller!==null);
    assert.ok((await old.reload()).fromServiceWorker(),'legacy shell must start cached');
    await old.fill('#edit','unsaved');
    await update(old,{});
    const page=await context.newPage();
    await page.goto(site);await ready(page,2);
    assert.equal(await old.inputValue('#edit'),'unsaved');
    assert.equal(await fetchApp(old),legacy['ui/app.js'],'old tabs must keep their own modules');
    console.log('PASS legacy migration with the old tab still editing');

    // Keep this tab untouched. Evaluating JS in it can count as user activation.
    const demo=await context.newPage();
    await demo.goto(site);
    await page.bringToFront();
    await page.click('#copy');await ready(page,3);
    await page.fill('#track-exposure','1.25');
    await page.click('#more');
    const button=name=>page.locator('#content').getByRole('button',{name,exact:true});
    await button('Local catalog').click();await button('Enable local catalog').click();
    await button('Save now').waitFor();await page.click('#close');
    await page.evaluate(()=>window.unsaved=true);
    await Promise.all([demo.waitForEvent('domcontentloaded'),update(page,next)]);
    assert.equal(await demo.evaluate(()=>window.deployment),nextId,'the untouched demo must auto-refresh');
    await demo.close();
    const prompt=page.locator('#updateReady');
    await prompt.getByRole('button',{name:'Reload'}).waitFor();
    await prompt.getByRole('button',{name:'Later'}).click();
    await prompt.waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>window.unsaved),true,'must not reload the editing tab');
    assert.equal(await page.inputValue('#track-exposure'),'1.25');
    assert.equal(integrity(await fetchApp(page)),integrity(app),'a deferred update must not mix versions');
    await page.click('#more');await button('Check for updates').click();
    await Promise.all([page.waitForEvent('domcontentloaded'),prompt.getByRole('button',{name:'Reload'}).click()]);
    await checkNext(page);
    await page.click('#more');await button('Check for updates').click();
    await button('Up to date').waitFor();await page.click('#close');
    console.log('PASS pristine demo auto-refresh and deferred reload with the saved roll');

    await update(page,mixed,'redundant');
    assert.ok(stale,'the server must return the stale app module with HTTP 200');
    await update(page,broken,'redundant');
    assert.ok(interrupted,'the broken deployment must fail fetching a required asset');
    await context.setOffline(true);
    assert.ok((await page.reload()).fromServiceWorker());
    await checkNext(page);
    await page.click('#more');await button('Check for updates').click();
    await button('Offline · Retry').waitFor();await page.click('#close');
    assert.equal(await old.inputValue('#edit'),'unsaved');
    assert.deepEqual(errors,[]);
    console.log('PASS offline reload after stale JS and unavailable HTML were rejected');
    await context.close();

    // A first visit can reuse the fresh HTTP cache. The selected runtime
    // must suffice even if the network disappears before the first mask.
    live={};cold=[];
    const fresh=await browser.newPage();
    await fresh.goto(site);await ready(fresh,2);
    assert.equal(cold.filter(key=>key==='ui/app.js').length,1);
    assert.equal(cold.filter(key=>/^studio\/ort-wasm(-simd)?\.wasm$/.test(key)).length,1);
    offline=true;await fresh.context().setOffline(true);
    await fresh.reload();await ready(fresh,2);
    const bytes=await fresh.evaluate(()=>new Promise((resolve,reject)=>{
      const worker=new Worker('ui/subject-worker.js');
      worker.onerror=event=>reject(Error(event.message));
      worker.onmessage=({data})=>{
        worker.terminate();
        if(data.error)reject(Error(data.error));
        else resolve(atob(data.prediction).length);
      };
      worker.postMessage(new Uint8ClampedArray(320*320*4).fill(120));
    }));
    assert.equal(bytes,320*320*4);
    console.log('PASS first-install asset reuse and offline AI masking with one runtime');
  }finally{await browser.close();server.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
