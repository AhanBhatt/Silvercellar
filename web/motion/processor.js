// SPDX-License-Identifier: GPL-3.0-only
import {createCPU} from '../cpu/index.js';
import {createEngine} from '../engine/index.js';
import {displayRGB} from '../engine/profile.js';
import {at,frameSeed,shotAt,record,exportPlan,savedLine,validateRate} from './timeline.js';
import {linearize,encode48} from './color.js';
import {checkpoint,clear,begin,put,digest} from './checkpoints.js';
import {init,openFile,analyze,decodeFrames,segment,assemble,micros,loadHEVC} from './codec.js';

let engine,clip,paused=false,source,previewFrame,mobile=false;
const status=(message,done=0,total=0,backend)=>postMessage({type:'status',message,done,total,backend});
const cpuOnly=new URL(self.location).searchParams.has('cpu');
// One exposure, seed and physical gate for playback, inspection and export.
function exposure(line,n){
  const grade=at(line,n);
  const settings={...grade,seed:frameSeed(grade.seed,n)};
  const meterEV=line.meter===2?0:line.meter===1?clip.first:clip.levels[shotAt(clip.cuts,n)];
  return {settings,meterEV};
}
async function develop(image,line,n,linear){
  if(!engine){
    if(!cpuOnly)try{engine=await createEngine();}catch{ /* Local CPU fallback below. */ }
    engine??=await createCPU();
  }
  const {settings,meterEV}=exposure(line,n);
  const render=()=>engine.develop(image,settings,{meterEV,linear});
  try{return await render();}
  catch(e){
    if(engine.backend==='WebAssembly')throw e;
    engine.destroy();engine=await createCPU();
    return await render();
  }
}
function frame(decoded,i){
  const {width,height,frames}=decoded,linear=linearize(frames[i],clip.curve);
  frames[i]=null;
  return {width,height,linear};
}
async function preview({n,line,original,split,id,maxSize=800}){
  // Reuse the last decode when editing a paused frame. A split always
  // develops the complete image so halation and grain span the divider.
  if(previewFrame?.n!==n||previewFrame.maxSize!==maxSize){
    previewFrame={n,maxSize,image:frame(await decodeFrames(clip,n,1,maxSize),0)};
  }
  const {image}=previewFrame,sourceOnly=original&&!split;
  const data=sourceOnly?displayRGB(image.linear):(await develop(image,line,n,false)).data;
  const sourceData=split?displayRGB(image.linear):undefined;
  postMessage({type:'frame',id,n,width:image.width,height:image.height,data,sourceData,
    backend:sourceOnly?'Original':engine.backend},sourceData?[data.buffer,sourceData.buffer]:[data.buffer]);
}
async function inspect({n,line,id}){
  // Transfer a new native-resolution frame. The engine can still refer to
  // the cached preview, so never detach its buffers for the microscope.
  const image=frame(await decodeFrames(clip,n,1),0);
  postMessage({type:'inspect',id,n,image,...exposure(line,n)},[image.linear.buffer]);
}
async function index({file,input,expected,mobile:compact,output_fps}){
  mobile=compact??mobile;
  previewFrame=null;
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
  postMessage({type:'index',clip:{...clip,thumbs}},thumbs.map(t=>t.data.buffer));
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
  previewFrame=null;
  paused=false;
  const {timeline,indices}=exportPlan(clip,line.output_fps);
  if(line.codec===1)await loadHEVC();
  const {width,height,pts}=timeline,total=pts.length,parts=[];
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
      const selected=indices&&[...new Set(indices.subarray(i,i+count))];
      const decoded=await decodeFrames(clip,selected?.[0]??i,selected?.length??count,undefined,selected),output=[];
      let frameIndex=0;
      for(let j=0;j<count;j++){
        if(paused)break;
        const n=indices?.[i+j]??i+j;
        if(j&&n===indices?.[i+j-1]){
          // A held frame in a variable-rate recording keeps its grain.
          output.push(output.at(-1));
        }else{
          const image=frame(decoded,frameIndex++),result=await develop(image,line,n,true);
          if(!(result.data instanceof Float32Array)||result.width!==width||result.height!==height)
            throw Error('Full-size linear video frame unavailable.');
          if(split)splitFrame(image,result.data);
          output.push(encode48(result.data,line.output_curve));
        }
        status('Developing frame '+(i+j+1)+' of '+total,i+j+1,total,engine.backend);
        // Let pending pause messages run even with cached WebAssembly tables.
        await new Promise(r=>setTimeout(r,0));
      }
      if(paused)break;
      status('Encoding frames '+(i+1)+'–'+(i+count),i+count,total);
      const data=await segment(timeline,line,i,output);
      item={data,duration:(micros(timeline,i+count)-micros(timeline,i))/1e6};
      if(recover)await put(i,{...item,key,hash:await digest(data)});
    }else status('Restored frames '+(i+1)+'–'+(i+count),i+count,total);
    parts.push(item);
  }
  if(paused){postMessage({type:'paused',completed:Math.min(total,parts.length*batch)});return;}
  status('Assembling video'+(clip.audio&&line.audio?' and audio':'')+'…',total,total);
  const file=await assemble(clip,line,parts);
  if(recover)await clear();
  postMessage({type:'finished',file,frames:total});
}
let queue=Promise.resolve();
onmessage=({data})=>{
  if(data.type==='pause'){paused=true;return;}
  const action={index,preview,inspect,export:renderMovie}[data.type];
  queue=queue.then(()=>action(data)).catch(e=>postMessage({type:'error',task:data.type,id:data.id,
    message:e.name==='QuotaExceededError'?'Device storage is full. Clear saved fragments or disable recovery.':
      e.message||'Video processing failed. Check this device’s memory and the source format.'}));
};
