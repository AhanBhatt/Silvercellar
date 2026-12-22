// Run scripts/fetch_photos.py --raw and scripts/build_web.py first.
// NODE_PATH must resolve playwright-core. Set PYTHON to the Silvercellar interpreter.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {execFileSync}=require('node:child_process');
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const site=path.resolve(process.env.SITE || path.join(root,'build/site'));
const files=JSON.parse(fs.readFileSync(path.join(root,'scripts/photos.json'))).slice(0,5);
const python=process.env.PYTHON||path.join(root,'.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python');
const output=path.join(root,'.cache/raw-qa');
const imports=new Set(['index.js','reactor.js','worker.js','decode.wasm']);
const prefix='/Silvercellar/';
const policy="default-src 'self'; worker-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'";
const remote=[];
const server=http.createServer((req,res)=>{
  if(req.method!=='GET') {remote.push(req.method);return res.writeHead(405).end();}
  if(req.url===prefix) {
    res.writeHead(200,{'Content-Type':'text/html','Content-Security-Policy':policy});
    return res.end('<input type="file" id="camera">');
  }
  if(req.url===prefix+'parent.js') {
    res.writeHead(200,{'Content-Type':'text/javascript','Content-Security-Policy':policy});
    return res.end("import {decodeRaw} from './raw/index.js';onmessage=async({data})=>{try{const r=await decodeRaw(data);postMessage(r,[r.data.buffer,r.linear.buffer]);}catch(e){postMessage({error:e.message});}};");
  }
  const name=req.url.slice((prefix+'raw/').length);
  if(!req.url.startsWith(prefix+'raw/') || !imports.has(name)) return res.writeHead(404).end();
  res.writeHead(200,{'Content-Type':name.endsWith('.wasm')?'application/wasm':'text/javascript','Content-Security-Policy':policy});
  fs.createReadStream(path.join(site,'raw',name)).pipe(res);
});

function reference(input,expected) {
  return JSON.parse(execFileSync(python,['-c',String.raw`
import hashlib,sys,json,base64
from pathlib import Path
from silvercellar import imaging
import numpy as np
path=Path(sys.argv[1])
assert hashlib.sha256(path.read_bytes()).hexdigest()==sys.argv[2]
input=imaging.read(path)
rgb=imaging.display(input)
h,w=rgb.shape[:2]
samples=rgb[np.arange(257)*h//257][:,np.arange(257)*w//257]
scene=input[np.arange(257)*h//257][:,np.arange(257)*w//257]
print(json.dumps(dict(width=w,height=h,rgb=base64.b64encode(samples.tobytes()).decode(),linear=base64.b64encode(scene.astype('<f4').tobytes()).decode())))
`,input,expected],{cwd:root,encoding:'utf8',maxBuffer:2*1024*1024}));
}

async function compare() {
  const filename=document.querySelector('#camera').files[0];
  const {isRaw}=await import('./raw/index.js');
  if(!isRaw(filename))throw Error('File rejected');
  const start=performance.now();
  // Same nested worker boundary used by the editor.
  const worker=new Worker('./parent.js',{type:'module'});
  const frame=await new Promise((resolve,reject)=>{
    worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data);
    worker.onerror=()=>reject(Error('RAW worker failed'));
    worker.postMessage(filename);
  }).finally(()=>worker.terminate());
  const elapsed=performance.now()-start;
  const {width,height,data,linear}=frame;
  if(!(linear instanceof Float32Array)||linear.length!==width*height*3)throw Error('Missing linear RAW samples');
  if(!(data instanceof Uint8ClampedArray) || data.length!==width*height*4) throw Error('Unexpected RAW result');
  const preview=new OffscreenCanvas(257,257),ctx=preview.getContext('2d');
  const thumb=ctx.createImageData(257,257);
  const pixels=new Uint8Array(257*257*3);
  const values=new Float32Array(pixels.length);
  for(let y=0,i=0,t=0;y<257;y++) for(let x=0;x<257;x++) {
    const p=(Math.floor(y*height/257)*width+Math.floor(x*width/257))*4;
    if(data[p+3]!==255)throw Error('Unexpected alpha');
    for(let c=0;c<3;c++){
      values[i]=linear[3*p/4+c];
      pixels[i++]=thumb.data[t++]=data[p+c];
    }
    thumb.data[t++]=255;
  }
  const bytes=a=>{
    let s='';
    for(let i=0;i<a.length;i+=8192)s+=String.fromCharCode(...a.subarray(i,i+8192));
    return btoa(s);
  };
  ctx.putImageData(thumb,0,0);
  const canvas=new OffscreenCanvas(257,Math.round(257*height/width));
  canvas.getContext('2d').drawImage(preview,0,0,canvas.width,canvas.height);
  return {width,height,elapsed,rgb:bytes(pixels),linear:bytes(new Uint8Array(values.buffer)),png:bytes(new Uint8Array(await(await canvas.convertToBlob()).arrayBuffer()))};
}

