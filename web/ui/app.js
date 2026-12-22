// SPDX-License-Identifier: GPL-3.0-only
import {rawAccept,isRaw} from '../raw/index.js';
import {lenses,controls as lensControls} from '../optics/index.js';
import {catalog,filmSlug} from '../engine/profile.js';
import {Workspace} from './view.js';
import {Renderer,save} from './client.js';
import {devicePanel} from './device.js';
import {watchUpdates} from './updates.js';
import {localLibrary} from './catalog.js';
import {editorExchange} from './exchange.js';
let shelf,updateDevice,exchange,checkForUpdates;

const $=id=>document.getElementById(id),all=q=>[...document.querySelectorAll(q)];
const el=(tag,text,cls)=>{const a=document.createElement(tag);if(text!==undefined)a.textContent=text;if(cls)a.className=cls;return a;};
const paths={
 movie:'M3 9h18v11H3zM3 9 2 5l18-3 1 4-18 3M6 4l3 4m3-5 3 4m-5 5 5 2.5-5 2.5z',
 spark:'M10 4c0 5-3 8-8 8 5 0 8 3 8 8 0-5 3-8 8-8-5 0-8-3-8-8ZM18 2v6m-3-3h6m-2 11v4m-2-2h4',
 mask:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20m0 1v18m0-5 9-8m-9 3 7-6m-7 16 9-8',
 reference:'M14 9V3H3v12h6M9 9h12v12H9zM9 18l4-4 4 4 2-2 2 2',
 chart:'M3 4v16h18M7 15v-4m4 4V6m4 9V9m4 6V5',
 folder:'M2 18V5h7l2 3h11v10z M2 11h20',camera:'M2 7h5l2-3h6l2 3h5v13H2z M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
 grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
 strip:'M2 5h20v14H2zM9 5v14M15 5v14M4 8h1m-1 8h1m13-8h1m-1 8h1',
 undo:'M9 5L3 11l6 6M4 11h10q7 0 7 8',redo:'M15 5l6 6-6 6M20 11H10q-7 0-7 8',
 export:'M12 3v12m-5-5 5 5 5-5M3 15v5h18v-5',more:'M4 12h.5m7 0h.5m7 0h.5',
 scope:'M10 2h5v11h-5z M12.5 13v2M7 5a8 8 0 0 0 4 15h6M4 22h16M15 17h6',
 negative:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20v20M12 6h7m-7 4h9m-9 4h9m-9 4h7',
 split:'M9 4H2v16h7m6-16h7v16h-7M12 2v20',eye:'M2 12c5-10 15-10 20 0-5 10-15 10-20 0ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 compare:'M2 4h8v16H2zM14 4h8v16h-8z',single:'M2 4h20v16H2z',
 plus:'M4 12h16M12 4v16',minus:'M4 12h16',expand:'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6',
 reset:'M4 3v6h6M4 9a8.6 8.6 0 1 1 0 7',chevron:'M5 9l7 7 7-7',close:'M5 5l14 14M19 5 5 19',
 copy:'M8 8h13v13H8zM16 5V3H3v13h2',pan:'M12 2v20M2 12h20M8 6l4-4 4 4m0 12-4 4-4-4M6 8l-4 4 4 4m12-8 4 4-4 4'
};
for(const node of all('[data-icon]')){
  const id=node.dataset.icon;
  if(node.title)node.setAttribute('aria-label',node.title);
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('width','16');svg.setAttribute('height','16');
  svg.setAttribute('aria-hidden','true');
  const path=document.createElementNS(svg.namespaceURI,'path');
  for(const [key,val] of Object.entries({d:paths[id],fill:'none',stroke:'currentColor','stroke-width':id==='more'?3.6:1.7,
    'stroke-linecap':'round','stroke-linejoin':'round'}))path.setAttribute(key,val);
  svg.append(path);node.prepend(svg);
}
const action=(label,handler,cls='rim')=>{
  const b=el('button',label,cls);
  b.onclick=async()=>{try{await handler();}catch(e){failed(e);}};
  return b;
};
const press=(node,on)=>node.setAttribute('aria-pressed',String(!!on));
let toast;
function notice(msg,ms=3600){
  clearTimeout(toast);$('notice').hidden=false;$('notice').textContent=msg;
  toast=setTimeout(()=>$('notice').hidden=true,ms);
}
function failed(e){
  if(e.name==='AbortError')return;
  console.error(e);
  if($('sheet').open)$('content').append(el('p',e.message));
  else notice(e.message||'Could not complete edit',6500);
}

