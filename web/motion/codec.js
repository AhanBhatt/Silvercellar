// SPDX-License-Identifier: GPL-3.0-only
// Single-thread FFmpeg runs entirely in the Motion worker. Mount a read-only
// Blob for each input, rather than copying an entire movie into the WASM heap.
import {linearize} from './color.js';
import {encodeAVC} from './avc.js';
import {indexShot,shotLevels} from './timeline.js';
import {displayRGB,meter} from '../engine/profile.js';

let core,compiled,commands=0,listen,hevc,source;
const video='/source/clip';
const allow=['-protocol_whitelist','file','-format_whitelist','mov,matroska,avi,mpegts,mxf'];
const colorName=x=>x===3?'smpte2084':x===4?'arib-std-b67':'bt709';
const remove=path=>{if(core.FS.analyzePath(path).exists)core.FS.unlink(path);};
const read=path=>core.FS.readFile(path);
const mount=(path,blobs)=>core.FS.mount(core.FS.filesystems.WORKERFS,{blobs},path);
const unmount=path=>core.FS.unmount(path);

export async function init(){
  if(core)return;
  const {default:create}=await import('./ffmpeg-core.js');
  if(!compiled){
    const response=await fetch(new URL('./ffmpeg-core.wasm',import.meta.url));
    if(!response.ok)throw Error('Open Motion online once to install the video processor.');
    // Stream the large runtime when the host supplies the WASM MIME type.
    compiled=WebAssembly.compileStreaming&&response.headers?.get('content-type')==='application/wasm'
      ?await WebAssembly.compileStreaming(response)
      :await WebAssembly.compile(await response.arrayBuffer());
  }
  core=await create({instantiateWasm:(imports,receive)=>receive(new WebAssembly.Instance(compiled,imports),compiled)});
  commands=0;
  core.setLogger(({message})=>listen?.(message));
  for(const path of ['/source','/frames'])core.FS.mkdir(path);
  if(source)openFile(source);
}
// FFmpeg 0.12.10's reset() only clears the exit code and timeout. In WebKit
// repeated seeks and encodes can trap after about 100 commands. Renew the
// instance between jobs, retaining the compiled module and source File.
// Retry an early WASM trap once from the same frame, without regrading it.
function job(task){
  return async(...args)=>{
    if(commands>=64)core=null;
    for(let attempt=0;;attempt++){
      await init();
      try{return await task(...args);}
      catch(e){
        if(!(e instanceof WebAssembly.RuntimeError))throw e;
        core=null;
        if(attempt)throw Error('The video processor ran out of memory. Close extra tabs and retry the export.');
      }
    }
  };
}
function run(args,{probe=false,inspect}={}){
  commands++;
  const errors=[];
  listen=msg=>{
    if(inspect)inspect(msg);
    if(msg!=='Aborted()'&&!msg.includes('showinfo')&&!msg.startsWith('frame=')){
      errors.push(msg.slice(0,200));
      if(errors.length>4)errors.shift();
    }
  };
  core.reset();
  try{
    const command=['-hide_banner','-loglevel',inspect?'info':'error',...args.map(String)];
    if(probe)core.ffprobe(...command);
    else core.exec(...command);
    // ffprobe can leave the return sentinel at -1 even after writing JSON.
    if(core.ret&&!(probe&&core.ret===-1&&core.FS.analyzePath('/info.json').exists))
      throw Error(errors.join(' ')||'Video processor stopped. Check the clip and available memory.');
  }finally{listen=null;core.reset();}
}

// The browser cannot expose desktop NVENC directly. The same 10-bit 4:2:0
// samples are fed to a local Kvazaar Main 10 encoder, with no B-frame delay.
export async function loadHEVC(){
  if(hevc)return;
  const bytes=await (await fetch(new URL('./hevc.wasm',import.meta.url))).arrayBuffer();
  const unavailable=()=>8;
  const wasi={
    environ_get:()=>0,
    environ_sizes_get:(count,size)=>{
      const u=new Uint32Array(hevc.memory.buffer);
      u[count>>>2]=u[size>>>2]=0;return 0;
    },
    fd_close:unavailable,fd_fdstat_get:unavailable,fd_fdstat_set_flags:unavailable,
    fd_prestat_get:unavailable,fd_prestat_dir_name:unavailable,fd_read:unavailable,
    fd_seek:unavailable,fd_write:unavailable,path_open:unavailable,poll_oneoff:unavailable,
    proc_exit:()=>{throw Error('HEVC encoder stopped.');}
  };
  hevc=(await WebAssembly.instantiate(bytes,{wasi_snapshot_preview1:wasi})).instance.exports;
  hevc._initialize();
}

