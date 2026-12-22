// SPDX-License-Identifier: GPL-3.0-only
// Report the actual film workers, never infer acceleration from WebGL or navigator.gpu.
import {matchingRenderer} from './adapter-name.js';
import {accelerated} from '../engine/device.js';

const reports=new WeakMap();
const title=name=>name.replace(/^./,c=>c.toUpperCase());
export function rendererDetails(s,label,includeWebGL=false){
  const stats=document.createElement('span');
  stats.className='gpuRenderer';
  const row=(label,value)=>{
    const key=document.createElement('span'),detail=document.createElement('span');
    key.textContent=label;detail.textContent=value;
    stats.append(key,detail);
  };
  row(label,!s?'Finding a graphics adapter…':
    s.backend==='WebAssembly'?'CPU · WebAssembly':s.software?'WebGPU · Software adapter':s.backend);
  if(s?.backend==='WebGPU'){
    const {vendor='',architecture='',description=''}=s.adapter||{};
    // A vendor and an architecture can describe many models.
    if(description.trim())row('Adapter',description.trim());
    else if(!s.software)row('WebGPU model','Not reported by browser');
    if(vendor)row('Vendor',/^(amd|nvidia|arm)$/i.test(vendor)?vendor.toUpperCase():title(vendor));
    if(architecture)row('Architecture',title(architecture).replace(/^rdna-/i,'RDNA '));
    if(includeWebGL&&!s.software&&vendor&&!description.trim()){
      // A new worker status (including Retry) gets a fresh, optional report.
      if(!reports.has(s))reports.set(s,matchingRenderer(vendor));
      if(reports.get(s)){
        row('WebGL reports',reports.get(s));
        const note=document.createElement('small');
        note.textContent='WebGPU may use a different adapter.';
        stats.append(note);
      }
    }
  }
  if(s?.reason)row('Details',s.reason);
  return stats;
}

export function devicePanel(work){
  const by=id=>document.getElementById(id),button=by('gpu'),panel=by('gpuDetails'),box=by('gpuBox');
  let pinned=false,timer,previous;
  const renderers=()=>work.visible().filter(v=>v.renderer&&(!v.source||!v.id));
  function details(panes=renderers()){
    if(panel.hidden||!box.getClientRects().length)return;
    const stats=by('gpuStats');
    if(panes.length)stats.replaceChildren(...panes.map(v=>rendererDetails(v.renderer.status,
      panes.length>1?'Pane '+'AB'[v.id]:'Photo renderer',true)));
    else stats.textContent='Open a photo to check the processor.';
  }
  const open=show=>{
    clearTimeout(timer);
    panel.hidden=!show;button.setAttribute('aria-expanded',String(show));
    if(show)details();
  };
  button.onclick=()=>{pinned=!pinned;open(pinned);};
  box.onmouseenter=()=>open(true);
  box.onmouseleave=()=>{if(!pinned)timer=setTimeout(()=>open(false),180);};
  box.onfocusin=()=>open(true);
  box.onfocusout=e=>{if(!box.contains(e.relatedTarget)){pinned=false;open(false);}};
  document.addEventListener('pointerdown',e=>{if(!box.contains(e.target)){pinned=false;open(false);}});
  box.onkeydown=e=>{if(e.key==='Escape'){pinned=false;button.focus();open(false);e.stopPropagation();}};
  by('gpuRetry').onclick=()=>{
    // Retry is disabled during the new probe. Keep Escape in this panel.
    button.focus();
    const url=new URL(location.href);
    if(url.searchParams.has('cpu')){
      url.searchParams.delete('cpu');
      history.replaceState(null,'',url);
    }
    for(const v of work.visible()){
      work.cancel(v);v.renderer?.close();v.renderer=null;
    }
    work.render();update();
  };
  function update(){
    const panes=renderers();
    const active=work.views[work.active]?.renderer||panes[0]?.renderer;
    const all=panes.map(v=>v.renderer.status);
    const key=JSON.stringify([!!work.frame,work.active,all]);
    if(previous===key)return;
    previous=key;
    const checking=!panes.length||all.some(s=>!s);
    const ok=!checking&&all.every(accelerated);
    const partial=!ok&&all.some(accelerated);
    const label=!work.frame?'No photo':checking?'Checking GPU':ok?'GPU connected':partial?'Mixed GPU / CPU':'GPU not connected';
    button.dataset.state=!work.frame||checking?'pending':ok?'on':partial?'mixed':'off';
    button.setAttribute('aria-label',label+' · Renderer details');
    button.querySelector('span').textContent=by('gpuTitle').textContent=label;
    const backend=active?.status?.backend;
    by('device').textContent=!work.frame?'':backend||'Starting…';
    by('device').dataset.gpu=String(accelerated(active?.status));
    details(panes);
    by('gpuHelp').hidden=ok||checking;
    by('gpuRetry').disabled=!work.frame||checking;
  }
  return update;
}
