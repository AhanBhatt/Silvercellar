// SPDX-License-Identifier: GPL-3.0-only
// File-only interchange. The OS can launch an installed app with file handles,
// but only the user (or a separate native integration) can import into the host.
import {Renderer,save} from './client.js';
import {pack,unpack,fileDigest} from './frame.js';

const sidecar=file=>/\.silverframe$/i.test(file.name);
const hostCopy=file=>/\.tiff?$/i.test(file.name);
const text=(tag,msg)=>Object.assign(document.createElement(tag),{textContent:msg});

// Validate the same isolated, flattened copy expected by the native editor.
// Only read a bounded IFD and its short arrays. The existing RAW worker path
// handles strip decoding, predictor reversal, ICC conversion and orientation.
export async function checkCopy(file){
  const check=ok=>{if(!ok)throw new Error('Choose one flattened 16-bit RGB TIFF without layers, alpha, extra pages or thumbnails.');};
  const read=async(offset,n)=>{
    check(offset>=0&&offset+n<=file.size);
    return new DataView(await file.slice(offset,offset+n).arrayBuffer());
  };
  const header=await read(0,8),order=header.getUint16(0),le=order===0x4949;
  check(hostCopy(file)&&(le||order===0x4d4d)&&header.getUint16(2,le)===42);
  const start=header.getUint32(4,le),count=(await read(start,2)).getUint16(0,le);
  check(start>=8&&count>0&&count<=4096);
  const tags=await read(start+2,count*12+4);
  check(tags.getUint32(count*12,le)===0);
  const seen=new Set();
  for(let at=0;at<count*12;at+=12){
    const id=tags.getUint16(at,le),n=tags.getUint32(at+4,le);
    check(![330,338,37724].includes(id));
    if(![258,262,277,284,339].includes(id))continue;
    check(!seen.has(id)&&tags.getUint16(at+2,le)===3);seen.add(id);
    check(id===258?n===3:id===339?n===1||n===3:n===1);
    const value=n===3?await read(tags.getUint32(at+8,le),6):tags;
    const expected=({258:16,262:2,277:3,284:1,339:1})[id];
    for(let i=0;i<n;i++)check(value.getUint16((n===3?0:at+8)+i*2,le)===expected);
  }
  check([258,262,277].every(id=>seen.has(id)));
}

async function available(folder,name){
  try{await folder.getFileHandle(name);return false;}
  catch(e){if(e.name==='NotFoundError')return true;if(e.name==='TypeMismatchError')return false;throw e;}
}
// Reserve unique names at the destination. Only user-selected directories
// are writable. No path inside the archive participates in output resolution.
export async function writeCopies(folder,base,files){
  for(let n=1;n<100000;n++){
    const stem=base+(n===1?'':' ('+n+')');
    const names=files.map(([ext])=>stem+ext);
    if(!(await Promise.all(names.map(name=>available(folder,name)))).every(Boolean))continue;
    for(const [i,[,blob]] of files.entries()){
      const name=names[i];
      if(!await available(folder,name))throw new Error('The output name was taken. Please try again.');
      const handle=await folder.getFileHandle(name,{create:true});
      const stream=await handle.createWritable({mode:'exclusive'});
      try{
        if((await handle.getFile()).size)throw new Error('The output file changed. Please try again.');
        await stream.write(blob);await stream.close();
      }catch(e){await stream.abort().catch(()=>{});throw e;}
    }
    return names.at(-1);
  }
  throw new Error('Choose a different output folder.');
}