function main10(clip,line,times,tail,path){
  const {width,height,fps}=clip,space=line.output_curve?'bt2020':'bt709';
  const ptr=hevc.start(width,height,Math.round(fps*1000),line.output_curve===3?16:line.output_curve===4?18:1);
  if(!ptr)throw Error('Unable to initialize the Main 10 encoder.');
  const packets=[];
  try{
    capture(width*height*3,(yuv,i)=>{
      new Uint16Array(hevc.memory.buffer,ptr,yuv.length).set(yuv);
      const length=hevc.push(i);
      if(!length)throw Error('The HEVC encoder could not encode frame '+(i+1)+'.');
      packets.push(new Uint8Array(hevc.memory.buffer,hevc.packet(),length).slice());
    },out=>run(['-f','rawvideo','-pixel_format','rgb48le','-video_size',width+'x'+height,
      '-i','/frames/developed','-vf','scale=in_range=full:out_range=tv:out_color_matrix='+space+
      ',format=yuv420p10le','-vsync','0','-f','rawvideo',out]));
    if(packets.length!==times.length)throw Error('Incomplete HEVC segment.');
    muxPackets(packets,times,frameDurations(times,tail),path,true);
  }finally{hevc.finish();}
}

function frameDurations(times,tail){
  return times.map((t,i)=>i===times.length-1?Math.round(tail*1e6):times[i+1]-t);
}
// Both elementary streams carry one packet per frame, in presentation
// order. Restore microsecond timestamps before joining the audio track.
function muxPackets(packets,times,durations,path,main10){
  const type=main10?'hevc':'h264',input='/frame.'+type;
  const labels=main10?'':'h264_metadata=colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1:video_full_range_flag=0,';
  try{
    core.FS.writeFile(input,new Uint8Array(packets.reduce((a,p)=>a+p.length,0)));
    const info=core.FS.lookupPath(input).node;
    let offset=0;
    for(const packet of packets){info.contents.set(packet,offset);offset+=packet.length;}
    const expr=values=>values.map((v,i)=>v+'*eq(N\\,'+i+')').join('+');
    run(['-f',type,'-i',input,'-c:v','copy','-tag:v',main10?'hvc1':'avc1','-video_track_timescale','1000000',
      '-bsf:v',labels+'setts=time_base=1/1000000:ts='+expr(times)+':duration='+expr(durations),path]);
  }finally{remove(input);}
}

