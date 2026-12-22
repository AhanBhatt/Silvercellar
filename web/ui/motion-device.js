// SPDX-License-Identifier: GPL-3.0-only
import {accelerated} from '../engine/device.js';
import {rendererDetails} from './device.js';
import {node,group,control} from './motion-controls.js';

const encoders={0:'CPU · H.264',1:'CPU · HEVC',2:'CPU · ProRes',5:'Browser · H.264'};
const stages={decode:'CPU · Decode',prepare:'Developing…',assemble:'CPU · Assembly',
  restore:'Checkpoint',hold:'Held frame',original:'Original',lost:'GPU lost',start:'Checking…'};

// This is a separate worker from the photo editor. Only completed renders
// supply a renderer identity. Decode and encoding have independent backends.
export function motionDevice({retry}){
  const label=node('span'),button=control('Motion processor details',null,()=>{pinned=!pinned;open(pinned);},'moChip',true);
  label.id='moProcessorLabel';button.setAttribute('aria-describedby',label.id);
  button.append(document.querySelector('#gpu svg').cloneNode(true),label);
  const title=node('strong'),film=node('div'),counts=node('div','','moCounts');
  const encoder=node('span'),hint=node('small');
  const again=control('Retry GPU','reset',()=>{pinned=false;open(false);retry();},'rim');
  const stagesInfo=group('gpuRenderer',node('span','Decode'),node('span','CPU'),node('span','Encode'),encoder);
  const panel=group('moDeviceDetails',title,film,stagesInfo,counts,hint,again);
  panel.id='moDeviceDetails';panel.hidden=true;
  button.setAttribute('aria-controls',panel.id);button.setAttribute('aria-expanded','false');
  const box=group('moDevice',button,panel);
  let pinned=false,timer,report,phase,stats,codec,busy,available;
  function open(show){
    clearTimeout(timer);
    panel.hidden=!show;button.setAttribute('aria-expanded',String(show));
    if(show)details();
  }
  box.onmouseenter=()=>open(true);
  box.onmouseleave=()=>{if(!pinned)timer=setTimeout(()=>open(false),160);};
  box.onfocusout=e=>{if(!box.contains(e.relatedTarget)){pinned=false;open(false);}};
  box.onkeydown=e=>{
    if(e.key==='Escape'&&!panel.hidden){
      e.preventDefault();e.stopPropagation();pinned=false;open(false);button.focus();
    }
  };
  function dismiss(e){
    if(!panel.hidden&&!box.contains(e.target)){pinned=false;open(false);}
  }
  function update(event={}){
    if(event.reset){
      pinned=false;open(false);
      stats=report=undefined;phase='start';box.hidden=true;
    }
    if('busy' in event)busy=event.busy;
    if('available' in event)available=event.available;
    if(event.codec!==undefined)codec=event.codec;
    if(!busy&&stats&&(stats.codec!==codec||event.phase==='film'||event.phase==='original')){
      stats=undefined;
      phase=report?'film':'start';
    }
    if(event.phase)phase=event.phase;
    if(event.stats)stats=event.stats;
    if(event.deviceStatus!==undefined)report=event.deviceStatus;
    if(event.phase)box.hidden=false;
    const gpu=accelerated(report);
    const finished=phase==='finished'||phase==='paused'||phase==='error';
    const count=stats&&(stats.gpu+stats.cpu);
    const summary=finished&&count;
    const kind=summary?stats.gpu&&stats.cpu?'mixed':stats.gpu?'on':'off':
      phase==='lost'?'off':stages[phase]||phase==='encode'||!report?'idle':gpu?'on':'off';
    button.dataset.state=kind;
    button.dataset.active=phase==='film'&&busy?'true':'false';
    label.textContent=summary?'GPU '+stats.gpu+' · CPU '+stats.cpu:
      phase==='encode'?(codec===5?'Browser · Encode':'CPU · Encode'):
      stages[phase]||(finished&&!count?'No new frames':gpu?'GPU · Film':'CPU · Film');
    if(!panel.hidden)details();
  }
  function details(){
    title.textContent=busy?'Export in progress':stats?'Last export':'Motion processing';
    if(report)film.replaceChildren(rendererDetails(report,'Film'));
    else film.textContent='Waiting for a developed frame.';
    encoder.textContent=encoders[codec];
    counts.hidden=!stats;
    if(stats)counts.textContent='Frames developed on this run · GPU '+stats.gpu+' · CPU '+stats.cpu+
      (stats.held?' · Held '+stats.held:'')+(stats.restored?' · Restored '+stats.restored:'');
    hint.textContent=codec===5?
      'Hardware encoding requested. The browser chooses the encoder and does not report which chip it uses.':
      'Video compression runs separately on the CPU.'+(available&&codec===0?
        ' To request hardware encoding, choose Output → Encoder → H.264 · Prefer hardware.':'');
    again.hidden=!!busy||!report||accelerated(report);
  }
  update({reset:true});
  return {box,update,dismiss};
}
