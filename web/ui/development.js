// SPDX-License-Identifier: GPL-3.0-only
// These are complete renderings of independent recipes. Playback never
// interpolates pixels or equates elapsed time with chemical development.
import {catalog} from '../engine/profile.js';

const variables={
  push:['Push / pull',-2,2,.05,' stops'],
  temperature:['Developer Δ',-10,10,.25,' °C'],
  exhaustion:['Exhaustion',0,1,.01,' %'],
  exposure:['Exposure',-4,4,.05,' EV']
};
const element=(tag,text='',className='')=>{
  const node=document.createElement(tag);
  node.textContent=text;node.className=className;
  return node;
};
function row(...items){
  const line=element('div','','row');
  line.style.justifyContent='space-between';line.append(...items);
  return line;
}
function option(label){
  const select=element('select');select.setAttribute('aria-label',label);
  return select;
}
const display=(key,value)=>{
  const unit=variables[key][4];
  if(key==='exhaustion')return +(value*100).toFixed(2)+unit;
  return (value>0?'+':'')+Number(value.toFixed(4))+unit;
};

function proof({width,height,data},record){
  if(!record)return {image:new ImageData(data,width,height)};
  // The engine returns the selected record's linear 10^(-D), replicated
  // across RGB. Integrate before applying the screen transfer or clipping.
  if(!(data instanceof Float32Array)||data.length!==3*width*height)
    throw Error('The renderer did not return linear record transmission.');
  const rgba=new Uint8ClampedArray(width*height*4);
  let total=0;
  for(let i=0,p=0;i<data.length;i+=3,p+=4){
    const t=data[i];
    total+=t;
    const code=t<=.0031308?12.92*t:1.055*t**(1/2.4)-.055;
    rgba[p]=rgba[p+1]=rgba[p+2]=255*code;rgba[p+3]=255;
  }
  const mean=total/(width*height);
  if(!Number.isFinite(mean)||mean<=0)throw Error('No valid transmission for this record.');
  return {image:new ImageData(rgba,width,height),mean};
}

