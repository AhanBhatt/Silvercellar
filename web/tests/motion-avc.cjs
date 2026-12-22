// SPDX-License-Identifier: GPL-3.0-only
// Serve build/site and set SITE, NODE_PATH (playwright-core), PYTHON as needed.
// --hd exercises 1080p. --source serves the working tree codec JS over a previous build.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {chromium}=require('playwright-core');
const root=path.resolve(__dirname,'../..'),site=process.env.SITE||'http://127.0.0.1:7142/';
const python=process.env.PYTHON||path.join(root,'.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python');
const hd=process.argv.includes('--hd');
const dir=path.join(root,'.cache/motion-avc'+(hd?'-hd':''));
fs.mkdirSync(dir,{recursive:true});
const py=code=>execFileSync(python,['-c',code],{cwd:dir,stdio:'inherit'});

async function check({data:{file,url}}){
  try{
    const {browserAVC}=await import(url+'avc.js');
    const {init,openFile,analyze,decodeFrames,segment,assemble,micros}=await import(url+'codec.js');
    const {exportPlan}=await import(url+'timeline.js');
    await init();openFile(file);
    const clip=await analyze(file.name,-1,()=>{});
    const line={codec:5,output_curve:0,audio:true};
    const original=self.VideoEncoder;
    self.VideoEncoder=undefined;
    if(await browserAVC(clip))throw Error('Missing VideoEncoder reported as available.');
    const decoded=await decodeFrames(clip,0,1);
    const failure=await segment(clip,line,0,decoded.frames).then(()=>'',e=>e.message);
    if(!failure.includes('standard H.264'))throw Error('Missing software retry message.');
    self.VideoEncoder=original;
    const config=await browserAVC(clip);
    if(!config){postMessage({unsupported:true});return;}
    if(config.hardwareAcceleration!=='prefer-hardware'||config.avc.format!=='annexb'||config.bitrateMode!=='quantizer')
      throw Error('Wrong encoder configuration.');
    const files=[];
    for(const rate of [0,18]){
      const {timeline,indices}=exportPlan(clip,rate),parts=[];
      for(let i=0;i<timeline.pts.length;i+=5){
        const count=Math.min(5,timeline.pts.length-i);
        const ticks=indices&&Array.from(indices.slice(i,i+count));
        const selected=ticks&&[...new Set(ticks)];
        const {frames}=await decodeFrames(clip,selected?.[0]??i,selected?.length??count,undefined,selected);
        // A faint, known texture in a flat patch catches encoders that
        // smooth away the grain at the beginning of every short batch.
        let seed=123+i;
        for(const frame of frames)for(let j=0;j<clip.width*64*3;j+=3){
          seed=(Math.imul(seed,1664525)+1013904223)>>>0;
          frame[j]=frame[j+1]=frame[j+2]=32768+((seed>>>20)-2048);
        }
        const data=await segment(timeline,line,i,ticks?ticks.map(n=>frames[selected.indexOf(n)]):frames);
        parts.push({data,duration:(micros(timeline,i+count)-micros(timeline,i))/1e6});
      }
      files.push(await assemble(clip,line,parts));
    }
    postMessage({files});
  }catch(error){postMessage({error:error.message+' '+error.stack});}
}

(async()=>{
  py(`
import av,numpy as np
from fractions import Fraction
w,h=${hd?'1920,1080':'640,360'}
with av.open('clip.mp4','w') as out:
    v=out.add_stream('libx264',rate=30)
    v.cctx.width=w;v.cctx.height=h;v.cctx.pix_fmt='yuv420p';v.cctx.colorspace=1
    a=out.add_stream('aac',rate=48000)
    for i in range(16):
        p=np.full((h*3//2,w),128,np.uint8)
        p[:h]=32
        p[:h,16*i:16*i+24]=225
        f=av.VideoFrame.from_ndarray(p,format='yuv420p')
        f.pts=i+2*(i>=5);f.time_base=Fraction(1,30)
        for packet in v.encode(f):out.mux(packet)
    au=av.AudioFrame.from_ndarray(np.zeros((2,28800),np.float32),format='fltp',layout='stereo')
    au.sample_rate=48000
    for packet in a.encode(au):out.mux(packet)
    for stream in [v,a]:
        for packet in stream.encode():out.mux(packet)
`);
  const browser=await chromium.launch(process.env.BROWSER_PATH?{executablePath:process.env.BROWSER_PATH}:{channel:'msedge'});
  try{
    const page=await browser.newPage({serviceWorkers:'block'});
    const url=site+'?motion-avc';
    if(process.argv.includes('--source'))for(const file of ['avc.js','codec.js']){
      await page.context().route(site+'motion/'+file,r=>r.fulfill({path:path.join(root,'web/motion',file),contentType:'text/javascript'}));
    }
    await page.route(url,r=>r.fulfill({contentType:'text/html',body:'<input type="file">'}));
    await page.goto(url);
    await page.setInputFiles('input',path.join(dir,'clip.mp4'));
    const files=await page.evaluate(fn=>new Promise((resolve,reject)=>{
      const worker=new Worker(URL.createObjectURL(new Blob(['self.onmessage='+fn],{type:'text/javascript'})),{type:'module'});
      worker.onerror=e=>reject(Error(e.message));
      worker.onmessage=({data:{files,error,unsupported}})=>{
        if(error){reject(Error(error));return;}
        resolve(unsupported?[]:files.map(file=>URL.createObjectURL(file)));
      };
      worker.postMessage({file:document.querySelector('input').files[0],url:new URL('./motion/',location).href});
    }),check.toString());
    if(!files.length){console.log('SKIP browser AVC unavailable. Software retry message verified.');return;}
    assert.equal(files.length,2);
    for(const [i,href] of files.entries()){
      const download=page.waitForEvent('download');
      await page.evaluate(h=>{const a=document.createElement('a');a.href=h;a.download='result.mp4';a.click();},href);
      await (await download).saveAs(path.join(dir,'out'+i+'.mp4'));
    }
  }finally{await browser.close();}
  py(`
import av,numpy as np
with av.open('clip.mp4') as src:
    source=np.array([round(f.time*1e6) for f in src.decode(video=0)])
for i in range(2):
    with av.open(f'out{i}.mp4') as out:
        assert len(out.streams.video)==len(out.streams.audio)==1
        v=out.streams.video[0];a=out.streams.audio[0]
        assert v.cctx.name=='h264' and a.cctx.name=='aac'
        assert abs(v.duration*v.time_base-.6)<.00001
        assert abs(a.duration*a.time_base-.6)<.025
        frames=list(out.decode(video=0))
        assert len(frames)==(11 if i else 16)
        for n,f in enumerate(frames):
            assert (f.width,f.height)==(${hd?'1920,1080':'640,360'})
            assert f.format.name=='yuv420p' and f.color_trc==f.colorspace==f.color_primaries==f.color_range==1
            us=round(1e6*n/18) if i else source[n]
            assert abs(f.time*1e6-us)<1,(n,f.time,us)
            pixels=f.to_ndarray()
            assert pixels[:64].std()>2,('lost texture',n,pixels[:64].std())
            row=pixels[f.height//2]
            expected=16*(np.searchsorted(source,us,side='right')-1)
            assert abs(np.argmax(row>128)-expected)<=1,(n,expected)
            assert abs(float(row[-1])-32)<4
        print('PASS browser AVC',len(frames),'Rec.709 frames, timing, audio and moving marker')
`);
})().catch(e=>{console.error(e);process.exitCode=1;});