let aux,dialogVersion=0,clearPhotos;
function dismiss(){
  clearPhotos?.();clearPhotos=null;
  aux?.close();aux=null;dialogVersion++;
}
function show(title,large=false){
  dismiss();
  const sheet=$('sheet');
  sheet.classList.toggle('large',large);
  sheet.querySelector('h2').textContent=title;
  $('content').replaceChildren();
  if(!sheet.open)sheet.showModal();
  return $('content');
}
function close(){dismiss();$('sheet').close();}
$('close').onclick=close;$('sheet').oncancel=dismiss;
$('sheet').onclick=e=>{if(e.target===$('sheet')&&e.clientX<$('sheet').getBoundingClientRect().left)close();};
function render(frame,settings,opts={},type='develop'){
  aux??=new Renderer();
  return aux.run(frame,settings,opts,type);
}
let recorder,library,work,current,tab='Film',id=0;
const frames=[];
const seed=()=>crypto.getRandomValues(new Uint32Array(1))[0]&0x7fffffff;
const choices=()=>work.active?'b':'settings';
const settings=()=>current?.[choices()];
const viewingSource=()=>!!current?.aOriginal&&!work.active;
const defaults=()=>({...library.defaults,stock:library.stocks.findIndex(f=>f.key===library.recommended[0]),seed:seed()});
let autoLight=false;
try{autoLight=localStorage.getItem('silvercellar.autoLight')==='true';}catch{/* Storage may be disabled. */}
const describe=f=>[f.brand,'ISO '+f.iso,f.process].join(' · ');
function can(f){
  const node=el('span',undefined,'can');
  node.style.setProperty('--can',f.color);
  node.dataset.speed=f.iso;return node;
}
function histogram(img){
  // Keep this small plot on the same 2D rasterizer across repeated reads.
  // Switching backing stores can change edge coverage on an identical print.
  const c=$('hist'),ctx=c.getContext('2d',{willReadFrequently:true}),counts=new Float32Array(768),data=img.data;
  const step=4*Math.max(1,Math.floor(data.length/500000));
  for(let i=0;i<data.length;i+=step)for(let k=0;k<3;k++)counts[k*256+data[i+k]]++;
  const top=Math.max(...counts.slice().sort().slice(-9,-8),1);
  ctx.clearRect(0,0,c.width,c.height);
  ctx.globalCompositeOperation='lighter';
  for(let k=0;k<3;k++){
    ctx.fillStyle=['#bf4835ab','#43ac72b8','#4163bcca'][k];ctx.beginPath();ctx.moveTo(0,130);
    for(let j=0;j<256;j++)ctx.lineTo(j*2,130-121*Math.sqrt(counts[k*256+j]/top));
    ctx.lineTo(510,130);ctx.closePath();ctx.fill();
  }
}
function photoReady(v){
  shelf?.changed();updateDevice?.();
  if(!v.id){
    if(current.readLight){
      current.readLight=false;
      if(v.info.lamplight){
        remember();
        current.autoPrint=v.info.lamplight;
        current.settings={...current.autoPrint};
        v.settings={...current.settings};
        current.b.format=current.settings.format;
        sync();
        notice('Lamplight · 16 mm night print. Undo for the standard print.');
      }
    }
    $('dimensions').textContent=v.info.sourceWidth+' × '+v.info.sourceHeight;
    $('export').disabled=false;
    if(!work.negative&&work.cam.layer===-1){
      const thumb=document.createElement('canvas');thumb.width=192;thumb.height=128;
      const scale=Math.max(192/v.image.width,128/v.image.height);
      const w=v.image.width*scale,h=v.image.height*scale;
      thumb.getContext('2d').drawImage(v.image,(192-w)/2,(128-h)/2,w,h);
      current.thumb.src=thumb.toDataURL('image/jpeg',.86);
      current.caption.textContent=v.source?'Original':library.stocks[current.settings.stock].name;
    }
  }
  if(work.active===v.id)histogram(v.info);
}
function drawStatus(){
  shelf?.cameraChanged();
  const micro=work.inStrata();
  press($('strata'),micro);press($('one'),work.cam.native);
  press($('negative'),work.negative);press($('original'),work.original);
  $('guide').textContent=micro?'Drag to orbit  ·  Shift to pan  ·  Click a grain':
    work.original||current?.aOriginal&&!work.pair?'Original photograph':'Scroll to explore the emulsion  ·  Hold Space for original';
  if(micro&&!work.wasMicro)mode('Strata');
  // A held source preview is momentary. A change to a flat view (including
  // Negative or an Original-only layout) ends the current orbit.
  if(!work.original){
    if(work.wasMicro&&!micro)work.resetOrientation();
    work.wasMicro=micro;
  }
  $('mode').value=work.cam.mode;
  recorder?.drawn();
}
function mode(name){
  if(tab==='Strata'&&name!=='Strata')work.resetOrientation();
  if(name!==tab)$('panel').scrollTop=0;
  tab=name;
  for(const b of all('[data-tab]'))press(b,b.dataset.tab===name);
  for(const s of all('#panel section'))s.hidden=s.id!==(name==='Strata'?'micro':name.toLowerCase());
  work.schedule();
}
const controls=[];
function range(parent,key,title,min,max,step=0.01,unit='',micro=false){
  const group=el('div',undefined,'control'),line=el('label'),input=el('input');
  input.type='range';input.id=(micro?'micro-':'track-')+key;line.htmlFor=input.id;
  input.min=min;input.max=max;input.step=step;
  const target=()=>micro?work.cam:settings();
  let initial;
  function update(){
    const value=+input.value;
    input.style.setProperty('--fill',(100*(value-min)/(max-min))+'%');
    valueBox.textContent=(min<0&&value>0?'+':'')+value.toFixed(step===1?0:step===.1?1:2)+unit;
  }
  const set=()=>{
    const v=Number(input.value);update();
    if(micro){
      work.cam[key]=v;
      if(key==='near'&&v>work.cam.far)work.cam.far=v;
      if(key==='far'&&v<work.cam.near)work.cam.near=v;
      if(key==='near'||key==='far')sync();
      work.schedule();
    }else{
      remember(choices()+'-'+key);target()[key]=v;
      work.edit(work.active);
    }
  };
  const reset=()=>{input.value=initial;set();};
  const valueBox=action('',reset,'');valueBox.title='Restore default';
  // Touch browsers can emit an input on contact before identifying a vertical
  // page scroll. Defer that first value until a tap or horizontal drag wins.
  let finger=null;
  const commit=()=>{
    const pending=finger;finger=null;
    if(pending?.value!==undefined){input.value=pending.value;set();}
  };
  input.onpointerdown=e=>{
    if(e.pointerType==='touch')finger={x:e.clientX,y:e.clientY,initial:input.value};
  };
  input.onpointermove=e=>{
    if(finger){
      const x=Math.abs(e.clientX-finger.x);
      if(x>8&&x>Math.abs(e.clientY-finger.y))commit();
    }
  };
  input.onpointercancel=()=>{finger=null;};
  input.onpointerup=commit;
  input.oninput=()=>{
    if(finger){finger.value=input.value;input.value=finger.initial;}
    else set();
  };
  input.ondblclick=reset;
  line.append(title,valueBox);group.append(line,input);$(parent).append(group);
  controls.push(()=>{const v=target()[key];initial??=micro?v:library.defaults[key];input.value=v;update();});
}
function choice(parent,key,title,options,micro=false){
  const line=el('label',title,'choice'),input=el('select');
  input.id='choice-'+key;
  for(const o of options) input.add(new Option(...(Array.isArray(o)?o:[o,o])));
  input.onchange=()=>{
    if(micro){work.cam[key]=+input.value;work.clearSelection();work.render();}
    else apply({...settings(),[key]:input.value});
  };
  line.append(input);$(parent).append(line);controls.push(()=>input.value=(micro?work.cam:settings())[key]);
}
function buildControls(){
  for(const spec of [['exposure','Exposure',-4,4,.05,' EV'],['wb','White balance',-1,1],
    ['push','Push / pull',-2,2,.05],['contrast','Contrast',.5,1.5],['grain','Grain',0,2],['halation','Halation',0,2]])
    range('filmControls',...spec);
  choice('filmControls','format','Film gate',Object.keys(library.gates));
  choice('process','lens','Lens',lenses);
  const lens=el('details');lens.id='lensControls';
  lens.append(el('summary','Focus and optics'),el('small','Lens coefficients are estimates. Defocus uses an estimated subject and ground plane. A grayscale depth map can override them. White is nearest, mid-gray at focus.'));
  $('process').append(lens);
  for(const spec of lensControls)range('lensControls',...spec);
  const depth=el('input');depth.type='file';depth.accept='image/png,image/jpeg,image/webp';depth.hidden=true;depth.id='depthMap';
  const load=action('Load depth map',()=>depth.click());
  const remove=action('Clear',()=>{remember();current.depthMap=null;work.render();sync();});
  const actions=el('div',undefined,'row');actions.append(load,remove,depth);
  depth.onchange=async()=>{
    const frame=current,file=depth.files[0];depth.value='';
    if(!file)return;
    let bmp;
    try{
      bmp=await createImageBitmap(file,{imageOrientation:'from-image'});
      if(frame!==current)return;
      const c=el('canvas'),factor=Math.min(1,768/Math.max(bmp.width,bmp.height));
      const w=c.width=Math.max(1,Math.round(bmp.width*factor)),h=c.height=Math.max(1,Math.round(bmp.height*factor));
      const ctx=c.getContext('2d');ctx.drawImage(bmp,0,0,w,h);
      const rgba=ctx.getImageData(0,0,w,h).data,data=new Uint8Array(w*h);
      for(let i=0;i<w*h;i++)data[i]=Math.round(.2126*rgba[4*i]+.7152*rgba[4*i+1]+.0722*rgba[4*i+2]);
      remember();frame.depthMap={w,h,data,id:crypto.randomUUID()};work.render();sync();
      notice('Depth map loaded. Raise Defocus to see its effect.');
    }catch(e){failed(e);}finally{bmp?.close();}
  };
  lens.append(actions);
  controls.push(()=>{remove.hidden=!current.depthMap;load.textContent=current.depthMap?'Replace depth map':'Load depth map';});
  $('process').append(el('h3','Exposure & optics'));
  for(const spec of [['diffusion','Diffusion',0,1],['flash','Pre-flash',0,1],['seconds','Exposure time',.01,7200,.01,' s'],
   ['age','Years expired',0,80,1],['storage_c','Storage',-20,45,1,' °C'],['temperature','Developer Δ',-10,10,.25,' °C'],
   ['exhaustion','Exhaustion',0,1],['bleach','Bleach bypass',0,1],['cross_process','Cross-process',0,1]]){
    if(spec[0]==='age')$('process').append(el('h3','Chemistry'));
    range('process',...spec);
  }
  const second=el('input');second.type='file';second.accept='image/*,.tif,.tiff,.exr,.hdr,.heic,.heif,.hif,'+rawAccept;second.hidden=true;second.id='secondFrame';
  const addSecond=action('Second frame',()=>second.click());
  const clearSecond=action('Clear',()=>{remember();current.second=null;work.render();sync();});
  const double=el('div',undefined,'row'),caption=el('small');
  second.onchange=()=>{
    const file=second.files[0];second.value='';
    if(!file)return;
    remember();current.second=file;work.render();sync();
  };
  double.append(addSecond,clearSecond,second);
  $('process').append(el('h3','Double exposure'),double,caption);
  range('process','double_ev','Second exposure',-6,4,.25,' EV');
  controls.push(()=>{
    caption.textContent=current.second?.name||'Add a second photograph to the same exposure.';
    addSecond.textContent=current.second?'Replace second frame':'Second frame';
    clearSecond.hidden=!current.second;
    $('track-double_ev').disabled=!current.second;
  });
  $('process').append(el('h3','Film handling'));
  for(const [key,title] of [['leaks','Light leaks'],['scratches','Scratches'],['pressure','Pressure marks']])range('process',key,title,0,1);
  choice('print','print_mode','Print path',library.prints);
  const line=el('label','Print on paper','choice'),paper=el('input');
  paper.type='checkbox';paper.onchange=()=>apply({...settings(),paper:paper.checked});
  controls.push(()=>{paper.checked=settings().paper;line.hidden=settings().print_mode!=='Standard';});
  line.append(paper);$('print').append(line);
  choice('print','scanner','Scanner',library.scanners);
  for(const spec of [['balance','Color balance',-1,1],['print_ev','Brightness',-4,4,.05,' EV'],
   ['grade','Paper grade',0,5,.25],['texture','Paper surface',0,1],['enlarger_f','Enlarger ƒ',2,32,.5],['enlargement','Magnification',1,50,.5],
   ['hdr_ev','Input gain',-8,8,.1,' EV'],['highlights','Compress highlights',0,2],['hdr_gain','Headroom',0,4,.1,' EV']])
    range('print',...spec);
  choice('volumeControls','layer','Record',[['All',-1],['Red',0],['Green',1],['Blue',2]],true);
  for(const spec of [['near','Near cut',0,100,1,'%'],['far','Far cut',0,100,1,'%'],['gap','Separation',0,12,.1,' µm'],
    ['slice','Y slice',.2,48,.1,' µm'],['lightAngle','Light direction',0,360,1,'°'],
    ['aperture','Objective aperture',0,.6,.01,''],['focus','Focus depth',-10,10,.1,' µm'],['exposure','Illumination',-4,4,.1,' EV']]){
    if(spec[0]==='lightAngle')$('volumeControls').append(el('h3','Microscope optics'));
    range('volumeControls',...spec,true);
  }
  $('volumeControls').append(el('small','Optical controls affect the microscope view. Light transport shows site attenuation. A site represents a modeled grain or cluster.'));
}
const comparisonActions={
  single:{next:'split',label:'Split',tip:'Split the photo with a draggable divider'},
  split:{next:'compare',label:'Compare',tip:'Compare A and B side by side'},
  compare:{next:'single',label:'Default view',tip:'Return to the developed photo on A'}
};
function syncComparison(){
  const button=$('compare'),{next,label,tip}=comparisonActions[work.layout];
  button.title=tip+' (C)';
  button.setAttribute('aria-label',label);
  button.querySelector('span').textContent=label;
  button.dataset.icon=next;
  button.querySelector('path').setAttribute('d',paths[next]);
}
function sync(){
  shelf?.changed();updateDevice?.();
  syncComparison();
  const source=viewingSource();
  $('shortcuts').hidden=source||!current;
  $('originalPanel').hidden=!source;
  $('panel').hidden=$('tabs').hidden=$('reset').hidden=$('stockInfo').hidden=source;
  $('negative').disabled=$('strata').disabled=source&&(!work.pair||current.bOriginal);
  if(!current)return;
  const f=library.stocks[settings().stock];
  const b=$('stock');
  const icon=can(f);icon.hidden=source;b.querySelector('.can').replaceWith(icon);
  b.querySelector('strong').textContent=source?'Original':f.name;
  b.querySelector('small').textContent=source?'':describe(f);
  b.title=source?'Choose a film stock':f.description+' · '+f.evidence;
  $('resumePrint').textContent='Resume '+f.name;
  $('stockInfo').setAttribute('aria-label','About '+f.name);
  $('chosenFilm').hidden=b.hidden=work.pair;$('sides').hidden=!work.pair;
  if(work.pair){
    for(const [index,label] of ['A','B'].entries()){
      const original=index?current.bOriginal:current.aOriginal;
      const film=library.stocks[(index?current.b:current.settings).stock];
      const button=$('stock'+label);
      button.querySelector('strong').textContent=original?'Original':film.name;
      button.title='Choose film for '+label+' · '+(original?'Original':film.name);
      press($('side'+label),work.active===index);
    }
    $('sideB').setAttribute('aria-label',current.bOriginal?'Choose a film to edit B':'Edit B');
  }
  $('undo').disabled=!current.undo.length;$('redo').disabled=!current.redo.length;
  $('filename').textContent=current.name;$('count').textContent=(frames.indexOf(current)+1)+' / '+frames.length;
  press($('scientific'),work.cam.scientific);
  press($('optical'),!work.cam.scientific);press($('pan'),work.cam.pan);
  for(const fn of controls)fn();
  if(work.views[work.active].info)histogram(work.views[work.active].info);
}
function snapshot(f=current){
  const {settings,b,aOriginal,bOriginal,masks,negativeScan,depthMap,second}=f;
  return {settings:{...settings},b:{...b},aOriginal,bOriginal,active:f===current?work.active:f.active??0,masks,negativeScan,depthMap,second};
}
function applyRoll(items){
  let refresh=false;
  for(const {frame:f,settings:s} of items){
    if(!frames.includes(f))continue;
    f.undo.push(snapshot(f));if(f.undo.length>80)f.undo.shift();
    f.redo=[];f.lastKey=null;f.readLight=false;
    f.aOriginal=false;f.active=0;
    f.settings={...s,seed:f.settings.seed};f.b.format=s.format;
    if(f===current)refresh=true;
  }
  if(refresh){work.active=0;work.clearSelection();work.render();sync();}
  shelf.changed();
}
function remember(key){
  shelf?.changed();
  current.readLight=false;
  if(!key||current.lastKey!==key||Date.now()-current.lastChange>550){
    current.undo.push(snapshot());if(current.undo.length>80)current.undo.shift();
    current.redo=[];$('redo').disabled=true;$('undo').disabled=false;
  }
  current.lastKey=key;current.lastChange=Date.now();
}
function history(from,to){
  if(!current?.[from].length)return;
  current[to].push(snapshot());
  const {active,...state}=current[from].pop();
  Object.assign(current,state);current.lastKey=null;
  work.active=work.pair&&!current.bOriginal?active:0;
  work.clearSelection();work.render();sync();
}
function apply(s,index=work.active){
  if(!current)return;
  remember();
  work.active=index;
  current[index?'bOriginal':'aOriginal']=false;
  const gate=settings().format!==s.format;
  current[choices()]={...s,seed:current.settings.seed};
  if(gate){current.b.format=current.settings.format=s.format;work.fit();work.clearSelection();}
  work.render(gate?undefined:work.active);sync();
}
function switchFrame(f){
  if(current===f)return;
  if(!current)emptyRoll(false);
  if(current){
    work.resetOrientation();
    current.camera={...work.cam};
    current.layout=work.layout;
    current.active=work.active;
  }
  current=f;work.active=0;
  for(const frame of frames)press(frame.button,frame===f);
  // Scroll only the horizontal strip, without pulling a phone user down the page.
  const strip=$('frames'),bounds=strip.getBoundingClientRect(),thumb=f.button.getBoundingClientRect();
  strip.scrollLeft+=Math.min(0,thumb.left-bounds.left)+Math.max(0,thumb.right-bounds.right);
  $('export').disabled=true;work.resetFrame(f);
  if(f.layout&&f.layout!==work.layout)work.compare(f.layout);
  work.active=work.pair?(f.active??0):0;
  sync();
}
function emptyRoll(empty){
  $('rail').inert=document.querySelector('nav').inert=empty;
  for(const id of ['copy','contact','test'])$(id).disabled=empty;
  if(!empty)return;
  current=null;
  if(recorder?.active())recorder.toggle();
  work.compare('single');work.resetFrame(null);
  sync();
  document.body.classList.remove('wide');
  mode('Film');
  $('empty').hidden=false;
  $('notice').hidden=true;
  $('sides').hidden=true;
  $('chosenFilm').hidden=$('stock').hidden=false;
  for(const id of ['negative','original','strata','one'])press($(id),false);
  $('undo').disabled=$('redo').disabled=$('export').disabled=true;
  $('count').textContent='0 / 0';
  for(const id of ['filename','dimensions','guide','location'])$(id).textContent='';
  for(const id of ['hist','navmap'])$(id).width=$(id).width;
}
function removeFrame(f){
  shelf?.changed();
  const index=frames.indexOf(f);
  if(index<0)return;
  frames.splice(index,1);
  f.button.remove();
  f.releaseThumb?.();
  // Closed tool dialogs can still have callbacks pointing at the last photo.
  $('content').replaceChildren();
  if(!frames.length)emptyRoll(true);
  else if(current===f)switchFrame(frames[Math.min(index,frames.length-1)]);
  else sync();
  (current?.button||$('add')).focus({preventScroll:true});
}
const frameMenu=$('frameMenu');
let menuFrame,backdropDown;
function positionMenu(){
  const r=menuFrame.button.getBoundingClientRect();
  const x=r.left+(r.width-frameMenu.offsetWidth)/2,h=frameMenu.offsetHeight;
  const y=r.top>=h+16?r.top-h-8:r.bottom+8;
  frameMenu.style.left=Math.max(8,Math.min(innerWidth-frameMenu.offsetWidth-8,x))+'px';
  frameMenu.style.top=Math.max(8,Math.min(innerHeight-h-8,y))+'px';
}
function frameOptions(f){
  if(frameMenu.open||!f.button.isConnected)return;
  menuFrame=f;backdropDown=false;
  $('frameTitle').textContent=f.name;
  frameMenu.showModal();positionMenu();
  window.addEventListener('resize',positionMenu);
}
frameMenu.onclose=()=>{
  if(frameMenu.open)return;
  window.removeEventListener('resize',positionMenu);
  menuFrame=null;
};
// Releasing a long press can synthesize a click on the new backdrop. Only
// dismiss when the gesture also started there.
frameMenu.onpointerdown=e=>{
  const {left,right,top,bottom}=frameMenu.getBoundingClientRect();
  backdropDown=e.target===frameMenu&&(e.clientX<left||e.clientX>right||e.clientY<top||e.clientY>bottom);
};
frameMenu.onclick=e=>{if(backdropDown&&e.target===frameMenu)frameMenu.close();};
$('keepFrame').onclick=()=>frameMenu.close();
$('deleteFrame').onclick=()=>{frameMenu.close();removeFrame(menuFrame);};
function add(blob,name,s=defaults(),thumbURL,masks=[],negativeScan=null,depthMap=null){
  const f={name,blob,masks,negativeScan,depthMap,settings:{...s},b:{...s},aOriginal:false,bOriginal:true,split:.5,undo:[],redo:[],id:++id};
  const b=action('',()=>switchFrame(f),'thumb');
  attachHold(b,()=>frameOptions(f),true);
  b.setAttribute('aria-haspopup','dialog');
  b.setAttribute('aria-keyshortcuts','Shift+F10');
  f.thumb=el('img');f.thumb.alt='';f.caption=el('span',name);
  b.title=name;b.setAttribute('aria-label',name);f.button=b;
  if(thumbURL&&!thumbURL.startsWith('blob:'))f.thumb.src=thumbURL;
  else if(!isRaw(blob)&&blob.size<12500000&&frames.length<12){
    const url=URL.createObjectURL(blob);
    f.releaseThumb=f.thumb.onload=f.thumb.onerror=()=>{
      URL.revokeObjectURL(url);
      f.releaseThumb=f.thumb.onload=f.thumb.onerror=null;
    };
    f.thumb.src=url;
  }
  b.append(f.thumb,f.caption);$('frames').append(b);frames.push(f);return f;
}
function accept(files){
  const clip=[...files].find(f=>f.type.startsWith('video/')||/\.(scmotion|mov|mp4|m4v|mkv|avi|webm|mts|m2ts|mxf)$/i.test(f.name));
  if(clip){openMotion(clip).catch(failed);return;}
  const projects=[...files].filter(f=>/\.silverframe$/i.test(f.name));
  if(projects.length){
    (async()=>{
      const {unpack}=await import('./frame.js');
      const decoded=[];
      for(const file of projects)decoded.push(await unpack(file,parseRecipe));
      const list=decoded.map(d=>{
        const f=add(d.blob,d.name,d.a,undefined,d.masks,d.negativeScan,d.depthMap);
        f.second=d.second;
        f.b=d.b;f.aOriginal=d.aOriginal;f.bOriginal=d.bOriginal;f.split=d.split;f.camera=d.camera;f.layout=d.layout;f.active=d.active;return f;
      });
      switchFrame(list[0]);
      if(work.cam.mode!=='photo'&&work.cam.pitch)mode('Strata');
      if(projects.length<files.length)notice('Opened the saved edits. Add the other images separately.');
    })().catch(failed);
    return;
  }
  const images=[...files].filter(f=>isRaw(f)||f.type.startsWith('image/')||/\.(jpe?g|png|webp|avif|heic|heif|hif|tiff?|exr|hdr)$/i.test(f.name));
  if(!images.length){notice('Choose an image your browser can decode.');return;}
  const first=frames.length;
  for(const f of images)add(f,f.name).readLight=autoLight;
  switchFrame(frames[first]);
}