export async function development({show,close,render,frame,settings,apply,notice}){
  const recipe={...settings};
  const body=show('Development sweep'),shell=element('div','','stack');
  body.append(shell);
  const dialog=shell.closest('dialog');
  const active=()=>shell.isConnected&&(!dialog||dialog.open);
  const stock=(await catalog()).stocks[recipe.stock];
  if(!active())return;
  const variable=option('Sweep control'),view=option('Sweep view');
  for(const [key,spec] of Object.entries(variables))variable.add(new Option(spec[0],key));
  view.add(new Option('Developed photo','photo'));
  view.add(new Option('Negative','negative'));
  for(const [i,name] of (stock.mono?['Silver']:['Red','Green','Blue']).entries())
    view.add(new Option(name+' transmission',String(i)));
  const canvas=element('canvas'),ctx=canvas.getContext('2d',{alpha:false});
  canvas.setAttribute('aria-label','Development preview');
  Object.assign(canvas.style,{width:'100%',height:'clamp(120px, min(37dvh, 64vw), 380px)',
    objectFit:'contain',background:'#101113',borderRadius:'6px'});
  const play=element('button','Play','rim'),reset=element('button','Recipe','rim');
  const commit=element('button','Apply step','primary');
  const slider=element('input'),value=element('output'),base=element('small');
  slider.type='range';slider.setAttribute('aria-label','Sweep value');
  slider.style.height='28px';
  value.style.cssText='color:var(--gold);font:var(--mono)';
  const compare=element('input'),pair=element('label');
  compare.type='checkbox';pair.append(compare,'Recipe on left');
  const readout=element('small'),note=element('small'),status=element('small');
  status.setAttribute('role','status');
  readout.style.cssText='font:var(--mono);line-height:1.5';
  const bar=element('div');
  bar.append(row(base,value),slider);
  shell.append(row(variable,view),canvas,row(pair,status),readout,bar,row(play,reset,commit),note);
  // The 21 regular steps plus the original recipe fit in 31 MiB at most
  // (600² RGBA8) or 13 MiB on a phone. Keep just the current sweep.
  const maxSize=matchMedia('(pointer:coarse)').matches||innerWidth<760?384:600;
  const cache=new Map();
  let reference,current,playing=false,direction=1,timer,busy=false,version=0;
  const anchor=()=>recipe[variable.value];
  function stop(){
    playing=false;clearTimeout(timer);play.textContent='Play';status.setAttribute('aria-live','polite');
  }
  function move(){
    if(!playing||!active()||document.hidden){stop();return;}
    const [,lo,hi]=variables[variable.value];
    const at=+slider.value;
    if(at>=hi)direction=-1;
    if(at<=lo)direction=1;
    const increment=(hi-lo)/20;
    // Reverse at the limits. A scrubbing detour lands back on the regular
    // stops on the following step so replay can reuse the exact same pixels.
    const index=(at-lo)/increment;
    const next=direction>0?Math.floor(index+1e-6)+1:Math.ceil(index-1e-6)-1;
    slider.value=(lo+next*increment).toFixed(4);request();
  }
  function present(){
    if(!current)return;
    const {image,mean}=current;
    if(canvas.width!==image.width||canvas.height!==image.height){
      canvas.width=image.width;canvas.height=image.height;
    }
    ctx.putImageData(image,0,0);
    if(compare.checked){
      const x=Math.floor(image.width/2);
      ctx.putImageData(reference.image,0,0,0,0,x,image.height);
      ctx.fillStyle='#ffb463';ctx.fillRect(x,0,1,image.height);
    }
    readout.hidden=mean===undefined;
    if(!readout.hidden){
      const info=t=>'T/base '+t.toFixed(4)+'  ·  D '+(-Math.log10(t)).toFixed(4);
      readout.textContent=compare.checked?'Recipe   '+info(reference.mean)+'\nPreview  '+info(mean):info(mean);
      readout.style.whiteSpace='pre-wrap';
    }
  }
  // Serialize worker requests. A fast thumb drag replaces queued positions
  // with just the most recent one, and stale results cannot arm Apply.
  async function resolve(){
    if(busy||!active())return;
    const ticket=version,key=variable.value,n=+slider.value,mode=view.value,start=performance.now();
    const record=mode!=='photo'&&mode!=='negative';
    const opts=record?{maxSize,linear:true,layer:+mode}:{maxSize,negative:mode==='negative'};
    busy=true;
    try{
      if(!reference){
        const first=proof(await render(frame,recipe,opts),record);
        if(!active()||mode!==view.value)return;
        reference=first;
      }
      if(ticket!==version)return;
      let result=n===anchor()?reference:cache.get(n);
      if(!result){
        result=proof(await render(frame,{...recipe,[key]:n},opts),record);
        if(ticket!==version||!active())return;
        // Freehand scrubbing can visit many more values than playback.
        if(cache.size>=21)cache.delete(cache.keys().next().value);
        cache.set(n,result);
      }
      current=result;present();
      status.textContent=stock.name;
      canvas.setAttribute('aria-busy','false');
      commit.disabled=n===anchor();reset.disabled=commit.disabled;
      if(playing)timer=setTimeout(move,Math.max(32,125-(performance.now()-start)));
    }catch(e){
      if(ticket!==version||!active()||e.name==='AbortError')return;
      stop();status.textContent=e.message||'Could not develop this step.';
      canvas.setAttribute('aria-busy','false');
    }finally{
      busy=false;
      if(ticket!==version&&active())resolve();
    }
  }
  function request(){
    ++version;clearTimeout(timer);
    const key=variable.value,n=+slider.value;
    const [,lo,hi]=variables[key];
    slider.style.setProperty('--fill',100*(n-lo)/(hi-lo)+'%');
    slider.setAttribute('aria-valuetext',display(key,n));
    value.textContent=display(key,n);
    base.textContent='Recipe  '+display(key,anchor());
    status.textContent='Developing…';commit.disabled=true;
    reset.disabled=n===anchor();
    canvas.setAttribute('aria-busy','true');
    return resolve();
  }
  function configure(keepValue=false){
    stop();direction=1;cache.clear();
    const key=variable.value,[,lo,hi,step]=variables[key];
    // Some fitted recipes fall between the darkroom slider's stops.
    // Keep that exact anchor until the user moves the control.
    slider.min=lo;slider.max=hi;slider.step='any';
    if(!keepValue)slider.value=anchor();
    slider.oninput=()=>{
      stop();
      slider.value=(Math.round(+slider.value/step)*step).toFixed(4);
      request();
    };
    note.textContent='Each frame varies one setting. Playback speed is independent of time in the developer.';
    if(key==='temperature'||key==='exhaustion')
      note.textContent+=' Temperature and exhaustion adjust the estimated push response, which can reach its limit.';
    if(view.value!=='photo'&&view.value!=='negative')
      note.textContent+=' T/base is the selected record’s mean transmission relative to the base across the preview. Effective D = −log₁₀(T/base).';
    return request();
  }
  variable.onchange=()=>configure();
  view.onchange=()=>{
    reference=current=null;readout.hidden=true;configure(true);
  };
  compare.onchange=present;
  play.onclick=()=>{
    if(playing){stop();return;}
    playing=true;play.textContent='Pause';status.setAttribute('aria-live','off');move();
  };
  reset.onclick=()=>{stop();slider.value=anchor();request();};
  commit.onclick=()=>{
    if(commit.disabled||!active())return;
    stop();
    const key=variable.value,n=+slider.value;
    close();apply({...recipe,[key]:n});
    notice(variables[key][0]+'  '+display(key,n));
  };
  slider.ondblclick=reset.onclick;
  await configure();
}
