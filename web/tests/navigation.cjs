// Real application UI in Edge. Measures animation frame delivery with an
// active pointer captured by #a, excluding browser compositor and scanout.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict'),fs=require('fs');
const site=process.env.SITE||'http://127.0.0.1:7142/';
async function trial(b,touch){
 const viewport=touch?{width:390,height:844}:{width:1440,height:920};
 const p=await b.newPage({viewport,deviceScaleFactor:touch?2:1,isMobile:touch,hasTouch:touch});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.goto(site+'?nosw');
 await p.waitForFunction(()=>!document.getElementById('export').disabled);
 await p.click('#strata');
 await p.waitForFunction(()=>+document.querySelector('#a .volume').style.opacity===1);
 await p.waitForTimeout(600);
 const pane=await p.locator('#a').boundingBox();
 const x=Math.round(pane.x+pane.width/2),y=Math.round(pane.y+pane.height/2);
 await p.mouse.move(x,y);await p.mouse.down();
 const res=await p.evaluate(async ({x,y})=>{
  const el=document.querySelector('#a'),volume=el.querySelector('.volume');
  const log=[],frames=210;let time,paint=0;
  const gl=volume.getContext('webgl2');
  const debug=gl.getExtension('WEBGL_debug_renderer_info');
  const adapter=debug&&gl.getParameter(debug.UNMASKED_RENDERER_WEBGL);
  // Count frames in which the WebGL renderer submitted instanced geometry.
  const orig=gl.drawElementsInstanced,arrays=gl.drawArraysInstanced;
  let submitted=false;
  gl.drawElementsInstanced=function(...args){submitted=true;return orig.apply(this,args);};
  gl.drawArraysInstanced=function(...args){submitted=true;return arrays.apply(this,args);};
  for(let i=0;i<=frames;i++){
    const now=await new Promise(r=>requestAnimationFrame(()=>r(performance.now())));
    if(i>30){log.push(+(now-time).toFixed(3));if(submitted)paint++;}
    submitted=false;time=now;
    el.dispatchEvent(new PointerEvent('pointermove',{pointerId:1,pointerType:'mouse',buttons:1,
        clientX:x+55*Math.sin(i*.067),clientY:y+36*Math.cos(i*.067),bubbles:true}));
  }
  return {adapter,log,paint,backend:document.querySelector('#device').textContent,volume:[volume.width,volume.height]};
 },{x,y});
 await p.mouse.up();await p.close();assert.deepEqual(errors,[]);
 const {log,paint,...rest}=res,seq=[...log].sort((a,b)=>a-b);
 const elapsed=log.reduce((a,b)=>a+b);
 const stats={viewport,emulatedTouchLayout:touch,...rest,count:log.length,submitted:paint,submittedPerSecond:+(paint*1000/elapsed).toFixed(2),
   p50_ms:seq[Math.floor(seq.length*.50)],p95_ms:seq[Math.ceil(seq.length*.95)-1],above16_67:log.filter(x=>x>1000/60).length};
 console.log(stats);assert.ok(paint>0);
 return {...stats,intervals_ms:log};
}
(async()=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
 try{
  const result={browser:browser.version(),note:'Headless Windows Edge. Animation callbacks and WebGL draw submissions, no hardware display or mobile device.',cases:[]};
  for(const touch of [false,true])result.cases.push(await trial(browser,touch));
  fs.writeFileSync('.cache/browser-navigation.json',JSON.stringify(result,null,2)+'\n');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