async function editor(browser) {
  const url=process.env.RAW_EDITOR_URL || 'http://127.0.0.1:7142/';
  const mobile=process.argv.includes('--mobile'),cpu=process.argv.includes('--cpu');
  const context=await browser.newContext(mobile?{
    viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2
  }:{viewport:{width:1280,height:870}});
  const label=(cpu?'cpu':'gpu')+(mobile?'-mobile':'');
  const page=await context.newPage(),errors=[];
  page.setDefaultTimeout(90000);
  const shot=name=>page.screenshot({path:path.join(output,label+'-'+name+'.png')});
  context.on('request',req=>{
    if(req.method()!=='GET'||(/^https?:/.test(req.url())&&!req.url().startsWith(url)))errors.push(req.url());
  });
  page.on('pageerror',err=>errors.push(err.message));
  const ready=()=>page.waitForFunction(()=>!document.querySelector('#export').disabled&&document.querySelector('#progress').hidden);
  try {
    await page.goto(url+(cpu?'?cpu':''),{waitUntil:'domcontentloaded'});
    await ready();
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
    await context.setOffline(true);
    await page.locator('#file').setInputFiles(path.join(root,'.cache/io/2088.ARW'));
    await page.waitForFunction(()=>document.querySelector('#dimensions').textContent==='4256 × 2858');
    await ready();
    const backend=await page.locator('#device').textContent();
    assert.equal(backend,cpu?'WebAssembly':'WebGPU');
    assert.match(await page.locator('#filename').textContent(),/2088/);
    await page.locator('#track-exposure').evaluate(n=>{n.value='0.55';n.dispatchEvent(new Event('input'));});
    await ready();
    await shot('develop');
    const box=await page.locator('#a').boundingBox();
    const x=box.x+box.width*.54,y=box.y+box.height*.45;
    if (mobile) {
      const touch=await context.newCDPSession(page);
      const pinch=(type,d)=>touch.send('Input.dispatchTouchEvent',{type,
        touchPoints:d?[{id:0,x:x-d,y},{id:1,x:x+d,y}]:[]});
      for (let i=0;i<5;i++) {
        await pinch('touchStart',19);
        for (const d of [26,39,64,91]) await pinch('touchMove',d);
        await pinch('touchEnd');
      }
    } else {
      await page.mouse.move(x,y);
      for(let i=0;i<6;i++) {await page.mouse.wheel(0,-450);await page.waitForTimeout(120);}
    }
    await page.waitForFunction(()=>parseFloat(document.querySelector('#a .volume').style.opacity)>.94,undefined,{timeout:15000});
    await ready();
    await shot('strata');
    const place=await page.locator('#location').textContent();
    await page.locator('#fit').click();
    await ready();
    await page.locator('#export').click();
    await page.locator('#content select').first().selectOption('png');
    const [file]=await Promise.all([page.waitForEvent('download',{timeout:180000}),page.locator('#content button.primary').click()]);
    const data=fs.readFileSync(await file.path());
    assert.equal(data.toString('ascii',1,4),'PNG');
    assert.deepEqual([data.readUInt32BE(16),data.readUInt32BE(20)],[4256,2858]);
    assert.deepEqual(errors,[]);
    console.log({offline:true,backend,place,exportBytes:data.length,mobile});
  } catch(error) {
    await shot('error');
    console.error(errors,await page.locator('body').innerText().then(s=>s.slice(-450)));
    throw error;
  } finally {await context.close();}
}

