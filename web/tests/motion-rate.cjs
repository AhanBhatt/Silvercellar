// SPDX-License-Identifier: GPL-3.0-only
// After scripts/build_web.py, run node web/tests/motion-rate.cjs (Node 22+ and PyAV).
// Run the actual Motion worker and its WebAssembly codecs without opening a browser.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const site=path.resolve(process.env.MOTION_SITE||path.join(root,'build/site'));
const dir=path.join(root,'.cache/motion-rate');
const python=process.env.PYTHON||path.join(root,'.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python');
const py=(code,...args)=>execFileSync(python,['-c',code,...args.map(String)],{cwd:dir,stdio:'inherit'});
const load=name=>import(pathToFileURL(path.join(site,'motion',name+'.js')));

// WORKERFS reads synchronous Blob slices, which Node's native Blob lacks.
globalThis.Blob=class extends Blob{
  constructor(chunks=[],options){
    super(chunks,options);
    this.bytes=Buffer.concat(chunks.map(c=>c.bytes??Buffer.from(c)));
  }
  slice(start,end){return new Blob([this.bytes.subarray(start,end)]);}
};
globalThis.FileReaderSync=class{readAsArrayBuffer(blob){return Uint8Array.from(blob.bytes).buffer;}};
globalThis.fetch=async url=>new Response(fs.readFileSync(url));
globalThis.self=globalThis;
globalThis.location=new URL('https://example.test/motion/processor.js?cpu');
globalThis.onmessage=null;
const task=(type,args)=>new Promise((resolve,reject)=>{
  globalThis.postMessage=data=>{
    if(data.type==='error')reject(Error(data.message));
    else if(data.type!=='status')resolve(data);
  };
  onmessage({data:{type,...args}});
});

(async()=>{
  fs.mkdirSync(dir,{recursive:true});
  // A moving bar and held frame at NTSC timing. Two seconds of audio.
  py(`
import av,numpy as np
from fractions import Fraction
with av.open('source.mp4','w') as out:
    v=out.add_stream('libx264',rate=Fraction(30000,1001))
    v.cctx.width=160;v.cctx.height=90;v.cctx.pix_fmt='yuv420p';v.cctx.colorspace=6
    a=out.add_stream('aac',rate=48000)
    for i in range(58):
        p=np.full((90,160,3),50,np.uint8)
        p[:,5+i:15+i]=235
        f=av.VideoFrame.from_ndarray(p,format='rgb24')
        f.pts=i+2*(i>=23);f.time_base=Fraction(1001,30000)
        for packet in v.encode(f):out.mux(packet)
    au=av.AudioFrame.from_ndarray(np.zeros((2,96096),np.float32),format='fltp',layout='stereo')
    au.sample_rate=48000
    for packet in a.encode(au):out.mux(packet)
    for stream in [v,a]:
        for packet in stream.encode():out.mux(packet)
`);
  const file=new Blob([fs.readFileSync(path.join(dir,'source.mp4'))]);file.name='source.mp4';
  const {rateOptions,exportPlan,fresh,record,parseProject,savedLine}=await load('timeline');
  const rates=fps=>rateOptions({fps}).map(([value])=>value);
  assert(!rates(30000/1001).includes(30));
  assert(!rates(24000/1001).includes(24));
  assert(rates(24000/1001).includes(18));
  assert.deepEqual(rates(6),[0]);
  await load('processor');
  await assert.rejects(task('index',{file,input:-1,output_fps:30}),/frame rate/);
  const {clip}=await task('index',{file,input:-1});
  const library=JSON.parse(fs.readFileSync(path.join(site,'profiles/catalog.json')));
  const {stock,format}=library.motionRolls.find(r=>r.key==='cine-7219');
  const line=fresh({...library.defaults,stock,format,seed:82});
  assert.equal((await task('inspect',{line,n:0})).settings.format,'Super 8');
  assert.equal(clip.pts.length,58);
  assert(Math.abs(clip.fps-58/2.002)<1e-6);
  assert(!rates(clip.fps).includes(30000/1001));
  assert.equal(exportPlan(clip,0).timeline,clip);
  assert.deepEqual([...exportPlan(clip,18).indices.slice(13,16)],[21,22,22]);
  await assert.rejects(task('export',{line:{...line,output_fps:30}}),/frame rate/);
  const old=record(clip,line,0);
  assert(!Object.hasOwn(old.timeline,'output_fps'));
  const restored=parseProject(old,library);
  const preferred=record(clip,{...line,codec:5},0);
  assert.equal(preferred.timeline.codec,0);
  assert.equal(parseProject(preferred,library).codec,5);
  assert.throws(()=>parseProject(record(clip,{...line,codec:5,output_curve:3},0),library));
  assert.equal(restored.output_fps,0);
  assert.equal(JSON.stringify(savedLine(line)),JSON.stringify(savedLine(restored)));
  const invalid=record(clip,fresh({...line.base,format:'6x6'}),0);
  assert.throws(()=>parseProject(invalid,library),/extra desktop setting/);
  old.timeline.output_fps=-1;
  assert.throws(()=>parseProject(old,library),/Invalid Motion project/);
  for(const [codec,fps] of [[0,0],[0,18],[1,18],[2,24000/1001]]){
    const project=record(clip,{...line,codec,output_fps:fps},0,true);
    const saved=parseProject(project,library);
    assert.equal(saved.output_fps,fps);
    const result=await task('export',{line:saved,split:true});
    assert.equal(result.deviceStatus.backend,'WebAssembly');
    assert.equal(result.stats.gpu,0);
    assert.equal(result.stats.restored,0);
    assert.equal(result.stats.cpu+result.stats.held,result.frames);
    if(fps===18)assert.ok(result.stats.held>0);
    assert.equal(result.frames,fps?Math.round(fps*2.002):58);
    fs.writeFileSync(path.join(dir,'out.mov'),Buffer.from(await result.file.arrayBuffer()));
    py(`
import av,sys,numpy as np
codec,fps=int(sys.argv[1]),float(sys.argv[2])
with av.open('source.mp4') as src,av.open('out.mov') as out:
    assert len(out.streams.video)==len(out.streams.audio)==1
    v=out.streams.video[0];a=out.streams.audio[0]
    assert v.cctx.name==['h264','hevc','prores'][codec] and a.cctx.name=='aac'
    assert abs(v.duration*v.time_base-2.002)<.00001,(v.duration,v.time_base)
    assert abs(a.duration*a.time_base-2.002)<.025
    source=np.array([round(f.time*1e6) for f in src.decode(video=0)])
    frames=list(out.decode(video=0))
    assert len(frames)==(round(fps*2.002) if fps else 58)
    for i,f in enumerate(frames):
        us=round(1e6*i/fps) if fps else source[i]
        assert abs(f.time*1e6-us)<1,(i,f.time,us)
        expected=np.searchsorted(source,us,side='right')-1
        row=f.to_ndarray(format='rgb24')[:, :75].mean(axis=(0,2))
        assert np.argmax(row>155)==5+expected,(i,expected)
    print('PASS',v.cctx.name,fps or 'source','fps,',len(frames),'frames, source mapping, split and audio')
`,codec,fps);
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
