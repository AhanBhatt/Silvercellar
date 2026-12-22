// SPDX-License-Identifier: GPL-3.0-only
// Paired color correction in the same linear positive space and coefficient
// order as silvercellar/advisor_profile.py. All inputs stay on this device.
import {sample,el,row,button,panel,display} from './tools.js';
import {filmSlug,srgb} from '../engine/profile.js';
import {rawAccept} from '../raw/index.js';

const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const mean=x=>x.reduce((a,b)=>a+b,0)/x.length;
const luminance=([r,g,b])=>.2126*r+.7152*g+.0722*b;
const quantile=(ordered,f)=>{
  const t=f*(ordered.length-1),i=Math.floor(t);
  return ordered[i]+(ordered[Math.ceil(t)]-ordered[i])*(t-i);
};
const sorted=values=>values.slice().sort((a,b)=>a-b);
function lab(rgb){
  const [r,g,b]=rgb.map(v=>clamp(v));
  const f=t=>t>(6/29)**3?Math.cbrt(t):t*841/108+4/29;
  const y=f(.2126729*r+.7151522*g+.072175*b);
  const x=f((.4124564*r+.3575761*g+.1804375*b)/.95047);
  const z=f((.0193339*r+.119192*g+.9503041*b)/1.08883);
  return [116*y-16,500*(x-y),200*(y-z)];
}
const difference=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);

// CIEDE2000 with unit parametric factors. Sharma, Wu & Dalal (2005),
// https://doi.org/10.1002/col.20070 . Angles are in degrees except at trig calls.
export function de00([L1,a1,b1],[L2,a2,b2]){
  const rad=Math.PI/180,cos=d=>Math.cos(rad*d);
  const chromaWeight=c=>Math.sqrt(c**7/(c**7+25**7));
  const factor=1.5-.5*chromaWeight((Math.hypot(a1,b1)+Math.hypot(a2,b2))/2);
  const c1=Math.hypot(a1*factor,b1),c2=Math.hypot(a2*factor,b2);
  const hue=(a,b)=>a===0&&b===0?0:(Math.atan2(b,a*factor)/rad+360)%360;
  const h1=hue(a1,b1),h2=hue(a2,b2),sum=h1+h2;
  let h=sum/2,delta=h2-h1;
  if(!c1||!c2){h=sum;delta=0;}
  else if(Math.abs(delta)>180+1e-12){
    h+=sum<360?180:-180;delta-=Math.sign(delta)*360;
  }
  const c=(c1+c2)/2,m=((L1+L2)/2-50)**2;
  const t=1-.17*cos(h-30)+.24*cos(2*h)+.32*cos(3*h+6)-.2*cos(4*h-63);
  const dl=(L2-L1)/(1+.015*m/Math.sqrt(m+20));
  const dc=(c2-c1)/(1+.045*c);
  const dh=2*Math.sqrt(c1*c2)*Math.sin(rad*delta/2)/(1+.015*c*t);
  const cross=-2*chromaWeight(c)*Math.sin(rad*60*Math.exp(-(((h-275)/25)**2)));
  return Math.sqrt(dl*dl+dc*dc+dh*dh+cross*dc*dh);
}