function editSide(index){
  if(index&&current.bOriginal)return librarySheet(1);
  work.active=index;sync();
}
// A separate modal keeps the library search, scroll position and A/B side intact.
function filmInfo(f){
  $('infoTitle').textContent=f.name;
  const summary=el('div',undefined,'row'),spec=el('div');
  spec.append(el('strong',describe(f)),el('small',f.category+' · '+f.evidence));
  summary.append(can(f),spec);
  $('infoBody').replaceChildren(summary,el('p',f.description),el('h3','When to use it'),
    el('p',f.guide[0]),el('h3','Try this'),el('p',f.guide[1]));
  $('filmInfo').showModal();
  $('filmInfo').scrollTop=0;
}
$('infoClose').onclick=()=>$('filmInfo').close();

function attachHold(b,open,contextMenu=false){
  let timer,blocked=false;
  const cancel=()=>clearTimeout(timer);
  const show=()=>{
    cancel();
    if(!b.isConnected)return;
    blocked=true;
    open();
  };
  b.onpointerdown=e=>{
    cancel();
    blocked=false;
    if(!e.isPrimary||e.button!==0||contextMenu&&e.pointerType==='mouse')return;
    const {clientX:x,clientY:y,pointerId,pointerType}=e;
    // WebKit can send a mouse leave while a finger is still holding the card.
    const samePointer=event=>event.pointerId===pointerId&&event.pointerType===pointerType;
    b.onpointermove=event=>{
      if(samePointer(event)&&Math.hypot(event.clientX-x,event.clientY-y)>9)cancel();
    };
    b.onpointerup=b.onpointercancel=b.onpointerleave=b.onlostpointercapture=event=>{
      if(samePointer(event))cancel();
    };
    timer=setTimeout(show,520);
  };
  b.oncontextmenu=e=>{e.preventDefault();if(contextMenu)show();};
  b.onkeydown=e=>{
    if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')){e.preventDefault();show();}
  };
  b.addEventListener('click',e=>{
    if(blocked&&e.detail){e.preventDefault();e.stopImmediatePropagation();}
    blocked=false;
  },true);
}

