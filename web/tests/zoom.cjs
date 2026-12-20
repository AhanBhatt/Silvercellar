// SPDX-License-Identifier: GPL-3.0-only
// A 6-pixel grating is above the Nyquist limit of the mobile overview.
// Pinch just short of 1:1 and verify both the aperture render and the painted image.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const site=process.env.SITE||'http://127.0.0.1:7142/',cpu=process.argv.includes('--cpu');

function chart(){
  const c=document.createElement('canvas');c.width=2400;c.height=3200;
  const ctx=c.getContext('2d');
  ctx.fillStyle='#ddd';ctx.fillRect(0,0,c.width,c.height);ctx.fillStyle='#333';
  for(let x=0;x<c.width;x+=6)ctx.fillRect(x,0,3,c.height);
  return c.toDataURL().split(',')[1];
}
// Observe completed worker requests. The progress bar can hide between renders.
function observe(){
  window.prints=[];
  const send=Worker.prototype.postMessage;
  Worker.prototype.postMessage=function(msg,...args){
    if(msg.type==='preview'||msg.opts?.region){
      const receive=({data:{id,result:r,error}})=>{
        if(id!==msg.id||!r&&!error)return;
        this.removeEventListener('message',receive);
        if(r?.sourceWidth===2400){
          prints.push({type:msg.type,pitch:r.pitch,sourcePitch:r.frameWidth/r.sourceWidth,stock:msg.settings.stock});
          if(msg.opts.region&&!msg.opts.viewport)window.nativeTile=r;
        }
      };
      this.addEventListener('message',receive);
    }
    return send.call(this,msg,...args);
  };
}

// Aura's 34 µm diffusion nearly erases the 60 µm stripe period. Its
// developed grain still has to land pixel for pixel on the 1:1 canvas.
function nativePainted(){
  const c=document.querySelector('#a .photo'),tile=window.nativeTile;
  if(!tile||tile.width!==c.width||tile.height!==c.height)return false;
  const x=Math.floor(c.width/2)-96,y=Math.floor(c.height/2)-50;
  const painted=c.getContext('2d').getImageData(x,y,192,100).data;
  let lo=255,hi=0;
  for(let j=0;j<100;j++)for(let i=0;i<192;i++){
    const a=(j*192+i)*4,b=((y+j)*tile.width+x+i)*4;
    for(let k=0;k<4;k++)if(painted[a+k]!==tile.data[b+k])return false;
    lo=Math.min(lo,painted[a+1]);hi=Math.max(hi,painted[a+1]);
  }
  return hi-lo>5;
}
function resolved({period,min}){
  // Average rows to reject grain, then measure only the target spatial frequency.
  const c=document.querySelector('#a .photo'),n=192;
  const data=c.getContext('2d').getImageData(c.width/2-n/2,c.height/2-50,n,100).data;
  let cos=0,sin=0;
  for(let x=0;x<n;x++){
    let v=0;
    for(let y=0;y<100;y++)v+=data[4*(x+y*n)+1]-128;
    const phase=2*Math.PI*x/period;
    cos+=v*Math.cos(phase);sin+=v*Math.sin(phase);
  }
  const amplitude=2*Math.hypot(cos,sin)/(n*100);
  return amplitude>min&&amplitude;
}

