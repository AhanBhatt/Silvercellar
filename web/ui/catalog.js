// SPDX-License-Identifier: GPL-3.0-only
import {localStore} from './catalog-db.js';
import {developmentQueue} from './queue.js';
import {Renderer} from './client.js';
import {isRaw} from '../raw/index.js';
import {ORIGIN,SECTION} from '../scope/strata.js';

function el(tag,text,css){
  const n=document.createElement(tag);
  if(text)n.textContent=text;
  if(css)n.className=css;
  return n;
}
function row(...children){const n=el('div','','row');n.append(...children);return n;}
const key=f=>f.catalogKey??=crypto.randomUUID();
const demo=f=>!(f.blob instanceof File);
const sourceName=f=>f.blob.name||f.name.replace(/ · V\d+$/,'');
const thumb=f=>f.thumb.src.startsWith('data:image/jpeg')?f.thumb.src:undefined;
const state=(f,file)=>({settings:f.settings,b:f.b,aOriginal:f.aOriginal,bOriginal:f.bOriginal,
  active:f.active,masks:f.masks,negativeScan:f.negativeScan,depthMap:f.depthMap,second:file(f.second)});
const faceOn=cam=>cam&&({...cam,depth:.5,rotation:cam.mode==='section'?SECTION:ORIGIN});

// Recurse with readEntries until exhausted. Chromium returns at most 100 at
// a time. Do not import arbitrary files alongside the pictures.
async function folderFiles(entry){
  if(entry.isFile)return [await new Promise((resolve,reject)=>entry.file(resolve,reject))];
  const files=[],reader=entry.createReader();
  for(;;){
    const next=await new Promise((resolve,reject)=>reader.readEntries(resolve,reject));
    if(!next.length)return files;
    for(const child of next)files.push(...await folderFiles(child));
  }
}