function filmOrder({stocks,recommended}=library){
  // Sort display records only. Numeric IDs in saved edits never move.
  const films=stocks.map((f,i)=>({f,i,rank:recommended.indexOf(f.key)}));
  const order=({rank})=>rank<0?recommended.length:rank;
  return films.sort((a,b)=>order(a)-order(b));
}
function chooseFilm(i,index=work.active){
  const base=index?current.b:current.settings;
  // Don't stack Lamplight's optics and paper on a newly selected recommended stock.
  const fresh=!index&&current.autoPrint&&library.recommended.includes(library.stocks[i].key)&&
    JSON.stringify(base)===JSON.stringify(current.autoPrint);
  const start=fresh?{...library.defaults,format:current.bOriginal?library.defaults.format:base.format}:base;
  apply({...start,stock:i},index);
}
function librarySheet(index=work.active){
  const base=index?current.b:current.settings;
  const body=show(work.pair?'Choose film for '+'AB'[index]:'Film library',true);
  const original=index?'bOriginal':'aOriginal';
  filmCards(body,{
    stocks:library.stocks,recommended:library.recommended,selected:base.stock,original:current[original],
    onSelect:i=>chooseFilm(i,index),
    onOriginal(){
      if(current[original])return;
      remember();current[original]=true;work.active=0;
      // Keep the other side a print when switching the source across a split.
      const other=index?'aOriginal':'bOriginal';
      const swap=work.pair&&current[other];
      if(swap){
        current[other]=false;
        work.active=1-index;
      }
      work.clearSelection();
      if(work.negative||swap){work.negative=false;work.render();}
      else work.render(index);
      sync();
    }
  },close);
}

