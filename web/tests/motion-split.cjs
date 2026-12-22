// SPDX-License-Identifier: GPL-3.0-only
// As in motion.cjs, point SITE at a local build and set NODE_PATH and PYTHON.
// A moving mark on each half and a timestamp gap reveal any drift or crop.
const fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const {chromium}=require('playwright-core');
const root=path.resolve(__dirname,'../..');
const site=process.env.SITE||'http://127.0.0.1:7142/';
const cpu=process.argv.includes('--cpu');
const dir=path.join(root,'.cache/motion-split'+(cpu?'-cpu':''));
fs.mkdirSync(dir,{recursive:true});
const python=process.env.PYTHON||path.join(root,'.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python');
const py=code=>execFileSync(python,['-c',code],{cwd:dir,stdio:'inherit'});

(async()=>{
  py(`
import av,numpy as np
from fractions import Fraction
with av.open('marks.mp4','w') as out:
    video=out.add_stream('libx264',rate=24)
    video.cctx.width=192;video.cctx.height=108;video.cctx.pix_fmt='yuv420p'
    # Tag PyAV's default RGB->YUV conversion explicitly as BT.601.
    video.cctx.colorspace=6
    audio=out.add_stream('aac',rate=48000)
    for i in range(31):
        p=np.empty((108,192,3),np.uint8)
        p[:]=(132,34,67) if i<13 else (47,126,20)
        for offset in [0,96]:
            p[:,offset+8+2*i:offset+20+2*i]=245
        f=av.VideoFrame.from_ndarray(p,format='rgb24')
        f.pts=i+int(i>16);f.time_base=Fraction(1,24)
        for pkt in video.encode(f):out.mux(pkt)
        a=av.AudioFrame.from_ndarray(np.zeros((2,2000),np.float32),format='fltp',layout='stereo')
        a.sample_rate=48000
        for pkt in audio.encode(a):out.mux(pkt)
    for stream in [audio,video]:
        for pkt in stream.encode():out.mux(pkt)
`);
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
  try{
    const page=await browser.newPage();
    const blank=site+'?motion-test'+(cpu?'&cpu':'');
    await page.route(blank,route=>route.fulfill({contentType:'text/html',body:'<input type="file">'}));
    await page.goto(blank);
    await page.setInputFiles('input',path.join(dir,'marks.mp4'));
    const download=page.waitForEvent('download',{timeout:180000});
    const backend=await page.evaluate(async cpu=>{
      const {displayRGB,catalog}=await import('./engine/profile.js');
      const {fresh,setKey,frameSeed,parseProject}=await import('./motion/timeline.js');
      const {checkpoint}=await import('./motion/checkpoints.js');
      const {Renderer,save}=await import('./ui/client.js');
      const worker=new Worker('./motion/processor.js'+(cpu?'?cpu':''),{type:'module'});
      const expect=(v,label)=>{if(!v)throw Error(label);};
      const restored=[];
      const task=(type,params={},pause=false)=>new Promise((resolve,reject)=>{
        worker.onerror=e=>reject(Error(e.message));
        worker.onmessage=({data})=>{
          if(data.type==='error')reject(Error(data.message));
          else if(data.type==='status'){
            if(pause&&data.done===25)worker.postMessage({type:'pause'});
            if(data.message.startsWith('Restored frames'))restored.push(data.done);
          }else resolve(data);
        };
        worker.postMessage({type,...params});
      });
      const book=await catalog();
      const file=document.querySelector('input').files[0];
      const {clip}=await task('index',{file,input:-1});
      const {thumbs}=clip;
      expect(thumbs.length===14&&thumbs[0].n===0&&thumbs.at(-1).n===30,'timeline coverage');
      expect(thumbs.every((t,i)=>t.width===96&&t.height===54&&t.data.length===96*54*4&&
        (i===0||thumbs[i-1].n<t.n)),'ordered thumbnails');
      expect(clip.cuts[1]===13,'shot boundary');
      const line=fresh({...book.defaults,seed:239,stock:book.stocks.findIndex(f=>f.key==='hp5')});
      setKey(line,0,line.base);setKey(line,30,{...line.base,exposure:.30});
      const small=await task('preview',{line,n:9,id:1,maxSize:96,split:true});
      expect(small.width===96&&small.height===54&&small.sourceData.length===small.data.length,'proxy split');
      // Consume a forward batch across a cut, jump back, then visit the
      // last frame. A paused seek must match each cached frame exactly.
      const order=[10,11,14,15,8,27,29,30],cached=[];
      for(const n of order)cached.push(await task('preview',{id:n,line,n,split:true,maxSize:96,playback:true}));
      for(const frame of cached.reverse()){
        const single=await task('preview',{id:frame.n,line,n:frame.n,split:true,maxSize:96});
        expect(single.data.every((x,i)=>x===frame.data[i])&&
          single.sourceData.every((x,i)=>x===frame.sourceData[i]),'playback matches seek at '+frame.n);
      }
      const n=22;
      const preview=await task('preview',{id:2,line,n,split:true,maxSize:0});
      const original=await task('preview',{id:3,line,n,original:true,maxSize:0});
      expect(preview.sourceData.every((x,i)=>x===original.data[i]),'source half matches original');
      const {settings,meterEV,image,id}=await task('inspect',{id:4,line,n});
      expect(id===4&&image.linear instanceof Float32Array&&image.linear.length===192*108*3,'native frame');
      expect(Math.abs(settings.exposure-.22)<1e-6&&settings.seed===frameSeed(239,n)&&
        meterEV===clip.levels[1]&&settings.format==='35mm','keyframe, shot meter and grain seed');
      expect(displayRGB(image.linear).every((x,i)=>x===original.data[i]),'native original');
      const renderer=new Renderer();
      const still=await renderer.run(image,settings,{meterEV});
      expect(still.data.every((x,i)=>Math.abs(x-preview.data[i])<=1),'same grade in still and movie');
      const sites=await renderer.run(image,settings,{meterEV,x:18000,y:10000,radius:12,stride:1},'sites');
      expect(sites.length>0&&sites.length%18===0,'inspectable grains');
      renderer.close();
      const options={line,split:true,recover:true,position:n};
      const paused=await task('export',options,true);
      const job=await checkpoint('job');
      expect(paused.completed===24&&job.project.split===true&&job.project.frame===n,'split checkpoint');
      const saved=parseProject(job.project,book);
      const movie=await task('export',{...options,line:saved});
      expect(restored[0]===24&&!(await checkpoint('job')),'resume split segment');
      save(movie.file,'comparison.mp4');
      worker.terminate();
      return preview.backend;
    },cpu);
    console.log('PASS',backend,'timeline, native inspection, keyframes, sites and checkpoint');
    await (await download).saveAs(path.join(dir,'comparison.mp4'));
  }finally{await browser.close();}
  py(`
import av,numpy as np
with av.open('marks.mp4') as src,av.open('comparison.mp4') as out:
    assert len(out.streams.video)==1 and len(out.streams.audio)==1
    assert (out.streams.video[0].cctx.width,out.streams.video[0].cctx.height)==(192,108)
    frames=list(out.decode(video=0)); originals=list(src.decode(video=0))
    assert len(frames)==len(originals)==31
    for i,(f,source) in enumerate(zip(frames,originals)):
        assert abs(f.time-source.time)<1e-6
        p=f.to_ndarray(format='rgb24').astype(float)
        s=source.to_ndarray(format='rgb24').astype(float)
        assert np.mean(abs(p[:,:90]-s[:,:90]))<6,(i,'source')
        assert p[:,95:97].mean()>220,(i,'divider')
        assert np.mean(abs(p[:,102:]-s[:,102:]))>15,(i,'film')
        for offset in [0,96]:
            y=p[:,offset+4:offset+92].mean(axis=(0,2))
            assert abs(np.argmax(np.convolve(y,np.ones(12),mode='valid'))+4-(8+i*2))<=2,(i,offset)
    print('PASS one video stream, same timestamps, aligned moving marks, center rule and audio')
`);
})().catch(e=>{console.error(e);process.exitCode=1;});
