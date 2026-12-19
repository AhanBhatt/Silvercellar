// UI coalescing regression. Run ui-latency.py first to build the 48 MP input.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict'),fs=require('fs');
(async()=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:920}});
  await page.addInitScript(()=>{
    const canvas=CanvasRenderingContext2D.prototype,put=canvas.putImageData;
    canvas.putImageData=function(image,...args){
      if(image.width===1500)window.preview=image.data;
      return put.call(this,image,...args);
    };
  });
  await page.goto((process.env.SITE||'http://127.0.0.1:7142/')+'?nosw');
  const idle=()=>page.waitForFunction(()=>!document.getElementById('export').disabled&&document.getElementById('progress').hidden);
  await idle();await page.setInputFiles('#file','.cache/browser-latency/48.jpg');await idle();
  const result=await page.evaluate(async()=>{
   const $=id=>document.getElementById(id),canvas=document.querySelector('#a .photo'),ctx=canvas.getContext('2d');
   const next=()=>new Promise(requestAnimationFrame);
   const settle=async()=>{while(!$('progress').hidden)await next();await next();await next();};
   const input=$('track-exposure');
   function set(n){input.value=String(n);input.dispatchEvent(new Event('input',{bubbles:true}));}
   const read=()=>ctx.getImageData(0,0,canvas.width,canvas.height).data;
   await settle();const firstData=window.preview,base=read(),draw=ctx.drawImage,times=[];
   ctx.drawImage=function(...args){const r=draw.apply(this,args);times.push(performance.now());return r;};
   const single=[];
   for(let i=0;i<8;i++){
     const start=performance.now(),mark=times.length;
     set(i%2?-.15:.15);await settle();
     if(times.length===mark)throw Error('Missing settled preview.');
     single.push(+(times[mark]-start).toFixed(2));
   }
   times.length=0;const start=performance.now();
   for(let i=0;i<90;i++){set(-1+i*.025);await next();}
   const previews=times.length;
   set(.70);const stop=performance.now();await settle();
   const last=read(),finalData=window.preview;
   const output={backend:$('device').innerText,dimensions:$('dimensions').innerText,
      soloInputToCanvasMs:single,inputs:90,previewsDuringDrag:previews,durationMs:+(stop-start).toFixed(1),
      finalInputToLastDrawMs:+(times.at(-1)-stop).toFixed(1)};
   set(0);await settle();const reset=read(),resetData=window.preview;
   set(.70);await settle();const replay=read(),replayData=window.preview;
   const d=reset.map((v,i)=>Math.abs(v-base[i]));
   const scaledReset={peak:d.reduce((a,b)=>Math.max(a,b),0),count:d.reduce((a,b)=>a+(b>0),0)};
   return {...output,scaledReset,changed:last.some((v,k)=>v!==base[k]),reset:resetData.every((v,k)=>v===firstData[k]),
    replayed:finalData.every((v,k)=>v===replayData[k]),scaledReplay:last.every((v,k)=>v===replay[k])};
  });
  console.log(result);
  assert.ok(result.changed&&result.reset&&result.replayed&&result.previewsDuringDrag>2&&result.scaledReset.peak<=1);
  fs.writeFileSync('.cache/browser-latency/drag.json',JSON.stringify(result,null,2)+'\n');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
