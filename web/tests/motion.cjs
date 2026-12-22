// SPDX-License-Identifier: GPL-3.0-only
// Serve build/site and set SITE, NODE_PATH (playwright-core), PYTHON as needed.
// All footage is synthesized here. Verify the downloaded files with PyAV.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {chromium}=require('playwright-core');
const root=path.resolve(__dirname,'../..');
const python=process.env.PYTHON||path.join(root,'.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python');
const phone=process.argv.includes('--phone');
const cpu=process.argv.includes('--cpu');
const failure=process.argv.includes('--failure');
const refused=process.argv.includes('--encoder-error');
const dir=path.join(root,'.cache/motion-test'+(phone?'-phone':'')+(cpu?'-cpu':'')+(failure?'-failure':''));
const site=process.env.SITE||'http://127.0.0.1:7142/';
const py=(code,...args)=>execFileSync(python,['-c',code,...args],{cwd:dir,stdio:'inherit'});

async function test(p){
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(180000);
  const button=name=>p.locator('.motion').getByRole('button',{name,exact:true});
  const select=(field,value)=>p.locator('.motion select[aria-label="'+field+'"]').selectOption(String(value));
  const input=name=>p.locator('.motion input[type=file]').setInputFiles(path.join(dir,name));
  const waitFor=message=>p.waitForFunction(m=>document.querySelector('.motion [role=status]').textContent.includes(m),message);
  async function get(name,target){
    const [file]=await Promise.all([p.waitForEvent('download'),button(name).click()]);
    await file.saveAs(path.join(dir,target));
  }
  if(refused){
    await p.context().route('**/motion/processor.js',async route=>{
      const response=await route.fetch();
      await route.fulfill({response,body:await response.text()+`
        self.VideoEncoder=class{
          static async isConfigSupported(config){return {supported:true,config};}
          constructor(){throw Error('Encoder unavailable after capability check');}
        };`});
    });
  }
  if(failure){
    // A healthy photo worker must not hide loss of the separate Motion device.
    await p.context().route('**/motion/processor.js',async route=>{
      const response=await route.fetch();
      await route.fulfill({response,body:await response.text()+`
        const send=self.postMessage.bind(self),submit=GPUQueue.prototype.submit;
        let faults=0;
        self.postMessage=(msg,...args)=>{
          if(msg.done===3&&msg.phase==='film')faults=2;
          send(msg,...args);
        };
        GPUQueue.prototype.submit=function(...args){
          if(faults>0){faults--;throw Error('Simulated allocation failure');}
          return submit.apply(this,args);
        };`});
    });
  }
  await p.goto(site+'?nosw'+(cpu?'&cpu':''));
  await p.waitForSelector('#export:enabled');
  await p.click('#motion');
  await input('source.mp4');await waitFor('Editing the entire clip.');
  const encoder=p.locator('.motion select[aria-label="Encoder"]');
  const supported=await encoder.locator('option[value="5"]').count();
  assert.equal(await encoder.inputValue(),supported?'5':'0');
  if(refused){
    assert.ok(supported);
    await get('Export video','retry.mp4');
    assert.equal(await encoder.inputValue(),'0');
    py("import av; assert len(list(av.open('retry.mp4').decode(video=0)))==29");
    console.log('PASS automatic fallback when the selected browser encoder cannot open');
    return;
  }
  await select('Encoder',0); // Standard H.264 supports checkpoints.
  const chip=p.locator('.moChip');
  assert.equal(await chip.isVisible(),!phone);
  if(cpu)assert.equal(await chip.innerText(),'CPU · Film');
  if(failure){
    assert.equal(await chip.innerText(),'GPU · Film');
    await get('Export video','fallback.mp4');
    assert.equal(await chip.innerText(),'GPU 3 · CPU 26');
    assert.equal(await chip.getAttribute('data-state'),'mixed');
    await button('Motion processor details').click();
    assert.match(await p.locator('#moDeviceDetails').innerText(),/Simulated allocation failure/);
    await button('Retry GPU').click();
    await p.waitForFunction(()=>document.querySelector('.moChip').innerText==='GPU · Film',null,{timeout:15000});
    assert.deepEqual(errors,[]);
    console.log('PASS Motion GPU failure, CPU fallback, completed film counts and retry');
    return;
  }
  assert.match(await p.locator('.motionStage output').textContent(),/Shot 1 \/ 2/);
  await button('Add key').click();
  await button('Next shot').click();
  await button('Film library').click();
  await p.locator('#motionFilms .stock[data-key="night"]').click();
  await waitFor('Keyframes on');
  await get('Save project','keys.scmotion');
  const project=JSON.parse(fs.readFileSync(path.join(dir,'keys.scmotion')));
  assert.deepEqual(project.timeline.keys.map(k=>k[0]),[0,11]);
  await input('keys.scmotion');await waitFor('Select the matching source');
  await input('source.mp4');await waitFor('Keyframes on');
  assert.equal(await encoder.inputValue(),'0');
  assert.match(await p.locator('.motionStage output').textContent(),/Frame 12 \/ 29/);
  await p.getByLabel('Keep export checkpoints on this device').check();
  // Capture rendered text while frames are developing. The last progress
  // message is replaced by the encoding and completion notices.
  await p.evaluate(()=>{
    const status=document.querySelector('.moStatus');
    window.exportProgress=[];
    new MutationObserver(()=>{
      if(status.textContent.startsWith('Developing frame ')){
        window.exportProgress.push({text:status.innerText,landscape:innerWidth>innerHeight});
      }
    }).observe(status,{childList:true});
  });
  // Pause during the second segment so recovery can reuse the first.
  await p.evaluate(()=>{
    const status=document.querySelector('.motion [role=status]');
    const observer=new MutationObserver(()=>{
      if(!status.textContent.includes('frame 25 of'))return;
      observer.disconnect();
      Array.from(document.querySelectorAll('.motion button')).find(b=>b.textContent==='Pause'&&!b.hidden).click();
    });
    observer.observe(status,{childList:true});
  });
  await button('Export video').click();
  await waitFor('24 frames saved');
  if(phone)await p.setViewportSize({width:844,height:390});
  await button('Resume export').click();await waitFor('Select the matching source');
  const [file]=await Promise.all([p.waitForEvent('download'),input('source.mp4')]);
  await file.saveAs(path.join(dir,'print0.mp4'));
  const progress=await p.evaluate(()=>window.exportProgress);
  assert.ok(progress.some(s=>s.landscape&&s.text.includes('frame 29 of 29')));
  if(phone)assert.ok(progress.some(s=>!s.landscape));
  for(const {text} of progress){
    if(phone)assert.match(text,/^Developing frame \d+ of 29$/);
    else assert.match(text,/^Developing frame \d+ of 29 · (WebGPU|WebAssembly|CPU · Software WebGPU)$/);
  }
  assert.equal(await chip.isVisible(),!phone);
  if(!phone){
    const gpu=progress.slice(-5).filter(s=>s.text.endsWith(' · WebGPU')).length;
    if(cpu)assert.equal(gpu,0);
    assert.equal(await chip.innerText(),'GPU '+gpu+' · CPU '+(5-gpu));
    await button('Motion processor details').click();
    const details=p.locator('#moDeviceDetails');
    assert.match(await details.innerText(),/CPU · H.264/);
    assert.match(await details.innerText(),/Restored 24/);
    await p.keyboard.press('Escape');
    assert.ok(await details.isHidden());
  }
  console.log('PASS',phone?'phone portrait and landscape':'desktop','export progress and resume');
  for(const codec of [0,1,2]){
    if(codec!==0){
      await select('Encoder',codec);await select('Output transfer',codec===1?3:4);
      await get('Export video','print'+codec+'.mp4');
    }
    py(`
import av,sys,numpy as np
i=int(sys.argv[1])
with av.open('source.mp4') as original:
    expected=[f.time for f in original.decode(video=0)]
with av.open(f'print{i}.mp4') as out:
    cc=out.streams.video[0].cctx
    assert cc.name==['h264','hevc','prores'][i],cc.name
    assert cc.pix_fmt==['yuv420p','yuv420p10le','yuv422p10le'][i],cc.pix_fmt
    assert (cc.width,cc.height)==(132,74)
    assert out.streams.audio[0].cctx.name=='aac'
    frames=list(out.decode(video=0))
    assert len(frames)==len(expected)
    assert all(f.color_trc==[1,16,18][i] for f in frames)
    assert max(abs(f.time-t) for f,t in zip(frames,expected)) < 1e-6
    print('PASS',cc.name,cc.pix_fmt,'video and audio, 29 variable-timestamp frames')
`,String(codec));
  }
  assert.deepEqual(errors,[]);
}

