// SPDX-License-Identifier: GPL-3.0-only
// A release takes over future navigations. An editing session chooses when to leave.
export function watchUpdates(notice,canRefresh){
  const sw=navigator.serviceWorker;
  if(!sw||location.search.includes('nosw'))return;
  const revision=document.querySelector('meta[name=silvercellar-revision]').content;
  const banner=document.getElementById('updateReady');
  const reload=()=>location.reload();
  document.getElementById('updateLater').onclick=()=>{banner.hidden=true;};
  document.getElementById('updateReload').onclick=reload;

  let available=false,lastCheck=Date.now(),touched=false;
  for(const type of ['pointerdown','keydown','wheel','input','change','paste','drop']){
    window.addEventListener(type,()=>{touched=true;},{capture:true,once:true,passive:true});
  }
  async function identify(){
    const controller=sw.controller;
    if(!controller)return;
    const {port1,port2}=new MessageChannel();
    const active=await new Promise(resolve=>{
      const timer=setTimeout(()=>resolve(null),5000);
      port1.onmessage=e=>{clearTimeout(timer);resolve(e.data);};
      controller.postMessage('revision',[port2]);
    });
    port1.close();
    if(controller!==sw.controller)return;
    if(!active)throw Error('No version received');
    if(active===revision){available=false;banner.hidden=true;return;}
    if(available===active)return;
    available=active;
    // Only an untouched demo on first opening may refresh automatically.
    if(!touched&&performance.now()<45000&&navigator.userActivation?.hasBeenActive===false&&
       !matchMedia('(display-mode: standalone)').matches&&canRefresh())reload();
    else banner.hidden=false;
  }
  const inspect=()=>identify().catch(()=>{});
  sw.addEventListener('controllerchange',inspect);

  const registration=sw.register('./sw.js',{scope:'./',updateViaCache:'none'});
  async function check(){
    lastCheck=Date.now();
    const reg=await registration;
    if(!reg.installing)await reg.update();
    return reg.installing||reg.waiting;
  }
  const background=()=>{if(navigator.onLine)check().catch(()=>{});};
  registration.then(reg=>{
    inspect();
    if(reg.active&&!reg.installing)background();
  },()=>{if(!sw.controller)notice('Offline storage unavailable.');});
  window.addEventListener('online',background);
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden&&Date.now()-lastCheck>15*60*1000)background();
  });

  return async function checkNow(button){
    if(available){banner.hidden=false;return;}
    // An offline browser can resolve update() against its cached registration.
    if(!navigator.onLine){button.textContent='Offline · Retry';return;}
    button.disabled=true;
    button.textContent='Checking for updates…';
    try{
      const worker=await check();
      if(worker){
        button.textContent='Downloading update…';
        await new Promise((resolve,reject)=>{
          function changed(){
            if(!['activated','redundant'].includes(worker.state))return;
            worker.removeEventListener('statechange',changed);
            if(worker.state==='activated')resolve();else reject();
          }
          worker.addEventListener('statechange',changed);changed();
        });
      }
      await identify();
      button.textContent=available?'Update ready':'Up to date';
    }catch{button.textContent='Update unavailable · Retry';}
    finally{button.disabled=false;}
  };
}
