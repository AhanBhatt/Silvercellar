// Test the built site under a GitHub Pages project path. Windows, Node 22+,
// playwright-core with matching Firefox and WebKit binaries. Run after build.
// npx playwright-core install firefox webkit
// node web/tests/engines.cjs
// Artifacts are written to .cache/browser-engines. Only --record writes the
// compact report in this folder. A browser name runs that engine alone.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict'),playwright=require('playwright-core');
const root=path.resolve('build/site'),out=path.resolve('.cache/browser-engines');
const base='/Silvercellar/';
const types={'.js':'text/javascript','.json':'application/json','.wasm':'application/wasm',
  '.png':'image/png','.svg':'image/svg+xml','.jpg':'image/jpeg','.css':'text/css',
  '.html':'text/html','.webmanifest':'application/manifest+json'};
fs.mkdirSync(out,{recursive:true});

async function run(name){
  const report={name};
  const writes=[],rejected=[],errors=[];
  let cut=false;
  const server=http.createServer((req,res)=>{
    const url=new URL(req.url,'http://localhost').pathname;
    if(req.method!=='GET')writes.push(req.method);
    if(cut){
      rejected.push(url);
      res.writeHead(503,{'Cache-Control':'no-store'});res.end();return;
    }
    const file=path.resolve(root,url.slice(base.length)||'index.html');
    if(!url.startsWith(base)||!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){
      res.writeHead(404);res.end();return;
    }
    // Exclude HTTP cache hits. The service worker must supply the reload.
    res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'});
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser,page;
  try{
    browser=await playwright[name].launch({headless:true});
    report.version=browser.version();
    page=await browser.newPage({viewport:{width:390,height:844}});
    page.setDefaultTimeout(45000);
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')console.warn(name,m.text().slice(0,280));});
    page.on('request',req=>{if(req.method()!=='GET')writes.push(req.method());});
    const shot=label=>page.screenshot({path:path.join(out,name+'-'+label+'.png')});
    const ready=async expected=>{
      await page.waitForFunction(n=>document.querySelector('#count')?.textContent.endsWith('/ '+n)&&
        !document.querySelector('#export').disabled&&document.querySelector('#device').textContent==='WebAssembly',expected);
    };
    await page.goto('http://127.0.0.1:'+server.address().port+base+'?cpu');
    report.features=await page.evaluate(()=>{
      const gl=document.createElement('canvas').getContext('webgl2');
      const half=gl&&!!(gl.getExtension('EXT_color_buffer_float')||gl.getExtension('EXT_color_buffer_half_float'));
      return {webgl2:!!gl,halfFloatColor:!!half,offscreenCanvas:typeof OffscreenCanvas==='function',
        serviceWorker:!!navigator.serviceWorker};
    });
    console.log(name,report.version,report.features);
    await ready(2);
    report.demo='WebAssembly';
    const png=await page.evaluate(async()=>{
      const photo=new Image();photo.src='demos/day.jpg';await photo.decode();
      const c=document.createElement('canvas');c.width=192;c.height=128;
      c.getContext('2d').drawImage(photo,0,0,c.width,c.height);
      return c.toDataURL('image/png').split(',')[1];
    });
    async function develop(evidence,prefix){
      await page.locator('#file').setInputFiles({name:'street.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
      await ready(3);
      evidence.file='street.png';
      const before=await page.locator('#hist').evaluate(el=>el.toDataURL());
      await page.locator('#track-exposure').fill(prefix?'-0.75':'1.25');
      await page.waitForFunction(previous=>document.querySelector('#hist').toDataURL()!==previous,before);
      await shot(prefix+'exposure');
      evidence.exposureChangedHistogram=true;
      if(report.features.webgl2){
        await page.locator('#strata').click();
        await page.waitForFunction(()=>Number(document.querySelector('#a .volume').style.opacity)>.92||
          document.querySelector('#a .badge').textContent==='Photo only');
        if(await page.locator('#a .volume').evaluate(el=>Number(el.style.opacity)>.92)){
          await shot(prefix+'grains');
          await page.locator('#mode').selectOption('section');
          await page.waitForFunction(()=>document.querySelector('#a .badge').textContent.includes('Cross-section'));
          await shot(prefix+'section');
          await page.locator('#mode').selectOption('light');
          await page.waitForFunction(()=>document.querySelector('#a .badge').textContent.includes('Absorption'));
          await page.locator('#optical').click();
          await page.waitForFunction(()=>document.querySelector('#a .badge').textContent.includes('Transmission'));
          await shot(prefix+'light');
          evidence.strata=['grains','section','light'];
        }else evidence.strata='Photo only';
        await page.locator('#fit').click();
      }else evidence.strata='WebGL2 unavailable';
      await page.locator('#export').click();
      await page.locator('#sheet select').first().selectOption('png');
      const [download]=await Promise.all([page.waitForEvent('download',{timeout:45000}),
        page.getByRole('button',{name:'Develop and save',exact:true}).click()]);
      const file=path.join(out,name+'-'+prefix+'export.png');
      await download.saveAs(file);
      const bytes=fs.readFileSync(file);
      assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
      assert.equal(bytes.readUInt32BE(16),192);assert.equal(bytes.readUInt32BE(20),128);
      evidence.export='PNG 192 × 128';
      console.log(name,prefix+'download',bytes.length);
    }
    await develop(report,'');
    if(report.features.serviceWorker){
      await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
      cut=true;
      await page.reload({waitUntil:'domcontentloaded'});
      await ready(2);
      await shot('reloaded');
      report.reloadFromCache=true;
      report.offline={};
      await develop(report.offline,'offline-');
      report.rejected=[...new Set(rejected)];
    }
    report.nonGetRequests=writes.length;assert.deepEqual(writes,[]);
    assert.deepEqual(errors,[]);
  }catch(e){
    report.failure=e.message.split('\n')[0];
    report.errors=errors;
    if(page){
      report.notice=await page.evaluate(()=>document.querySelector('#notice')?.textContent||'').catch(()=>null);
      await page.screenshot({path:path.join(out,name+'-error.png')}).catch(()=>{});
    }
    console.error(name,e.message.slice(0,500));
  }finally{
    if(browser)await browser.close();
    server.close();
  }
  return report;
}

(async()=>{
  const selected=['firefox','webkit'].filter(n=>process.argv.includes(n));
  const results=await Promise.all((selected.length?selected:['firefox','webkit']).map(run));
  const record={
    method:'Playwright headless browsers on Windows at 390 × 844 CSS pixels. Forced WebAssembly. Project-path loopback server refuses requests with 503 on reload. HTTP cache disabled. No physical phone or Safari coverage.',
    playwright:require('playwright-core/package.json').version,
    results
  };
  console.log(JSON.stringify(record,null,2));
  if(results.some(r=>r.failure||r.strata==='Photo only'||r.offline?.strata==='Photo only'))process.exitCode=1;
  else if(process.argv.includes('--record')){
    assert.equal(selected.length,0);
    fs.writeFileSync(path.join(__dirname,'engines.json'),JSON.stringify(record,null,2)+'\n');
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