export function localLibrary(api){
  const {frames,current,library,work,add,switchFrame,accept,action,close,show,notice}=api;
  let rolls=[],recipes=[],restoring=false,lastCamera;
  function sets(){
    const f=current(),all=new Set(frames.map(key));
    for(const roll of rolls)roll.members=roll.members.filter(id=>all.has(id));
    return [['Current version',f?[f]:[]],['All versions of this photo',frames.filter(x=>x.blob===f?.blob)],
      ['All imports',frames.filter(x=>!demo(x))],['Entire roll',frames],
      ...rolls.map(roll=>[roll.name,frames.filter(f=>roll.members.includes(key(f)))])];
  }
  function snapshot(ref){
    const active=current();
    const photos=frames.map(f=>({
      ...state(f,ref),catalogKey:key(f),name:f.name,blob:ref(f.blob),thumb:thumb(f),
      readLight:f.readLight,autoPrint:f.autoPrint,split:f.split,
      camera:faceOn(active===f?work.cam:f.camera),layout:active===f?work.layout:f.layout,
      active:active===f?work.active:f.active,
      undo:f.undo.map(s=>state(s,ref)),redo:f.redo.map(s=>state(s,ref))
    }));
    return {photos,current:active&&key(active),queue:queue.snapshot(ref),rolls,recipes,
      stocks:library.stocks.map(s=>s.key)};
  }
  const db=localStore(snapshot,notice);
  const queue=developmentQueue({...api,el,row},db,sets);
  async function restore(){
    restoring=true;
    try{
      const saved=await db.load();
      if(!saved)return false;
      const {record,get}=saved;
      // Stable film keys keep a saved development pointed at the same stock
      // when future releases reorder the picker or extend the defaults.
      const remap=record.stocks.map(id=>library.stocks.findIndex(f=>f.key===id));
      const edit=s=>{
        const stock=remap[s.stock];
        if(!(stock>=0))throw new Error('A film used in the catalog is unavailable.');
        return {...library.defaults,...s,stock};
      };
      const unpack=s=>({...state(s,get),settings:edit(s.settings),b:edit(s.b)});
      const savedFrames=record.photos.map(f=>({...f,...unpack(f),blob:get(f.blob),
        undo:f.undo.map(unpack),redo:f.redo.map(unpack)}));
      for(const job of record.queue.jobs)job.settings=edit(job.settings);
      rolls=record.rolls;recipes=record.recipes.map(r=>({...r,settings:edit(r.settings)}));
      for(const {blob,name,thumb,settings,...rest} of savedFrames){
        const f=add(blob,name,settings,thumb);
        Object.assign(f,rest);
        if(thumb)f.caption.textContent=f.aOriginal?'Original':library.stocks[f.settings.stock].name;
      }
      if(frames.length)switchFrame(frames.find(f=>key(f)===record.current)||frames[0]);
      queue.restore(record.queue,get);
      return true;
    }catch(e){
      db.stop();notice('Opened a temporary session. '+e.message,8500);
      return false;
    }finally{restoring=false;}
  }
  function changed(){if(!restoring)db.changed();}
  function cameraChanged(){
    if(!db.enabled||!current()||restoring)return;
    const stamp=JSON.stringify([work.cam,work.active,work.layout,current().split]);
    if(lastCamera!==stamp){lastCamera=stamp;db.changed(450);}
  }
  function importFolder(files){
    const photos=[...files].filter(f=>isRaw(f)||f.type.startsWith('image/')||
      /\.(jpe?g|png|webp|avif|heic|heif|tiff?|exr|hdr)$/i.test(f.name));
    if(!photos.length){notice('No supported photographs in this folder.');return;}
    photos.sort((a,b)=>(a.webkitRelativePath||a.name).localeCompare(b.webkitRelativePath||b.name,undefined,{numeric:true}));
    accept(photos);
  }
  function openFolder(){
    const input=el('input');input.type='file';input.multiple=true;input.webkitdirectory=true;
    input.onchange=()=>{close();importFolder(input.files);};
    input.click();
  }
  document.addEventListener('drop',async e=>{
    const entries=[...e.dataTransfer.items].map(item=>item.webkitGetAsEntry?.()).filter(Boolean);
    if(!entries.some(entry=>entry.isDirectory))return;
    e.preventDefault();e.stopImmediatePropagation();close();
    try{
      const files=[];
      for(const entry of entries)files.push(...await folderFiles(entry));
      importFolder(files);
    }catch(e){notice('Folder import failed. '+e.message);}
  },true);
  document.addEventListener('keydown',e=>{
    if(!(e.ctrlKey||e.metaKey)||e.altKey||document.querySelector('dialog[open]'))return;
    const k=e.key.toLowerCase();
    const fn=k==='j'?queue.open:k==='o'&&e.shiftKey?openFolder:k==='d'&&current()?()=>document.getElementById('copy').click():null;
    if(fn){e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)fn();}
  },true);

  function catalog(){
    const page=show('Local catalog');
    const status=el('small',db.status());
    status.setAttribute('role','status');
    const summary=el('small',frames.length+' versions · '+rolls.length+' named rolls · '+recipes.length+' recipes');
    page.append(el('h3',db.enabled?'Remembering this roll':'Temporary session'),summary,
      el('p','With a local catalog, Silvercellar saves copies of your photos, metadata, edits, history and queue in this browser. Anyone using this browser profile can reopen them. Nothing is uploaded.'),
      el('p','Save important frames separately. Private browsing, low space or clearing site data can remove local copies.'),
      status);
    const problem=e=>{status.textContent=e.message;status.classList.add('scWarning');};
    if(db.enabled){
      const clear=action('Turn off and erase catalog',()=>{
        clear.disabled=true;
        page.append(el('p','Erase the saved copies, versions, recipes and queue from this browser? The open session and files on disk stay intact.'),
          row(action('Keep catalog',catalog),action('Erase saved copies',async()=>{
            try{await db.clear();catalog();}catch(e){problem(e);}
          },'rim scWarning')));
      });
      page.append(row(action('Save now',async()=>{
        try{await db.now();status.textContent=db.status();}catch(e){problem(e);}
      }),clear));
    }else if(!db.blocked){
      const enable=action('Enable local catalog',async()=>{
        status.textContent='Saving…';enable.disabled=true;
        try{
          await db.enable();
          if(enable.isConnected)catalog();
        }catch(e){enable.disabled=false;problem(e);}
      },'primary');
      page.append(enable);
    }
    if(navigator.storage?.estimate)navigator.storage.estimate().then(({usage,quota})=>{
      if(summary.isConnected&&quota)summary.textContent+=' · Site storage '+Math.round(usage/1048576)+' / '+Math.round(quota/1048576)+' MiB';
    }).catch(()=>{});
    page.append(row(action('Light table',lightTable),action('Development queue',queue.open)));
    page.append(el('h3','Named recipes'));
    if(current()&&(!current().aOriginal||work.active===1)){
      const input=el('input');input.type='text';input.maxLength=90;input.placeholder='Recipe name';
      input.setAttribute('aria-label','Recipe name');
      page.append(row(input,action('Save look',()=>{
        const name=input.value.trim();
        if(!name||recipes.some(r=>r.name.toLowerCase()===name.toLowerCase())){
          status.textContent='Choose a unique recipe name.';input.focus();return;
        }
        recipes.push({name,settings:{...api.settings(),seed:0}});changed();catalog();
      })));
    }
    for(const item of recipes){
      const apply=action('Apply',()=>{api.apply({...item.settings});close();});
      apply.disabled=!current();
      page.append(row(el('strong',item.name),el('small',library.stocks[item.settings.stock].name),apply,
        action('Remove',()=>{recipes=recipes.filter(r=>r!==item);changed();catalog();})));
    }
  }

  function addRoll(name,selection){
    const title=name.trim();
    if(!title||rolls.some(r=>r.name.toLowerCase()===title.toLowerCase()))throw Error('Choose a unique roll name.');
    const members=frames.filter(f=>selection.has(key(f))).map(key);
    if(!members.length)throw Error('Select at least one frame.');
    rolls.push({name:title,members});changed();
  }
  function lightTable(){
    const shell=show('Light table',true);
    const container=el('div','','stack scLibrary');
    const tools=row(action('Open folder',openFolder),action('Local catalog',catalog),action('Development queue',queue.open));
    const groups=new Map();
    for(const f of frames){
      if(!groups.has(f.blob))groups.set(f.blob,[]);
      groups.get(f.blob).push(f);
    }
    const query=el('input');query.type='search';query.placeholder='Find a photo or film';
    query.setAttribute('aria-label',query.placeholder);
    const filter=el('select');filter.setAttribute('aria-label','Filter by roll');
    const refreshRolls=()=>{
      filter.replaceChildren(new Option('All photos',''));
      for(const r of rolls)filter.add(new Option(r.name,r.name));
    };
    refreshRolls();
    const picks=new Set(),count=el('small'),name=el('input');
    name.type='text';name.placeholder='Roll name';name.maxLength=90;name.setAttribute('aria-label','Roll name');
    const saveRoll=action('Save selection',()=>{
      const title=name.value.trim();
      try{addRoll(title,picks);}catch(e){count.textContent=e.message;name.focus();return;}
      refreshRolls();
      name.value='';filter.value=title;search();
    },'primary');
    const forget=action('Remove roll',()=>{
      rolls=rolls.filter(r=>r.name!==filter.value);changed();refreshRolls();search();
    });
    const toggle=()=>{count.textContent=picks.size+' selected';saveRoll.disabled=!picks.size;};
    const grid=el('div','','stack scProofs'),pages=row();
    let page=0,renderer;
    function search(){page=0;draw();}
    function draw(){
      renderer?.close();renderer=null;
      grid.replaceChildren();pages.replaceChildren();
      const needle=query.value.toLowerCase().trim(),roll=rolls.find(r=>r.name===filter.value);
      forget.hidden=!roll;
      const matches=[...groups.values()].map(list=>list.filter(f=>
        (!roll||roll.members.includes(key(f)))&&
        (f.name+' '+library.stocks[f.settings.stock].name).toLowerCase().includes(needle))).filter(list=>list.length);
      const last=Math.max(0,Math.ceil(matches.length/12)-1);
      const prev=action('Previous',()=>{page--;draw();}),next=action('Next',()=>{page++;draw();});
      prev.disabled=page===0;next.disabled=page===last;
      pages.append(action('Select all matching',()=>{
        for(const f of matches.flat())picks.add(key(f));draw();
      }),action('Clear selection',()=>{picks.clear();draw();}),count);
      if(last)pages.append(prev,el('small',(page+1)+' / '+(last+1)),next);
      toggle();
      if(!matches.length)grid.append(el('p',frames.length?'No matching photographs.':'Open a photo or folder to begin.'));
      const previews=[];
      function tile(f,original){
        const box=el('div','','scPrint'),photo=el('canvas');
        photo.width=300;photo.height=200;
        const film=original?'Original':f.aOriginal?'Original view':library.stocks[f.settings.stock].name;
        const button=action('',()=>{
          close();switchFrame(f);
          if(original){
            api.apply({...f.settings},0);f.bOriginal=true;
            work.compare('split');work.splitAt(.5);work.render();work.hooks.sync();
          }
        },'proof rim');
        const label=el('small',original?'Split with first version':f.name);
        button.append(photo,el('strong',film),label);
        button.setAttribute('aria-pressed',String(!original&&f===current()));
        box.append(button);
        if(!original){
          const input=el('input');input.type='checkbox';input.checked=picks.has(key(f));
          input.setAttribute('aria-label','Select '+f.name);
          input.onchange=()=>{if(input.checked)picks.add(key(f));else picks.delete(key(f));toggle();};
          box.append(input);
        }
        previews.push({f,photo,source:original||f.aOriginal,label});
        return box;
      }
      for(const list of matches.slice(page*12,(page+1)*12)){
        const strip=el('div','','scStrip');
        strip.append(tile(list[0],true),...list.map(f=>tile(f,false)));
        grid.append(el('h3',sourceName(list[0])),strip);
      }
      if(!previews.length)return;
      const engine=renderer=new Renderer();
      (async()=>{
        try{
          for(const {f,photo,source,label} of previews){
            if(!photo.isConnected||!shell.closest('dialog').open||renderer!==engine)break;
            try{
              const img=await engine.run(f,f.settings,{maxSize:300},source?'original':'preview');
              const temp=el('canvas');temp.width=img.width;temp.height=img.height;
              temp.getContext('2d').putImageData(new ImageData(img.data,img.width,img.height),0,0);
              const scale=Math.min(300/img.width,200/img.height),w=img.width*scale,h=img.height*scale;
              photo.getContext('2d').drawImage(temp,(300-w)/2,(200-h)/2,w,h);
              temp.width=1;
            }catch(e){if(e.name!=='AbortError')label.textContent=e.message;}
          }
        }finally{engine.close();}
      })();
    }
    query.oninput=filter.onchange=search;
    container.append(tools,row(query,filter,forget),pages,row(name,saveRoll),grid);
    shell.append(container);
    shell.closest('dialog').addEventListener('close',()=>renderer?.close(),{once:true});
    draw();
  }
  function saveThree(items){
    for(const item of items){
      const base=item.name.trim()||library.stocks[item.settings.stock].name;
      let name=base,n=2;
      while(recipes.some(r=>r.name.toLowerCase()===name.toLowerCase()))name=base+' ('+(n++)+')';
      recipes.push({name,settings:{...item.settings,seed:0}});
    }
    changed();
  }
  return {restore,changed,cameraChanged,enqueue:queue.enqueue,saveThree,savedRecipes:()=>recipes.slice(),
    namedRolls:()=>rolls.map(r=>({name:r.name,frames:frames.filter(f=>r.members.includes(key(f)))})),
    saveRoll:(name,selection)=>addRoll(name,new Set(selection.map(key))),actions:()=>[
    action('Open folder',openFolder),action('Light table',lightTable),
    action('Local catalog',catalog),action('Development queue',queue.open)
  ]};
}
