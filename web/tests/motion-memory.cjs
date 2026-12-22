// SPDX-License-Identifier: GPL-3.0-only
// Run against SITE as in motion.cjs. Use --webkit --hd for a silent 1080p
// MOV matching the mobile failure. Isolate codec memory from grading time
// by passing each batch of decoded RGB48 frames straight to the encoder.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {chromium,webkit}=require('playwright-core');
const root=path.resolve(__dirname,'../..'),site=process.env.SITE||'http://127.0.0.1:7142/';
const python=process.env.PYTHON||path.join(root,'.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python');
const hd=process.argv.includes('--hd'),useWebKit=process.argv.includes('--webkit');
const dir=path.join(root,'.cache/motion-memory'+(useWebKit?'-webkit':'')+(hd?'-hd':''));
fs.mkdirSync(dir,{recursive:true});
const py=code=>execFileSync(python,['-c',code],{cwd:dir,stdio:'inherit'});

async function check({data:{file,url}}){
  try{
    const {init,openFile,analyze,decodeFrames,segment,assemble,micros}=await import(url);
    await init();openFile(file);
    const clip=await analyze(file.name,-1,()=>{});
    const line={codec:0,output_curve:0,audio:false},parts=[];
    for(let i=0;i<clip.pts.length;i+=2){
      const {frames}=await decodeFrames(clip,i,2);
      const data=await segment(clip,line,i,frames);
      parts.push({data,duration:(micros(clip,i+2)-micros(clip,i))/1e6});
    }
    postMessage({output:await assemble(clip,line,parts)});
  }catch(error){postMessage({error:error.message});}
}

(async()=>{
  py(`
import av,numpy as np
from fractions import Fraction
w,h=${hd?'1920,1080':'192,108'}
with av.open('clip.mov','w') as out:
    v=out.add_stream('libx264',rate=Fraction(30000,1001))
    v.cctx.width=w;v.cctx.height=h;v.cctx.pix_fmt='yuv420p';v.cctx.gop_size=12
    v.cctx.colorspace=v.cctx.color_trc=v.cctx.color_primaries=1
    for i in range(426):
        p=np.full((h*3//2,w),128,np.uint8)
        p[:h]=32
        x=i%(w-16)
        p[:h,x:x+16]=225
        f=av.VideoFrame.from_ndarray(p,format='yuv420p')
        f.pts=i
        for packet in v.encode(f):out.mux(packet)
    for packet in v.encode():out.mux(packet)
`);
  const browser=await (useWebKit?webkit.launch():chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'}));
  try{
    const page=await browser.newPage();
    let loads=0;
    page.on('request',r=>{if(r.url().endsWith('/motion/ffmpeg-core.wasm'))loads++;});
    const url=site+'?motion-memory';
    await page.route(url,r=>r.fulfill({contentType:'text/html',body:'<input type="file">'}));
    await page.goto(url);
    await page.setInputFiles('input',path.join(dir,'clip.mov'));
    const download=page.waitForEvent('download',{timeout:600000});
    await page.evaluate(fn=>new Promise((resolve,reject)=>{
      const worker=new Worker(URL.createObjectURL(new Blob(['self.onmessage='+fn],{type:'text/javascript'})),{type:'module'});
      worker.onerror=e=>reject(Error(e.message));
      worker.onmessage=({data:{output,error}})=>{
        if(error){reject(Error(error));return;}
        const a=document.createElement('a');
        a.href=URL.createObjectURL(output);a.download='result.mp4';a.click();
        resolve();
      };
      worker.postMessage({file:document.querySelector('input').files[0],url:new URL('./motion/codec.js',location).href});
    }),check.toString());
    await (await download).saveAs(path.join(dir,'result.mp4'));
    assert.equal(loads,1,'recycle the runtime without reloading its binary');
  }finally{await browser.close();}
  py(`
import av,numpy as np
with av.open('result.mp4') as out:
    assert len(out.streams)==1 and out.streams.video[0].cctx.name=='h264'
    count=0
    for i,f in enumerate(out.decode(video=0)):
        assert (f.width,f.height)==(${hd?'1920,1080':'192,108'})
        assert f.format.name=='yuv420p' and f.color_trc==1
        assert abs(f.time-i*1001/30000)<1e-6,(i,f.time)
        row=f.to_ndarray()[f.height//2]
        assert abs(np.argmax(row>128)-i%(f.width-16))<=1,i
        count+=1
    assert count==426
    print('PASS 426 silent Rec.709 frames, H.264, original resolution, timing and content')
`);
})().catch(e=>{console.error(e);process.exitCode=1;});
