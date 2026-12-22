// SPDX-License-Identifier: GPL-3.0-only
// Report the actual film workers, never infer acceleration from WebGL or navigator.gpu.
export function devicePanel(work){
  const by=id=>document.getElementById(id),button=by('gpu'),panel=by('gpuDetails'),box=by('gpuBox');
  let pinned=false,timer,previous;
  const open=show=>{
    clearTimeout(timer);
    panel.hidden=!show;button.setAttribute('aria-expanded',String(show));
  };
  button.onclick=()=>{pinned=!pinned;open(pinned);};
  box.onmouseenter=()=>open(true);
  box.onmouseleave=()=>{if(!pinned)timer=setTimeout(()=>open(false),180);};
  box.onfocusin=()=>open(true);
  box.onfocusout=e=>{if(!box.contains(e.relatedTarget)){pinned=false;open(false);}};
  document.addEventListener('pointerdown',e=>{if(!box.contains(e.target)){pinned=false;open(false);}});
  box.onkeydown=e=>{if(e.key==='Escape'){pinned=false;button.focus();open(false);e.stopPropagation();}};
  by('gpuRetry').onclick=()=>{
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
    const panes=work.visible().filter(v=>v.renderer&&(!v.source||!v.id));
    const active=work.views[work.active]?.renderer||panes[0]?.renderer;
    const all=panes.map(v=>v.renderer.status);
    const key=JSON.stringify([!!work.frame,work.active,all]);
    if(previous===key)return;
    previous=key;
    const checking=!panes.length||all.some(s=>!s);
    const accelerated=s=>s?.backend==='WebGPU'&&!s.software;
    const ok=!checking&&all.every(accelerated);
    const partial=!ok&&all.some(accelerated);
    const label=!work.frame?'No photo':checking?'Checking GPU':ok?'GPU connected':partial?'Mixed GPU / CPU':'GPU not connected';
    button.dataset.state=!work.frame||checking?'pending':ok?'on':partial?'mixed':'off';
    button.setAttribute('aria-label',label+' · Renderer details');
    button.querySelector('span').textContent=by('gpuTitle').textContent=label;
    const backend=active?.status?.backend;
    by('device').textContent=!work.frame?'':backend||'Starting…';
    by('device').dataset.gpu=String(accelerated(active?.status));
    by('gpuStats').textContent=panes.map(({id,renderer})=>{
      const s=renderer.status;
      return (panes.length>1?'AB'[id]+' · ':'')+(!s?'Finding a graphics adapter…':[
        s.backend==='WebAssembly'?'CPU · WebAssembly':s.software?'WebGPU · Software adapter':s.backend,
        s.adapter,s.buffer?Math.floor(s.buffer/1048576)+' MiB per storage binding':'',s.reason
      ].filter(Boolean).join('\n'));
    }).join('\n\n')||'Open a photo to check the processor.';
    by('gpuHelp').hidden=ok||checking;
    by('gpuRetry').disabled=!work.frame||checking;
  }
  return update;
}
