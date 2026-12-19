// Run reference.py first. Usage documented in docs/BROWSER.md
const {chromium}=require("playwright-core"),fs=require("fs"),assert=require("node:assert");
(async()=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true});
 try{
  const p=await browser.newPage();
  const gpu=process.argv.includes('--gpu');
  p.on('console',m=>{if(m.type()==='error') console.error(m.text().slice(0,300));});
  await p.goto((process.env.SITE||'http://127.0.0.1:7142/')+'mark.svg');
  const refs=JSON.parse(fs.readFileSync('.cache/browser-oracle.json','utf8'));
  const result=await p.evaluate(async ({refs,gpu})=>{
    const e=gpu?await (await import('./engine/index.js')).createEngine():await (await import('./cpu/index.js')).createCPU();
    const data=new Uint8ClampedArray(384*272*4);
    for(let y=0,k=0;y<272;y++)for(let x=0;x<384;x++,k+=4)data.set([x%256,y%256,(31*x+3*y)%256,255],k);
    const source={width:384,height:272,data},rows=[];
    for(const r of refs){
      const image=await e.develop(source,r.settings,{meterEV:0,region:r.region});
      const sites=await e.sites({x:r.region.x,y:r.region.y,radius:16});
      const u=new Uint32Array(sites.buffer,sites.byteOffset,sites.length);
      const ids=new Map(r.sites.map(s=>[[s[8],s[14],s[15]].join(','),s]));
      let peak=0,mae=0,missing=0,wrongState=0,logH=0,density=0;
      r.rgb.forEach((v,i)=>{const err=Math.abs(v-image.data[i+Math.floor(i/3)]);peak=Math.max(err,peak);mae+=err;});
      for(let i=0;i<sites.length;i+=18){
        const id=[sites[i+8],sites[i+14],sites[i+15]].join(','),s=ids.get(id);
        if(!s||u[i+16]!==s[16]){missing++;continue;}
        ids.delete(id);
        if(s[9]!==sites[i+9])wrongState++;
        logH=Math.max(logH,Math.abs(s[10]-sites[i+10]));
        density=Math.max(density,Math.abs(s[12]-sites[i+12]));
      }
      rows.push({stock:r.name,sites:r.sites.length,peak,mae:mae/r.rgb.length,missing:missing+ids.size,wrongState,logH,density});
    }
    return {backend:e.backend,browser:navigator.userAgent,rows};
  },{refs,gpu});
  const sums={};
  for(const k of ['sites','missing','wrongState']) sums[k]=result.rows.reduce((a,r)=>a+r[k],0);
  for(const k of ['peak','mae','logH','density']) sums[k]=Math.max(...result.rows.map(r=>r[k]));
  console.log(result.backend,sums);
  fs.writeFileSync('.cache/parity-'+(gpu?'gpu':'cpu')+'.json',JSON.stringify({...result,sums},null,2)+'\n');
  assert.equal(result.rows.length,53);assert.equal(sums.missing,0);assert.equal(sums.wrongState,0);
  assert(sums.peak<=1 && sums.mae<.05&&sums.logH<.001&&sums.density<.001);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
