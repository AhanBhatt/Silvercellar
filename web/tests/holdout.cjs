// Executed by python -m web.tests.holdout. Expose only the private production
// entry points needed by the experiment in an ephemeral loopback test server.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const root=path.resolve(__dirname,'../..'),site=path.join(root,'build/site');
const work=path.join(root,'.cache/film-transfer');
const frames=[13,17,18];
const server=http.createServer((req,res)=>{
  const file=req.url.slice(1);
  if(req.method!=='GET')return res.writeHead(405).end();
  if(!file) {
    res.writeHead(200,{'Content-Type':'text/html','Content-Security-Policy':"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'"});
    return res.end('<input type="file" multiple>');
  }
  if(!/^(ui|engine|raw|profiles)\/[\w.-]+\.(js|gz|json)$/.test(file))
    return res.writeHead(404).end();
  const name=path.join(site,file);
  if(!fs.existsSync(name))return res.writeHead(404).end();
  if(file.endsWith('.js')) {
    res.writeHead(200,{'Content-Type':'text/javascript'});
    const suffix=file==='ui/tools.js'?'\nexport {match,lockGroups,sample};\n':'';
    res.end(fs.readFileSync(name,'utf8')+suffix);
  } else fs.createReadStream(name).pipe(res);
});

async function fit(seed) {
  // Only one source and its own positive reference enter this context.
  const {match,lockGroups,sample}=await import('./ui/tools.js');
  const {createEngine,catalog,meter}=await import('./engine/index.js');
  const library=await catalog(),stock=library.stocks.findIndex(s=>s.key==='gold');
  const e=await createEngine();
  const [camera,scan]=document.querySelector('input').files;
  const current={blob:camera},settings={...library.defaults,stock,seed};
  const reference=await sample({blob:scan},448),digital=await sample(current,840);
  const groups=['Film','Print','Scanner','Development','Grain','Halation','Diffusion'];
  const locked=new Set(groups.flatMap(name=>lockGroups[name]));
  const api={catalog:library,settings,current,meterEV:meter(digital),
             render:(input,s,options)=>e.develop(input,s,options)};
  const {ranked,aligned,skipped}=await match(api,reference,locked,false,()=>{},{},()=>{});
  if(ranked.length!==3||skipped)throw Error('Incomplete reference search');
  const {recipe}=ranked[0];
  for(const key of Object.keys(recipe)){
    if(!['exposure','wb','balance','contrast','calibration'].includes(key)
       &&JSON.stringify(recipe[key])!==JSON.stringify(settings[key]))throw Error('Unlocked '+key);
  }
  return {aligned,seed,meterEV:api.meterEV,groups,recipe,score:ranked.map(item=>item.score),
          filmProfileSha256:library.profiles[library.stocks[stock].profile].sha256,
          adapter:e.info?.vendor,architecture:e.info?.architecture};
}

async function develop({fits,seed}) {
  // No reference scan is accessible to the renderer during transfer.
  const {sample}=await import('./ui/tools.js');
  const {createEngine,catalog}=await import('./engine/index.js');
  const library=await catalog(),stock=library.stocks.findIndex(s=>s.key==='gold');
  const digital=await sample({blob:document.querySelector('input').files[0]},840);
  const e=await createEngine(),outputs={};
  const recipes={stock:{...library.defaults,stock,seed}};
  for(const [number,{recipe}] of Object.entries(fits)){
    recipes['recipe-'+number]={...recipe,seed};
    recipes['exposure-'+number]={...recipes.stock,exposure:recipe.exposure};
    recipes['plain-'+number]={...recipe,seed,calibration:[]};
  }
  for(const [name,recipe] of Object.entries(recipes)){
    const {data,width,height}=await e.develop(digital,recipe);
    const output=document.createElement('canvas');
    output.width=width; output.height=height;
    output.getContext('2d').putImageData(new ImageData(data,width,height),0,0);
    outputs[name]=output.toDataURL('image/png').split(',')[1];
  }
  return outputs;
}

(async()=>{
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const origin='http://127.0.0.1:'+server.address().port+'/';
  const browser=await chromium.launch({channel:process.env.BROWSER || 'msedge'});
  const fits={},exposed=[];
  async function fresh(files,fn,arg) {
    const page=await browser.newPage();
    page.on('request',req=>{
      if(req.method()!=='GET'||!req.url().startsWith(origin))exposed.push(req.url());
    });
    await page.goto(origin);
    await page.locator('input').setInputFiles(files.map(f=>path.join(work,f+'.png')));
    try {return await page.evaluate(fn,arg);} finally {await page.close();}
  }
  try {
    for(const id of frames) {
      console.log('Fitting',id);
      fits[id]=await fresh(['camera-'+id,'scan-'+id],fit,4100+id);
    }
    fs.writeFileSync(path.join(work,'fits.json'),JSON.stringify({version:browser.version(),fits},null,2));
    for(const id of frames) {
      console.log('Testing',id);
      const images=await fresh(['camera-'+id],develop,{fits,seed:4100+id});
      for (const [key,b64] of Object.entries(images))
        fs.writeFileSync(path.join(work,key+'-'+id+'.png'),Buffer.from(b64,'base64'));
    }
    assert.deepEqual(exposed,[]);
  } finally {await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;}).finally(()=>server.close());