// Collect whole frames directly from FFmpeg's byte writes.
function capture(size,consume,task){
  const path='/raw.rgb',fs=core.FS;
  remove(path);
  fs.writeFile(path,new Uint8Array());
  const node=fs.lookupPath(path).node;
  let bytes,used=0,count=0;
  node.stream_ops={...node.stream_ops,write(stream,buffer,offset,length){
    let end=offset+length;
    while(offset<end){
      bytes??=new Uint8Array(size);
      const n=Math.min(end-offset,size-used);
      bytes.set(buffer.subarray(offset,offset+n),used);
      used+=n;offset+=n;
      if(used===size){
        consume(new Uint16Array(bytes.buffer),count++);
        used=0;bytes=null;
      }
    }
    return length;
  }};
  try{
    task(path);
    if(used||!count)throw Error('Could not decode the requested frames.');
    return count;
  }finally{remove(path);}
}
function fit({width,height},max){
  const s=max?Math.min(1,max/Math.max(width,height)):1;
  return [Math.max(1,Math.round(width*s)),Math.max(1,Math.round(height*s))];
}
function rgb(clip,w,h){
  return 'scale='+w+':'+h+':in_color_matrix='+clip.matrix+':out_range=full,format=rgb48le';
}
export function openFile(blob){
  source=blob;
  if(core.FS.isMountpoint(core.FS.lookupPath('/source',{follow_mount:false}).node))unmount('/source');
  mount('/source',[{name:'clip',data:blob}]);
}
export const analyze=job(function(name,input,progress){
  const path='/info.json';
  let metadata;
  try{
    run([...allow,'-show_streams','-show_format','-of','json','-o',path,video],{probe:true});
    metadata=JSON.parse(new TextDecoder().decode(read(path)));
  }finally{remove(path);}
  const stream=metadata.streams.find(s=>s.codec_type==='video');
  if(!stream)throw Error('This file contains no video track.');
  const audio=metadata.streams.find(s=>s.codec_type==='audio');
  if(!['unknown','progressive',undefined].includes(stream.field_order))throw Error('Deinterlace the footage before opening it.');
  if(![undefined,'0:1','1:1','N/A'].includes(stream.sample_aspect_ratio))throw Error('Use square-pixel video.');
  const rotation=stream.side_data_list?.find(x=>x.rotation!==undefined)?.rotation??0;
  let {width,height}=stream;
  if(rotation%180)[width,height]=[height,width];
  if(!width||!height||width%2||height%2||rotation%90)throw Error('Use video with even width and height and a right-angle orientation.');
  const curve=input>=0?input:({smpte2084:3,'arib-std-b67':4,'iec61966-2-1':2,linear:1}[stream.color_transfer]??0);
  const matrix=({bt709:'bt709',bt2020nc:'bt2020',bt2020c:'bt2020',smpte170m:'bt601',bt470bg:'bt601',
    smpte240m:'smpte240m',fcc:'fcc'})[stream.color_space]??([3,4].includes(curve)?'bt2020':'bt709');
  const [num,den]=stream.time_base.split('/').map(Number),timeBase=num/den;
  const [f,d]=(stream.avg_frame_rate||'0/0').split('/').map(Number);
  const declared=f>0&&d>0?f/d:0;
  const fps=declared||24;
  const clip={name,width,height,curve,matrix,fps,pts:[],timeBase,audio:audio?.codec_name||'',
    start:+metadata.format.start_time||0,audioStart:+audio?.start_time||0};
  const [w,h]=fit(clip,96);
  const scan={meters:[],cuts:[0]},estimate=+stream.nb_frames||Math.round(fps*+stream.duration)||0;
  // The metadata frame count can be missing or wrong. Sample the existing
  // 96px index pass, halving the sample density as the clip grows. This
  // bounds storage even for long recordings and avoids new decoder seeks.
  let samples=[],stride=1,last;
  const slots=14;
  const sample=(n,linear)=>({n,width:w,height:h,data:displayRGB(linear)});
  const count=capture(w*h*6,(code,i)=>{
    const linear=linearize(code,curve);
    indexShot(scan,linear,meter({linear,width:w,height:h}));
    last=linear;
    if(i%stride===0){
      samples.push(sample(i,linear));
      if(samples.length>2*slots){
        stride*=2;
        samples=samples.filter(t=>t.n%stride===0);
      }
    }
    if(i%8===0)progress(i+1,estimate);
  },out=>run(['-nostats','-copyts',...allow,'-i',video,'-map','0:v:0','-an','-vf','showinfo=checksum=0,'+rgb(clip,w,h),
    '-vsync','0','-f','rawvideo',out],{inspect:msg=>{
    if(!msg.includes('showinfo'))return;
    const match=msg.match(/\bn:\s*\d+\s+pts:\s*(-?\d+).*?\bs:(\d+)x(\d+)\s+i:(\w)/);
    if(!match)return;
    if(match[4]!=='P')throw Error('Deinterlace the footage before opening it.');
    if(+match[2]!==width||+match[3]!==height)throw Error('The clip changes frame dimensions.');
    const stamp=+match[1];
    if(stamp<=clip.pts.at(-1))throw Error('Video frames must have increasing timestamps.');
    clip.pts.push(stamp);
  }}));
  if(!count)throw Error('The video has no decodable frames.');
  if(count!==clip.pts.length)throw Error('A frame is missing a presentation timestamp.');
  if(samples.at(-1).n!==count-1)samples.push(sample(count-1,last));
  const thumbs=samples.length<=slots?samples:
    Array.from({length:slots},(_,i)=>samples[Math.round(i*(samples.length-1)/(slots-1))]);
  const span=clip.pts.at(-1)-clip.pts[0],tail=+stream.duration_ts-span;
  clip.end=clip.pts.at(-1)+(tail>0?tail:count>1?clip.pts.at(-1)-clip.pts.at(-2):Math.round(1/timeBase/fps));
  // Container rate hints can be absent or rounded up, especially on VFR
  // footage. Bound the selectable cadence by the measured track as well.
  clip.fps=Math.min(declared||Infinity,count*den/((clip.end-clip.pts[0])*num));
  return {...clip,thumbs,cuts:scan.cuts,levels:shotLevels(scan),first:scan.meters[0]};
});
export const decodeFrames=job(function(clip,start,count,max,indices){
  const [width,height]=fit(clip,max),bytes=width*height*6;
  const target=clip.pts[start],seconds=target*clip.timeBase-clip.start;
  const seek=seconds>.05?['-ss',(seconds-.05).toFixed(6)]:[];
  const frames=[],stamps=[];
  // Select in FFmpeg before scaling or allocating RGB frames. This keeps
  // the same memory bound even for a large reduction such as 120 to 18.
  const select=indices?indices.map(i=>'eq(pts\\,'+clip.pts[i]+')').join('+'):'gte(pts\\,'+target+')';
  capture(bytes,code=>frames.push(code),out=>run(['-nostats','-copyts',...seek,...allow,'-i',video,
    '-map','0:v:0','-an','-vf','select='+select+',showinfo=checksum=0,'+rgb(clip,width,height),
    '-frames:v',count,'-vsync','0','-f','rawvideo',out],{inspect:msg=>{
    if(!msg.includes('showinfo'))return;
    const pts=msg.match(/\bn:\s*\d+\s+pts:\s*(-?\d+)/);
    if(pts)stamps.push(+pts[1]);
  }}));
  if(frames.length!==count||frames.some((_,i)=>stamps[i]!==clip.pts[indices?.[i]??start+i]))
    throw Error('The decoded frame times no longer match the index. Reopen the source video.');
  return {width,height,frames};
});

