// SPDX-License-Identifier: GPL-3.0-only
import {curves,fields,at,fresh,setKey,record,parseProject,shotAt} from '../motion/timeline.js';
import {checkpoint,clear} from '../motion/checkpoints.js';

const element=(tag,text='',className='')=>{
  const el=document.createElement(tag);el.className=className;el.textContent=text;return el;
};
const group=(kind,...children)=>{
  const div=element('div','',kind);div.append(...children);return div;
};
const button=(label,fn,kind='rim')=>{
  const el=element('button',label,kind);el.type='button';el.onclick=fn;return el;
};
function select(label,values){
  const node=element('select');node.setAttribute('aria-label',label);
  for(const [value,name] of values)node.add(new Option(name,value));
  return node;
}
const numbered=names=>names.map((s,i)=>[i,s]);
function check(text,checked){
  const node=element('input');node.type='checkbox';node.checked=checked;
  const label=element('label',text);label.prepend(node);
  return {node,label};
}
function clock(t){
  return [Math.floor(t/3600),Math.floor(t/60)%60,Math.floor(t)%60].map(n=>String(n).padStart(2,'0')).join(':')+
    '.'+String(Math.floor(t*1000)%1000).padStart(3,'0');
}

export function motion({show,save,library,settings}){
  const body=show('Motion',true),sheet=body.closest('dialog');
  const title=element('small','Open a local video or a saved .scmotion project.');
  const input=element('input');input.type='file';input.hidden=true;
  input.accept='video/*,.mov,.mp4,.m4v,.mkv,.avi,.webm,.mts,.m2ts,.mxf,.scmotion';
  const open=button('Open clip',()=>input.click()),project=button('Save project',()=>{
    save(new Blob([JSON.stringify(record(clip,line,n),null,2)],{type:'application/json'}),stem()+'.scmotion');
  });
  const resume=button('Resume export',()=>load(currentJob.project,true));
  const discard=button('Discard saved export',async()=>{
    try{await clear();currentJob=null;refresh();say('Cleared saved video fragments from this browser.');}
    catch(e){say(e.message);}
  });
  const send=button('Export video',()=>exportVideo(),'primary');
  const pause=button('Pause',()=>{
    if(busy==='index'){worker.terminate();worker=null;clip=null;busy='';refresh();say('Indexing stopped.');return;}
    pause.disabled=true;worker.postMessage({type:'pause'});say('Pausing after the current operation…');
  });
  const canvas=element('canvas'),ctx=canvas.getContext('2d'),time=element('output');
  const view=group('motionView',canvas);
  const track=element('input'),ticks=element('canvas');
  track.type='range';track.min=0;track.max=0;track.step=1;track.setAttribute('aria-label','Video frame');
  const play=button('Play',()=>playing?stop():start());
  const prev=button('‹',()=>seek(clip.cuts[Math.max(0,shotAt(clip.cuts,n)-1)]));
  const next=button('›',()=>seek(clip.cuts[shotAt(clip.cuts,n)+1]??clip.pts.length-1));
  prev.setAttribute('aria-label','Previous shot');next.setAttribute('aria-label','Next shot');
  const back=button('−1',()=>seek(n-1)),forward=button('+1',()=>seek(n+1));
  back.setAttribute('aria-label','Previous frame');forward.setAttribute('aria-label','Next frame');
  const original=button('Original',()=>{
    source=!source;original.setAttribute('aria-pressed',source);request();
  });
  const key=button('Add key',()=>{
    stop();setKey(line,n,keyed()?null:at(line,n));sync();request();
  });
  const channel=select('Film',library.stocks.map((s,i)=>[i,s.name]));
  const transfer=select('Input transfer',[[-1,'Auto · clip metadata'],...numbered(curves)]);
  const meter=select('Exposure meter',numbered(['Per shot','Lock to first frame','Manual']));
  const codec=select('Encoder',[[0,'H.264 · 8-bit MP4'],[1,'HEVC · 10-bit MP4'],[2,'ProRes 422 HQ · 10-bit MOV']]);
  const output=select('Output transfer',[0,3,4].map(i=>[i,curves[i]]));
  const paper=check('Simulate paper print',false),audio=check('Include source audio',true);
  const recovery=check('Keep export checkpoints on this device',false);
  const warning=element('small','Preview is silent. Checkpoints keep the project and finished video segments in this browser until export or removal. Keep the source clip.');
  const status=element('small','Drop a clip here or choose Open clip. Video processing is local.');
  status.setAttribute('role','status');
  const bar=element('progress');bar.hidden=true;
  const rail=element('fieldset','','motionRail'),sliders={};
  const add=(caption,node)=>{
    const label=element('label',caption);label.append(node);rail.append(label);
  };
  add('Film',channel);add('Input',transfer);add('Meter',meter);
  for(const [field,[caption,min,max]] of Object.entries(fields)){
    const label=element('label',caption),value=element('output'),slider=element('input');
    slider.type='range';slider.min=min;slider.max=max;slider.step=.01;slider.setAttribute('aria-label',caption);
    label.append(value);rail.append(label,slider);sliders[field]={slider,value};
    slider.oninput=()=>edit({[field]:+slider.value});
    slider.ondblclick=()=>edit({[field]:library.defaults[field]});
  }
  rail.append(paper.label);add('Encoder',codec);add('Output',output);rail.append(audio.label);
  const transport=group('row',prev,back,play,forward,next,original,key);
  const stage=group('motionStage',view,ticks,track,group('row',time),transport,recovery.label,warning);
  const top=group('row',open,input,project,send,pause,resume,discard);
  const wrap=group('motion',top,title,bar,status,group('motionColumns',stage,rail));
  body.append(wrap);
  let worker,clip,line,n=0,id=0,pending=false,wanted=false,source=false,playing=false;
  let busy='',currentJob,pendingProject,resuming=false,disposed=false,playStart=0,storage=true;
  const keyed=()=>line.keys.some(([i])=>i===n);
  const stem=()=>clip.name.replace(/\.[^.]+$/,'')+'-developed';
  const say=(text,done=0,total=0)=>{
    status.textContent=text;bar.hidden=!total;
    if(total){bar.max=total;bar.value=done;}
  };
  function refresh(){
    const disabled=!clip||!!busy;
    rail.disabled=disabled;
    for(const el of [track,back,forward,prev,next,play,key,original,project,send,recovery.node])el.disabled=disabled;
    recovery.node.disabled=disabled||!storage;
    open.disabled=!!busy;pause.hidden=!busy;pause.disabled=false;
    pause.textContent=busy==='index'||!recovery.node.checked?'Cancel':'Pause';
    resume.hidden=discard.hidden=!currentJob||!!busy;
    canvas.hidden=!clip;
    if(clip)sync();
  }
  function sync(){
    const s=at(line,n);
    channel.value=s.stock;paper.node.checked=s.paper;meter.value=line.meter;
    transfer.value=line.input_curve;codec.value=line.codec;output.value=line.output_curve;
    audio.node.checked=!!clip.audio&&line.audio;audio.node.disabled=!clip.audio;
    for(const [field,{slider,value}] of Object.entries(sliders)){
      slider.value=s[field];value.textContent=(+s[field]).toFixed(2);
      slider.style.setProperty('--fill',100*(slider.value-slider.min)/(slider.max-slider.min)+'%');
    }
    const length=clip.pts.length;
    track.max=length-1;track.value=n;
    track.style.setProperty('--fill',100*n/Math.max(1,length-1)+'%');
    time.textContent=clock((clip.pts[n]-clip.pts[0])*clip.timeBase)+'  ·  Frame '+(n+1)+' / '+length+
      '  ·  Shot '+(shotAt(clip.cuts,n)+1)+' / '+clip.cuts.length;
    key.textContent=keyed()?'Remove key':'Add key';
    const w=ticks.width=1000;ticks.height=24;
    const c=ticks.getContext('2d'),x=i=>10+(w-20)*i/Math.max(1,length-1);
    c.fillStyle='#8b8c90';for(const i of clip.cuts)c.fillRect(x(i)-1,7,2,17);
    c.fillStyle='#ffb463';for(const [i] of line.keys){
      c.save();c.translate(x(i),12);c.rotate(Math.PI/4);c.fillRect(-8,-8,16,16);c.restore();
    }
  }
  function request(){
    if(!clip||busy)return;
    id++;
    if(pending){wanted=true;return;}
    wanted=false;pending=true;
    worker.postMessage({type:'preview',id,n,line,original:source});
  }
  function edit(diff){
    stop();
    const grade={...at(line,n),...diff};
    if(line.keys.length)setKey(line,n,grade);else line.base=grade;
    sync();request();
  }
  function stop(){playing=false;play.textContent='Play';}
  function start(){
    if(n===clip.pts.length-1)n=0;
    playing=true;play.textContent='Pause';playStart=0;sync();request();
  }
  function advance(){
    if(!playing||disposed)return;
    if(n===clip.pts.length-1){stop();return;}
    const now=performance.now(),t=i=>(clip.pts[i]-clip.pts[0])*clip.timeBase*1000;
    if(!playStart)playStart=now-t(n);
    let next=n+1;
    while(next+1<clip.pts.length&&t(next)<now-playStart-65)next++;
    const start=playStart;
    setTimeout(()=>{
      if(!playing||disposed||start!==playStart)return;
      n=next;sync();request();
    },Math.max(0,t(next)+start-now));
  }
  function seek(index){stop();n=Math.max(0,Math.min(clip.pts.length-1,index));sync();request();}
  track.oninput=()=>seek(+track.value);
  channel.onchange=()=>edit({stock:+channel.value});
  paper.node.onchange=()=>edit({paper:paper.node.checked});
  meter.onchange=()=>{line.meter=+meter.value;request();};
  audio.node.onchange=()=>{line.audio=audio.node.checked;};
  output.onchange=()=>{
    line.output_curve=+output.value;
    if(line.output_curve&&line.codec===0)line.codec=1;
    sync();
  };
  codec.onchange=()=>{
    line.codec=+codec.value;if(line.codec===0)line.output_curve=0;sync();
  };
  transfer.onchange=()=>{
    line.input_curve=+transfer.value;stop();busy='index';refresh();
    worker.postMessage({type:'index',input:line.input_curve});
  };
  function load(p,resume=false){
    try{
      const decoded=parseProject(p,library);
      if(![0,1,2].includes(decoded.codec))throw Error('This project requires a Windows NVENC encoder.');
      stop();pendingProject={line:decoded,frame:p.frame,digest:p.digest};resuming=resume;
      open.textContent='Choose source clip';
      say('Select the matching source for '+String(p.path).split(/[\\/]/).at(-1)+'.');
    }catch(e){say(e.message);}
  }
  async function accept(file){
    if(!file||busy)return;
    if(/\.scmotion$/i.test(file.name)){
      try{
        if(file.size>16e6)throw Error('Project exceeds 16 MB.');
        load(JSON.parse(await file.text()));
      }catch(e){say(e.message);}
      return;
    }
    stop();worker?.terminate();clip=null;pending=wanted=false;busy='index';
    line=pendingProject?.line??fresh({...library.defaults,stock:settings.stock,seed:crypto.getRandomValues(new Uint32Array(1))[0]>>>1});
    n=pendingProject?.frame??0;title.textContent=file.name;refresh();say('Opening clip…');
    const url=new URL('../motion/processor.js',import.meta.url);
    if(new URLSearchParams(location.search).has('cpu'))url.search='cpu';
    worker=new Worker(url,{type:'module'});
    worker.onmessage=({data})=>receive(data);
    worker.onerror=e=>receive({type:'error',task:'index',message:e.message||'The Motion worker stopped.'});
    worker.postMessage({type:'index',file,input:line.input_curve,expected:pendingProject?.digest});
  }
  input.onchange=()=>{accept(input.files[0]);input.value='';};
  sheet.ondragover=e=>{e.preventDefault();e.stopPropagation();};
  sheet.ondrop=e=>{e.preventDefault();e.stopPropagation();accept(e.dataTransfer.files[0]);};
  sheet.onkeydown=e=>{
    if(busy||!clip||e.target.matches('select,input')||(e.target.matches('button')&&e.code==='Space'))return;
    if(e.code==='Space')play.click();
    else if(e.key==='ArrowRight')seek(n+1);
    else if(e.key==='ArrowLeft')seek(n-1);
    else return;
    e.preventDefault();e.stopPropagation();
  };
  function exportVideo(){
    if(!clip||busy)return;
    if(recovery.node.checked&&currentJob&&(
      currentJob.project.digest!==clip.digest||
      JSON.stringify(currentJob.project.timeline)!==JSON.stringify(record(clip,line,n).timeline))){
      say('Resume or discard the previous export first, or turn off checkpoints.');return;
    }
    stop();busy='export';refresh();say('Preparing export…');
    worker.postMessage({type:'export',position:n,line,recover:recovery.node.checked});
  }
  async function getJob(){
    try{currentJob=await checkpoint('job');}
    catch{storage=false;recovery.node.checked=false;warning.textContent='Checkpoint storage is unavailable. Leave Motion open during export.';}
    if(!disposed)refresh();
  }
  function receive(data){
    if(disposed)return;
    switch(data.type){
      case 'status':say(data.message,data.done,data.total);break;
      case 'index':
        clip=data.clip;busy='';
        if(n>=clip.pts.length||line.keys.at(-1)?.[0]>=clip.pts.length){
          clip=null;refresh();say('Saved frame positions exceed the length of this clip.');return;
        }
        pendingProject=null;open.textContent='Open clip';
        title.textContent=clip.name+' · '+clip.width+' × '+clip.height+' · '+clip.fps.toFixed(2)+' fps · '+
          curves[clip.curve]+' · '+(clip.audio?clip.audio.toUpperCase():'Silent');
        refresh();say('Rendering preview…');
        if(resuming){resuming=false;recovery.node.checked=true;exportVideo();}
        else request();
        break;
      case 'frame':
        pending=false;
        if(busy)return;
        if(wanted){request();return;}
        if(data.id===id){
          canvas.width=data.width;canvas.height=data.height;
          ctx.putImageData(new ImageData(data.data,data.width,data.height),0,0);
          say(data.backend+' · '+(line.keys.length?'Keyframes on. Edits add a key at the current frame.':'Editing the entire clip.'));
          advance();
        }
        break;
      case 'paused':
        busy='';
        say(recovery.node.checked?'Paused. '+data.completed+' frames saved on this device.':'Export canceled.');
        getJob();break;
      case 'finished':
        busy='';save(data.file,stem()+(line.codec===2?'.mov':'.mp4'));
        say('Developed '+clip.pts.length+' frames at '+clip.width+' × '+clip.height+'.');getJob();break;
      case 'error':
        busy='';pending=wanted=false;stop();
        if(data.task==='index'){clip=null;pendingProject=null;resuming=false;open.textContent='Open clip';}
        say(data.message);getJob();break;
    }
  }
  sheet.addEventListener('close',()=>{
    disposed=true;stop();worker?.terminate();sheet.onkeydown=sheet.ondragover=sheet.ondrop=null;
  },{once:true});
  refresh();getJob();
}
