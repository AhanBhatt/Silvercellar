// SPDX-License-Identifier: GPL-3.0-only
import {curves,fields,at,fresh,setKey,record,parseProject,shotAt,rateOptions} from '../motion/timeline.js';
import {motionLibrary} from '../motion/rolls.js';
import {browserAVC} from '../motion/avc.js';
import {motionDevice} from './motion-device.js';
import {checkpoint,clear} from '../motion/checkpoints.js';
import {node,group,icon,control,stamp,timeline} from './motion-controls.js';

const numbered=names=>names.map((s,i)=>[i,s]);
const clamp=(x,min,max)=>Math.min(max,Math.max(min,x));
const mobile=()=>matchMedia('(pointer:coarse), (max-width:760px)').matches;
function select(label,values){
  const input=node('select');input.setAttribute('aria-label',label);
  for(const [value,name] of values)input.add(new Option(name,value));
  return input;
}
function check(text,checked){
  const input=node('input');input.type='checkbox';input.checked=checked;
  const label=node('label',text,'moCheck');label.append(input);
  return {input,label};
}
function resetLabel(b,label){
  b.querySelector('span').textContent=b.title=label;b.setAttribute('aria-label',label);
}
function row(label,input){
  const item=node('label',label,'moRow');item.append(input);return item;
}
function sample(title,id,hint,load){
  const poster=node('img');poster.src='demos/'+id+'.jpg';poster.alt='';
  const b=control(title,null,()=>load(id),'moSample',true);
  b.append(poster,group('moSampleLabel',node('strong',title),node('small',hint)),icon('play'));
  return b;
}