// Average patches in linear light. A rendered source is linear RGB32F,
// while a decoded scan is 8-bit sRGB at the browser boundary.
function patch({data,width:w,height:h},x,y,r=1){
  const u=Math.floor(x*w),v=Math.floor(y*h),linear=data instanceof Float32Array;
  const rgb=[0,0,0];
  let count=0;
  for(let j=Math.max(0,v-r);j<=Math.min(h-1,v+r);j++){
    for(let i=Math.max(0,u-r);i<=Math.min(w-1,u+r);i++){
      const p=(j*w+i)*(linear?3:4);
      for(let c=0;c<3;c++)rgb[c]+=linear?data[p+c]:srgb[data[p+c]];
      count++;
    }
  }
  return rgb.map(z=>z/count);
}
const N=72;
function thumbnail(image){
  if(Math.min(image.width,image.height)<80)throw Error('Use a larger pair, at least 80 pixels along the short edge.');
  const gray=new Float32Array(N*N),dx=new Float32Array(N*N),dy=new Float32Array(N*N);
  const r=Math.max(0,Math.floor(Math.min(image.width,image.height)/(2*N)));
  for(let j=0;j<N;j++)for(let i=0;i<N;i++){
    const rgb=patch(image,(i+.5)/N,(j+.5)/N,r);
    gray[j*N+i]=Math.cbrt(clamp(luminance(rgb)));
  }
  for(let j=1;j<N-1;j++)for(let i=1;i<N-1;i++){
    const k=j*N+i;
    dx[k]=gray[k+1]-gray[k-1];dy[k]=gray[k+N]-gray[k-N];
  }
  const values=gray.slice().sort();
  if(quantile(values,.95)-quantile(values,.05)<.09)
    throw Error('Too little tonal range. Include textured highlights and shadows.');
  return {gray,dx,dy,aspect:image.width/image.height};
}
function interpolate(data,i,x,y){
  return (1-y)*((1-x)*data[i]+x*data[i+1])+y*((1-x)*data[i+N]+x*data[i+N+1]);
}
function matrix([x,y,scale,angle],aspect){
  const a=scale*Math.cos(angle),b=scale*Math.sin(angle);
  return [a,-b/aspect,b*aspect,a,x,y];
}
function match(a,b,params,step){
  const [xx,xy,yx,yy,dx,dy]=matrix(params,a.aspect),mid=(N-1)/2;
  let a1=0,a2=0,b1=0,b2=0,ab=0,aa=0,bb=0,grad=0,n=0;
  for(let j=2;j<N-2;j+=step)for(let i=2;i<N-2;i+=step){
    const u=xx*(i-mid)+xy*(j-mid)+dx+mid,v=yx*(i-mid)+yy*(j-mid)+dy+mid;
    if(u<1||v<1||u>=N-2||v>=N-2)continue;
    const k=j*N+i,p=(v|0)*N+(u|0),x=u-(u|0),y=v-(v|0);
    const l=a.gray[k],r=interpolate(b.gray,p,x,y);
    const gx=interpolate(b.dx,p,x,y),gy=interpolate(b.dy,p,x,y);
    a1+=l;b1+=r;a2+=l*l;b2+=r*r;ab+=l*r;
    grad+=a.dx[k]*gx+a.dy[k]*gy;
    aa+=a.dx[k]**2+a.dy[k]**2;bb+=gx*gx+gy*gy;n++;
  }
  const rho=(ab-a1*b1/n)/Math.sqrt(Math.max(1e-10,(a2-a1*a1/n)*(b2-b1*b1/n)));
  const edges=grad/Math.sqrt(Math.max(1e-10,aa*bb));
  const overlap=n/Math.ceil((N-4)/step)**2;
  return {params,rho,edges,overlap,score:.7*rho+.3*edges};
}
function register(a,b){
  if(Math.abs(Math.log(a.aspect/b.aspect))>.07)
    throw Error('Frame shapes differ. Crop both photographs to the same composition.');
  let best=match(a,b,[0,0,1,0],2);
  for(const scale of [.945,1,1.055])for(const angle of [-.035,0,.035])
    for(let i=-6;i<=6;i+=2)for(let j=-6;j<=6;j+=2){
      const trial=match(a,b,[i,j,scale,angle],2);
      if(trial.score>best.score)best=trial;
    }
  best=match(a,b,best.params,1);
  const bound=[7,7,.085,.052];
  for(const scale of [1,.5,.25,.125,.0625]){
    for(const [k,delta] of [1,1,.028,.0175].entries())for(const sign of [-1,1]){
      const p=best.params.slice();
      p[k]+=sign*delta*scale;
      if(Math.abs(p[k]-(k===2?1:0))>bound[k])continue;
      const trial=match(a,b,p,1);
      if(trial.score>best.score)best=trial;
    }
  }
  return best;
}
function reused(a,b){
  if(Math.abs(Math.log(a.aspect/b.aspect))>.07)return false;
  const alignment=register(a,b);
  return alignment.rho>.988&&alignment.edges>.88;
}
function chartPoints(before,scan){
  const points=[];
  for(let i=0;i<24;i++){
    const x=(i%6+.5)/6,y=(Math.floor(i/6)+.5)/4;
    points.push({x,y,u:x,v:y,block:i});
  }
  for(const image of [before,scan]){
    const {width,height}=image;
    const tone=points.map(p=>patch(image,p.x,p.y,Math.floor(width/45)));
    const neutral=tone.slice(18);
    const uneven=points.filter(({x,y},i)=>difference(tone[i],patch(image,x+.02,y+.025,2))>.1);
    if(Math.abs(width/height-1.5)>.24||uneven.length>4||
       neutral.filter(rgb=>Math.max(...rgb)-Math.min(...rgb)<.16).length<4||
       neutral.slice(1).filter((rgb,i)=>luminance(rgb)<luminance(neutral[i])).length<4||
       luminance(neutral[0])-luminance(neutral[5])<.18)
      throw Error('Chart check failed. Crop tightly around 6 × 4 patches with a light-to-dark neutral bottom row.');
  }
  return {points,info:'24 chart patches',chart:true};
}
function observations(before,scan,chart){
  const a=thumbnail(before),b=thumbnail(scan);
  if(chart)return chartPoints(before,scan);
  const fit=register(a,b);
  if(!(fit.rho>.72&&fit.edges>.32&&fit.overlap>.72))
    throw Error('Alignment failed. Choose the same scene, trim borders, and match the crop and orientation.');
  const [xx,xy,yx,yy,dx,dy]=matrix(fit.params,a.aspect),points=[];
  for(let j=2;j<N-2;j++)for(let i=2;i<N-2;i++){
    const x=(i+.5)/N,y=(j+.5)/N;
    const u=xx*(x-.5)+xy*(y-.5)+dx/N+.5,v=yx*(x-.5)+yy*(y-.5)+dy/N+.5;
    if(u<.03||v<.03||u>.97||v>.97)continue;
    const p=j*N+i,q=Math.floor(v*N)*N+Math.floor(u*N);
    points.push({x,y,u,v,block:Math.floor(y*8)*8+Math.floor(x*8),
      edge:a.dx[p]**2+a.dy[p]**2+b.dx[q]**2+b.dy[q]**2});
  }
  points.sort((p,q)=>p.edge-q.edge);
  points.length=Math.floor(points.length*.72);
  if(points.length<128)throw Error('Insufficient stable samples for calibration.');
  const [x,y,s,theta]=fit.params;
  return {points,info:'Alignment r '+fit.rho.toFixed(3)+' · edge r '+fit.edges.toFixed(3)+
      ' · offset '+(100*x/N).toFixed(1)+'%, '+(100*y/N).toFixed(1)+'% · scale '+s.toFixed(3)+
      ' · rotation '+(theta*180/Math.PI).toFixed(2)+'°'};
}
function samples(image,obs,scan=false){
  const r=obs.chart?Math.floor(image.width/45):Math.max(1,Math.round(Math.min(image.width,image.height)/230));
  return obs.points.map(p=>patch(image,scan?p.u:p.x,scan?p.v:p.y,r));
}