// Motion already owns #sheet. Keep its worker, timeline and scroll position
// alive underneath the picker, including while a third dialog shows film info.
const motionFilms=$('motionFilms');
$('motionFilmsClose').onclick=()=>motionFilms.close();
motionFilms.onclose=()=>{if(!motionFilms.open)$('motionFilmContent').replaceChildren();};
function openFilmLibrary(options){
  filmCards($('motionFilmContent'),options,()=>motionFilms.close());
  motionFilms.showModal();
  motionFilms.scrollTop=0;
}
// Accept common spellings of film gauges and independent format/stock terms.
const filmSearch=text=>text.toLowerCase().replace(/\bsuper[\s-]*(8|16)\b/g,'super$1').replace(/(\d)\s+mm\b/g,'$1mm');
function filmCards(body,{stocks,recommended,selected,original,onSelect,onOriginal},dismissLibrary){
  const dialog=body.closest('dialog'),video=dialog===motionFilms;
  const filters=el('div',undefined,'row'),query=el('input'),category=el('select');
  query.type='search';query.id=video?'motionSearch':'search';query.placeholder='Search films';
  query.setAttribute('aria-label','Search by film, brand or process');category.setAttribute('aria-label','Film category');
  for(const tag of new Set(['All films','Recommended',...stocks.map(s=>s.category)]))category.add(new Option(tag,tag));
  filters.append(query,category);
  const grid=el('div',undefined,'grid libraryGrid'),note=el('small');
  const films=filmOrder({stocks,recommended});
  const prompt=video?'Choose a film to develop this clip.':'Choose a film to develop this photo.';
  function update(){
    grid.replaceChildren();let n=0;
    const search=filmSearch(query.value.trim()),terms=search.split(/\s+/);
    if(category.value==='All films'&&'original'.includes(search)){
      const card=el('div',undefined,'filmCard');
      const source=action('Original',()=>{onOriginal();dismissLibrary();},'originalChoice');
      press(source,!!original);card.append(source);grid.append(card);
    }
    films.forEach(({f,i,rank})=>{
      if(category.value==='Recommended'){
        if(rank<0)return;
      }else if(category.value!=='All films'&&f.category!==category.value)return;
      const aliases=f.key==='ember'?'Equinox 640T Ember 640T Amber 640T':'';
      const text=filmSearch([f.name,f.brand,f.description,f.process,f.iso,f.category,f.key,aliases].join(' '));
      if(!terms.every(term=>text.includes(term)))return;
      const b=action('',()=>{onSelect(i);dismissLibrary();},'stock');
      const t=el('span');t.append(el('strong',f.name),el('small',f.brand+' · '+f.process));
      b.dataset.key=f.key;
      b.setAttribute('aria-description',f.guide.join(' '));
      b.setAttribute('aria-keyshortcuts','Shift+F10');
      b.append(can(f),t);
      if(rank>=0)b.append(el('span','Recommended','ribbon'));
      press(b,!original&&selected===i);
      attachHold(b,()=>{if(dialog.open)filmInfo(f);});
      const card=el('div',undefined,'filmCard'),info=action('',()=>filmInfo(f),'filmInfo');
      info.setAttribute('aria-label','About '+f.name);info.setAttribute('aria-haspopup','dialog');
      card.append(b,info);grid.append(card);n++;
    });
    note.textContent=n+' film'+(n===1?'':'s')+' · '+(original?prompt:stocks[selected].description);
  }
  category.onchange=query.oninput=update;
  body.replaceChildren(filters,note,el('small','Tap to select a film. Touch and hold for details.','holdHint'),grid);update();
}
async function proofs(bracket=false){
  const base=settings(),shelf=show(bracket?'Exposure test strip':'Contact sheet',true),version=dialogVersion;
  const strip=bracket?[-2,-1,0,1,2].map(ev=>({...base,exposure:Math.max(-4,Math.min(4,base.exposure+ev))})):
    Array.from(new Set([base.stock,4,6,3,2,5,14,1,0])).slice(0,8).map(stock=>({...base,stock}));
  const hint=el('small','Choose a proof to edit its development.'),grid=el('div',undefined,'grid');
  shelf.append(hint,grid);
  const cards=strip.map(s=>{
    const b=action('',()=>{apply(s);close();},'proof');
    press(b,bracket?s.exposure===base.exposure:s.stock===base.stock);
    const canvas=el('canvas'),name=bracket?s.exposure.toFixed(2)+' EV':library.stocks[s.stock].name;
    b.append(canvas,el('span',name));grid.append(b);
    return canvas;
  });
  for(let i=0;i<strip.length&&version===dialogVersion;i++){
    const img=await render(current,strip[i],{maxSize:350});
    if(version!==dialogVersion)return;
    const c=cards[i];c.width=img.width;c.height=img.height;
    c.getContext('2d').putImageData(new ImageData(img.data,img.width,img.height),0,0);
  }
}
const stem=()=>current.name.replace(/\.[^.]+$/,'').replace(/[^\w. -]/g,'_');
function recipe(){
  const preset={...settings(),seed:0},film=library.stocks[preset.stock];
  save(new Blob([JSON.stringify({silvercellar:2,film:film.key,settings:preset},null,2)],{type:'application/json'}),
      stem()+'-'+filmSlug(film)+'.silver');
}
async function loadRecipe(file){
  if(file.size>2e6)throw new Error('Recipe exceeds two megabytes.');
  const raw=JSON.parse(await file.text());
  apply(parseRecipe(raw));close();notice('Recipe applied');
}
function parseRecipe(raw){
  const stock=library.stocks.findIndex(f=>f.key===raw.film);
  if(raw.silvercellar!==2||stock<0||!raw.settings)throw new Error('Unknown recipe.');
  const values={...library.defaults,stock};
  const strings={lens:lenses,format:Object.keys(library.gates),scanner:library.scanners,print_mode:library.prints};
  for(const [key,val] of Object.entries(raw.settings)){
    if(key==='stock'||key==='seed'||JSON.stringify(val)===JSON.stringify(values[key]))continue;
    const input=$('track-'+key);
    if(input&&typeof val==='number'&&Number.isFinite(val)&&val>=+input.min&&val<=+input.max||
      Object.hasOwn(strings,key)&&strings[key].includes(val)||key==='paper'&&typeof val==='boolean')values[key]=val;
    else if(key==='calibration'&&Array.isArray(val)&&val.length===30&&val.every(n=>Number.isFinite(n)&&Math.abs(n)<=16))values[key]=val;
    else throw new Error('This recipe needs the desktop app for '+key+'.');
  }
  return values;
}
// A download on iOS goes to Files. Hand the encoded file to the system
// share sheet so the photographer can choose Save Image or Save Video.
const ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||
  (/Macintosh/.test(navigator.userAgent)&&navigator.maxTouchPoints>1);
