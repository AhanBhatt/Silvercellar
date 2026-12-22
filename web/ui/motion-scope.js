// SPDX-License-Identifier: GPL-3.0-only
import {Workspace} from './view.js';

const paths={
  back:'M20 12H4m7 7-7-7 7-7',
  plus:'M4 12h16M12 4v16',minus:'M4 12h16',
  scope:'M11 3h5v9h-5zM13.5 12v2M9 6a7 7 0 0 0 2 14H4m7 0h9m-9-4h9',
  hand:'M7 12V5a1.6 1.6 0 0 1 3.2 0v6-8a1.6 1.6 0 0 1 3.2 0v8-6a1.6 1.6 0 0 1 3.2 0v7-4a1.6 1.6 0 0 1 3.2 0v7a7 7 0 0 1-7 7c-4 0-5-2-7-5l-3-5c-1-2 1-3 2.4-1l2 2',
  adjust:'M3 7h3m5 0h10M3 17h10m5 0h3M6 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M13 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0'
};
function node(tag,cls='',text=''){
  const el=document.createElement(tag);
  el.className=cls;el.textContent=text;
  return el;
}
function button(label,action,icon,text=''){
  const el=node('button');
  el.type='button';el.title=label;el.setAttribute('aria-label',label);el.onclick=action;
  if(icon){
    const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
    svg.setAttribute('aria-hidden','true');svg.setAttribute('viewBox','0 0 24 24');
    path.setAttribute('d',paths[icon]);svg.append(path);el.append(svg);
  }
  if(text)el.append(text);
  return el;
}
const press=(button,active)=>button.setAttribute('aria-pressed',String(active));
const anchor=value=>Number.isFinite(value)?Math.max(0,Math.min(1,value)):.5;