// The decoded RGB48 frames already reside in this worker. Expose a seekable
// raw stream directly from their buffers. WORKERFS + a new Blob(frames)
// would copy each batch to the browser storage process, then allocate slices
// and FileReaderSync buffers for every read back into FFmpeg on iOS.
function rawFrames(frames){
  const fs=core.FS,path='/frames/developed';
  const sources=frames.map(f=>new Uint8Array(f.buffer,f.byteOffset,f.byteLength));
  const size=sources[0].byteLength,bytes=sources.length*size;
  fs.writeFile(path,new Uint8Array());
  const node=fs.lookupPath(path).node;
  node.usedBytes=bytes;
  node.stream_ops={...node.stream_ops,read(stream,buffer,offset,length,position){
    let done=0;
    while(done<length&&position<bytes){
      const source=sources[Math.floor(position/size)],start=position%size;
      const n=Math.min(length-done,size-start);
      buffer.set(source.subarray(start,start+n),offset+done);
      position+=n;done+=n;
    }
    return done;
  }};
  return ()=>{sources.length=0;remove(path);};
}

// A fixed-rate RGB stream is only a transport into the encoder. Restore
// presentation time individually before encoding, including VFR material.
export const segment=job(async function(clip,line,start,frames){
  const {width,height,pts,end,timeBase}=clip;
  const hdr=line.output_curve!==0,pro=line.codec===2,space=hdr?'bt2020':'bt709';
  const format=pro?'yuv422p10le':'yuv420p';
  const times=frames.map((_,i)=>micros(clip,start+i)-micros(clip,start));
  const setpts=times.map((t,i)=>t+'*eq(N\\,'+i+')').join('+');
  const last=start+frames.length-1,tail=((pts[last+1]??end)-pts[last])*timeBase;
  const path='/segment.mov';
  const release=rawFrames(frames);
  try{
    if(line.codec===5){
      if(hdr)throw Error('Browser H.264 requires Rec. 709.');
      const durations=frameDurations(times,tail);
      const packets=await encodeAVC(clip,start,times,durations,submit=>
        capture(width*height*3/2,(plane,i)=>submit(new Uint8Array(plane.buffer),i),
          out=>run(['-f','rawvideo','-pixel_format','rgb48le','-video_size',width+'x'+height,
            '-i','/frames/developed','-vf','scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p',
            '-vsync','0','-f','rawvideo',out])));
      muxPackets(packets,times,durations,path,false);
    }else if(line.codec===1)main10(clip,line,times,tail,path);
    else run(['-f','rawvideo','-pixel_format','rgb48le','-video_size',width+'x'+height,
      '-framerate','1000000/'+Math.max(1,Math.round(tail*1e6)),'-i','/frames/developed',
      '-vf','scale=in_range=full:out_range=tv:out_color_matrix='+space+',format='+format+',settb=AVTB,setpts='+setpts,
      '-color_range','tv','-color_primaries',space,'-color_trc',colorName(line.output_curve),
      '-colorspace',hdr?'bt2020nc':'bt709','-enc_time_base','1:1000000','-vsync','0','-video_track_timescale','1000000',
      '-threads','1',...(pro?['-c:v','prores_ks','-profile:v','3','-vendor','apl0','-movflags','+write_colr',
        '-bsf:v','prores_metadata=color_primaries='+(hdr?9:1)+':color_trc='+(hdr?line.output_curve===3?16:18:1)+':colorspace='+(hdr?9:1)]:
        ['-c:v','libx264','-crf','16','-preset','veryfast','-bf','0','-tune','zerolatency']),path]);
    return new Blob([read(path)],{type:'video/quicktime'});
  }catch(error){
    if(line.codec!==5||error instanceof WebAssembly.RuntimeError)throw error;
    throw Error('Browser H.264 failed. Choose standard H.264 and retry. '+error.message);
  }finally{remove(path);release();}
});
export function micros({pts,end,timeBase},i){return Math.round(1e6*((pts[i]??end)-pts[0])*timeBase);}
// Container writers backpatch atom lengths after writing media. Keep a
// seekable sequence of Blob blocks so a long movie never requires a single
// contiguous WASM allocation plus another full-size JavaScript byte copy.
function outputFile(path,type,write){
  const fs=core.FS,block=4*1024*1024,chunks=[];
  fs.writeFile(path,new Uint8Array());
  const node=fs.lookupPath(path).node;
  const tail=new Uint8Array(block);
  node.stream_ops={...node.stream_ops,write(stream,buffer,offset,length,position){
    const end=offset+length;
    if(position>node.usedBytes)throw Error('Unexpected gap while writing the video.');
    while(offset<end){
      const index=Math.floor(position/block),start=position%block,size=Math.min(block-start,end-offset);
      const data=buffer.subarray(offset,offset+size);
      if(index<chunks.length){
        const old=chunks[index];
        chunks[index]=new Blob([old.slice(0,start),data,old.slice(start+size)]);
      }else{
        tail.set(data,start);
        if(start+size===block)chunks.push(new Blob([tail]));
      }
      offset+=size;position+=size;
    }
    node.usedBytes=Math.max(node.usedBytes,position);
    return length;
  }};
  try{
    write();
    if(!node.usedBytes)throw Error('Empty video output.');
    chunks.push(tail.subarray(0,node.usedBytes%block));
    return new Blob(chunks,{type});
  }finally{remove(path);}
}
export const assemble=job(function(clip,line,segments){
  const pro=line.codec===2,audio=line.audio&&clip.audio;
  const direct=['aac','mp3','alac','ac3'].includes(audio)||pro&&audio&&audio.startsWith('pcm_');
  const name=pro?'/print.mov':'/print.mp4',list='/parts.txt';
  const offset=clip.pts[0]*clip.timeBase-clip.start;
  const parts=segments.map(({data},i)=>({name:i+'.mov',data}));
  mount('/frames',parts);
  try{
    const text=segments.map(({duration},i)=>'file /frames/'+i+'.mov\nduration '+duration.toFixed(6)+'\n').join('');
    core.FS.writeFile(list,text);
    return outputFile(name,pro?'video/quicktime':'video/mp4',()=>run([
      ...(audio?['-itsoffset',offset.toFixed(6)]:[]),'-f','concat','-safe','0','-i',list,
      ...(audio?[...allow,'-i',video]:[]),'-map','0:v:0','-c:v','copy',...(line.codec===1?['-tag:v','hvc1']:[]),
      ...(audio?['-map','1:a:0','-c:a',...(direct?['copy']:['aac','-b:a','256k','-ar','48000','-ac','2'])]:['-an']),
      '-color_primaries',line.output_curve?'bt2020':'bt709','-color_trc',colorName(line.output_curve),
      '-colorspace',line.output_curve?'bt2020nc':'bt709','-map_metadata','-1','-map_chapters','-1',
      '-video_track_timescale','1000000','-movflags','+write_colr',name]));
  }finally{remove(list);unmount('/frames');}
});