const forPhotos=blob=>ios&&/^(image\/(jpeg|png|webp|heic|heif|gif|avif)|video\/mp4)$/.test(blob.type);
function canShareFile(file){
  try{return !!navigator.share&&!!navigator.canShare?.({files:[file]});}
  catch{return false;}
}
function offerPhotos(parent,blob,name,auto=false){
  const file=blob instanceof File?blob:new File([blob],name,{type:blob.type});
  const video=file.type==='video/mp4',choice=video?'Save Video':'Save Image';
  const box=el('div',undefined,'stack photoSave'),hint=el('p');
  const photos=action('Save to Photos',()=>share(false),'primary');
  const files=action('Save to Files',()=>save(file,name));
  hint.setAttribute('role','status');
  const instructions='Tap Save to Photos, then choose “'+choice+'”.';
  hint.textContent=instructions;
  box.append(hint,photos,files);parent.append(box);
  let url;
  function manual(){
    photos.hidden=true;
    if(video){hint.textContent='This browser can only save this recording to Files.';return;}
    // Leave the native touch callout enabled on the full-resolution image.
    const image=el('img');
    image.alt='Touch and hold to save to Photos';
    image.onerror=()=>{hint.textContent='This browser cannot display the image. Try Save to Files.';image.remove();};
    image.src=url=URL.createObjectURL(file);
    hint.textContent='Touch and hold this image, then choose “Save to Photos” or “Save Image”.';
    photos.before(image);
  }
  async function share(automatic){
    photos.disabled=true;
    try{await navigator.share({files:[file]});}
    catch(e){
      if(!box.isConnected||e.name==='AbortError')return;
      if(automatic&&e.name==='NotAllowedError')hint.textContent='Ready. '+instructions;
      else manual();
    }finally{photos.disabled=false;}
  }
  if(!canShareFile(file))manual();
  // A full-resolution render can outlive the tap that started development.
  // Keep the finished file ready for a fresh tap, including after cancellation.
  else if(auto&&navigator.userActivation?.isActive!==false)share(true);
  return ()=>{box.remove();if(url)URL.revokeObjectURL(url);};
}
function saveMedia(blob,name){
  if(!forPhotos(blob))return save(blob,name);
  // A capture can finish over another tool, including the negative editor.
  const dialog=el('dialog'),head=el('div',undefined,'dialogHead');
  const title=blob.type==='video/mp4'?'Save video':'Save image';
  dialog.setAttribute('aria-label',title);
  head.append(el('h2',title),action('Close',()=>dialog.close()));
  dialog.append(head);document.body.append(dialog);
  const release=offerPhotos(dialog,blob,name);
  dialog.onclose=()=>{release();dialog.remove();};
  dialog.showModal();
}
async function exportPhoto(){
  const {gpsControl,withGPS}=await import('./gps.js');
  if(!current)return;
  const frame=current;
  const v=work.views[work.active],s=settings(),f=library.stocks[s.stock];
  const body=show('Export photograph'),size=v.info;
  if(viewingSource()){
    const {blob}=current,name=blob.name||stem()+'.jpg';
    body.append(el('p','Save the full original file with all metadata, including location if present.'));
    if(forPhotos(blob))clearPhotos=offerPhotos(body,blob,name);
    else body.append(action('Save original',()=>save(blob,name),'primary'));
    body.append(action('Add to queue',()=>shelf.enqueue('original')));
    return;
  }
  if(!size){body.append(el('p','Wait until the development is ready.'));return;}
  body.append(el('p',(work.pair?'AB'[work.active]+' · ':'')+f.name+' · '+size.sourceWidth+' × '+size.sourceHeight+' · sRGB'));
  const format=el('select');format.setAttribute('aria-label','File format');
  for(const [title,value] of [['JPEG · high quality','jpeg'],['PNG · lossless','png'],['WebP','webp'],['16-bit PNG · sRGB','png16'],['16-bit TIFF · sRGB','tiff16'],['32-bit TIFF · linear','tiff32'],['OpenEXR · linear float','exr']])format.add(new Option(title,value));
  const side=el('select');side.setAttribute('aria-label','Print or negative');
  for(const option of [['Developed print','print'],['Negative','negative']])side.add(new Option(...option));
  const controls=el('div',undefined,'row'),gps=gpsControl();controls.append(format,side);
  const status=el('small'),destination=el('div');
  status.setAttribute('role','status');
  let file=null;
  const share=action('Share photo',()=>navigator.share({files:[file]}));
  const download=action('Develop and save',async()=>{
    if(file){save(file,file.name);return;}
    download.disabled=true;status.textContent='Developing…';
    const rev=dialogVersion,name=stem()+'-'+filmSlug(f);
    try{
      aux??=new Renderer();
      const kind=format.value,ext={png16:'png',tiff16:'tif',tiff32:'tif',exr:'exr'}[kind];
      const mime='image/'+kind;
      let blob=await aux.run(frame,s,{negative:side.value==='negative',mime,
        precision:ext?kind:undefined,linear:!!ext},ext?'precision':'encode',
        n=>{if(rev===dialogVersion)status.textContent=n===1?'Encoding…':Math.round(n*100)+'% developed';});
      if(rev!==dialogVersion)return;
      // Some canvas encoders silently return PNG when the requested codec is unavailable.
      if(!ext&&blob.type!==mime){
        status.textContent='This browser cannot save '+(kind==='webp'?'WebP':kind.toUpperCase())+'. Choose another format.';
        return;
      }
      let location='';
      if(gps.retain()){
        const tagged=await withGPS(frame.blob,blob);
        if(rev!==dialogVersion)return;
        location=tagged===blob?' · No readable GPS':' · GPS included';
        blob=tagged;
      }
      const filename=name+'.'+(ext||(kind==='jpeg'?'jpg':kind));
      status.textContent=filename+' · '+(blob.size/1048576).toFixed(2)+' MB'+location;
      if(forPhotos(blob)){
        // Release the full-size worker buffers before iOS opens the share sheet.
        aux.close();aux=null;
        download.hidden=true;destination.hidden=false;
        clearPhotos=offerPhotos(destination,blob,filename,true);
        return;
      }
      file=new File([blob],filename,{type:blob.type});
      save(file,filename);
      download.textContent='Save again';
      share.hidden=!canShareFile(file);
    }catch(e){
      if(rev===dialogVersion)status.textContent=e.message||'Unable to save this photograph.';
    }finally{if(rev===dialogVersion)download.disabled=false;}
  },'primary');
  const note=el('small','High-precision files preserve the computed film response. Linear files use sRGB primaries.');
  const reset=()=>{
    // Cancel pending work and invalidate late canvas callbacks without closing the dialog.
    if(download.disabled||clearPhotos)dismiss();
    file=null;share.hidden=true;
    destination.hidden=true;download.hidden=false;
    download.disabled=false;download.textContent='Develop and save';
    gps.configure(format.value);
    status.textContent=ios?(['tiff16','tiff32','exr'].includes(format.value)?'Full resolution · downloads to Files':
      'Full resolution · Choose “Save Image” in the share sheet for Photos.'):'Full resolution · saved on this device';
    note.hidden=!['png16','tiff16','tiff32','exr'].includes(format.value);
    if(gps.retain())status.textContent+=' · Includes source latitude and longitude if available';
  };
  format.onchange=side.onchange=gps.box.onchange=reset;reset();
  body.append(controls,gps.label,note,status,download,destination,share,action('Save .silver recipe',recipe));
  body.append(action('Add to queue',()=>shelf.enqueue(format.value,side.value,gps.retain())));
}
async function offline(){
  const body=show('Offline library'),rev=dialogVersion;
  const specs=Object.values(library.profiles),total=specs.reduce((a,b)=>a+b.compressed,0);
  body.append(el('p','Save all '+library.stocks.length+' films for offline use on this device. A full download is about '+Math.ceil(total/1048576)+' MB. Browsers may remove cached films when space runs low.'));
  const mark=el('small');
  const b=action('Download all films',async()=>{
    if(!navigator.serviceWorker?.controller)throw new Error('Reload the page to finish setting up the offline cache.');
    b.disabled=true;
    try{
      for(const [i,s] of specs.entries()){
        if(dialogVersion!==rev)return;
        mark.textContent='Loading '+(i+1)+' of '+specs.length+' tables';
        const r=await fetch('profiles/'+s.file);
        if(!r.ok)throw new Error('Could not load '+s.file);
        await r.arrayBuffer();
      }
      const r=await fetch('demos/day.jpg');await r.arrayBuffer();
      mark.textContent='All film tables loaded.';
    }finally{b.disabled=false;}
  },'primary');body.append(b,mark);
}
async function openMotion(file){
  const {motion}=await import('./motion.js');
  motion({show,save,saveMedia,library,file,openFilmLibrary,showFilmInfo:filmInfo});
}
async function photoTools(){
  const {tools}=await import('./tools.js');
  return tools({show,close,frames,current,render,apply,applyRoll,save,savedRecipes:shelf.savedRecipes,
    saveThree:shelf.saveThree,namedRolls:shelf.namedRolls,saveRoll:shelf.saveRoll,
    catalog:library,settings:settings(),meterEV:work.views[work.active].info?.ev});
}
async function proof(){
  const image=work.views[work.active].info;
  if(!image)throw Error('Wait for the print to finish developing.');
  (await import('./proof.js')).diagnostics(show,image);
}
async function adjustments(){
  const frame=current,{masks}=await import('./masks.js');
  if(frame!==current)return;
  await masks({show,close,frame,work,notice,save,apply:layers=>{
    if(frame!==current)return;
    remember();frame.masks=layers;work.render();sync();
  }});
}
async function menu(){
  const body=show('Darkroom tools');
  const group=name=>{
    const grid=el('div',undefined,'grid menuGroup');
    grid.setAttribute('role','group');grid.setAttribute('aria-label',name);
    grid.append(el('h3',name));
    return grid;
  };
  const options=group(current&&!viewingSource()?'Photo and video':'Video'),organize=group('Library and queue'),files=group('Save and exchange');
  if(current&&!viewingSource()){
    const tools=await photoTools();
    if(!body.isConnected||!$('sheet').open)return;
    options.append(action('Contact sheet',()=>proofs()),action('Test strip',()=>proofs(true)),
      action(work.grid?'Hide thirds grid':'Show thirds grid',()=>{toggleGrid();close();}));
    options.append(action('RGB parade and soft proof',proof));
    for(const t of tools)
      ({files,organize}[t.group]??options).append(action(t.name,t.run));
    options.append(action('Invert a negative',async()=>{
      const frame=current,{inversion}=await import('./invert.js');
      await inversion({show,close,notice,save:saveMedia,frame,apply:value=>{
        if(frame!==current)return;
        remember();frame.negativeScan=value;work.render();sync();
      }});
    }),action('Calibrate a profile',async()=>{
      const {calibrate}=await import('./calibrate.js');
      await calibrate({show,close,frame:current,settings:settings(),apply,render,notice,catalog:library,save});
    }));
    options.append(action('Development sweep',async()=>{
      const {development}=await import('./development.js');
      await development({show,close,render,frame:current,settings:settings(),apply,notice});
    }));
    options.append(action('Local adjustments',adjustments));
    if(settings().calibration?.length) options.append(action('Remove fitted color response',()=>{apply({...settings(),calibration:[]});close();}));
    files.append(action('Save recipe',recipe));
  }
  if(current){
    const capture=async video=>{
      const {recording}=await import('./record.js');
      recorder??=recording({work,save:saveMedia,notice,onChange:active=>$('stopRecording').hidden=!active});
      close();
      if(video)await recorder.toggle();
      else await recorder.still();
    };
    files.append(action('Save view as PNG',()=>capture(false)),action(recorder?.active()?'Finish recording':'Record view',()=>capture(true)));
    files.append(action('Save frame with original',async()=>{
      const {pack}=await import('./frame.js');
      save(pack(current,work,library),stem()+'.silverframe');
      notice('Saved with original photograph, masks, recipes and camera.');
    }));
    const file=el('input');file.type='file';file.accept='.silver,application/json';
    file.onchange=()=>{if(file.files.length)loadRecipe(file.files[0]).catch(failed);};
    files.append(action('Load recipe',()=>file.click()));
  }
  const auto=el('label','Auto-apply Lamplight to warm night photos on import'),toggle=el('input');
  organize.append(...shelf.actions(),action('Offline library',offline));
  if(checkForUpdates){
    const check=action('Check for updates',async()=>{
      await checkForUpdates(check);
      if(check.isConnected&&!$('updateReady').hidden)close();
    });
    organize.append(check);
  }
  if(current)organize.append(action('Remove frame',()=>{close();frameOptions(current);}));
  files.append(action('External editor',()=>exchange.open()));
  options.append(action('Motion · Develop video',()=>openMotion()));
  toggle.type='checkbox';toggle.id='autoLight';toggle.checked=autoLight;
  toggle.onchange=()=>{
    autoLight=toggle.checked;
    try{localStorage.setItem('silvercellar.autoLight',String(autoLight));}catch{/* Session only. */}
  };
  auto.append(toggle);
  body.append(options,organize,files,auto,el('h3','Explore the film'),
    el('p','Scroll or pinch to zoom into any point. At grain scale, drag to orbit, Shift-drag or use two fingers to pan. Tap a grain for its development record.'),
    el('p','Choose Split and drag the divider across the print. Choose Compare to see both photos side by side, then Default view to return to your print on A. Press C to cycle through these views.'),
    el('p','B starts with the original. Tap either film name to change it, then A or B to edit and export that side.'),
    el('p','To remove a photo from this roll, right-click its thumbnail or touch and hold it. The file stays on your device.'),
    el('p','M toggles Strata, G toggles the thirds grid, 0 fits the frame and R resets the camera. Hold Space for the original or press N for the negative.'),
    el('p','Press V for Motion. In Motion, use the arrow keys to step through frames, S for Split, K for a keyframe and M to inspect the film in Strata.'),
    el('p','Use the arrow keys to change photos and 1–6 for the first six films. Ctrl+D makes a copy, Ctrl+Z undoes, Ctrl+Y redoes and Ctrl+J opens the queue. F1 opens this menu.'),
    el('h3','Silvercellar for the web · Build '+document.querySelector('meta[name=silvercellar-revision]').content.slice(0,8)),
    el('p','Your files are processed on this device. Save before reloading. If you enable the local catalog, this browser stores copies of photos, edits and queued files. You can also save motion checkpoints. A saved .silverframe includes the original and its metadata. Share a developed image or recipe to keep the original private.'),
    el('small','Supported RAW, 16-bit PNG, TIFF, HDR and OpenEXR inputs retain high precision. Browser-decoded images can be limited to 8-bit sRGB. Use External editor for TIFF exchange. Direct plug-ins require Windows.'));
  const nav=el('div',undefined,'row');
  for(const [title,url] of [['Download Windows','https://github.com/AhanBhatt/Silvercellar/releases/latest'],
    ['Source code','https://github.com/AhanBhatt/Silvercellar/tree/__RELEASE_REF__'],['Runtime licences','licences/WASM-NOTICES.txt'],['RAW decoder','licences/RAW.txt'],['Profile credits','licences/STOCKS.txt'],['GPL v3','licences/GPL-3.0.txt']]){
    const a=el('a',title);a.href=url;a.target='_blank';a.rel='noopener';nav.append(a);
  }
  body.append(nav,el('small','Film data adapted from spektrafilm by Andrea Volpato and spectral_film_lut by Jan Lohse. See the source for individual credits and licences. Demo scenes from Poly Haven.'));
}
function toggleGrid(){work.grid=!work.grid;work.schedule();}
function controlsInit(){
  $('file').accept+=',video/*,.scmotion,.silverframe,.tif,.tiff,.exr,.hdr,.heic,.heif,.hif,'+rawAccept;
  buildControls();
  for(const b of all('[data-tab]'))b.onclick=()=>mode(b.dataset.tab);
  $('file').onchange=e=>{accept(e.target.files);e.target.value='';};
  const actions={
    motion:()=>openMotion(),adjust:adjustments,proof,
    suggest:async()=> (await photoTools()).find(t=>t.id==='suggest').run(),
    match:async()=> (await photoTools()).find(t=>t.id==='match').run(),
    stopRecording:()=>recorder?.toggle(),open:()=>$('file').click(),add:()=>$('file').click(),stock:librarySheet,
    stockInfo:()=>filmInfo(library.stocks[settings().stock]),
    undo:()=>history('undo','redo'),redo:()=>history('redo','undo'),more:menu,export:exportPhoto,
    copy:()=>{
      const copy=add(current.blob,current.name.replace(/( · V\d+)?$/,' · V'+(id+1)),current.settings,current.thumb.src,current.masks,current.negativeScan,current.depthMap);
      copy.aOriginal=current.aOriginal;copy.second=current.second;switchFrame(copy);
    },
    resumePrint:()=>apply(current.settings,0),
    reset:()=>apply({...library.defaults,stock:settings().stock,format:settings().format}),
    fit:()=>work.fit(),home:()=>work.home(),strata:()=>work.microscope(),one:()=>work.native(),
    in:()=>work.zoom(1.8),out:()=>work.zoom(1/1.8),wide:()=>document.body.classList.toggle('wide'),
    compare:()=>{
      if(!work.pair&&current.aOriginal&&current.bOriginal)apply(current.settings,0);
      work.compare(comparisonActions[work.layout].next);sync();
    },
    sideA:()=>editSide(0),sideB:()=>editSide(1),stockA:()=>librarySheet(0),stockB:()=>librarySheet(1),
    negative:()=>{work.negative=!work.negative;work.render();work.schedule();},
    optical:()=>{work.cam.scientific=false;sync();work.schedule();},
    scientific:()=>{work.cam.scientific=true;sync();work.schedule();},pan:()=>{work.cam.pan=!work.cam.pan;sync();},
    contact:()=>proofs(),test:()=>proofs(true),darkroom:()=>{work.fit();mode('Film');}
  };
  for(const [key,fn] of Object.entries(actions))$(key).onclick=async()=>{
    if(!current&&!['open','add','more','motion'].includes(key))return;
    try{await fn();}catch(e){failed(e);}
  };
  $('mode').onchange=e=>work.setMode(e.target.value);
  $('original').onpointerdown=e=>{e.currentTarget.setPointerCapture(e.pointerId);work.reveal(true);};
  $('original').onlostpointercapture=()=>work.reveal(false);
  document.addEventListener('dragover',e=>e.preventDefault());
  document.addEventListener('drop',e=>{e.preventDefault();frameMenu.close();close();accept(e.dataTransfer.files);});
  document.addEventListener('paste',e=>{if(e.clipboardData.files.length&&!document.querySelector('dialog[open]'))accept(e.clipboardData.files);});
  document.addEventListener('keydown',e=>{
    if(e.defaultPrevented||e.altKey||document.querySelector('dialog[open]'))return;
    if(e.target.matches('input,select,textarea,[contenteditable]')&&!e.ctrlKey&&!e.metaKey)return;
    const k=e.key.toLowerCase();
    const cmd=e.ctrlKey||e.metaKey;
    if(k==='v'&&!cmd){if(!e.repeat)$('motion').click();e.preventDefault();return;}
    if(!current)return;
    if(cmd&&(k==='z'||k==='y')){$(k==='y'||e.shiftKey?'redo':'undo').click();e.preventDefault();return;}
    if(cmd&&!['e','o'].includes(k))return;
    if(k==='g'){if(!e.repeat)toggleGrid();e.preventDefault();return;}
    if(/^[1-6]$/.test(k)){if(!e.repeat)chooseFilm(filmOrder()[Number(k)-1].i);e.preventDefault();return;}
    if((k==='arrowleft'||k==='arrowright')&&!e.target.closest('#rail,[role=slider]')){
      const next=frames[frames.indexOf(current)+(k==='arrowleft'?-1:1)];
      if(next)switchFrame(next);
      e.preventDefault();return;
    }
    if(k===' '){e.preventDefault();if(!e.repeat)work.reveal(true);return;}
    const key=cmd?{e:'export',o:'open'}[k]:{m:'strata','0':'fit',r:'home',n:'negative',b:'compare',c:'compare',f1:'more','+':'in','=':'in','-':'out',escape:'fit'}[k];
    if(key){e.preventDefault();$(key).click();}
    if(k==='tab'&&e.target===$('views')){e.preventDefault();$('wide').click();$('views').blur();}
  });
  document.addEventListener('keyup',e=>{if(e.key===' '&&work.original){e.preventDefault();work.reveal(false);}});
  window.onblur=()=>{if(work.original)work.reveal(false);};
}

