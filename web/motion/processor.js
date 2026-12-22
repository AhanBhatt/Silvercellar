// SPDX-License-Identifier: GPL-3.0-only
import {createCPU} from '../cpu/index.js';
import {createEngine} from '../engine/index.js';
import {displayRGB} from '../engine/profile.js';
import {at,frameSeed,shotAt,record} from './timeline.js';
import {linearize,encode48} from './color.js';
import {checkpoint,clear,begin,put,digest} from './checkpoints.js';
import {init,openFile,analyze,decodeFrames,segment,assemble,micros,loadHEVC} from './codec.js';

let engine,clip,paused=false,source;
const status=(message,done=0,total=0)=>postMessage({type:'status',message,done,total});
const cpuOnly=new URL(self.location).searchParams.has('cpu');
async function develop(image,line,n,linear){
  if(!engine){
    if(!cpuOnly)try{engine=await createEngine();}catch{ /* Local CPU fallback below. */ }
    engine??=await createCPU();
  }
  const settings=at(line,n),seed=frameSeed(settings.seed,n);
  const meterEV=line.meter===2?0:line.meter===1?clip.first:clip.levels[shotAt(clip.cuts,n)];
  const render=()=>engine.develop(image,{...settings,seed,format:'35mm'},{meterEV,linear});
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
async function preview({n,line,original,id}){
  const image=frame(decodeFrames(clip,n,1,800),0);
  const data=original?displayRGB(image.linear):(await develop(image,line,n,false)).data;
  postMessage({type:'frame',id,n,width:image.width,height:image.height,data,
    backend:original?'Original':engine.backend},[data.buffer]);
}
async function index({file,input,expected}){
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
  const info=analyze(source.name,input,(i,total)=>status('Indexing frame '+i,i,total));
  clip={...info,digest:hash};
  postMessage({type:'index',clip});
}
async function renderMovie({line,recover,position}){
  paused=false;
  if(line.codec===1)await loadHEVC();
  const {width,height,pts}=clip,total=pts.length,parts=[];
  // Up to 24 frames per checkpoint. Use smaller groups at high resolution
  // to keep transient RGB48 storage bounded on phones and at 4K.
  const batch=Math.max(1,Math.min(24,Math.floor(96*1024**2/(width*height*6))));
  let key;
  if(recover){
    key=await digest(new Blob([JSON.stringify(['motion-v1',clip.digest,line,batch,clip.cuts,clip.levels])]));
    const previous=await checkpoint('job');
    if(previous?.key!==key)await begin({key,project:record(clip,line,position)});
  }
  for(let i=0;i<total;i+=batch){
    const count=Math.min(total-i,batch);
    let item=recover&&await checkpoint(i);
    if(!item||item.key!==key||!(item.data instanceof Blob)||await digest(item.data)!==item.hash){
      const decoded=decodeFrames(clip,i,count),output=[];
      for(let j=0;j<count;j++){
        if(paused)break;
        const result=await develop(frame(decoded,j),line,i+j,true);
        if(!(result.data instanceof Float32Array)||result.width!==width||result.height!==height)
          throw Error('Full-size linear video frame unavailable.');
        output.push(encode48(result.data,line.output_curve));
        status('Developing frame '+(i+j+1)+' of '+total+' · '+engine.backend,i+j+1,total);
        // Let pending pause messages run even with cached WebAssembly tables.
        await new Promise(r=>setTimeout(r,0));
      }
      if(paused)break;
      status('Encoding frames '+(i+1)+'–'+(i+count),i+count,total);
      const data=segment(clip,line,i,output);
      item={data,duration:(micros(clip,i+count)-micros(clip,i))/1e6};
      if(recover)await put(i,{...item,key,hash:await digest(data)});
    }else status('Restored frames '+(i+1)+'–'+(i+count),i+count,total);
    parts.push(item);
  }
  if(paused){postMessage({type:'paused',completed:Math.min(total,parts.length*batch)});return;}
  status('Assembling video'+(clip.audio&&line.audio?' and audio':'')+'…',total,total);
  const file=assemble(clip,line,parts);
  if(recover)await clear();
  postMessage({type:'finished',file});
}
let queue=Promise.resolve();
onmessage=({data})=>{
  if(data.type==='pause'){paused=true;return;}
  const action={index,preview,export:renderMovie}[data.type];
  queue=queue.then(()=>action(data)).catch(e=>postMessage({type:'error',task:data.type,
    message:e.name==='QuotaExceededError'?'Device storage is full. Clear saved fragments or disable recovery.':
      e.message||'Video processing failed. Check this device’s memory and the source format.'}));
};