(async()=>{
  fs.mkdirSync(dir,{recursive:true});
  py(`
import av,numpy as np
from fractions import Fraction
with av.open('source.mp4','w') as out:
    v=out.add_stream('libx264',rate=24)
    v.cctx.width=132; v.cctx.height=74; v.cctx.pix_fmt='yuv420p'
    a=out.add_stream('aac',rate=48000)
    for i in range(29):
        p=np.zeros((74,132,3),np.uint8)
        p[:]=(60,110,20) if i<11 else (255,3,96)
        p[:,10+i:28+i]=255 if i<11 else 0
        f=av.VideoFrame.from_ndarray(p,format='rgb24')
        f.pts=i+int(i>17); f.time_base=Fraction(1,24)
        for pk in v.encode(f):out.mux(pk)
        au=av.AudioFrame.from_ndarray(np.zeros((2,2000),np.float32),format='fltp',layout='stereo')
        au.sample_rate=48000
        for pk in a.encode(au):out.mux(pk)
    for pk in v.encode():out.mux(pk)
    for pk in a.encode():out.mux(pk)
`);
  const b=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
  const p=await b.newPage({viewport:phone?{width:390,height:844}:{width:1200,height:900},
    hasTouch:phone,isMobile:phone});
  try{await test(p);}
  catch(e){console.error(await p.locator('.motion [role=status]').textContent({timeout:500}).catch(()=>''));throw e;}
  finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