export function editorExchange(api){
  const {show,close,action,work,current,accept,notice,library,parseRecipe}=api;
  async function receive(files){
    if(!files.length)return;
    const projects=files.filter(sidecar),pictures=files.filter(hostCopy);
    if(files.length!==projects.length+pictures.length)throw new Error('Choose a TIFF copy or its Silverframe sidecar.');
    if(pictures.length&&projects.length){
      if(files.length!==2)throw new Error('Choose a single TIFF and its matching Silverframe sidecar.');
      const record=await unpack(projects[0],parseRecipe);
      if(record.handoff?.output!==await fileDigest(pictures[0]))
        throw new Error('The TIFF and sidecar do not match. Open the TIFF alone to edit the changed pixels.');
    }else for(const file of pictures)await checkCopy(file);
    close();
    accept(projects.length?projects:pictures);
    notice(projects.length?'Reopened the source and saved edits.':'Edit your copy, then return to External editor to prepare the TIFF.',5500);
  }
  async function choose(){
    if(window.showOpenFilePicker){
      const handles=await window.showOpenFilePicker({multiple:true,types:[{
        description:'Editor copy or sidecar',accept:{'image/tiff':['.tif','.tiff'],'application/octet-stream':['.silverframe']}
      }]});
      await receive(await Promise.all(handles.map(h=>h.getFile())));
    }else{
      const input=document.createElement('input');input.type='file';input.multiple=true;
      input.accept='.tif,.tiff,.silverframe';
      input.onchange=()=>receive([...input.files]).catch(e=>notice(e.message,7500));
      input.click();
    }
  }
  function open(){
    const page=show('External editor');
    page.append(text('h3','Start from a 16-bit copy'),
      text('p','Export a flattened 16-bit RGB TIFF from Lightroom Classic, Capture One or Photoshop. Open the copy here and develop it as usual.'),
      action('Open TIFF or sidecar',choose),
      text('small','On supported desktops, an installed Silvercellar web app can open TIFF copies from the operating system. To revisit a development, choose its Silverframe sidecar. Select both files together to verify a match.'));
    const frame=current();
    if(!frame)return;
    const output=text('div','');output.className='stack';
    const profile=library.stocks[api.settings().stock];
    const status=text('small','The TIFF omits source GPS data. The private sidecar includes the original, metadata and any second exposure.');
    status.setAttribute('role','status');
    const prepare=action('Prepare 16-bit TIFF',async()=>{
      prepare.disabled=true;
      const renderer=new Renderer(),dialog=page.closest('dialog');
      const stop=()=>renderer.close();
      dialog.addEventListener('close',stop,{once:true});
      try{
        const s={...api.settings()},source=frame.blob;
        const base=(frame.name.replace(/\.[^.]+$/,'').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,138)||'Print')+' - Silvercellar';
        status.textContent='Checking the source…';
        const before=await fileDigest(source);
        const tiff=await renderer.run(frame,s,{precision:'tiff16',linear:true},'precision',
          v=>status.textContent='Developing · '+Math.round(v*100)+'%');
        if(!dialog.open||!prepare.isConnected)return;
        if(current()!==frame||await fileDigest(source)!==before)throw new Error('The source changed. Reopen the photo.');
        const handoff={source:before,output:await fileDigest(tiff)};
        if(frame.second)handoff.second=await fileDigest(frame.second);
        const project=pack(frame,work,library,handoff);
        if(!dialog.open||!prepare.isConnected)return;
        const pair=[['.silverframe',project],['.tif',tiff]];
        prepare.hidden=true;
        status.textContent='Import the new TIFF in your editor. Keep the sidecar private for future edits. Original files stay unchanged.';
        if(window.showDirectoryPicker)output.append(action('Save pair to folder',async()=>{
          const folder=await window.showDirectoryPicker({id:'silvercellar-editor',mode:'readwrite'});
          const name=await writeCopies(folder,base,pair);
          status.textContent='Saved both files in '+folder.name+'. Import '+name+' in your editor.';
        },'primary'));
        output.append(action('Download TIFF',()=>save(tiff,base+'.tif')),
          action('Download sidecar',()=>save(project,base+'.silverframe')),
          action('Download pair as ZIP',async()=>{
            const archive=(await import('./tools.js')).zip();
            for(const [ext,file] of pair)await archive.add(base+ext,file,()=>{});
            save(archive.finish(),base+'.zip');
          }));
      }catch(e){status.textContent=e.message;prepare.disabled=false;}
      finally{renderer.close();dialog.removeEventListener('close',stop);}
    },'primary');
    page.append(text('h3','Return a new copy'),
      text('p',frame.name+' · '+profile.name+' · 16-bit sRGB TIFF with embedded ICC profile'),
      text('p','Reopen this tool when you are ready. Import the result into your editor as a new file or layer. Browser access is limited to the files and folders you choose.'),
      status,prepare,output);
  }
  function listen(){
    window.launchQueue?.setConsumer(async launch=>{
      if(!launch.files?.length)return;
      try{await receive(await Promise.all(launch.files.map(h=>h.getFile())));}
      catch(e){notice(e.message,8000);}
    });
  }
  return {open,listen};
}
