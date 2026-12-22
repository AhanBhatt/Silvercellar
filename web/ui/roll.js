// SPDX-License-Identifier: GPL-3.0-only
// Virtual rolls. Port of silvercellar/rolls.py with streaming A/B/C proofs.
import {sample,el,row,button,panel,display,select,option,referenceMatch} from './tools.js';
import {meter,srgb} from '../engine/profile.js';
import {isRaw,isRaster,decodeRaw} from '../raw/index.js';

const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
const quantile=(sorted,q)=>{
  const p=(sorted.length-1)*q,i=Math.floor(p);
  return sorted[i]+(sorted[Math.ceil(p)]-sorted[i])*(p-i);
};
const median=values=>quantile(values.sort((a,b)=>a-b),.5);
const units=n=>(n>0?'+':'')+n.toFixed(2)+' EV';

async function readLight({blob}){
  // Measure the unedited source. Copies of the same exposure share a reading.
  let image;
  if(isRaw(blob))image=await decodeRaw(blob);
  else if(isRaster(blob))image=await (await import('../raw/raster.js')).decodeRaster(blob);
  image??=await sample({blob},384);
  const {width,height,linear,data}=image;
  const dx=Math.max(1,Math.floor(width/160)),dy=Math.max(1,Math.floor(height/120));
  const y=[],temperature=[],w=Math.ceil(width/dx),h=Math.ceil(height/dy);
  const rgb=new Float32Array(w*h*3);
  for(let j=0,k=0;j<height;j+=dy)for(let i=0;i<width;i+=dx){
    const index=(j*width+i)*(linear?3:4);
    const r=rgb[k++]=linear?linear[index]:srgb[data[index]];
    const g=rgb[k++]=linear?linear[index+1]:srgb[data[index+1]];
    const b=rgb[k++]=linear?linear[index+2]:srgb[data[index+2]];
    const l=.2126*r+.7152*g+.0722*b;
    y.push(l);
    if(l>.025&&l<1&&Math.max(r,g,b)<4*Math.max(.0001,Math.min(r,g,b)))
      temperature.push(Math.log2(r/b));
  }
  y.sort((a,b)=>a-b);
  const [lo,mid,hi]=[.02,.5,.98].map(q=>Math.log2(Math.max(.0002,quantile(y,q))));
  const warmth=temperature.length?median(temperature):0,ev=meter({width:w,height:h,linear:rgb});
  const tone=mid< -4.4?'Low key':mid> -1.65?'Bright':'Mid key';
  const group=tone+' · '+(warmth>.48?'warm':warmth< -.48?'cool':'neutral');
  return {group,ev,values:[mid+ev,warmth,hi-lo]};
}

export function balanceGroups(items){
  const groups=new Map();
  for(const item of items){
    const {group}=item.reading;
    if(!groups.has(group))groups.set(group,[]);
    groups.get(group).push(item);
  }
  for(const group of groups.values()){
    const center=[0,1,2].map(i=>median(group.map(m=>m.reading.values[i])));
    const mad=[.35,.22,1].map((min,i)=>Math.max(min,1.4826*median(
      group.map(m=>Math.abs(m.reading.values[i]-center[i])))));
    for(const item of group){
      const delta=center.map((v,i)=>v-item.reading.values[i]);
      item.flag=delta.some((v,i)=>Math.abs(v/mad[i])>3.5)||item.reading.values[2]>12||
        group.length===1&&items.length>8;
      item.ev=clamp(.75*delta[0],-.8,.8);
      item.wb=clamp(delta[1]/1.2,-.25,.25);
    }
  }
  return [...groups.keys()].sort();
}
export function recipeFor(item,recipe,auto){
  return {...recipe,seed:item.frame.settings.seed,
    exposure:clamp(recipe.exposure+item.offset+(auto?item.ev:0),-4,4),
    wb:clamp(recipe.wb+(auto?item.wb:0),-1,1)};
}

