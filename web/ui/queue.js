// SPDX-License-Identifier: GPL-3.0-only
import {Renderer,save} from './client.js';
import {filmSlug} from '../engine/profile.js';
import {writeCopies} from './exchange.js';
import {gpsControl,withGPS} from './gps.js';

const formats={jpeg:'JPEG',png:'PNG',webp:'WebP',png16:'16-bit PNG',tiff16:'16-bit TIFF',
  tiff32:'32-bit TIFF',exr:'OpenEXR',original:'Original file'};
const precision={png16:'png',tiff16:'tif',tiff32:'tif',exr:'exr'};
const clean=name=>name.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,170);
const suffix=(name,n)=>n===1?name:name.replace(/(\.[^.]*)?$/,s=>' ('+n+')'+s);
const rank={running:0,queued:1,error:2,done:3,cancelled:4};

export function developmentQueue(api,db,sets){
  const {library,current,work,show,action,el,row,notice}=api;
  let jobs=[],paused=false,active,folder,refresh,progress;
  let kind='jpeg',negative=false;
  function snapshot(ref){
    return {paused,kind,negative,jobs:jobs.map(job=>({...job,
      blob:ref(job.blob),second:ref(job.second),result:ref(job.result)}))};
  }
  function restore(state,get){
    if(!state)return;
    ({paused,kind,negative}=state);
    jobs=state.jobs.map(job=>({...job,state:job.state==='running'?'queued':job.state,
      blob:get(job.blob),second:get(job.second),result:get(job.result)}));
    pump();
  }
  const changed=()=>{db.changed(0);refresh?.();};
  const sorted=()=>[...jobs].sort((a,b)=>rank[a.state]-rank[b.state]||b.priority-a.priority);
  const waiting=()=>jobs.some(job=>job.state==='queued');
  function interrupt(state='queued'){
    if(!active||active.writing)return;
    const {job,renderer}=active;
    active=null;job.state=state;renderer?.close();
  }
  const completed=()=>jobs.filter(job=>job.result);
  async function pump(){
    if(paused||active||!waiting())return;
    const job=sorted().find(j=>j.state==='queued');
    const run=active={job,since:performance.now(),fraction:0};
    job.state='running';job.reason='';refresh?.();
    try{
      // Commit the immutable source and edits before starting the worker.
      await db.now();
      if(active!==run)return;
      const ext=precision[job.kind],mime='image/'+job.kind;
      let file=job.blob;
      if(job.kind!=='original'){
        run.renderer=new Renderer();
        file=await run.renderer.run(job,job.settings,{negative:job.negative,mime,precision:ext?job.kind:undefined,
          linear:!!ext},ext?'precision':'encode',value=>{
          if(active===run){run.fraction=value;progress?.();}
        });
        if(!file?.size||(!ext&&file.type!==mime))throw new Error('This browser cannot encode '+formats[job.kind]+'.');
        if(job.keepGPS){
          const output=await withGPS(job.blob,file);
          if(active!==run)return;
          job.gpsFound=output!==file;
          file=output;
        }
      }
      if(active!==run)return;
      if(job.folder&&folder?.id===job.folder){
        // Do not interrupt a file commit. If the destination was disconnected,
        // retain the finished print for a manual download.
        run.writing=true;refresh?.();
        const base=job.name.replace(/\.[^.]*$/,'');
        try{job.destination=folder.handle.name+' / '+await writeCopies(folder.handle,base,[[job.name.slice(base.length),file]]);}
        catch(e){job.reason='Folder unavailable. Use Save file. '+e.message;job.result=file;}
      }else job.result=file;
      job.state='done';
      job.blob=job.second=job.masks=job.depthMap=null;
    }catch(e){
      if(active!==run)return;
      job.state='error';job.reason=e.message;
      if(e.name==='QuotaExceededError')paused=true;
    }finally{
      run.renderer?.close();
      if(active===run){
        active=null;changed();
        if(!paused&&waiting())setTimeout(pump,0);
        else if(!document.querySelector('dialog[open]'))
          notice('Development queue · '+jobs.filter(j=>j.state==='done').length+' ready'+
            (jobs.some(j=>j.state==='error')?' · Check failed exports':''));
      }
    }
  }
  function add(group,output=kind,side=negative,useB=false,keepGPS=false){
    if(!Object.hasOwn(formats,output)||!group.length)return;
    const names=new Set(jobs.map(j=>j.name.toLowerCase()));
    for(const f of group){
      const settings=useB?f.b:f.settings;
      const original=output==='original';
      const stock=library.stocks[settings.stock];
      const ext=precision[output]||(output==='jpeg'?'jpg':output);
      const base=original?clean(f.blob.name||f.name+'.jpg'):
        clean(f.name.replace(/\.[^.]+$/,''))+'-'+filmSlug(stock)+(side?'-negative':'')+'.'+ext;
      let name=base;
      for(let i=2;names.has(name.toLowerCase());i++)name=suffix(base,i);
      names.add(name.toLowerCase());
      jobs.push({name,kind:output,negative:!original&&side,film:stock.name,keepGPS:!original&&output!=='exr'&&keepGPS,
        settings:structuredClone(settings),blob:f.blob,second:f.second,masks:f.masks,
        depthMap:f.depthMap,negativeScan:f.negativeScan,state:'queued',priority:0,folder:folder?.id});
    }
    changed();pump();
  }
  async function downloadZip(button){
    const done=completed();
    button.disabled=true;
    try{
      const archive=(await import('./tools.js')).zip();
      for(const job of done)await archive.add(job.name,job.result,()=>{});
      save(archive.finish(),'Silvercellar-prints.zip');
    }finally{button.disabled=false;}
  }
  function open(){
    const content=show('Development queue',true);
    const shell=el('div','','stack scLibrary');
    content.append(shell);
    const toggle=action('',()=>{paused=!paused;if(paused)interrupt();changed();pump();},'primary');
    const summary=el('small');
    summary.setAttribute('role','status');
    const clear=action('Clear finished',()=>{
      jobs=jobs.filter(j=>j.state!=='done'&&j.state!=='cancelled');changed();
    });
    const collect=action('Save all as ZIP',()=>downloadZip(collect));
    const source=el('select'),type=el('select'),side=el('select');
    const scopes=sets();
    source.setAttribute('aria-label','Queue selection');
    for(const [name,group] of scopes)source.add(new Option(name+' · '+group.length));
    type.setAttribute('aria-label','Queue file format');
    for(const [key,label] of Object.entries(formats))type.add(new Option(label,key));
    type.value=kind;side.setAttribute('aria-label','Queue print or negative');
    side.add(new Option('Developed print','print'));side.add(new Option('Negative','negative'));
    side.value=negative?'negative':'print';
    const gps=gpsControl();
    const addGroup=action('Add selection',()=>add(scopes[source.selectedIndex][1],kind,negative,
      source.selectedIndex===0&&work.active===1,gps.retain()));
    const hint=el('small');
    const configure=()=>{
      kind=type.value;negative=side.value==='negative';side.hidden=kind==='original';
      gps.configure(kind);
      addGroup.disabled=!scopes[source.selectedIndex]?.[1]?.length;
      hint.textContent=kind==='original'?'Original files include all source metadata and any GPS data.':
        'Each job keeps a snapshot of the edits and grain seed. Groups use side A. '+
        (gps.retain()?'New jobs keep source latitude and longitude if available.':'New jobs omit source GPS data.');
      db.changed();
    };
    source.onchange=type.onchange=side.onchange=gps.box.onchange=configure;configure();
    const destination=el('small'),controls=row(destination);
    if(window.showDirectoryPicker){
      const choose=action('Choose output folder',async()=>{
        const handle=await window.showDirectoryPicker({mode:'readwrite',id:'silvercellar-prints'});
        folder={id:crypto.randomUUID(),handle};refresh();
      });
      const reset=action('Use downloads',()=>{folder=null;refresh();});
      controls.prepend(choose,reset);
    }
    const list=el('div','','stack scJobs');
    shell.append(row(toggle,summary,clear,collect),row(source,type,side,addGroup),gps.label,hint,controls,
      el('small',db.enabled?'This catalog keeps jobs and finished downloads. Interrupted exports restart when you reopen Silvercellar. Choose a folder again after a reload.':
        'Keep this tab open. Turn on Local catalog in Darkroom tools to recover jobs and downloads after a reload.'),list);
    refresh=()=>{
      if(!shell.isConnected||!shell.closest('dialog').open){refresh=progress=null;return;}
      progress=null;list.replaceChildren();
      toggle.textContent=paused?'Resume queue':'Pause queue';
      clear.disabled=!jobs.some(j=>['done','cancelled'].includes(j.state));
      collect.hidden=!completed().length;
      summary.textContent=jobs.filter(j=>j.state==='queued').length+' waiting · '+
        jobs.filter(j=>j.state==='done').length+' finished · '+jobs.filter(j=>j.state==='error').length+' failed';
      destination.textContent=folder?'New jobs save to '+folder.handle.name:'Save each finished file here or download a ZIP.';
      if(controls.firstElementChild!==destination)controls.children[1].hidden=!folder;
      if(!jobs.length)list.append(el('p','Choose photos and a file format above, then add them to the queue.'));
      for(const job of sorted()){
        const panel=el('div','','scJob'),info=el('div'),buttons=row();
        const details=job.kind==='original'?'Original':job.film+' · '+formats[job.kind]+(job.negative?' · Negative':'');
        const state={running:'Developing',queued:'Waiting',error:'Failed',done:'Ready',cancelled:'Cancelled'}[job.state];
        info.append(el('strong',job.name),el('small',state+' · '+details));
        if(job.keepGPS)info.append(el('small',job.state!=='done'?'Keep GPS if available':
          job.gpsFound?'GPS included':'No readable GPS'));
        if(job.reason)info.append(el('small',job.reason,'scWarning'));
        if(job.destination)info.append(el('small',job.destination));
        if(job.state==='running'){
          const bar=el('progress'),time=el('small');
          info.append(row(bar,time));
          progress=()=>{
            if(active?.job!==job)return;
            const p=active.fraction;
            if(p)bar.value=p;
            const eta=Math.ceil((performance.now()-active.since)*(1-p)/(1000*p));
            time.textContent=active.writing?'Saving…':p?Math.round(p*100)+'% · '+eta+' s left':'Preparing…';
          };progress();
        }
        if(job.state==='queued')buttons.append(action('Develop first',()=>{
          job.priority=1+Math.max(...jobs.map(j=>j.priority));interrupt();changed();pump();
        }));
        if(job.state==='queued'||job.state==='running'&&!active?.writing)buttons.append(action('Cancel export',()=>{
          if(job===active?.job)interrupt('cancelled');else job.state='cancelled';
          changed();pump();
        }));
        if(job.state==='error'||job.state==='cancelled')buttons.append(action('Retry',()=>{
          job.state='queued';job.folder=folder?.id;changed();pump();
        }));
        if(job.result)buttons.append(action('Save file',()=>save(job.result,job.name)));
        panel.append(info,buttons);list.append(panel);
      }
    };
    refresh();
  }
  return {snapshot,restore,open,enqueue(type,side,keepGPS=false){
    if(!current())return;
    kind=type;negative=side==='negative';
    add([current()],kind,negative,work.active===1,keepGPS);open();
  }};
}