export function motion({show,save,saveMedia=save,library,file,openFilmLibrary,showFilmInfo}){
  const rolls=motionLibrary(library);
  const body=show('Motion',true),sheet=body.closest('dialog');
  sheet.classList.add('motionShell');sheet.scrollTop=0;
  let worker,clip,line,n=0,id=0,pending=false,wanted=false,mode='film',playing=false;
  let busy='',currentJob,pendingProject,resuming=false,disposed=false,playStart=0,storage=true;
  let scope,inspecting=false,inspectId=0,rendered=-1,playTimer;
  const ahead=[];
  const keyed=()=>line.keys.some(([i])=>i===n);
  const stem=()=>clip.name.replace(/\.[^.]+$/,'')+(splitExport.input.checked?'-split':'-developed');
  const title=node('strong'),meta=node('small'),input=node('input');
  input.type='file';input.hidden=true;
  input.accept='video/*,.mov,.mp4,.m4v,.mkv,.avi,.webm,.mts,.m2ts,.mxf,.scmotion';
  const open=control('Open clip','open',()=>input.click(),'rim moOpen');
  const project=control('Save project','save',()=>{
    const job=record(clip,line,n,splitExport.input.checked);
    save(new Blob([JSON.stringify(job,null,2)],{type:'application/json'}),stem()+'.scmotion');
  },'rim moProject');
  const resume=control('Resume export',null,()=>load(currentJob.project,true),'rim');
  const discard=control('Discard saved export',null,async()=>{
    try{await clear();currentJob=null;refresh();say('Saved segments removed.');}
    catch(e){say(e.message);}
  });
  const send=control('Export video','send',exportVideo,'primary moSend');
  const pause=node('button','Pause','rim');
  pause.onclick=()=>{
    if(busy==='index'){
      worker?.terminate();worker=null;clip=null;busy='';pending=wanted=false;
      refresh();say('Indexing stopped.');return;
    }
    pause.disabled=true;worker.postMessage({type:'pause'});say('Finishing the current operation…');
  };
  const home=group('moHome',icon('clip'),node('strong','Motion'));
  const info=group('moInfo',title,meta);
  let retryGPU=false;
  const processor=motionDevice({retry:()=>{
    if(!clip||busy)return;
    stop();leave();retryGPU=true;
    if(mode==='original')mode='film';
    processor.update({reset:true,phase:'start'});
    sync();request();
  }});
  const top=group('moTop',home,info,processor.box,input,open,project,send,pause);
  const pick=control('Choose video','open',()=>input.click(),'primary');
  const landing=group('moLanding',
    group('moDrop',icon('clip'),node('h2','Develop a video on film'),
      node('p','Drop a video or a .scmotion project here. Processing stays on your device.'),pick),
    node('h3','Try a sample clip'),
    group('moSamples',sample('Northern lights','motion-cinema-source','6 sec · NASA, from orbit',demo),
      sample('Three exposures','motion-source','6 sec · Three shots with audio',demo)));
  const canvas=node('canvas','','motionImage'),ctx=canvas.getContext('2d');
  const wipe=group('wipe',node('span','Original'),node('span','Film'));
  const view=group('motionView',canvas,wipe);
  const time=node('output'),clock=node('b'),frameCount=node('span'),shots=node('span');
  time.append(clock,frameCount,shots);
  const strip=timeline(seek);
  const play=control('Play','play',()=>playing?stop(true):start(),'moPlay',true);
  const prev=control('Previous shot','prev',()=>seek(clip.cuts[Math.max(0,shotAt(clip.cuts,n)-1)]),'',true);
  const next=control('Next shot','next',()=>seek(clip.cuts[shotAt(clip.cuts,n)+1]??clip.pts.length-1),'',true);
  const back=control('Previous frame','back',()=>seek(n-1),'',true);
  const forward=control('Next frame','forward',()=>seek(n+1),'',true);
  const original=control('Original','original',()=>previewMode(mode==='original'?'film':'original'));
  const split=control('Split','split',()=>previewMode(mode==='split'?'film':'split'));
  const film=control('Developed','film',()=>previewMode('film'));
  const zoom=control('Zoom','zoom',()=>inspect('zoom'));
  const strata=control('Strata','scope',()=>inspect('strata'));
  const expand=control('Expand preview','expand',()=>{
    expand.setAttribute('aria-pressed',wrap.classList.toggle('focused'));
  },'',true);
  const key=control('Add key','key',()=>{
    leave();stop();snapshot();setKey(line,n,keyed()?null:at(line,n));sync();request();
  },'moKey rim');
  const undo=control('Undo','undo',()=>restore(undos,redos),'',true);
  const redo=control('Redo','redo',()=>restore(redos,undos),'',true);
  const reset=control('Reset grade','reset',()=>{
    const {stock,format,seed}=at(line,n);
    edit({...library.defaults,stock,format,seed});
  },'',true);
  function chooseRoll(){
    stop(true);
    openFilmLibrary({stocks:rolls.stocks,recommended:rolls.recommended,
      selected:rolls.selected(at(line,n)),original:mode==='original',
      onOriginal:()=>previewMode('original'),
      onSelect:index=>{
        if(mode==='original')mode='film';
        edit(rolls.grade(index));
      }});
  }
  const transfer=select('Input transfer',[[-1,'Auto · clip metadata'],...numbered(curves)]);
  const meter=select('Exposure meter',numbered(['Per shot','Lock to first frame','Manual']));
  const codec=select('Encoder',[[0,'H.264 · 8-bit MP4'],[1,'HEVC · 10-bit MP4'],[2,'ProRes 422 HQ · 10-bit MOV']]);
  const preferred=new Option('H.264 · Prefer hardware','5');
  const codecHint=node('small','The browser chooses the encoder. Choose standard H.264 to use checkpoints.');
  let probe=0,checking=false;
  function updateEncoders(supported,newClip=false){
    if(supported){
      if(!preferred.parentNode)codec.add(preferred,1);
      if(newClip)line.codec=5;
    }else{
      preferred.remove();
      if(line.codec===5){
        line.codec=0;
        say('Hardware preference unavailable at this size or rate. Standard H.264 selected.');
      }
    }
  }
  function syncEncoder(){
    const hardware=line.codec===5;
    codec.value=String(line.codec);
    if(hardware)recovery.input.checked=false;
    recovery.input.disabled=hardware||!storage;
    codecHint.hidden=!hardware;
    if(storage)warning.hidden=hardware;
    processor.update({codec:line.codec,busy:busy==='export',available:!!preferred.parentNode});
  }
  const output=select('Output transfer',[0,3,4].map(i=>[i,curves[i]]));
  const fps=select('Output FPS',[]);
  const paper=check('Simulate paper print',false),audio=check('Include source audio',true);
  const splitExport=check('Export split video',false);
  const recovery=check('Keep export checkpoints on this device',false);
  const warning=node('small','Checkpoints keep completed segments on this device until export or removal.');
  const status=node('span','','moStatus');status.setAttribute('role','status');
  const renderer=node('span','','moBackend');
  const bar=node('progress');bar.hidden=true;
  const statusRow=group('moStatusRow',bar,status,resume,discard);
  const rail=node('fieldset','','motionRail'),sliders={};
  const stock=node('span','','can'),stockInfo=node('small'),stockName=node('strong');
  const channel=control('Film library',null,chooseRoll,'moSelect',true);
  channel.setAttribute('aria-haspopup','dialog');channel.setAttribute('aria-controls','motionFilms');
  channel.append(stock,stockName,stockInfo,icon('down'));
  const about=control('Film information',null,()=>{
    stop(true);showFilmInfo(rolls.stocks[rolls.selected(at(line,n))]);
  },'filmInfo',true);
  about.setAttribute('aria-haspopup','dialog');
  const filmRow=group('moStock',channel,about,undo,redo,reset);
  const grade=group('moSection',filmRow);
  const sourceDetails=node('small','','moSourceDetails');
  const inputSection=group('moSection',node('h3','Source'),sourceDetails,row('Input',transfer),row('Meter',meter));
  const outSection=group('moSection',node('h3','Output'),row('Frame rate',fps),
    node('small','Source keeps the original frame timing. Lower rates keep the same running time.'),
    row('Encoder',codec),codecHint,row('Color space',output),
    audio.label,splitExport.label,node('small','One video. Original on the left, film on the right.'),recovery.label,warning);
  for(const [field,[caption,min,max]] of Object.entries(fields)){
    const value=node('input'),slider=node('input'),label=node('label',caption);
    value.type='number';value.setAttribute('aria-label',caption+' value');
    slider.type='range';slider.setAttribute('aria-label',caption);slider.id='movie-'+field;
    for(const target of [value,slider]){target.min=min;target.max=max;target.step=.01;}
    label.htmlFor=slider.id;
    const resetOne=control('Reset '+caption.toLowerCase(),'reset',()=>edit({[field]:library.defaults[field]}),'moReset',true);
    grade.append(group('moControl',group('moCaption',label,resetOne,value),slider));
    sliders[field]={slider,value};
    slider.oninput=()=>edit({[field]:+slider.value},field);
    slider.onchange=()=>{lastEdit=null;};
    slider.ondblclick=resetOne.onclick;
    value.onchange=()=>value.value===''?sync():edit({[field]:clamp(+value.value,min,max)});
    value.onkeydown=e=>{if(e.key==='Enter')value.blur();};
  }
  grade.append(paper.label);
  rail.append(grade,inputSection,outSection);
  const jump=group('moJump');
  const sections=[grade,inputSection,outSection];
  // A fieldset may scroll an anonymous internal box. Measure relative to
  // the grade section, and preserve the requested section when two fit.
  const offset=i=>sections[i].getBoundingClientRect().top-grade.getBoundingClientRect().top;
  let destination;
  function highlight(index){
    [...jump.children].forEach((b,i)=>b.setAttribute('aria-pressed',i===index));
  }
  for(const [i,text] of ['Grade','Source','Output'].entries()){
    jump.append(control(text,null,()=>{
      rail.scrollTop=offset(i);
      destination={index:i,top:rail.scrollTop};highlight(i);
    }));
  }
  rail.onscroll=()=>{
    if(destination&&Math.abs(destination.top-rail.scrollTop)<1)return;
    destination=null;
    highlight(rail.scrollTop<5?0:rail.scrollHeight-rail.scrollTop-rail.clientHeight<3?2:
      rail.scrollTop>=offset(1)-5?1:0);
  };
  const monitor=group('moMonitor',group('moModes',film,original,split),group('moInspect',zoom,strata,expand));
  const transport=group('moTransport',group('moTransportKeys',prev,back,play,forward,next),key);
  const scopeHint=node('span','','moRegion');
  const sound=group('moSilent',icon('audio'),node('span','Silent preview'));
  const stage=group('motionStage',monitor,view,group('moReadout',time,sound),strip.root,transport);
  const columns=group('motionColumns',stage,group('moSide',group('moSideTop',jump,scopeHint),rail));
  const wrap=group('motion',top,landing,columns,statusRow);
  wrap.addEventListener('pointerdown',processor.dismiss);
  body.append(wrap);
  rail.onscroll();
  const say=(text,done=0,total=0,backend)=>{
    status.textContent=text;bar.hidden=!total;
    if(backend){
      renderer.textContent=' · '+backend;
      status.append(renderer);
    }
    if(total){bar.max=total;bar.value=done;}
  };
  const undos=[],redos=[];
  let lastEdit;
  function snapshot(field){
    if(field&&lastEdit===field)return;
    lastEdit=field;redos.length=0;undos.push({base:line.base,keys:line.keys,n});
    if(undos.length>60)undos.shift();
  }
  function restore(from,to){
    if(!from.length)return;
    lastEdit=null;to.push({base:line.base,keys:line.keys,n});
    const old=from.pop();line.base=old.base;line.keys=old.keys;seek(old.n);
  }
  function refresh(){
    const disabled=!clip||!!busy;
    landing.hidden=!!clip;
    columns.hidden=project.hidden=!clip;
    send.hidden=!clip||!!busy;
    rail.disabled=disabled;
    for(const el of [strip.track,back,forward,prev,next,play,key,original,film,split,zoom,strata])el.disabled=disabled;
    project.disabled=send.disabled=disabled||checking;
    recovery.input.disabled=disabled||!storage;
    open.disabled=pick.disabled=!!busy;
    for(const b of landing.querySelectorAll('.moSample'))b.disabled=!!busy;
    pause.hidden=!busy;pause.disabled=false;
    pause.textContent=busy==='index'||!recovery.input.checked?'Cancel':'Pause';
    resume.hidden=discard.hidden=!currentJob||!!busy;
    if(clip)sync();
  }
  function sync(){
    const s=at(line,n),f=rolls.stocks[rolls.selected(s)];
    paper.input.checked=s.paper;meter.value=line.meter;
    fps.value=String(line.output_fps);
    stockName.textContent=f.name;
    channel.title='Film library · '+f.name;
    channel.setAttribute('aria-description',f.name);
    about.title='About '+f.name;
    about.setAttribute('aria-label',about.title);
    stock.style.setProperty('--can',f.color);stock.dataset.speed=f.iso;
    stockInfo.textContent=f.brand+' · ISO '+f.iso+' · '+f.process;
    transfer.value=line.input_curve;syncEncoder();output.value=line.output_curve;
    audio.input.checked=!!clip.audio&&line.audio;audio.input.disabled=!clip.audio;
    resetLabel(send,splitExport.input.checked?'Export split':'Export video');
    for(const [field,{slider,value}] of Object.entries(sliders)){
      slider.value=s[field];value.value=(+s[field]).toFixed(2);
      slider.style.setProperty('--fill',100*(slider.value-slider.min)/(slider.max-slider.min)+'%');
    }
    syncPosition();
    scopeHint.textContent=line.keys.length?'Auto key · '+line.keys.length:'Entire clip';
    scopeHint.classList.toggle('keyed',!!line.keys.length);
    resetLabel(key,keyed()?'Remove key':'Add key');key.classList.toggle('keyed',keyed());
    undo.disabled=!undos.length;redo.disabled=!redos.length;
    for(const [button,name] of [[original,'original'],[film,'film'],[split,'split']])
      button.setAttribute('aria-pressed',name===mode);
  }
  function syncPosition(){
    strip.sync(clip,line,n);
    clock.textContent=stamp((clip.pts[n]-clip.pts[0])*clip.timeBase);
    frameCount.textContent='Frame '+(n+1)+' / '+clip.pts.length;
    shots.textContent='Shot '+(shotAt(clip.cuts,n)+1)+' / '+clip.cuts.length;
  }
  function request(){
    if(!clip||busy||scope||inspecting)return;
    clearTimeout(playTimer);
    ahead.length=0;playStart=0;
    id++;
    if(pending){wanted=true;return;}
    wanted=false;requestFrame(n);
  }
  function requestFrame(index){
    pending=true;
    worker.postMessage({type:'preview',id,n:index,line,retryGPU,original:mode==='original',split:mode==='split',
      playback:playing,maxSize:playing?800:mobile()?1024:1440});
    retryGPU=false;
  }
  function draw(data){
    if(canvas.width!==data.width)canvas.width=data.width;
    if(canvas.height!==data.height)canvas.height=data.height;
    ctx.putImageData(new ImageData(data.data,data.width,data.height),0,0);
    if(data.sourceData)ctx.putImageData(new ImageData(data.sourceData,data.width,data.height),
      0,0,0,0,Math.floor(data.width/2),data.height);
    wipe.hidden=!data.sourceData;
    rendered=data.n;
    positionWipe();
  }
  function positionWipe(){
    if(wipe.hidden)return;
    const s=Math.min(view.clientWidth/canvas.width,view.clientHeight/canvas.height);
    wipe.style.width=canvas.width*s+'px';wipe.style.height=canvas.height*s+'px';
  }
  const resize=new ResizeObserver(positionWipe);resize.observe(view);
  wipe.hidden=true;
  function previewMode(next){
    leave();mode=next;sync();request();
  }
  function edit(diff,field){
    leave();stop();snapshot(field);
    const grade={...at(line,n),...diff};
    if(line.keys.length)setKey(line,n,grade);else line.base=grade;
    sync();request();
  }
  function transportState(){
    play.replaceChildren(icon(playing?'pause':'play'));
    play.setAttribute('aria-label',play.title=playing?'Pause':'Play');
  }
  function stop(redraw=false){
    if(!playing)return;
    clearTimeout(playTimer);
    ahead.length=0;
    playing=false;playStart=0;transportState();
    if(redraw){
      if(rendered>=0)n=rendered;
      sync();request();
    }
  }
  function start(){
    leave();
    if(n===clip.pts.length-1)n=0;
    playing=true;playStart=0;transportState();sync();request();
  }
  function present(data){
    processor.update({phase:data.backend==='Original'?'original':'film',deviceStatus:data.deviceStatus});
    draw(data);
    const message=mode==='split'&&!splitExport.input.checked?'Split preview. To save it, choose Output → Export split video.':
      line.keys.length?'Keyframes on. Edits add a key at the current frame.':'Editing the entire clip.';
    if(status.textContent!==message)say(message);
  }
  // Render ahead while the current frame is on screen. The playhead and
  // controls follow presented frames, never speculative worker requests.
  function advance(){
    if(!playing||disposed)return;
    clearTimeout(playTimer);
    const now=performance.now(),t=i=>(clip.pts[i]-clip.pts[0])*clip.timeBase*1000;
    if(!playStart)playStart=now-t(n);
    const elapsed=now-playStart;
    while(ahead.length>1&&t(ahead[1].n)<=elapsed)ahead.shift();
    if(ahead.length&&t(ahead[0].n)<=elapsed+1){
      const data=ahead.shift();
      n=data.n;
      if(line.keys.length)sync();else syncPosition();
      present(data);
      if(n===clip.pts.length-1){stop(true);return;}
    }
    if(ahead.length)playTimer=setTimeout(advance,Math.max(0,t(ahead[0].n)+playStart-performance.now()));
    // At most one request in flight, plus a few 800px frames waiting.
    if(pending||ahead.length>=(mobile()?2:4))return;
    let next=(ahead.at(-1)?.n??n)+1;
    while(next+1<clip.pts.length&&t(next)<elapsed-65)next++;
    if(next<clip.pts.length)requestFrame(next);
  }
  function seek(index){
    leave();stop();lastEdit=null;n=clamp(index,0,clip.pts.length-1);sync();request();
  }
  function leave(){
    inspectId++;inspecting=false;wrap.classList.remove('moLooking');
    const active=scope;scope=null;active?.close();
  }
  let lens;
  function inspect(type,point,factor){
    if(!clip||busy||inspecting)return;
    if(scope)return type==='zoom'?scope.zoom(factor||2,point):scope.strata();
    if(playing){stop();if(rendered>=0)n=rendered;sync();}
    lens={mode:type,point,factor};
    inspectId++;inspecting=true;wanted=false;id++;
    say('Resolving frame '+(n+1)+' at source resolution…');
    worker.postMessage({type:'inspect',id:inspectId,n,line});
  }
  async function inspectResult(data){
    try{
      const {inspectFrame}=await import('./motion-scope.js');
      if(disposed||data.id!==inspectId||!inspecting)return;
      inspecting=false;
      wrap.classList.add('moLooking');
      scope=inspectFrame({host:view,library,...lens,image:data.image,settings:data.settings,
        meterEV:data.meterEV,frameNumber:n+1,fail:e=>say(e.message),
        onClose:()=>{
          scope=null;wrap.classList.remove('moLooking');
          if(!disposed&&data.id===inspectId)request();
        }});
      if(await scope.ready&&data.id===inspectId)say('Developed frame '+(n+1)+' · Drag to explore. Play or step to return to Motion.');
    }catch(e){leave();say(e.message);}
  }
  function point(x,y){
    const r=canvas.getBoundingClientRect();
    const s=Math.min(r.width/canvas.width,r.height/canvas.height);
    return {x:clamp(.5+(x-r.left-r.width/2)/(canvas.width*s),0,1),
      y:clamp(.5+(y-r.top-r.height/2)/(canvas.height*s),0,1)};
  }
  canvas.onclick=()=>{if(playing)stop(true);};
  canvas.ondblclick=e=>inspect('zoom',point(e.clientX,e.clientY));
  canvas.onwheel=e=>{
    if(e.deltaY<0&&!playing){e.preventDefault();inspect('zoom',point(e.clientX,e.clientY));}
  };
  let pinch;
  canvas.ontouchstart=e=>{
    if(e.touches.length===2){
      const [a,b]=e.touches;
      pinch=Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
    }
  };
  canvas.ontouchmove=e=>{
    if(!pinch||e.touches.length!==2||playing)return;
    const [a,b]=e.touches;
    const ratio=Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)/pinch;
    if(ratio>1.12){
      pinch=0;
      inspect('zoom',point((a.clientX+b.clientX)/2,(a.clientY+b.clientY)/2),Math.max(2,ratio));
    }
  };
  async function demo(name){
    if(busy)return;
    busy='sample';refresh();pause.hidden=true;say('Loading sample…');
    try{
      const r=await fetch('demos/'+name+'.mp4');
      if(!r.ok)throw Error('Sample unavailable. Connect to the internet or open a local clip.');
      const sample=new File([await r.blob()],name+'.mp4',{type:'video/mp4'});
      if(disposed)return;
      busy='';pendingProject=null;resuming=false;accept(sample);
    }catch(e){busy='';refresh();say(e.message);}
  }
  fps.onchange=async()=>{
    line.output_fps=+fps.value;
    const token=++probe;
    checking=true;refresh();
    const supported=await browserAVC(clip,line.output_fps);
    if(token!==probe||disposed)return;
    checking=false;
    updateEncoders(supported);refresh();
  };
  paper.input.onchange=()=>edit({paper:paper.input.checked});
  meter.onchange=()=>{leave();stop();line.meter=+meter.value;request();};
  audio.input.onchange=()=>{line.audio=audio.input.checked;};
  splitExport.input.onchange=()=>previewMode(splitExport.input.checked?'split':'film');
  output.onchange=()=>{
    line.output_curve=+output.value;
    if(line.output_curve&&(line.codec===0||line.codec===5))line.codec=1;
    sync();
  };
  codec.onchange=()=>{
    line.codec=+codec.value;if(line.codec===0||line.codec===5)line.output_curve=0;sync();
  };
  transfer.onchange=()=>{
    probe++;checking=false;
    leave();line.input_curve=+transfer.value;stop();busy='index';refresh();
    worker.postMessage({type:'index',input:line.input_curve,output_fps:line.output_fps});
  };
  function load(p,resume=false){
    try{
      const decoded=parseProject(p,library);
      if(![0,1,2,5].includes(decoded.codec))throw Error('This project requires a Windows NVENC encoder.');
      leave();stop();pendingProject={line:decoded,frame:p.frame,digest:p.digest,split:p.split===true};resuming=resume;
      resetLabel(open,'Choose source clip');resetLabel(pick,'Choose source clip');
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
    leave();stop();worker?.terminate();
    probe++;checking=false;preferred.remove();retryGPU=false;
    processor.update({reset:true});
    rendered=-1;canvas.width=1;wipe.hidden=true;meta.textContent='';
    undos.length=redos.length=0;lastEdit=null;
    splitExport.input.checked=!!pendingProject?.split;
    mode=splitExport.input.checked?'split':'film';
    clip=null;pending=wanted=false;busy='index';
    line=pendingProject?.line??fresh({...library.defaults,...rolls.initial,seed:crypto.getRandomValues(new Uint32Array(1))[0]>>>1});
    n=pendingProject?.frame??0;title.textContent=file.name;refresh();say('Opening clip…');
    const url=new URL('../motion/processor.js',import.meta.url);
    if(new URLSearchParams(location.search).has('cpu'))url.search='cpu';
    worker=new Worker(url,{type:'module'});
    const instance=worker;
    worker.onmessage=({data})=>{if(instance===worker)receive(data);};
    worker.onerror=e=>{if(instance===worker)receive({type:'error',task:'index',message:e.message||'The Motion worker stopped.'});};
    worker.postMessage({type:'index',file,mobile:mobile(),input:line.input_curve,output_fps:line.output_fps,expected:pendingProject?.digest});
  }
  input.onchange=()=>{accept(input.files[0]);input.value='';};
  sheet.ondragover=e=>{e.preventDefault();e.stopPropagation();};
  sheet.ondrop=e=>{e.preventDefault();e.stopPropagation();accept(e.dataTransfer.files[0]);};
  sheet.onkeydown=e=>{
    if(e.defaultPrevented)return;
    if(e.key==='Escape'&&inspecting){e.preventDefault();leave();request();return;}
    if(scope&&e.key==='Escape')return;
    if(busy||!clip||e.target.matches('select,input')||(e.target.matches('button')&&e.code==='Space'))return;
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z')(e.shiftKey?redo:undo).click();
    else if(e.ctrlKey||e.metaKey||e.altKey)return;
    else if(e.code==='Space')play.click();
    else if(e.key.toLowerCase()==='m')inspect('strata');
    else if(e.key.toLowerCase()==='s')split.click();
    else if(e.key.toLowerCase()==='k')key.click();
    else if(e.key==='ArrowRight')seek(n+1);
    else if(e.key==='ArrowLeft')seek(n-1);
    else return;
    e.preventDefault();e.stopPropagation();
  };
  function exportVideo(){
    if(!clip||busy||checking)return;
    if(recovery.input.checked&&currentJob&&(
      currentJob.project.digest!==clip.digest||!!currentJob.project.split!==splitExport.input.checked||
      JSON.stringify(currentJob.project.timeline)!==JSON.stringify(record(clip,line,n).timeline))){
      say('Resume or discard the previous export first, or turn off checkpoints.');return;
    }
    leave();stop();busy='export';id++;wanted=false;refresh();say('Preparing export…');
    processor.update({reset:true,phase:'start',busy:true,codec:line.codec});
    worker.postMessage({type:'export',position:n,line,split:splitExport.input.checked,recover:recovery.input.checked});
  }
  async function getJob(){
    try{currentJob=await checkpoint('job');}
    catch{storage=false;recovery.input.checked=false;warning.textContent='Checkpoint storage is unavailable. Leave Motion open during export.';}
    if(!disposed)refresh();
  }
  function receive(data){
    if(disposed)return;
    switch(data.type){
      case 'status':
        if(data.stats?.codec===0&&line.codec===5){
          line.codec=0;syncEncoder();
        }
        if(data.phase)processor.update(data);
        say(data.message,data.done,data.total,data.backend&&data.deviceStatus?.software?'CPU · Software WebGPU':data.backend);break;
      case 'index':
        // Only choose a default for a fresh source. Re-indexing, projects
        // and checkpoint recovery retain the user's encoder.
        updateEncoders(data.hardwareAvailable,!clip&&!pendingProject);
        clip=data.clip;busy='';
        if(n>=clip.pts.length||line.keys.at(-1)?.[0]>=clip.pts.length){
          clip=null;refresh();say('Saved frame positions exceed the length of this clip.');return;
        }
        pendingProject=null;resetLabel(open,'Open clip');resetLabel(pick,'Choose video');
        fps.replaceChildren(...rateOptions(clip,line.output_fps).map(([value,label])=>new Option(label,value)));
        title.textContent=clip.name;meta.textContent=clip.width+' × '+clip.height+' · '+clip.fps.toFixed(2)+' fps · '+
          curves[clip.curve]+' · '+(clip.audio?clip.audio.toUpperCase():'Silent');
        sourceDetails.textContent=clip.name+' · '+meta.textContent;
        refresh();say('Rendering preview…');
        destination=null;rail.scrollTop=0;highlight(0);
        if(resuming){resuming=false;recovery.input.checked=true;exportVideo();}
        else request();
        break;
      case 'inspect':inspectResult(data);break;
      case 'frame':
        pending=false;
        if(busy)return;
        if(wanted){request();return;}
        if(data.id===id){
          if(playing){ahead.push(data);advance();}
          else present(data);
        }
        break;
      case 'paused':
        busy='';
        processor.update({...data,phase:'paused',busy:false});
        say(recovery.input.checked?'Paused. '+data.completed+' frames saved on this device.':'Export canceled.');
        getJob();break;
      case 'finished':
        busy='';saveMedia(data.file,stem()+(line.codec===2?'.mov':'.mp4'));
        processor.update({...data,phase:'finished',busy:false});
        say('Developed '+data.frames+' frames at '+clip.width+' × '+clip.height+' · '+(+(line.output_fps||clip.fps).toFixed(3))+' fps.');getJob();break;
      case 'error':
        if(data.task==='inspect'){if(data.id===inspectId){leave();say(data.message);}return;}
        if(data.task==='export')processor.update({phase:'error',busy:false});
        if(data.task==='index')processor.update({reset:true});
        busy='';pending=wanted=false;stop();
        if(data.task==='index'){clip=null;pendingProject=null;resuming=false;resetLabel(open,'Open clip');resetLabel(pick,'Choose video');}
        say(data.message);getJob();break;
    }
  }
  sheet.addEventListener('close',()=>{
    disposed=true;leave();stop();strip.close();resize.disconnect();worker?.terminate();
    sheet.classList.remove('motionShell');
    sheet.onkeydown=sheet.ondragover=sheet.ondrop=null;
  },{once:true});
  refresh();getJob();
  if(file)accept(file);else pick.focus({preventScroll:true});
}