export function virtualRoll(api){
  const {shell,status,start,stop}=panel(title=>api.show(title,true),'Virtual rolls');
  const items=[],columns=[],codes='ABC';
  const lighting=select('Filter by lighting',[['','All lighting']]);
  const named=select('Choose a virtual roll',[['','All frames']]);
  const title=el('input');title.type='text';title.maxLength=90;title.placeholder='Roll name';
  title.setAttribute('aria-label','Roll name');
  const rolls=api.namedRolls();
  for(const [i,roll] of rolls.entries())named.add(new Option(roll.name,String(i)));
  const all=button('All',()=>mark(()=>true)),none=button('None',()=>mark(()=>false));
  const save=button('Save selection',async()=>{
    const name=title.value.trim(),frames=selected().map(m=>m.frame);
    try{
      await api.saveRoll(name,frames);
      rolls.push({name,frames});named.add(new Option(name,String(rolls.length-1)));
      title.value='';status.textContent='Saved '+name+' with '+frames.length+' frames.';
    }catch(e){status.textContent=e.message;}
  });
  const list=el('div','','stack'),proofs=el('div','','grid');
  Object.assign(list.style,{gap:'3px',maxHeight:'26dvh',overflow:'auto'});
  const auto=option('Balance by group',true),count=el('small');
  const which=select('Recipe to apply',[...codes].map(c=>[c,'Use '+c]));
  const compare=button('Compare 20',start(proof));
  const fit=button('Fit all',()=>layout(!compact));
  const develop=button('Develop checked',start(async check=>{
    const changes=selected().map(item=>({frame:item.frame,settings:plan(item,which.value)}));
    if(!changes.length)return;
    lock(true);
    try{await api.applyRoll(changes);check();api.close();}
    finally{if(check.live())lock(false);}
  }),'primary');
  const cancel=button('Stop',()=>{stop();lock(false);invalidate();status.textContent='Comparison stopped.';});
  const match=button('Match reference',()=>{
    const host=el('div','','stack'),code=which.value;
    const back=()=>{host.remove();shell.hidden=false;};
    shell.hidden=true;shell.after(host);
    host.append(row(button('Back to rolls',back),el('strong','Match for '+code)));
    referenceMatch({...api,frames:[api.current],show:()=>host,close:back,saveThree:async items=>{
      await api.saveThree(items);
      for(const recipe of api.savedRecipes().slice(-items.length))addChoice('Recipe · '+recipe.name,recipe.settings);
    },apply:settings=>{
      const name='Reference · '+api.catalog.stocks[settings.stock].name;
      addChoice(name,settings);
      columns[codes.indexOf(code)].value=String(choices.length-1);
      invalidate();
    }});
  });
  const choices=[],selectors=el('div','','grid');
  selectors.style.gridTemplateColumns='repeat(auto-fit,minmax(min(210px,100%),1fr))';
  for(const c of codes){
    const pick=select('Column '+c,[]);columns.push(pick);
    pick.style.flex='1';pick.onchange=invalidate;
    const label=row(el('strong',c),pick);label.style.flexWrap='nowrap';
    selectors.append(label);
  }
  function addChoice(name,settings){
    const key=String(choices.length);
    choices.push(settings);
    for(const col of columns)col.add(new Option(name,key));
  }
  addChoice('Current development',api.settings);
  for(const recipe of api.savedRecipes())addChoice('Recipe · '+recipe.name,recipe.settings);
  api.catalog.stocks.forEach((film,stock)=>addChoice(film.name,{...api.catalog.defaults,stock}));
  // Avoid opening with two identical prints when the active stock also
  // appears near the beginning of the library.
  const alternatives=choices.flatMap((s,i)=>s.stock!==api.settings.stock?[i]:[]);
  columns[1].selectedIndex=alternatives[0]??1;
  columns[2].selectedIndex=alternatives.find(i=>choices[i].stock!==choices[columns[1].selectedIndex].stock)??2;
  function plan(item,c){
    return recipeFor(item,choices[+columns[codes.indexOf(c)].value],auto.box.checked);
  }
  function selected(){return items.filter(m=>m.reading&&!m.line.hidden&&m.box.checked);}
  function mark(test){
    for(const item of items)if(item.reading&&!item.line.hidden)item.box.checked=test(item);
    invalidate();
  }
  function invalidate(){
    proofs.replaceChildren();fit.disabled=true;compact=false;list.hidden=false;
    refresh();status.textContent='Choose Compare 20 to see the first twenty checked frames.';
  }
  function refresh(){
    const n=selected().length;
    count.textContent=n+' checked · '+items.filter(m=>!m.line.hidden&&m.flag).length+' outliers';
    save.disabled=develop.disabled=compare.disabled=busy||!n;
    for(const item of items){
      if(!item.reading)continue;
      const s=plan(item,which.value);
      item.note.textContent=item.reading.group+(item.flag?' · Outlier':'')+' · '+units(s.exposure);
    }
    for(const card of proofs.querySelectorAll('[data-choice]')){
      const active=card.dataset.choice===which.value;
      card.setAttribute('aria-pressed',String(active));
      card.style.borderColor=active?'var(--gold)':'transparent';
    }
  }
  let busy=true,compact=false,ready=false;
  function lock(value){
    busy=value;
    for(const node of [lighting,named,title,all,none,which,match,...columns,auto.box])node.disabled=value;
    for(const item of items)item.box.disabled=item.input.disabled=value||!item.reading;
    cancel.hidden=!value||!ready;
    refresh();
  }
  auto.box.onchange=invalidate;which.onchange=refresh;
  named.onchange=()=>{
    const frames=named.value===''?null:new Set(rolls[+named.value].frames);
    for(const item of items)item.box.checked=!!item.reading&&(!frames||frames.has(item.frame));
    invalidate();
  };
  lighting.onchange=()=>{
    for(const item of items)item.line.hidden=!!lighting.value&&lighting.value!==item.reading?.group;
    invalidate();
  };
  for(const [i,frame] of api.frames.entries()){
    const {node,box}=option((i+1)+' · '+frame.name,true),note=el('small','Reading…');
    const input=el('input');
    Object.assign(input,{type:'number',value:'0',min:'-4',max:'4',step:'.1'});
    input.setAttribute('aria-label',frame.name+' ± EV');
    Object.assign(input.style,{width:'70px',padding:'5px'});
    const adjusted=row(note,input),line=row(node,adjusted);
    adjusted.style.marginLeft='auto';
    adjusted.style.flexWrap='nowrap';
    Object.assign(line.style,{padding:'5px 4px',borderBottom:'1px solid var(--edge)'});
    Object.assign(node.style,{flex:'1 1 125px',overflowWrap:'anywhere',flexWrap:'nowrap'});
    const item={frame,line,box,note,input,offset:0};
    box.onchange=invalidate;
    input.oninput=()=>{item.offset=clamp(Number(input.value)||0,-4,4);invalidate();};
    input.onchange=()=>input.value=String(item.offset);
    items.push(item);list.append(line);
  }
  function layout(tiny){
    compact=tiny;list.hidden=tiny;
    const n=proofs.childElementCount;
    const across=tiny?Math.min(n,innerWidth<600?1:n>10?3:2):1;
    fit.textContent=tiny?'Review':'Fit all';
    proofs.style.gridTemplateColumns='repeat('+across+',minmax(0,1fr))';
    for(const group of proofs.children){
      group.firstChild.hidden=tiny;
      for(const card of group.querySelectorAll('button')){
        card.disabled=tiny;
        card.style.opacity='1';
        card.lastChild.hidden=tiny;
        card.firstChild.style.height=tiny?'max(32px,'+42/Math.ceil(n/across)+'dvh)':'auto';
      }
    }
    refresh();
  }
  async function proof(check){
    const rows=selected().slice(0,20);
    if(!rows.length)return;
    lock(true);fit.disabled=true;proofs.replaceChildren();
    let missing=0;
    try{
      for(const [i,item] of rows.entries()){
        check();status.textContent='Comparing '+(i+1)+' of '+rows.length+' · '+item.frame.name;
        const group=el('div','','stack'),grid=el('div','','grid');
        grid.style.gridTemplateColumns='repeat(3,minmax(0,1fr))';
        group.append(el('small',item.frame.name),grid);proofs.append(group);
        for(const c of codes){
          const settings=plan(item,c);
          try{
            const image=await api.render(item.frame,settings,{maxSize:272});
            check();
            const card=button('',()=>{which.value=c;refresh();});
            const caption=c+' · '+api.catalog.stocks[settings.stock].name+' · '+units(settings.exposure);
            card.dataset.choice=c;card.setAttribute('aria-label',item.frame.name+' · '+caption);
            Object.assign(card.style,{display:'grid',padding:'3px',gridTemplateColumns:'minmax(0,1fr)'});
            card.append(display(image),el('small',caption));grid.append(card);
          }catch(e){
            check();if(e.name==='AbortError')throw e;
            missing++;grid.append(el('small',c+' unavailable'));
          }
        }
      }
      layout(rows.length>6);fit.disabled=false;
      status.textContent='Compared '+rows.length+' of '+selected().length+' checked. Develop checked applies to all checked frames.'+
        (missing?' '+missing+' missing proofs.':'');
    }finally{if(check.live())lock(false);}
  }
  async function measure(check){
    const cache=new Map();
    for(const [i,item] of items.entries()){
      check();status.textContent='Reading light · '+(i+1)+' of '+items.length;
      try{
        if(!cache.has(item.frame.blob))cache.set(item.frame.blob,await readLight(item.frame));
        check();item.reading=cache.get(item.frame.blob);
      }catch(e){
        check();item.note.textContent='Unavailable';item.note.title=e.message;item.box.checked=false;
      }
    }
    const available=items.filter(m=>m.reading);
    for(const group of balanceGroups(available))lighting.add(new Option(group,group));
    ready=true;lock(false);
    status.textContent=available.length+' readable · '+(items.length-available.length)+' unavailable. Set each exposure offset in EV.';
  }
  shell.append(row(named,lighting,all,none,count),row(title,save),list,selectors,
    row(auto.node,compare,fit,cancel),row(which,match,develop),status,proofs);
  fit.disabled=true;lock(true);
  start(measure)();
}
