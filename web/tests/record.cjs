// Run against a built Silvercellar site after installing playwright-core.
// node web/tests/record.cjs [--cpu]  (CPU selects the phone layout plus WASM)
const {chromium}=require('playwright-core');
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const mobile=process.argv.includes('--cpu');
const output=path.resolve('.cache/browser-record',mobile?'phone':'desktop');
fs.mkdirSync(output,{recursive:true});

// Compare interior patches of *each* recorded pane to a browser screenshot.
// This catches stale or cleared WebGL backbuffers and reversed stacking.
async function inspectStill(page,png){
  const expected=await page.locator('#views').screenshot();
  const result=await page.evaluate(async input=>{
    const images=await Promise.all(input.map(async b64=>{
      const image=await createImageBitmap(new Blob([Uint8Array.from(atob(b64),x=>x.charCodeAt(0))]));
      const el=document.createElement('canvas');el.width=image.width;el.height=image.height;
      const ctx=el.getContext('2d',{willReadFrequently:true});
      ctx.drawImage(image,0,0);image.close();
      return ctx;
    }));
    const stage=document.querySelector('#views').getBoundingClientRect();
    const panes=Array.from(document.querySelectorAll('.pane:not([hidden])')).map(pane=>{
      const p=pane.getBoundingClientRect();
      const wipe=document.getElementById('divider').offsetWidth>0;
      let cx=(p.x+p.width/2-stage.x)/stage.width,cy=(p.y+p.height/2-stage.y)/stage.height;
      // In Split the middle of a pane can fall entirely between
      // grains. Pick a textured patch from the expected screenshot alone.
      if(wipe){
        const expected=images[1],{width,height}=expected.canvas;
        let best=-1;
        for(const left of [.12,.25,.38])for(const y of [.2,.35,.5,.65,.8]){
          const x=pane.id==='a'?left:1-left;
          const patch=expected.getImageData(Math.round(x*width)-40,Math.round(y*height)-40,80,80).data;
          let sum=0,sum2=0;
          for(let i=1;i<patch.length;i+=4){sum+=patch[i];sum2+=patch[i]**2;}
          const value=sum2-sum**2/6400;
          if(value>best){best=value;cx=x;cy=y;}
        }
      }
      // Playwright rounds screenshot bounds outwards. Align by up to one
      // CSS pixel before comparing the pixels of a high-DPI screenshot.
      const data=images.map(ctx=>ctx.getImageData(Math.round(cx*ctx.canvas.width)-42,Math.round(cy*ctx.canvas.height)-42,84,84).data);
      let error=Infinity,sum=0,sum2=0;
      for(let y=-2;y<=2;y++)for(let x=-2;x<=2;x++){
        let diff=0;
        for(let r=2;r<82;r++)for(let col=2;col<82;col++){
          const i=4*(r*84+col),j=i+4*(y*84+x);
          if(!x&&!y){const value=data[0][i+1];sum+=value;sum2+=value**2;}
          for(let c=0;c<3;c++)diff+=Math.abs(data[0][i+c]-data[1][j+c]);
        }
        error=Math.min(error,diff);
      }
      return {meanError:error/(3*6400),variation:Math.sqrt(sum2/6400-(sum/6400)**2)};
    });
    const size=images.map(ctx=>[ctx.canvas.width,ctx.canvas.height]);
    return {panes,size};
  },[png,expected].map(b=>b.toString('base64')));
  for(const pane of result.panes){
    assert.ok(pane.variation>3,JSON.stringify(result));
    assert.ok(pane.meanError<5,JSON.stringify(result));
  }
  return result;
}