// A reduced viewport should develop the same grain field as the corresponding
// crop of a complete print on that lattice, including across CPU tile edges.
async function checkCrop({cpu,stock}){
  const {plan,createEngine}=await import('./engine/index.js');
  const engine=cpu?await (await import('./cpu/index.js')).createCPU():await createEngine();
  const width=1536,height=1024,data=new Uint8ClampedArray(width*height*4);
  for(let y=0,i=0;y<height;y++)for(let x=0;x<width;x++,i+=4){
    data[i]=x%256;data[i+1]=y%256;data[i+2]=(x+3*y)%256;data[i+3]=255;
  }
  const src={width,height,data},settings={stock,format:'35mm',seed:725};
  const full=await plan(src,settings,{meterEV:0});
  const pitch=full.framePitch*2,x=82,y=147;
  const region={width:581,height:131,x:(x+581/2)*pitch,y:(y+131/2)*pitch,pitch};
  const opts={region,meterEV:0,viewport:true};
  const reduced=await plan(src,settings,opts);
  const probe=await plan(src,settings,{region,meterEV:0});
  const part=await engine.develop(src,settings,opts);
  const print=await engine.develop(src,settings,{maxSize:width/2,meterEV:0});
  let peak=0,total=0;
  for(let j=0;j<part.height;j++)for(let k=0;k<4*part.width;k++){
    const diff=Math.abs(part.data[j*part.width*4+k]-print.data[((j+y)*print.width+x)*4+k]);
    peak=Math.max(peak,diff);total+=diff;
  }
  engine.destroy();
  return {sampled:reduced.sampledWidth,probe:probe.sampledWidth,peak,mean:total/(part.width*part.height*3)};
}
async function exercise(p,driver,errors,stock){
  const canvas=p.locator('#a .photo');
  const fitted=()=>canvas.evaluate(c=>c.toDataURL());
  const rows=await canvas.evaluate(c=>{
    // Count the photograph's physical display rows, excluding the margins.
    const data=c.getContext('2d').getImageData(c.width/2,0,1,c.height).data;
    let n=0;
    for(let i=3;i<data.length;i+=4)if(data[i]>127)n++;
    return n;
  });
  assert.ok(rows>0);
  const fit=await fitted(),preview=await p.evaluate(()=>prints[0]);
  assert.equal(preview.stock,stock);
  const pane=await p.locator('#a').boundingBox(),x=pane.x+pane.width/2,y=pane.y+pane.height/2;
  const touch=(type,d)=>driver.send('Input.dispatchTouchEvent',{type,touchPoints:d?[{x:x-d,y,id:0},{x:x+d,y,id:1}]:[]});
  const pinch=async(start,...steps)=>{
    await touch('touchStart',start);
    for(const d of steps)await touch('touchMove',d);
    await touch('touchEnd');
    // Wait for an aperture at display scale (or the bounded CPU equivalent),
    // not the first lower-resolution pass painted while pinching.
    const target=preview.sourcePitch*3200/rows*40/steps.at(-1);
    const maxPitch=Math.min(preview.pitch,target*(cpu?1.5:1.02));
    await p.waitForFunction(limit=>{
      const r=prints.at(-1);
      return r.type==='develop'&&r.pitch<limit&&document.querySelector('#progress').hidden;
    },maxPitch);
  };
  await pinch(40,47,54);
  await p.waitForSelector('#views:not(.fitted)');
  await pinch(54,76,94,108);
  const period=6*rows/3200*(108/40);
  // Portrait 400 resolves these stripes. A stretched overview aliases the
  // same frequency with amplitude below 20.
  if(stock===4)await p.waitForFunction(resolved,{period,min:28});
  await p.tap('#one');
  await p.waitForFunction(()=>prints.some(r=>r.pitch===r.sourcePitch)&&document.querySelector('#progress').hidden);
  if(stock===4)await p.waitForFunction(resolved,{period:6,min:80});
  await p.waitForFunction(nativePainted);
  await p.tap('#fit');
  await p.waitForSelector('#views.fitted');
  assert.ok(await fitted()===fit,'a detail region must not cover the fitted print');
  assert.equal(await p.innerText('#device'),cpu?'WebAssembly':'WebGPU');
  assert.deepEqual(errors,[]);
  console.log('PASS',await p.innerText('#device'),await p.innerText('#stock strong'),'1.35× detail, 2.7×, 1:1 pixels and fit',await p.evaluate(()=>prints));
}
(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
  try{
    const p=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:3,hasTouch:true,isMobile:true});
    const driver=await p.context().newCDPSession(p),errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.addInitScript(observe);
    await p.goto(site+'?nosw'+(cpu?'&cpu':''));
    await p.waitForFunction(()=>!document.querySelector('#export').disabled);
    await p.setInputFiles('#file',{name:'grating.png',mimeType:'image/png',buffer:Buffer.from(await p.evaluate(chart),'base64')});
    await p.waitForFunction(()=>prints.length&&!document.querySelector('#export').disabled&&document.querySelector('#a .photo').width>1);
    await p.evaluate(()=>{prints.length=0;});
    await p.tap('#stock');await p.tap('#content button.stock[data-key=ember]');
    await p.waitForFunction(()=>prints.length&&document.querySelector('#progress').hidden);
    await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await exercise(p,driver,errors,54);
    await p.evaluate(()=>{prints.length=0;window.nativeTile=null;});
    await p.tap('#stock');await p.tap('#content button.stock[data-key=portra]');
    await p.waitForFunction(()=>prints.length&&document.querySelector('#progress').hidden);
    await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await exercise(p,driver,errors,4);
    await p.goto(site+'mark.svg');
    for(const stock of [54,4]){
      const check=await p.evaluate(checkCrop,{cpu,stock});
      console.log('Aligned crop',stock,check);
      assert.equal(check.sampled,768);
      assert.equal(check.probe,1536);
      assert.ok(check.peak<=1&&check.mean<.01);
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