(async()=>{
  fs.mkdirSync(output,{recursive:true});
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({channel:process.env.BROWSER || 'msedge'});
  const page=await browser.newPage();
  try {
    if(process.argv.includes('--editor'))return await editor(browser);
    page.setDefaultTimeout(150000);
    page.on('request',request=>{if(!request.url().startsWith(origin+'/'))remote.push(request.url());});
    await page.goto(origin+prefix);
    const negative=await page.evaluate(async()=>{
      const {decodeRaw,isRaw}=await import('./raw/index.js');
      if(!isRaw('image.NEF')||isRaw('image.NEF.png'))throw Error('Extension handling failed');
      const controller=new AbortController();
      controller.abort();
      const empty=new Blob(),bad=new Blob(['not a camera file']);
      const oversized=new Blob(['a']);
      Object.defineProperty(oversized,'size',{value:128*1024*1024+1});
      const messages=[];
      for(const [file,opts] of [[empty],[bad],[oversized],[bad,{signal:controller.signal}]]) {
        try {await decodeRaw(file,opts);throw Error('Accepted invalid data');}
        catch(err){messages.push(err.message);}
      }
      return messages;
    });
    assert.match(negative[0],/nonempty/);assert.match(negative[1],/supported RAW|damaged/);
    assert.match(negative[2],/128 MiB/);assert.match(negative[3],/abort/i);
    const results=[];
    for (const {file,sha256,camera} of files) {
      const input=path.join(root,'.cache/io',file);
      assert.ok(fs.existsSync(input),'Acquire CC0 samples with scripts/fetch_photos.py --raw');
      await page.locator('#camera').setInputFiles(input);
      const expected=reference(input,sha256);
      const actual=await page.evaluate(compare);
      assert.deepEqual([actual.width,actual.height],[expected.width,expected.height]);
      const scene=Buffer.from(actual.linear,'base64'),ref=Buffer.from(expected.linear,'base64');
      assert.equal(scene.length,ref.length);
      let linearError=0,aboveWhite=0;
      for(let i=0;i<scene.length;i+=4){
        const a=scene.readFloatLE(i),b=ref.readFloatLE(i);
        if(b>1)aboveWhite++;
        linearError=Math.max(linearError,Math.abs(a-b));
      }
      console.log('Linear peak',linearError,'above-white samples',aboveWhite);
      assert.ok(linearError<1e-5,'Unexpected linear RAW response for '+file);
      const samples=Buffer.from(actual.rgb,'base64'),native=Buffer.from(expected.rgb,'base64');
      assert.equal(samples.length,native.length);
      const diff=samples.map((value,index)=>Math.abs(value-native[index]));
      const mean=diff.reduce((x,y)=>x+y,0)/diff.length;
      diff.sort();
      const result={file,camera,sha256,width:actual.width,height:actual.height,
        samples:diff.length,mean,p99:diff[Math.floor(.99*diff.length)],peak:diff.at(-1),ms:actual.elapsed};
      fs.writeFileSync(path.join(output,file+'.png'),Buffer.from(actual.png,'base64'));
      console.log(result);
      results.push(result);
      assert.ok(mean<=.25 && result.p99<=1,'Unexpected camera response for '+file);
    }
    assert.deepEqual(remote,[]);
    fs.writeFileSync(path.join(output,'result.json'),JSON.stringify({
      browser:browser.version(),source:'scripts/photos.json',cases:results,errors:negative},null,2)+'\n');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());