function basis(rgb){
  const [r,g,b]=rgb.map(v=>clamp(v)),y=luminance([r,g,b]);
  return [1,r,g,b,Math.sqrt(r*g),Math.sqrt(g*b),Math.sqrt(b*r),Math.sqrt(y),y*y,y*y*y];
}
// Solve three regularized normal equations together. Each exposure contributes
// the same total weight. Four robust passes follow the desktop fit.
export function fitResponse(pairs){
  const all=[];
  for(const {x,y} of pairs){
    if(x.length<12||x.length!==y.length)throw Error('Too few matched color samples.');
    const weights=x.map(rgb=>Math.max(.06,.06+mean(rgb))**-.7);
    const sum=weights.reduce((a,b)=>a+b,0)*pairs.length;
    for(let i=0;i<x.length;i++){
      const rhs=x[i].map((v,c)=>clamp(y[i][c]-v,-.4,.4));
      all.push({v:[...basis(x[i]),...rhs],weight:weights[i]/sum,robust:1});
    }
  }
  const spread=[1,2,3].map(c=>{
    const values=all.map(p=>p.v[c]),m=mean(values);
    return Math.sqrt(mean(values.map(v=>(v-m)**2)));
  });
  if(!(Math.max(...spread)>.015))throw Error('Insufficient variation in the fitting image.');
  const ridge=[.001,.00008,.00008,.00008,.0003,.0003,.0003,.0003,.0002,.0002];
  let coefficients;
  for(let pass=0;pass<4;pass++){
    const m=ridge.map((v,i)=>{const row=new Float64Array(13);row[i]=v;return row;});
    for(const {v,weight,robust} of all)for(let j=0;j<10;j++){
      const factor=v[j]*weight*robust;
      for(let k=0;k<13;k++)m[j][k]+=factor*v[k];
    }
    for(let i=0;i<10;i++){
      const d=m[i][i];
      if(!(d>1e-10))throw Error('Insufficient independent color information.');
      for(let j=i;j<13;j++)m[i][j]/=d;
      for(let j=0;j<10;j++)if(j!==i){
        const f=m[j][i];
        for(let k=i;k<13;k++)m[j][k]-=f*m[i][k];
      }
    }
    coefficients=m.flatMap(row=>Array.from(row.slice(10),v=>clamp(v,-16,16)));
    if(pass===3)break;
    const errors=all.map(({v})=>{
      let residual=0;
      for(let c=0;c<3;c++){
        let delta=-v[10+c];
        for(let j=0;j<10;j++)delta+=v[j]*coefficients[3*j+c];
        residual+=delta*delta;
      }
      return Math.sqrt(residual);
    });
    const scale=Math.max(.02,1.5*quantile(sorted(errors),.5));
    all.forEach((sample,i)=>sample.robust=Math.min(1,scale/Math.max(.00001,errors[i])));
  }
  return coefficients;
}
function validation(pair,corrected){
  const after=samples(corrected,pair.obs);
  const blocks=new Map(),original=[],fitted=[],initial00=[],fitted00=[];
  pair.y.forEach((target,i)=>{
    const truth=lab(target),x=lab(pair.x[i]),y=lab(after[i]);
    const pre=difference(x,truth),post=difference(y,truth);
    initial00.push(de00(x,truth));fitted00.push(de00(y,truth));
    const key=pair.obs.points[i].block;
    if(!blocks.has(key))blocks.set(key,[]);
    blocks.get(key).push(pre-post);original.push(pre);fitted.push(post);
  });
  if(blocks.size<16)throw Error('Too few image blocks for the validation check.');
  // Resample spatial blocks jointly, retaining the pairing of before and after.
  const gains=[...blocks.values()].map(mean),boot=[];
  let state=41;
  for(let i=0;i<500;i++){
    let total=0;
    for(let n=0;n<gains.length;n++){
      state=(Math.imul(state,1664525)+1013904223)>>>0;
      total+=gains[Math.floor(gains.length*state/4294967296)];
    }
    boot.push(total/gains.length);
  }
  boot.sort((a,b)=>a-b);
  return {before:mean(original),after:mean(fitted),p95:quantile(sorted(fitted),.95),
          before00:mean(initial00),after00:mean(fitted00),p9500:quantile(sorted(fitted00),.95),
          samples:original.length,blocks:blocks.size,gain:mean(gains),
          low:quantile(boot,.025),high:quantile(boot,.975)};
}
function positive({width,height,data}){
  const encoded=new Uint8ClampedArray(width*height*4);
  for(let p=0,i=0;p<encoded.length;p+=4,i+=3){
    for(let c=0;c<3;c++){
      const v=clamp(data[i+c]);
      encoded[p+c]=255*(v<=.0031308?12.92*v:1.055*v**(1/2.4)-.055);
    }
    encoded[p+3]=255;
  }
  return {width,height,data:encoded};
}