async function playback(page,bytes,mime){
  return page.evaluate(async ([encoded,mime])=>{
    const object=URL.createObjectURL(new Blob([Uint8Array.from(atob(encoded),x=>x.charCodeAt(0))],{type:mime}));
    const v=document.createElement('video');v.muted=true;v.playsInline=true;
    const c=document.createElement('canvas');c.width=128;c.height=72;
    const ctx=c.getContext('2d',{willReadFrequently:true});
    const samples=[];
    let timer;
    try{
      await new Promise((resolve,reject)=>{
        timer=setTimeout(()=>reject(Error('Video playback timed out')),45000);
        v.onerror=()=>reject(Error(v.error.message||'Video decode failed'));
        v.onended=resolve;
        function frame(){
          ctx.drawImage(v,0,0,128,72);
          const data=ctx.getImageData(0,0,128,72).data;
          let light=0;
          for(let i=1;i<data.length;i+=4)light+=data[i];
          samples.push(light/(128*72));
          v.requestVideoFrameCallback(frame);
        }
        v.requestVideoFrameCallback(frame);
        v.src=object;v.play().catch(reject);
      });
      return {width:v.videoWidth,height:v.videoHeight,frames:samples.length,
              min:Math.min(...samples),max:Math.max(...samples),elapsed:v.currentTime};
    }finally{
      clearTimeout(timer);v.removeAttribute('src');v.load();URL.revokeObjectURL(object);
    }
  },[bytes.toString('base64'),mime]);
}

(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true});
  const page=await browser.newPage(mobile?
    {viewport:{width:390,height:844},hasTouch:true,isMobile:true,deviceScaleFactor:2}:
    {viewport:{width:1280,height:850}});
  const site=new URL(process.env.SITE||'http://127.0.0.1:7142/');
  site.searchParams.set('nosw','1');
  if(mobile)site.searchParams.set('cpu','1');
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const menu=async name=>{
    await page.locator('#more').click();
    await page.getByRole('button',{name,exact:true}).click();
  };
  async function download(trigger,name){
    const [item]=await Promise.all([page.waitForEvent('download',{timeout:40000}),trigger()]);
    const ext=path.extname(item.suggestedFilename());
    const file=path.join(output,name+ext);
    await item.saveAs(file);
    return {ext,bytes:fs.readFileSync(file)};
  }
  try{
    await page.goto(site.href);
    await page.waitForFunction(()=>!document.querySelector('#export').disabled&&document.querySelector('#progress').hidden);
    const still=async name=>{
      const image=await download(()=>menu('Save view as PNG'),name);
      assert.equal(image.ext,'.png');
      const result=await inspectStill(page,image.bytes);
      assert.equal(result.panes.length,name==='photo'?1:2);
      console.log(name,JSON.stringify(result));
    };
    await still('photo');
    await page.locator('#compare').click();
    await page.waitForFunction(()=>document.querySelector('#progress').hidden&&!document.querySelector('#b').hidden);
    await still('original-pair');
    await page.click('#compare');
    await still('side-by-side');
    await page.click('#stockB');await page.locator('#content button.stock[data-key=hp5]').click();
    await page.waitForFunction(()=>document.querySelector('#progress').hidden);
    await menu('Record view');
    const stop=page.locator('#stopRecording');
    await stop.waitFor({state:'visible'});
    await page.waitForTimeout(420);
    await page.locator('#strata').click();
    await page.waitForFunction(()=>document.querySelector('#progress').hidden&&
      Array.from(document.querySelectorAll('.volume')).every(v=>+v.style.opacity>.999),null,{timeout:80000});
    await still('grains');
    const pane=await page.locator('#a').boundingBox();
    await page.mouse.move(pane.x+pane.width*.34,pane.y+pane.height/2);
    await page.mouse.down();
    await page.mouse.move(pane.x+pane.width*.63,pane.y+pane.height*.63,{steps:16});
    await page.mouse.up();
    await page.waitForTimeout(350);
    const video=await download(()=>stop.click(),'record');
    assert.ok(['.webm','.mp4'].includes(video.ext));assert.ok(video.bytes.length>5000);
    await stop.waitFor({state:'hidden'});
    const result=await playback(page,video.bytes,'video/'+video.ext.slice(1));
    console.log('playback',video.ext,video.bytes.length,JSON.stringify(result));
    assert.ok(result.frames>=4&&result.min>1&&result.max-result.min>2);
    assert.ok(result.elapsed>.5&&result.width%2===0&&result.height%2===0);
    await page.evaluate(()=>Object.defineProperty(window,'MediaRecorder',{value:undefined}));
    await menu('Record view');
    await page.locator('#notice').filter({hasText:'Video capture is unavailable'}).waitFor({state:'visible'});
    assert.ok(await stop.isHidden());assert.deepEqual(errors,[]);
  }catch(err){
    await page.screenshot({path:path.join(output,'failure.png')});
    console.error('Page errors:',errors,'Notice:',await page.locator('#notice').textContent());
    throw err;
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
