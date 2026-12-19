// Browser development diagnostics. NODE_PATH must contain playwright-core.
// Run after scripts/build_web.py and web/engine/tests/reference.py.
const {chromium}=require('playwright-core');
const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const root=path.resolve(__dirname,'../../..');

async function measure(input) {
  const createEngine=input.cpu ? (await import('/cpu/index.js')).createCPU : (await import('/engine/index.js')).createEngine;
  const t=()=>performance.now();
  const start=t(),e=await createEngine();
  const info={
    backend:e.backend,userAgent:navigator.userAgent,vendor:e.info?.vendor,architecture:e.info?.architecture,
    init_ms:t()-start,inputs:'Deterministic synthetic 8-bit RGBA gradient with slanted edges',
    cases:[],timings:[]
  };
  function source(width,height) {
    const data=new Uint8ClampedArray(width*height*4);
    for (let y=0,k=0;y<height;y++) for (let x=0;x<width;x++,k+=4) {
      data[k]=(Math.floor(x/3)+3*y)%256;
      data[k+1]=(Math.floor(y/2)+(5*x+y>3*width?120:0))%256;
      data[k+2]=(31*x+3*y)%256;
      data[k+3]=255;
    }
    return {width,height,data};
  }
  try {
    for (const {name,width,height,settings,options,x,y,size,rgb} of input.cases) {
      const image=source(width,height);
      const progress=[];
      const r=await e.develop(image,settings,{...options,linear:true,progress:f=>progress.push(f)});
      if (!r.data.every(Number.isFinite) || r.width!==size[0] || r.height!==size[1]) {
        throw Error(name+' invalid output');
      }
      const errors=[];
      for (const row of y) for (const col of x) for (let c=0;c<3;c++) {
        const value=r.data[(row*r.width+col)*3+c];
        errors.push(Math.abs(value-rgb[errors.length]));
      }
      const maxAt=errors.indexOf(Math.max(...errors));
      const worst=[x[Math.floor(maxAt/3)%x.length],y[Math.floor(maxAt/(x.length*3))],maxAt%3];
      errors.sort((a,b)=>a-b);
      const obs={name,worst,samples:errors.length,tiles:progress.length,
        peak:errors[errors.length-1],mean:errors.reduce((a,b)=>a+b,0)/errors.length,
        p99:errors[Math.floor(.99*errors.length)]};
      if (progress.at(-1)!==1 || progress.some((v,i)=>i&&v<=progress[i-1])) {
        throw Error(name+' progress failed');
      }
      if (name==='tile seam') {
        const probes=[];
        for (const [i,j] of [[0,0],[1599,26],[1700,588],[547,357]]) {
          const p=await e.develop(image,settings,{...options,linear:true,
            region:{width:1,height:1,x:(i+.5)*r.pitch,y:(j+.5)*r.pitch,pitch:r.pitch}});
          const at=(j*width+i)*3;
          probes.push(Math.max(...p.data.map((v,c)=>Math.abs(v-r.data[at+c]))));
        }
        obs.scannerProbeError=probes;
        let canceled=false;
        try { await e.develop(image,settings,{...options,cancel:()=>true}); }
        catch(err) { canceled=err.name==='AbortError'; }
        if (!canceled) throw Error('Cancellation failed');
      }
      info.cases.push(obs);
    }
    if (input.timing) {
      const image=source(6000,4000),settings={stock:4,seed:417};
      info.photograph=[6000,4000];
      info.recipe=settings;
      info.method='One warm-up per size, followed by alternating ±0.1 EV. Starts with RGBA in the page, ends with RGBA GPU readback in the same page. Excludes decoding, display and encoding.';
      for (const [maxSize,count] of [[1200,20],[1600,20],[0,5]]) {
        const values=[];
        const developed=await e.develop(image,settings,{maxSize});
        for (let i=0;i<count;i++) {
          const a=t();
          await e.develop(image,{...settings,exposure:i%2 ? -.1 : .1},{maxSize});
          values.push(t()-a);
        }
        const sorted=values.slice().sort((a,b)=>a-b);
        info.timings.push({width:developed.width,height:developed.height,
          samples_ms:values,p50_ms:(sorted[Math.floor(count/2)]+sorted[Math.floor((count-1)/2)])/2,
          p95_ms:sorted[Math.ceil(.95*count)-1]});
      }
    }
  } finally {
    e.destroy();
  }
  return info;
}

async function main() {
  const server=http.createServer((req,res)=>{
    if (req.url==='/') return res.writeHead(200,{'Content-Type':'text/html'}).end('<title>Validation</title>');
    if (!/^\/(?:(?:engine|cpu)\/[a-z]+\.js|profiles\/[a-zA-Z0-9.-]+|film\.wasm)$/.test(req.url)) return res.writeHead(404).end();
    const file=req.url==='/film.wasm' ? path.resolve(root,process.env.BROWSER_WASM||'build/site/film.wasm') :
      path.join(root,req.url.startsWith('/profiles/')?'build/site':'web',req.url);
    if (!fs.existsSync(file)) return res.writeHead(404).end();
    res.setHeader('Content-Type',req.url.endsWith('.js')?'text/javascript':'application/octet-stream');
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true});
    const mobile=process.argv.includes('--mobile');
    const p=await browser.newPage(mobile ? {userAgent:'Silvercellar desktop validation Mobi',isMobile:true,
        viewport:{width:390,height:840},deviceScaleFactor:3} : {});
    await p.goto('http://127.0.0.1:'+server.address().port);
    const cases=JSON.parse(fs.readFileSync(path.join(root,'.cache/browser-extended.json'),'utf8'));
    const cpu=process.argv.includes('--cpu');
    const result=await p.evaluate(measure,{cases,cpu,timing:!cpu&&process.argv.includes('--timing')});
    result.mobileLayoutEmulation=mobile;
    const paths=['scripts/web_profiles.py','web/engine/profile.js','web/engine/tiles.js',
      'web/engine/tests/reference.py','web/engine/tests/validate.cjs','build/site/profiles/catalog.json',
      'silvercellar/physical/renderer.cu','silvercellar/engine.py','silvercellar/darkroom.py','silvercellar/scan.py',
      ...(cpu ? ['web/cpu/index.js','web/cpu/film.cpp'] : ['web/engine/index.js','web/engine/film.js'])];
    result.sha256={};
    for (const file of paths) {
      const contents=fs.readFileSync(path.join(root,file),'utf8').replace(/\r\n/g,'\n');
      result.sha256[file]=createHash('sha256').update(contents).digest('hex');
    }
    if (cpu) result.sha256['film.wasm']=createHash('sha256').update(
      fs.readFileSync(path.resolve(root,process.env.BROWSER_WASM||'build/site/film.wasm'))).digest('hex');
    console.table(result.cases);
    if (result.timings.length) console.table(result.timings.map(({samples_ms,...v})=>v));
    fs.writeFileSync(path.join(root,'.cache/browser-'+(cpu?'cpu':'gpu')+(mobile?'-mobile':'')+'.json'),JSON.stringify(result,null,2)+'\n');
    for (const test of result.cases) {
      assert(test.mean<.00001 && test.p99<.00005 && test.peak<.001,test.name);
      if (test.scannerProbeError) {
        assert(test.tiles>=2);
        assert(Math.max(...test.scannerProbeError)<.0001,'scanner probe');
      }
    }
  } finally {
    if (browser) await browser.close();
    server.close();
  }
}
main().catch(e=>{console.error(e);process.exitCode=1});