async function boot(){
  library=await catalog();
  work=new Workspace(library,{done:photoReady,drawn:drawStatus,sync,notice,mode,device:()=>updateDevice?.()});
  updateDevice=devicePanel(work);
  controlsInit();emptyRoll(true);
  const samples=new WeakSet();
  checkForUpdates=watchUpdates(notice,()=>!document.querySelector('dialog[open]')&&
    frames.every(f=>samples.has(f)&&!f.undo.length));
  shelf=localLibrary({library,work,frames,current:()=>current,add,switchFrame,removeFrame,accept,action,show,close,notice,settings,apply});
  exchange=editorExchange({frames,current:()=>current,settings,work,library,accept,notice,action,show,close,parseRecipe});
  const restored=await shelf.restore();
  exchange.listen();
  if(restored)return;
  const sample='demos/night.jpg';
  try{
    const r=await fetch(sample);if(!r.ok)throw new Error('Demo photograph unavailable');
    const f=add(await r.blob(),'Hansaplatz',{...library.defaults,stock:library.sampleStocks.hansaplatz,seed:417},sample);
    samples.add(f);
    if(!current)switchFrame(f);
    const day=await fetch('demos/day.jpg');if(!day.ok)return;
    const second=add(await day.blob(),'Urban Street',{...library.defaults,stock:library.sampleStocks.urbanStreet,seed:829},'demos/day.jpg');
    samples.add(second);
    if(current)sync();else switchFrame(second);
  }catch(e){notice('Open a photo to begin.');}
}
boot().catch(failed);