// Mount an independent photo camera on the paused frame. No new filmstrip
// entry, still image compression, or second metering pass is involved.
export function inspectFrame({host,library,image,settings,meterEV,onClose,fail,mode,frameNumber,point,factor=2}){
  const root=node('div','motionScope'),views=node('div','scopeViews'),a=node('div','pane');
  const navmap=node('canvas','scopeMap'),reading=node('button','scopeReading'),progress=node('div','scopeProgress');
  const lastFocus=document.activeElement,events=new AbortController();
  const {signal}=events;
  let settle,loaded=false;
  const ready=new Promise(resolve=>{settle=resolve;});
  root.setAttribute('role','region');root.setAttribute('aria-label','Inspect paused frame');
  views.tabIndex=0;views.setAttribute('aria-label','Pinch or scroll to zoom. Drag the frame to move, or drag the grains to rotate.');
  views.append(a);
  navmap.title='Move to a point in the frame';navmap.setAttribute('aria-label',navmap.title);
  reading.type='button';reading.title='Dismiss reading';reading.hidden=true;
  reading.onclick=()=>{work.clearSelection();work.schedule();};
  const loading=node('div','scopeLoading','Resolving frame…');
  const header=node('div','scopeHeader'),controls=node('div','scopeBar'),tools=node('div','scopeTools');
  const exit=button('Back to Motion',close,'back','Back');
  const count=node('span','scopeNumber','Frame '+frameNumber);
  const magnification=node('span','scopeZoom');
  const toggle=button('Strata',strata,'scope','Strata');
  const optics=node('select');
  optics.setAttribute('aria-label','Strata rendering');
  optics.add(new Option('Scientific','scientific'));optics.add(new Option('Optical','optical'));
  optics.onchange=()=>{work.cam.scientific=optics.value==='scientific';work.schedule();};
  const hand=button('Pan instead of orbit',()=>{work.cam.pan=!work.cam.pan;work.schedule();},'hand');
  const tune=button('Microscope settings',()=>popover(menu.hidden),'adjust');
  const menu=node('div','scopeMenu'),options=node('select'),record=node('select');
  options.setAttribute('aria-label','Strata view');
  for(const [label,value] of [['Grains','auto'],['Section','section'],['Light','light']])options.add(new Option(label,value));
  options.onchange=()=>{work.clearSelection();work.setMode(options.value);};
  const micro=node('div','scopeActions');
  micro.append(options,optics,hand,tune);
  controls.append(toggle,micro);
  header.append(exit,count);
  tools.append(button('Zoom out',()=>zoom(.55),'minus'),magnification,button('Zoom in',()=>zoom(1.8),'plus'),
    button('Fit frame',fit,null,'Fit'));
  const adjustments=[];
  function popover(open){
    if(!open&&menu.contains(document.activeElement))tune.focus({preventScroll:true});
    tune.setAttribute('aria-expanded',String(open));menu.hidden=!open;
    if(open)work.clearSelection();
    work.schedule();
  }
  const reset=button('Reset microscope',()=>{work.home();popover(false);},null,'Reset');
  const menuHead=node('div','scopeMenuHead');
  menuHead.append(node('strong','','Microscope'),reset);
  menu.append(menuHead);
  const channel=node('label','','Record');
  for(const [i,name] of ['All','Red','Green','Blue'].entries())record.add(new Option(name,i-1));
  channel.append(record);channel.hidden=library.stocks[settings.stock].mono;
  record.onchange=()=>{work.cam.layer=+record.value;work.clearSelection();work.render();};
  menu.append(channel);
  for(const [key,label,min,max,step,unit] of [
    ['gap','Separation',0,12,.1,' µm'],['slice','Y slice',.2,48,.1,' µm'],
    ['aperture','Objective aperture',0,.6,.01,''],['focus','Focus depth',-10,10,.1,' µm'],
    ['lightAngle','Light direction',0,360,1,'°'],['exposure','Illumination',-4,4,.1,' EV']
  ]){
    const field=node('label'),slider=node('input'),value=node('span');
    Object.assign(slider,{type:'range',min,max,step});
    slider.setAttribute('aria-label',label);
    field.append(label,value,slider);menu.append(field);
    const sync=()=>{
      const v=work.cam[key];
      slider.value=v;slider.style.setProperty('--fill',100*(v-min)/(max-min)+'%');
      value.textContent=v+unit;
    };
    slider.oninput=()=>{work.cam[key]=+slider.value;sync();work.schedule();};
    adjustments.push(sync);
  }
  function sync(){
    record.value=work.cam.layer;
    for(const update of adjustments)update();
  }
  function drawn(){
    const grain=work.inStrata(),z=work.fitPitch()/work.pitch;
    const label=z.toFixed(z<10?1:0)+'×';
    if(magnification.textContent!==label)magnification.textContent=label;
    press(toggle,grain);press(hand,work.cam.pan);
    toggle.title=grain?'Return to photograph':'Inspect the film grains';
    const rendering=work.cam.scientific?'scientific':'optical';
    if(optics.value!==rendering)optics.value=rendering;
    if(!grain&&!menu.hidden)popover(false);
    if(!grain&&!micro.hidden&&work.cam.layer>=0){
      work.cam.layer=-1;record.value=-1;work.clearSelection();work.render();
    }
    micro.hidden=!grain;
    if(options.value!==work.cam.mode)options.value=work.cam.mode;
    const hideMap=!reading.hidden||!menu.hidden||z<=1;
    if(navmap.hidden&&!hideMap)work.schedule();
    navmap.hidden=hideMap;
  }
  function done(){
    if(loaded||signal.aborted)return;
    loaded=true;loading.hidden=true;
    tools.hidden=controls.hidden=false;
    if(mode==='strata'){
      work.cam.x=anchor(point?.x);work.cam.y=anchor(point?.y);
      work.microscope();
    }else zoom(factor,point,0);
    settle(true);
  }
  function notice(message){
    if(signal.aborted)return;
    if(!loaded)close();
    fail?.(new Error(message));
  }
  function zoom(amount,at,ms){
    if(signal.aborted)return;
    if(!loaded){ready.then(ok=>{if(ok)zoom(amount,at,ms);});return;}
    const info=work.views[0].info;
    const dx=(anchor(at?.x)-work.cam.x)*info.frameWidth/work.pitch;
    const dy=(anchor(at?.y)-work.cam.y)*info.frameHeight/work.pitch;
    work.zoom(amount,at?dx:0,at?dy:0,ms);
  }
  function strata(){
    if(signal.aborted)return;
    if(!loaded){ready.then(ok=>{if(ok)strata();});return;}
    work.clearSelection();work.microscope();
  }
  function fit(){
    if(signal.aborted)return;
    if(!loaded){ready.then(ok=>{if(ok)fit();});return;}
    work.clearSelection();work.fit();
  }
  function close(){
    if(signal.aborted)return;
    events.abort();settle(false);
    work.dispose();
    const focus=root.contains(document.activeElement);
    root.remove();host.classList.remove('inspecting');
    if(focus&&lastFocus?.isConnected)lastFocus.focus({preventScroll:true});
    onClose?.();
  }
  tools.hidden=controls.hidden=menu.hidden=true;
  root.append(views,progress,loading,header,tools,controls,navmap,reading,menu);
  host.classList.add('inspecting');host.append(root);
  const work=new Workspace(library,{done,drawn,notice,sync,mode:()=>{}},{views,a,navmap,reading,progress});
  sync();popover(false);
  root.addEventListener('pointerdown',e=>{
    if(!menu.hidden&&!menu.contains(e.target)&&!tune.contains(e.target))popover(false);
  },{signal});
  const dialog=host.closest('dialog')||root;
  function dismiss(e){
    e.preventDefault();e.stopImmediatePropagation();
    if(menu.hidden)close();else popover(false);
  }
  // Native Back / Escape can request dialog cancellation even if focus has
  // moved to the document body while the microscope controls were hidden.
  dialog.addEventListener('cancel',dismiss,{signal});
  dialog.addEventListener('keydown',e=>{
    if(e.key==='Escape')return dismiss(e);
    if(!root.contains(e.target)||e.target.matches('input,select')||e.ctrlKey||e.metaKey||e.altKey)return;
    const action={'+':()=>zoom(1.8),'=':()=>zoom(1.8),'-':()=>zoom(.55),m:strata,'0':fit,r:()=>work.home()}[e.key.toLowerCase()];
    if(action&&loaded){e.preventDefault();e.stopPropagation();action();}
  },{signal,capture:true});
  views.focus({preventScroll:true});
  work.resetFrame({blob:image,settings,meterEV,transferLinear:true});
  return {close,zoom,strata,fit,ready};
}
