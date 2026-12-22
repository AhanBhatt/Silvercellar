// SPDX-License-Identifier: GPL-3.0-only
import {createCPU} from '../cpu/index.js';
import {createEngine} from '../engine/index.js';
import {displayRGB,profile} from '../engine/profile.js';
import {describeEngine,accelerated} from '../engine/device.js';
import {browserAVC} from './avc.js';
import {at,frameSeed,shotAt,record,exportPlan,savedLine,validateRate} from './timeline.js';
import {linearize,encode48} from './color.js';
import {checkpoint,clear,begin,put,digest} from './checkpoints.js';
import {init,openFile,analyze,decodeFrames,segment,assemble,micros,loadHEVC} from './codec.js';

let engine,clip,paused=false,source,previewFrame,playbackBatch,mobile=false,deviceStatus;
let cpuOnly=new URL(self.location).searchParams.has('cpu');
const status=(message,done=0,total=0,phase,stats)=>postMessage({
  type:'status',message,done,total,phase,stats,deviceStatus,
  backend:phase==='film'?engine.backend:undefined
});
function release(){
  const old=engine;
  engine=deviceStatus=null;
  old?.destroy();
}
async function startEngine(retry=false){
  let reason=cpuOnly?'CPU mode was selected for this session.':'';
  if(!cpuOnly){
    try{
      engine=await createEngine();
      if(retry)engine.tileSize=Math.floor(engine.tileSize/2);
    }catch(e){reason=e.message;}
  }
  engine??=await createCPU();
  const active=engine;
  active.device?.lost.then(info=>{
    if(engine!==active)return;
    deviceStatus={backend:'Disconnected',reason:info.message||'Motion lost its graphics device.'};
    status('Motion will retry film development on the next frame.',0,0,'lost');
  });
  deviceStatus=describeEngine(engine,reason);
}
// One exposure, seed and physical gate for playback, inspection and export.
function exposure(line,n){
  const grade=at(line,n);
  const settings={...grade,seed:frameSeed(grade.seed,n)};
  const meterEV=line.meter===2?0:line.meter===1?clip.first:clip.levels[shotAt(clip.cuts,n)];
  return {settings,meterEV};
}
async function develop(image,line,n,linear,split=false){
  const {settings,meterEV}=exposure(line,n);
  // Profile downloads and integrity checks are independent of the adapter.
  await profile(settings.stock);
  if(!engine)await startEngine();
  for(let attempt=0;;attempt++){
    const videoCurve=linear&&!split&&engine.backend==='WebGPU'?line.output_curve:undefined;
    try{
      const result=await engine.develop(image,settings,{meterEV,linear,videoCurve});
      if(engine.failure)throw engine.failure;
      return result;
    }catch(e){
      if(engine.backend==='WebAssembly'||e.name==='AbortError')throw e;
      release();
      // Reacquire after device loss or allocation failure. Smaller tiles
      // reduce transient GPU memory without changing the film or resolution.
      if(!attempt)await startEngine(true);
      else{
        engine=await createCPU();
        deviceStatus=describeEngine(engine,e.message||'GPU development failed after a retry.');
      }
    }
  }
}
function frame(decoded,i){
  const {width,height,frames}=decoded,linear=linearize(frames[i],clip.curve);
  frames[i]=null;
  return {width,height,linear};
}
async function previewImage(n,maxSize,playback){
  // Seeking from the previous keyframe for every playback frame repeats
  // most of the decoder's work. Cache only a short run of ungraded RGB48
  // frames. Paused edits and scrubbing never request speculative frames.
  if(!playback)playbackBatch=null;
  if(previewFrame?.n===n&&previewFrame.maxSize===maxSize)return previewFrame.image;
  let batch=playbackBatch;
  if(!batch||batch.maxSize!==maxSize||!batch.frames[n-batch.start]){
    const scale=maxSize?Math.min(1,maxSize/Math.max(clip.width,clip.height)):1;
    const bytes=6*Math.ceil(clip.width*scale)*Math.ceil(clip.height*scale);
    const limit=Math.max(1,Math.floor((mobile?8:20)*1024**2/bytes));
    const count=playback?Math.min(8,limit,clip.pts.length-n):1;
    playbackBatch=null;
    batch={start:n,maxSize,...await decodeFrames(clip,n,count,maxSize)};
    if(playback)playbackBatch=batch;
  }
  const image=frame(batch,n-batch.start);
  previewFrame={n,maxSize,image};
  return image;
}
async function preview({n,line,original,split,id,maxSize=800,retryGPU,playback=false}){
  if(retryGPU){cpuOnly=false;release();}
  // Reuse the last decode when editing a paused frame. A split always
  // develops the complete image so halation and grain span the divider.
  const image=await previewImage(n,maxSize,playback),sourceOnly=original&&!split;
  const data=sourceOnly?displayRGB(image.linear):(await develop(image,line,n,false)).data;
  const sourceData=split?displayRGB(image.linear):undefined;
  postMessage({type:'frame',id,n,width:image.width,height:image.height,data,sourceData,
    deviceStatus,backend:sourceOnly?'Original':engine.backend},sourceData?[data.buffer,sourceData.buffer]:[data.buffer]);
}
async function inspect({n,line,id}){
  playbackBatch=null;
  // Transfer a new native-resolution frame. The engine can still refer to
  // the cached preview, so never detach its buffers for the microscope.
  const image=frame(await decodeFrames(clip,n,1),0);
  postMessage({type:'inspect',id,n,image,...exposure(line,n)},[image.linear.buffer]);
}
async function index({file,input,expected,mobile:compact,output_fps}){
  mobile=compact??mobile;
  previewFrame=playbackBatch=null;
  status('Loading video processor…');
  await init();
  let hash=clip?.digest;
  if(file){
    status('Verifying source…');
    hash=await digest(file);
    if(expected&&hash!==expected)throw Error('This project belongs to a different source video.');
    source=file;openFile(file);
  }
  status('Reading frames…');
  const {thumbs,...info}=await analyze(source.name,input,(i,total)=>status('Indexing frame '+i,i,total));
  validateRate(info,output_fps);
  clip={...info,digest:hash};
  const hardwareAvailable=!!await browserAVC(clip,output_fps);
  postMessage({type:'index',hardwareAvailable,clip:{...clip,thumbs}},thumbs.map(t=>t.data.buffer));
}
function splitFrame({linear,width,height},film){
  // Mix in scene-linear RGB before the single common output transform and
  // encode. The comparison keeps the source framing, timing and audio.
  const center=width/2,halfRule=Math.max(1,Math.round(width/1000));
  for(let y=0;y<height;y++){
    const start=y*width*3,left=start+(center-halfRule)*3;
    film.set(linear.subarray(start,left),start);
    film.fill(1,left,start+(center+halfRule)*3);
  }
}
async function renderMovie({line,recover,position,split=false}){
  previewFrame=playbackBatch=null;
  paused=false;
  const {timeline,indices}=exportPlan(clip,line.output_fps);
  if(line.codec===5&&(recover||line.output_curve!==0))
    throw Error('Browser H.264 is unavailable for this export. Select standard H.264 and try again.');
  // A failed preview must not force the entire export onto the CPU.
  if(engine&&!cpuOnly&&!accelerated(deviceStatus))release();
  if(line.codec===1)await loadHEVC();
  const {width,height,pts}=timeline,total=pts.length,parts=[];
  const stats={gpu:0,cpu:0,held:0,restored:0,total,codec:line.codec};
  // Up to 24 frames per checkpoint. Use smaller groups at high resolution
  // to keep transient RGB48 storage bounded on phones and at 4K.
  const budget=(mobile?24:96)*1024**2;
  const batch=Math.max(1,Math.min(24,Math.floor(budget/(width*height*6))));
  let key;
  if(recover){
    const version=split?'motion-split-v1':'motion-v1';
    key=await digest(new Blob([JSON.stringify([version,clip.digest,savedLine(line),batch,clip.cuts,clip.levels])]));
    const previous=await checkpoint('job');
    if(previous?.key!==key)await begin({key,project:record(clip,line,position,split)});
  }
  for(let i=0;i<total;i+=batch){
    const count=Math.min(total-i,batch);
    let item=recover&&await checkpoint(i);
    if(!item||item.key!==key||!(item.data instanceof Blob)||await digest(item.data)!==item.hash){
      status('Decoding frames '+(i+1)+'–'+(i+count),i,total,'decode',stats);
      const selected=indices&&[...new Set(indices.subarray(i,i+count))];
      const decoded=await decodeFrames(clip,selected?.[0]??i,selected?.length??count,undefined,selected),output=[];
      status('Preparing film…',i,total,'prepare',stats);
      let frameIndex=0;
      for(let j=0;j<count;j++){
        if(paused)break;
        const n=indices?.[i+j]??i+j;
        const hold=j&&n===indices?.[i+j-1];
        if(hold){
          // A held frame in a variable-rate recording keeps its grain.
          output.push(output.at(-1));
          stats.held++;
        }else{
          const image=frame(decoded,frameIndex++),result=await develop(image,line,n,true,split);
          const rgb48=result.data instanceof Uint16Array;
          if((!rgb48&&!(result.data instanceof Float32Array))||result.width!==width||result.height!==height)
            throw Error('Full-size linear video frame unavailable.');
          if(split)splitFrame(image,result.data);
          output.push(rgb48?result.data:encode48(result.data,line.output_curve));
          // Count completed readbacks, never adapter requests or restored frames.
          if(accelerated(deviceStatus))stats.gpu++;else stats.cpu++;
        }
        status((hold?'Holding':'Developing')+' frame '+(i+j+1)+' of '+total,i+j+1,total,hold?'hold':'film',stats);
        // Let pending pause messages run even with cached WebAssembly tables.
        await new Promise(r=>setTimeout(r,0));
      }
      if(paused)break;
      status('Encoding frames '+(i+1)+'–'+(i+count),i+count,total,'encode',stats);
      let data;
      try{data=await segment(timeline,line,i,output);}
      catch(e){
        // A supported configuration can still fail when the encoder opens.
        // Reuse the completed frames, but never splice two encoders together.
        if(line.codec!==5||i!==0)throw e;
        line={...line,codec:0};stats.codec=0;
        status('Browser encoder unavailable. Using standard H.264.',count,total,'encode',stats);
        data=await segment(timeline,line,i,output);
      }
      item={data,duration:(micros(timeline,i+count)-micros(timeline,i))/1e6};
      if(recover)await put(i,{...item,key,hash:await digest(data)});
    }else{
      stats.restored+=count;
      status('Restored frames '+(i+1)+'–'+(i+count),i+count,total,'restore',stats);
    }
    parts.push(item);
  }
  if(paused){postMessage({type:'paused',completed:Math.min(total,parts.length*batch),stats,deviceStatus});return;}
  status('Assembling video'+(clip.audio&&line.audio?' and audio':'')+'…',total,total,'assemble',stats);
  const file=await assemble(clip,line,parts);
  if(recover)await clear();
  postMessage({type:'finished',file,frames:total,stats,deviceStatus});
}
let queue=Promise.resolve();
onmessage=({data})=>{
  if(data.type==='pause'){paused=true;return;}
  const action={index,preview,inspect,export:renderMovie}[data.type];
  queue=queue.then(()=>action(data)).catch(e=>postMessage({type:'error',task:data.type,id:data.id,
    message:e.name==='QuotaExceededError'?'Device storage is full. Clear saved fragments or disable recovery.':
      e.message||'Video processing failed. Check this device’s memory and the source format.'}));
};