function picker(title,raw=false){
  const node=el('label',title),file=el('input');
  node.style.cssText='align-items:start;flex-direction:column;gap:5px';
  file.type='file';file.accept='image/*'+(raw?','+rawAccept:'');
  file.style.cssText='width:100%;padding:8px;border-radius:6px;background:#151618';
  node.append(file);
  return {node,file};
}
function offset(label,value){
  const node=el('label',label),input=el('input');
  input.type='number';input.value=value;input.min=-8;input.max=8;input.step=.05;
  input.style.cssText='width:82px;padding:5px;background:#151618;border:1px solid #45464a;border-radius:5px';
  node.append(input);
  return {node,input};
}
const number=x=>x.toFixed(2);

export async function calibrate({show,close,frame,settings,apply,render,notice,catalog,save}){
  const {shell,status,start}=panel(show,'Calibrate a profile');
  if(frame.negativeScan){
    shell.append(el('p','Open the original digital photograph first. Use a positive scan from film as the target.'));
    return;
  }
  const recipe={...settings},film=catalog.stocks[recipe.stock];
  const fitScan=picker('Matching positive scan'),validationSource=picker('Second digital photograph',true),
    validationScan=picker('Second positive scan'),extra=picker('Additional bracket scan');
  const fitEV=offset('Fitting offset in EV',0),extraEV=offset('Bracket offset in EV',1),
    checkEV=offset('Validation offset in EV',0);
  const chart=el('input'),label=el('label'),more=el('details'),options=el('div','','stack');
  chart.type='checkbox';label.style.justifyContent='start';
  label.append(chart,'Fit a tightly cropped 6 × 4 chart');
  options.style.marginTop='12px';
  options.append(label,el('small','Include only the patches with the neutral row at the bottom, light to dark. The validation pair should show a different scene.'),
    fitEV.node,checkEV.node,extra.node,extraEV.node,
    el('small','A bracket scan uses the first digital frame again. Set each offset to the scan’s exposure difference from its source.'));
  more.append(el('summary','Exposure brackets and color chart'),options);
  more.firstChild.style.cursor='pointer';
  const results=el('div','','stack'),fields=[fitScan.file,validationSource.file,validationScan.file,
    extra.file,fitEV.input,extraEV.input,checkEV.input,chart];
  const run=button('Fit and validate',start(fit),'primary');
  const pairs=[],rows=el('div','','stack');
  const addPair=button('Add fitting pair',()=>{
    const source=picker('Digital photograph',true),target=picker('Positive scan'),ev=offset('Pair offset in EV',0);
    const pair={source,target,ev,group:el('div','','stack')};
    const remove=button('Remove pair',()=>{pairs.splice(pairs.indexOf(pair),1);pair.group.remove();refresh();});
    pair.group.append(source.node,target.node,ev.node,remove);
    pair.group.oninput=refresh;
    rows.append(pair.group);pairs.push(pair);refresh();
  });
  const clear=button('Clear files',()=>{
    for(const field of fields)if(field.type==='file')field.value='';
    pairs.length=0;rows.replaceChildren();
    refresh();
  });
  shell.append(el('p','Use two different scenes shot with the same film and scan process. Match each crop and orientation closely. Small shifts, rotations and scale changes are aligned automatically.'),
    el('strong','1   Fit  ·  '+film.name),el('small','Digital source  ·  '+frame.name),fitScan.node,
    rows,addPair,el('strong','2   Validate on a second scene'),validationSource.node,validationScan.node,
    more,row(run,clear),status,results,
    el('small','Local sRGB previews. The fit replaces any earlier color correction. It excludes local edits, grain and HDR headroom. The saved recipe retains its grain and headroom settings.'));
  function refresh(){
    run.disabled=![fitScan,validationSource,validationScan,...pairs.flatMap(p=>[p.source,p.target])].every(p=>p.file.files.length);
    status.textContent='';results.replaceChildren();
  }
  fields.forEach(f=>f.oninput=refresh);refresh();

  async function fit(check){
    const offsets=[fitEV,extraEV,checkEV,...pairs.map(p=>p.ev)].map(v=>{
      if(!v.input.checkValidity()||!Number.isFinite(v.input.valueAsNumber))
        throw Error('Use offsets from −8 to +8 EV in steps of 0.05.');
      return v.input.valueAsNumber;
    });
    if(extra.file.files.length&&offsets[0]===offsets[1])throw Error('Choose different EV offsets for the bracket.');
    const busy=[...fields,run,clear,addPair,...rows.querySelectorAll('input,button')];
    for(const el of busy)el.disabled=true;
    results.replaceChildren();
    const base={...recipe,calibration:[],hdr_gain:0,grain:0};
    const opts={maxSize:512,linear:true};
    const message=text=>{check();status.textContent=text;};
    const read=async (blob,size)=>{
      check();
      const image=await sample({blob},size);check();
      return image;
    };
    const develop=async(blob,offset,calibration=[])=>{
      check();
      const image=await render({blob},{...base,exposure:base.exposure+offset,calibration},opts);
      check();return image;
    };
    const matchPair=async (blob,scan,offset,card)=>{
      const before=await develop(blob,offset);
      const obs=observations(before,scan,card);
      return {x:samples(before,obs),y:samples(scan,obs,true),obs,before};
    };
    const identical=(a,b)=>Math.abs(Math.log(a.aspect/b.aspect))<.02&&
      a.gray.reduce((total,v,i)=>total+(v-b.gray[i])**2,0)/a.gray.length<.00005;
    try{
      message('Matching the first scan…');
      const source=frame.blob,digital=thumbnail(await read(source,512));
      const target=await read(fitScan.file.files[0],512),scan=thumbnail(target);
      if(identical(digital,scan))throw Error('The fitting scan repeats the digital source. Use a positive scan from film.');
      const training=[await matchPair(source,target,offsets[0],chart.checked)],scans=[scan],sources=[digital],fitOffsets=[offsets[0]];
      if(extra.file.files.length){
        message('Matching the bracket…');
        const bracket=await read(extra.file.files[0],512),second=thumbnail(bracket);
        if(identical(scan,second)||identical(digital,second))throw Error('The bracket repeats another image.');
        scans.push(second);
        fitOffsets.push(offsets[1]);
        training.push(await matchPair(source,bracket,offsets[1],chart.checked));
      }
      for(const [i,{source,target}] of pairs.entries()){
        message('Aligning additional pair '+(i+1)+' of '+pairs.length+'…');
        const raw=source.file.files[0],ref=await read(target.file.files[0],512);
        const a=thumbnail(await read(raw,512)),b=thumbnail(ref);
        if(identical(a,b)||scans.some(t=>identical(t,b)))throw Error('Check additional pair '+(i+1)+'. The scan repeats another image.');
        sources.push(a);scans.push(b);fitOffsets.push(offsets[i+3]);
        training.push(await matchPair(raw,ref,offsets[i+3],false));
      }
      message('Fitting the color response…');
      // No validation image has been decoded at this point. Freeze all
      // coefficients before fitting the held-out pair's geometric transform.
      const calibration=Object.freeze(fitResponse(training));
      message('Checking the independent pair…');
      const held=validationSource.file.files[0],holdSource=thumbnail(await read(held,512));
      if(sources.some(s=>reused(s,holdSource))||scans.some(s=>reused(s,holdSource)))
        throw Error('The validation source repeats the fitting scene. Choose a different photograph and its scan.');
      const truth=await read(validationScan.file.files[0],512),holdScan=thumbnail(truth);
      if(identical(holdSource,holdScan))throw Error('The validation scan repeats its digital source.');
      if(scans.some(s=>reused(s,holdScan))||sources.some(s=>reused(s,holdScan)))
        throw Error('The validation scan repeats the fitting scene. Use a different scan.');
      const pair=await matchPair(held,truth,offsets[2],false);
      const corrected=await develop(held,offsets[2],calibration);
      const result=validation(pair,corrected);
      const {before,after,p95,samples:count,blocks,gain,low,high}=result;
      const improved=after<before;
      message(improved?'Validation error decreased.':'Validation did not improve. Check the pairs and offsets before fitting again.');
      const cards=el('div','','grid');
      cards.style.gridTemplateColumns='repeat(3,minmax(0,1fr))';
      for(const [title,img] of [['Before',positive(pair.before)],['Fitted',positive(corrected)],['Scan',truth]]){
        const card=el('div','','stack');card.style.gap='4px';card.append(el('small',title),display(img));cards.append(card);
      }
      const stats=el('small');
      stats.textContent='Held-out scene · '+count+' samples · 95th percentile after fitting '+number(p95)+
        '. Mean reduction per block '+number(gain)+' ΔE76, 95% bootstrap interval '+number(low)+' to '+number(high)+
        ' across '+blocks+' spatial blocks. This estimates variation within this scene only.';
      results.append(cards,el('strong','Validation · mean ΔE76   '+number(before)+' → '+number(after)),stats,
        el('small','Mean CIEDE2000   '+number(result.before00)+' → '+number(result.after00)+
          ' · 95th percentile after fitting '+number(result.p9500)));
      if(improved&&low<=0)results.append(el('small','The interval includes zero. The improvement may depend on the area sampled.'));
      const info=el('details');
      info.append(el('summary','Alignment and method'));
      info.firstChild.style.cursor='pointer';
      training.forEach(({obs,x},i)=>info.append(el('p','Fit '+(i+1)+' · '+x.length+' samples · '+obs.info)));
      info.append(el('p','Check · '+pair.obs.info),el('p','A robust ten-term residual maps the selected film’s linear positive toward the scan. ΔE76 compares CIELAB colors under D65 after rendering again. Spatial uncertainty uses 500 paired bootstrap draws. This fit is specific to your camera, film and scan workflow.'));
      results.append(info);
      const actions=row();
      results.append(actions);
      actions.append(button('Save report',()=>{
        const report={
          film:film.key,space:'linear sRGB to CIELAB D65',previewLongEdgeLimit:opts.maxSize,
          fitting:training.map((t,i)=>({offsetEV:fitOffsets[i],samples:t.x.length,alignment:t.obs.info})),
          validation:{offsetEV:offsets[2],samples:count,alignment:pair.obs.info,
            deltaE76:{meanBefore:before,meanAfter:after,p95After:p95},
            deltaE2000:{meanBefore:result.before00,meanAfter:result.after00,p95After:result.p9500},
            pairedBlockDeltaE76:{blocks,meanReduction:gain,bootstrap95:[low,high],resamples:500}},
          scope:'One held-out image pair. Grain, local edits and HDR headroom disabled.'
        };
        save(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}),'Silvercellar-'+filmSlug(film)+'-validation.json');
      }));
      if(!improved){results.scrollIntoView({block:'nearest'});return;}
      const profile={...recipe,calibration};
      const use=button('Apply profile',()=>{
        if(!check.live())return;
        close();apply(profile);notice('Profile applied to '+film.name);
      },'primary');
      const download=button('Save profile',()=>{
        const data={silvercellar:2,film:film.key,settings:{...profile,seed:0}};
        save(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),'Silvercellar-'+filmSlug(film)+'-profile.silver');
      });
      actions.prepend(use,download);
      results.scrollIntoView({block:'nearest'});
    }finally{
      if(check.live())for(const el of busy)el.disabled=false;
    }
  }
}
