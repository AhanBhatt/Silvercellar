// Silvercellar · GPL-3.0-only
// Browser developments use the same renderer as the main viewport. The scene
// and matching heuristics are adapted from silvercellar/advisor.py.
import {filmSlug,meter} from '../engine/profile.js';
import {lighting,lamplight} from './lamplight.js';

const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
const round=x=>Math.round(x*100)/100;
const signed=x=>(x>0?'+':'')+x.toFixed(2);
const lin=Float32Array.from({length:256},(_,i)=>{
  const n=i/255;
  return n<=.04045?n/12.92:((n+.055)/1.055)**2.4;
});
const luma=(r,g,b)=>.2126*r+.7152*g+.0722*b;
const sum=v=>v.reduce((a,b)=>a+b,0);
const mean=v=>sum(v)/Math.max(1,v.length);
const quantile=(sorted,q)=>{
  const t=(sorted.length-1)*q,i=Math.floor(t);
  return sorted[i]+(sorted[Math.ceil(t)]-sorted[i])*(t-i);
};
const el=(tag,text,css)=>{
  const node=document.createElement(tag);
  if(text) node.textContent=text;
  if(css) node.className=css;
  return node;
};
function row(...nodes){
  const box=el('div','','row');
  box.append(...nodes);
  return box;
}
function option(label,checked=false){
  const box=el('input');
  box.type='checkbox'; box.checked=checked;
  const node=el('label','','row');
  Object.assign(node.style,{cursor:'pointer',justifyContent:'flex-start'});
  node.append(box,document.createTextNode(label));
  return {box,node};
}
function button(name,action,css='rim'){
  const node=el('button',name,css);
  node.type='button';
  node.addEventListener('click',action);
  return node;
}
function select(name,options){
  const pick=el('select');
  pick.setAttribute('aria-label',name);
  for(const [key,text] of options) pick.add(new Option(text,key));
  return pick;
}
function display(image){
  const canvas=el('canvas');
  canvas.width=image.width;
  canvas.height=image.height;
  canvas.getContext('2d').putImageData(new ImageData(image.data,image.width,image.height),0,0);
  Object.assign(canvas.style,{width:'100%',height:'auto',maxHeight:'180px',objectFit:'contain'});
  return canvas;
}
function proof(host,title,detail,image,recipe,{apply,close}){
  const card=button('',()=>{close();apply({...recipe});},'proof rim');
  card.title='Use this recipe and continue editing';
  Object.assign(card.style,{padding:'8px',textAlign:'left',justifyItems:'start',alignContent:'start'});
  card.append(display(image),el('strong',title),el('small',detail));
  host.append(card);
}
function panel(show,title){
  const root=show(title);
  const shell=el('div','','stack');
  root.append(shell);
  const dialog=root.closest('dialog');
  const live=()=>shell.isConnected && (!dialog || dialog.open);
  const status=el('small');
  status.style.overflowWrap='anywhere';
  status.setAttribute('role','status');
  let seq=0;
  const start=fn=>async()=>{
    const key=++seq;
    const check=()=>{
      if (!live()||key!==seq) throw new DOMException('Canceled','AbortError');
    };
    check.live=()=>live()&&key===seq;
    try {await fn(check);}
    catch(error){
      if(live()&&key===seq&&error.name!=='AbortError') status.textContent=error.message;
    }
  };
  return {shell,status,start,stop(){seq++;}};
}

// Decode at most one source at a time. No upload or persistent storage.
import {rawAccept} from '../raw/index.js';
async function sample(frame,max){
  if (!frame?.blob) throw new Error('Open a photograph first.');
  const bitmap=await (await import('./bitmap.js')).bitmap(frame.blob);
  const scale=Math.min(1,max/Math.max(bitmap.width,bitmap.height));
  const width=Math.max(1,Math.round(bitmap.width*scale));
  const height=Math.max(1,Math.round(bitmap.height*scale));
  const c=el('canvas');
  c.width=width; c.height=height;
  try {
    const ctx=c.getContext('2d',{willReadFrequently:true,colorSpace:'srgb'});
    ctx.imageSmoothingQuality='high';
    ctx.fillStyle='#000'; ctx.fillRect(0,0,width,height);
    ctx.drawImage(bitmap,0,0,width,height);
    const image={width,height,data:ctx.getImageData(0,0,width,height).data};
    if(frame.negativeScan)(await import('./invert.js')).invert(image,frame.negativeScan);
    if(frame.masks?.length)(await import('./masks.js')).adjust(image,frame.masks);
    return image;
  } finally {bitmap.close(); c.width=1;}
}

async function metadata(blob){
  // Optional indicators from EXIF/XMP strings. Missing markers do not imply
  // an unprocessed source. Binary pixels never leave this device.
  const tags=new TextDecoder('latin1').decode(await blob.slice(0,96*1024).arrayBuffer());
  return {
    phone:/iPhone|Galaxy |SM-[A-Z]\d{3}|Pixel \d|OnePlus|Xiaomi|HUAWEI|OPPO/i.test(tags),
    hdr:/hdrgm:|gainmap|hdrgainmap|UltraHDR|HDRPlus/i.test(tags),
    edited:/Photoshop|Lightroom|Snapseed|VSCO|Darktable|Capture One/i.test(tags)
  };
}
function analyze(image,hints={}){
  const {data,width:w,height:h}=image;
  const brightness=new Float32Array(w*h),tone=new Float32Array(w*h);
  const warmth=new Float32Array(w*h);
  let clipped=0,skin=0,inside=0,central=0,edges=0,detail=0;
  for(let p=0;p<w*h;p++){
    const i=p*4,r=data[i],g=data[i+1],b=data[i+2];
    const y=brightness[p]=luma(lin[r],lin[g],lin[b]);
    const yy=tone[p]=.299*r+.587*g+.114*b;
    const cr=128+.713*(r-yy), cb=128+.564*(b-yy);
    if(cr>135&&cr<175&&cb>78&&cb<126&&r>g&&r>b&&yy>30&&yy<242){
      skin++;
      const x=p%w, j=Math.floor(p/w);
      if(x>=.2*w&&x<.8*w&&j>=.2*h&&j<.8*h) inside++;
    }
    clipped+=y>=.99;
    warmth[p]=(r-b)/(r+b+40);
  }
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    const i=y*w+x,g=Math.hypot(tone[i-1]-tone[i+1],tone[i-w]-tone[i+w]);
    detail+=Math.abs(tone[i]-.25*(tone[i-1]+tone[i+1]+tone[i-w]+tone[i+w]));
    edges+=g;
    if(x>=w/4&&x<3*w/4&&y>=h/4&&y<3*h/4) central+=g;
  }
  brightness.sort(); warmth.sort();
  const low=quantile(brightness,.01),median=quantile(brightness,.5),high=quantile(brightness,.995);
  const span=Math.log2(Math.max(high,.0001)/Math.max(low,.0001));
  const night=median<.065||(median<.13&&low<.008&&high>.7);
  const sharp=detail/Math.max(1,edges+.05*w*h);
  const portrait=(h>w||inside>.425*skin)&&skin/(w*h)>=.06;
  const processed=!!(hints.edited||hints.phone&&(hints.hdr||sharp>.19||span<7));
  const group=night?'Low light':median>.2?'Bright light':'Mixed light';
  return {group,median,span,night,portrait,processed,phone:hints.phone,hdr:hints.hdr,
    clipped:clipped/(w*h),warmth:quantile(warmth,.5),center:central/Math.max(1,edges),
    sharp,ev:meter(image)};
}

function directions(scene,settings,lamp){
  const wide=scene.span>8||scene.hdr;
  const high=scene.clipped>.01, fine=scene.sharp>.24||scene.processed;
  const ev=high?-.27:wide?-.12:scene.median<.11?.14:0;
  const contrast=wide?.91:scene.span<4?1.1:1;
  const common={...settings,exposure:ev,contrast,push:0,wb:round(clamp(-scene.warmth*.66,-.24,.24)),
    balance:0,highlights:wide?.48:0,diffusion:fine?.14:.03,grain:fine?.62:.96,
    halation:high?.62:.88,scanner:'Neutral',paper:false,print_mode:'Standard'};
  const suggestions={
    light:['Available light','Let small lights bloom over deep shadows.',{stock:0,halation:1.36,exposure:round(ev-.12),diffusion:.18}],
    skin:['Soft portrait','Gentle warm midtones on paper.',{stock:4,paper:true,contrast:round(contrast-.08),grain:.63,exposure:round(ev+.13),scanner:'Noritsu',balance:.06}],
    open:['Open shadows','Separate the shadows and hold the highlights.',{stock:2,push:-.42,contrast:.90,halation:.58,scanner:'Drum'}],
    day:['Daylight detail','Preserve fine edges with a slow film.',{stock:3,grain:.42,halation:.42,diffusion:fine?.05:0,scanner:'Coolscan'}],
    soft:['Quiet color','Soften hard edges with restrained grain.',{stock:6,grain:.39,diffusion:.32,contrast:.91,paper:true}],
    bold:['Deep color','Add contrast and cooler shadows.',{stock:1,contrast:round(contrast+.08),push:.35,scanner:'Frontier',balance:-.09}],
    mono:['Silver print','Emphasize shape and local contrast.',{stock:5,contrast:round(contrast+.06),paper:true,push:scene.center>.4?.32:0}]
  };
  if(lamp)suggestions.light=['Lamplight','Warm practical lights, a soft 16 mm image and a deep paper print.',lamp];
  const keys=[(lamp||scene.night)&&'light',scene.portrait&&'skin',wide&&'open',(fine||scene.phone)&&'soft',
    scene.center>.4&&'mono','day','bold','mono','skin','light','open','soft'];
  return [...new Set(keys.filter(Boolean))].map(k=>{
    const [title,reason,values]=suggestions[k];
    return {title,reason,recipe:{...common,...values}};
  });
}

async function suggestions(api){
  const {shell,status,start}=panel(api.show,'Five developments');
  const sceneLine=el('p','Reading the light and contrast…'),grid=el('div','','grid');
  shell.append(sceneLine,grid,status);
  await start(async check=>{
    const source=await sample(api.current,480);
    const scene=analyze(source,await metadata(api.current.blob));
    check();
    sceneLine.textContent=[scene.group,scene.span.toFixed(1)+' stops in the preview',
      scene.portrait&&'skin-like hues',scene.sharp>.24&&'strong edges',
      scene.center>.4&&'central detail',scene.hdr&&'HDR metadata',
      scene.phone&&'phone metadata',scene.processed&&'processing cues'].filter(Boolean).join(' · ');
    let count=0,skipped=0;
    const lamp=lamplight(api.catalog,api.settings,lighting(source));
    for(const {title,reason,recipe} of directions(scene,api.settings,lamp)){
      check();
      status.textContent='Developing '+(count+1)+' of 5…';
      try {
        const image=await api.render(api.current,recipe,{maxSize:340});
        check();
        const name=api.catalog.stocks[recipe.stock].name;
        proof(grid,title,name+' · '+signed(recipe.exposure)+' EV. '+reason,image,recipe,api);
        if(++count===5) break;
      } catch (e) {
        check();
        if(e.name==='AbortError') throw e;
        skipped++;
      }
    }
    status.textContent=count?'Choose a print to edit its recipe.'+(skipped?' Some film tables were unavailable.':''):
      'No prints could be developed. Load the film tables while online and try again.';
  })();
}

// Projected Lab quantiles, quartile color casts, local texture and a small
// spatial grid. Only use pixel correspondence when framing agrees.
function descriptor({data,width:w,height:h}){
  const n=w*h;
  const light=new Float32Array(n),red=new Float32Array(n);
  // Smooth conditional color across fixed L* bands. Quantiles alone are
  // dominated by near-black pixels on low-key prints and mix changes in the
  // subject's position with changes in the emulsion.
  // Rows contain mass, mean a*, mean b*, then mean linear R, G and B.
  const tones=Array.from({length:11},()=>[0,0,0,0,0,0]);
  const pixels=Array.from({length:32*24},()=>[0,0,0,0]);
  const f=x=>x>.008856452?Math.cbrt(x):7.787037*x+16/116;
  for(let y=0,p=0;y<h;y++)for(let x=0;x<w;x++,p++){
    const i=p*4;
    const r=lin[data[i]],g=lin[data[i+1]],b=lin[data[i+2]];
    const lum=f(luma(r,g,b));
    light[p]=116*lum-16;
    red[p]=500*(f((.4124564*r+.3575761*g+.1804375*b)/.95047)-lum);
    const yellow=200*(lum-f((.0193339*r+.119192*g+.9503041*b)/1.08883));
    const band=clamp(.1*light[p],0,10),lo=Math.floor(band),fraction=band-lo;
    for(let j=lo;j<=Math.ceil(band);j++){
      const weight=j===lo?1-fraction:fraction,bin=tones[j];
      bin[0]+=weight;bin[1]+=weight*red[p];bin[2]+=weight*yellow;
      bin[3]+=weight*r;bin[4]+=weight*g;bin[5]+=weight*b;
    }
    const grid=pixels[Math.floor(y*24/h)*32+Math.floor(x*32/w)];
    grid[0]+=r;grid[1]+=g;grid[2]+=b;grid[3]++;
  }
  for(const bin of tones) if(bin[0]){
    for(let j=1;j<6;j++)bin[j]/=bin[0];
    bin[0]/=n;
  }
  const rgb=pixels.map(([r,g,b,count],idx)=>{
    if(count) return [r/count,g/count,b/count];
    const i=(Math.floor(Math.floor(idx/32)*h/24)*w+Math.floor((idx%32)*w/32))*4;
    return [lin[data[i]],lin[data[i+1]],lin[data[i+2]]];
  });
  const spatial=rgb.map(([r,g,b])=>{
    const y=f(luma(r,g,b));
    return [116*y-16,500*(f((.4124564*r+.3575761*g+.1804375*b)/.95047)-y),
      200*(y-f((.0193339*r+.119192*g+.9503041*b)/1.08883))];
  });
  const projected=spatial.map(([l,a,b])=>[l,a,b,(a+b)*.707,(a-b)*.707,(l+a)*.707,(l+b)*.707]);
  const values=[];
  for(let axis=0;axis<7;axis++){
    const sorted=projected.map(v=>v[axis]).sort((a,b)=>a-b);
    for(const q of [.02,.1,.25,.5,.75,.9,.98]) values.push(quantile(sorted,q));
  }
  const order=spatial.map((v,i)=>i).sort((a,b)=>spatial[a][0]-spatial[b][0]);
  const casts=[];
  for(let j=0;j<4;j++){
    const quarter=order.slice(j*192,(j+1)*192);
    for(let k=0;k<3;k++) casts.push(mean(quarter.map(i=>spatial[i][k])));
  }
  const averages=[0,1,2].map(j=>mean(spatial.map(v=>v[j])));
  const spread=averages.map((avg,j)=>Math.sqrt(mean(spatial.map(v=>(v[j]-avg)**2))));
  const chroma=mean(spatial.map(v=>Math.hypot(v[1],v[2])));
  let edge=0,detail=0,ring=0,spill=0;
  // Estimate high-frequency texture separately in exposed tones. The
  // all-pixel median of a nearly black frame can otherwise be zero.
  const flat=[],mid=[];
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    const i=y*w+x;
    const dx=light[i-1]-light[i+1],dy=light[i-w]-light[i+w];
    const gradient=Math.hypot(dx,dy);
    const diff=Math.abs(light[i]-.25*(light[i-1]+light[i+1]+light[i-w]+light[i+w]));
    detail+=diff;edge+=gradient;
    if(gradient<2) flat.push(diff);
    if(gradient<4&&light[i]>15&&light[i]<80)mid.push(diff);
    if(light[i]<84 && Math.max(light[i-1],light[i+1],light[i-w],light[i+w])>=84){
      ring++; spill+=red[i];
    }
  }
  flat.sort((a,b)=>a-b);mid.sort((a,b)=>a-b);
  const texture=[flat.length?5*quantile(flat,.5):0,1.1*detail/n,.09*edge/n,
    ring>10?.17*(spill/ring-mean(red)):0,mid.length>64?5*quantile(mid,.50):0];
  return {rgb,spatial,order,values,casts,averages,spread,chroma,texture,tones};
}

function correlation(a,b){
  const total=a.spatial.length;
  let c=0;
  for(let i=0;i<total;i++) c+=(a.spatial[i][0]-a.averages[0])*(b.spatial[i][0]-b.averages[0]);
  return c/(total*Math.max(.01,a.spread[0]*b.spread[0]));
}

// Large dark areas can make even quite different crops look correlated.
// Check both the lit region and the light sources before fitting pixels.
function corresponding(a,b){
  if(correlation(a,b)<.80)return false;
  for(const [fraction,threshold] of [[.80,.67],[.95,.50]]){
    const peak=v=>v.spatial[v.order[Math.floor(fraction*v.order.length)]][0];
    const cutA=peak(a),cutB=peak(b);
    let overlap=0,total=0;
    for(let i=0;i<a.spatial.length;i++){
      const x=a.spatial[i][0]>cutA,y=b.spatial[i][0]>cutB;
      if(x||y)total++;
      if(x&&y)overlap++;
    }
    // Ties at the clipping point can leave too few highlights to compare.
    if(total<16){if(fraction<.90)return false;continue;}
    if(overlap/total<threshold)return false;
  }
  return true;
}

function distance(a,b,detail,aligned){
  const mad=(x,y)=>mean(x.map((v,i)=>Math.abs(v-y[i])));
  let hue=0,weight=0;
  for(const [i,x] of a.tones.entries()){
    const y=b.tones[i],support=Math.sqrt(Math.min(.1,x[0],y[0]));
    hue+=support*Math.hypot(x[1]-y[1],x[2]-y[2]);weight+=support;
  }
  return .33*hue/Math.max(.05,weight)+mad(a.values,b.values)+.5*mad(a.casts,b.casts)+
    (detail?1.1:.14)*mad(a.texture,b.texture)+
    .32*Math.abs(a.chroma-b.chroma)+.63*mad(a.spread.slice(1),b.spread.slice(1))+
    (a.chroma<2&&b.chroma>5?4:0)+
    (aligned?.45*mean(a.spatial.map((v,i)=>mad(v,b.spatial[i]))):0);
}

function reduce(image,size){
  if(Math.max(image.width,image.height)<=size) return image;
  const scale=size/Math.max(image.width,image.height),source=display(image),c=el('canvas');
  c.width=Math.max(1,Math.round(image.width*scale));
  c.height=Math.max(1,Math.round(image.height*scale));
  const ctx=c.getContext('2d');
  ctx.imageSmoothingQuality='high';
  ctx.drawImage(source,0,0,c.width,c.height);
  return {width:c.width,height:c.height,data:ctx.getImageData(0,0,c.width,c.height).data};
}

// Fit the native 10-term linear-positive residual with a regularized solve.
// For unrelated scenes estimate the color shift per luminance bin, avoiding
// any assumption of pixel registration. Only retain it if the re-render wins.
function response(a,b,aligned){
  const bins=16, size=a.order.length/bins;
  const shifts=Array.from({length:bins},(_,k)=>[0,1,2].map(c=>{
    let diff=0;
    for(let i=k*size;i<(k+1)*size;i++) diff+=b.rgb[b.order[i]][c]-a.rgb[a.order[i]][c];
    return clamp(.76*diff/size,-.12,.12);
  }));
  const rows=Array.from({length:10},()=>new Float64Array(13));
  for(let i=0;i<a.order.length;i++){
    const k=a.order[i], [r,g,blue]=a.rgb[k], y=luma(r,g,blue);
    const terms=[1,r,g,blue,Math.sqrt(r*g),Math.sqrt(g*blue),Math.sqrt(blue*r),Math.sqrt(y),y*y,y*y*y];
    let target;
    if(aligned)target=b.rgb[k].map((v,c)=>clamp(v-a.rgb[k][c],-.2,.2));
    else{
      const band=clamp(.1*a.spatial[k][0],0,10),m=Math.floor(band);
      const shift=shifts[Math.floor(i/size)];
      target=shift.map((delta,c)=>{
        let tone=0;
        for(let j=m;j<=Math.ceil(band);j++){
          const sample=a.tones[j],goal=b.tones[j];
          const correction=clamp(goal[c+3]-sample[c+3],-.14,.14);
          const trust=Math.min(1,100*Math.min(sample[0],goal[0]));
          tone+=(1-Math.abs(j-band))*trust*correction;
        }
        // A near-black part of the emulsion is sensitive to tiny
        // linear offsets. Preserve its actual shadow floor when available.
        if(a.spatial[k][0]<1.5 && b.spatial[b.order[i]][0]<3) return b.rgb[b.order[i]][c]-a.rgb[k][c];
        return .93*tone+.24*delta;
      });
    }
    const v=terms.concat(target);
    // Weight the linear error more heavily in dark samples. Cap the
    // weight near black so the toe cannot dominate a poorly matched pair.
    const weight=aligned?1:1/(.004+y);
    for(let j=0;j<10;j++)for(let t=0;t<13;t++) rows[j][t]+=weight*terms[j]*v[t];
  }
  for(let i=0;i<10;i++) rows[i][i]+=.0009*a.order.length;
  for(let i=0;i<10;i++){
    const row=rows[i],pivot=row[i];
    if(!(pivot>1e-8)) return [];
    for(let j=i;j<13;j++) row[j]/=pivot;
    for(let j=0;j<10;j++)if(j!==i){
      const ratio=rows[j][i];
      for(let k=i;k<13;k++) rows[j][k]-=ratio*row[k];
    }
  }
  return rows.flatMap(row=>Array.from(row.slice(10),x=>clamp(x,-16,16)));
}

const lockGroups={
  Film:['stock'],Print:['paper','print_mode','print_ev','grade'],Scanner:['scanner'],
  Exposure:['exposure'],Development:['push','bleach','cross_process'],
  Contrast:['contrast'],'White balance':['wb'],Balance:['balance'],Grain:['grain'],
  Halation:['halation'],Diffusion:['diffusion'],'Color response':['calibration']
};
const tune={
  exposure:[-4,4,.65],contrast:[.5,1.5,.19],push:[-2,2,.8],wb:[-1,1,.39],balance:[-1,1,.34],
  grain:[0,2,.85],halation:[0,2,.9],diffusion:[0,1,.48],grade:[0,5,.7],
  print_ev:[-4,4,.42],bleach:[0,1,.33],cross_process:[0,1,.33]
};

async function activeMeter(api){
  if(Number.isFinite(api.meterEV)) return api.meterEV;
  return (await api.render(api.current,api.settings,{maxSize:32})).ev;
}

async function match(api,reference,locked,deep,check,status,preview){
  const {settings:s,catalog}=api;
  const source=await sample(api.current,448);
  const scene=analyze(source), target=descriptor(reduce(reference,112));
  const aligned=corresponding(descriptor(reduce(source,112)),target);
  check();scene.ev=await activeMeter(api);
  const keep=Object.fromEntries([...locked].map(key=>[key,s[key]]));
  const base={...s,exposure:0,wb:0,push:0,balance:0,contrast:1,grain:1,halation:1,
    diffusion:0,calibration:[],grade:2,print_ev:0,bleach:0,cross_process:0,print_mode:'Standard',
    scanner:'Neutral',...keep};
  const tungsten=scene.night ? catalog.stocks.flatMap((f,i)=>f.key==='arc'||f.key==='ember'?[i]:[]) : [];
  const films=locked.has('stock')?[s.stock]:deep?catalog.stocks.map((_,i)=>i):
    [...new Set([s.stock,4,8,3,2,5,18,scene.night?0:15,scene.portrait?6:9,...tungsten])];
  const papers=locked.has('paper')?[s.paper]:[false,true];
  const cache=new Map();
  // Local edits and scan conversion are already baked into the sample.
  // Retain the frame's depth plane for the worker's optical pass.
  const inputAt=size=>({...reduce(source,size),depthMap:api.current.depthMap});
  let detail=false, input=inputAt(112), goal=target, skipped=0;
  const render=async recipe=>{
    check();
    const key=JSON.stringify(recipe);
    if(cache.has(key)) return cache.get(key);
    const image=await api.render(input,recipe,{maxSize:Math.max(input.width,input.height),meterEV:scene.ev});
    check();
    const stats=descriptor(image);
    const score=distance(stats,goal,detail,aligned);
    const result={score,recipe,image};
    if(cache.size>250) cache.clear();
    cache.set(key,result);
    return result;
  };
  const seeds=[];
  function top(items,n){
    const winners=[],seen=new Set(),distinct=new Set();
    const ranked=items.slice().sort((a,b)=>a.score-b.score);
    for(const unique of [true,false]){
      for(const candidate of ranked){
        const key=JSON.stringify(candidate.recipe);
        if(seen.has(key)||unique&&distinct.has(candidate.recipe.stock)) continue;
        winners.push(candidate); seen.add(key); distinct.add(candidate.recipe.stock);
        if(winners.length===n) return winners;
      }
    }
    return winners;
  }
  for(const [i,stock] of films.entries()){
    status.textContent='Testing '+catalog.stocks[stock].name+' · '+(i+1)+' of '+films.length;
    try {
      if(stock===s.stock) seeds.push(await render({...s}));
      for(const paper of papers) seeds.push(await render({...base,stock,paper}));
    } catch(error) {
      check();
      if(error.name==='AbortError') throw error;
      skipped++;
    }
    if(seeds.length) preview(top(seeds,1)[0]);
  }
  if(!seeds.length) throw new Error('No film could be rendered. Check the selected file and local profile cache.');
  if(top(seeds,3).length<3){
    const field=Object.keys(tune).find(k=>!locked.has(k));
    if(field) {
      const [lo,hi,step]=tune[field], best=top(seeds,1)[0].recipe;
      for(const d of [-2,-1,1,2]) seeds.push(await render({...best,[field]:round(clamp(best[field]+d*step,lo,hi))}));
    }
  }
  // Strong color casts may be a better starting point than neutral white
  // for low-key references. Use chroma in the lit part, independent of crop.
  const lowKey=target.averages[0]<35 && scene.night;
  if(lowKey && !locked.has('wb')){
    const lit=target.casts.slice(-3),gain=clamp((lit[2]+.4*lit[1])*.016,-.9,.9);
    if(Math.abs(gain)>.24) for(const {recipe} of top(seeds,deep?10:films.length)){
      const trial={...recipe,wb:round(gain)};
      if(!locked.has('contrast'))trial.contrast=1.20;
      if(!locked.has('diffusion'))trial.diffusion=.65;
      if(!locked.has('halation'))trial.halation=1.4;
      seeds.push(await render(trial));
    }
  }
  const finalists=[];
  for(const {recipe} of top(seeds,deep?6:3)){
    status.textContent='Testing print and scanner · '+catalog.stocks[recipe.stock].name;
    let winner=await render(recipe);
    if(!locked.has('paper')) for(const print_mode of catalog.prints.slice(1)){
      const v=await render({...recipe,print_mode,paper:print_mode!=='Slide projection'});
      finalists.push(v); if(v.score<winner.score) winner=v;
    }
    if(!locked.has('scanner')) for(const scanner of catalog.scanners){
      const v=await render({...winner.recipe,scanner});
      finalists.push(v);
    }
    preview(top(seeds.concat(finalists),1)[0]);
  }
  const starts=top(seeds.concat(finalists),3);
  if(starts.length<3) throw new Error('Unlock more parameters to produce three distinct recipes.');
  async function refine(start,fields,steps){
    let winner=await render(start);
    for(const scale of steps)for(const field of fields){
      if(locked.has(field)) continue;
      const [lo,hi,step]=tune[field],anchor=winner.recipe;
      for(const sign of [-1,1]){
        const value=round(clamp(anchor[field]+sign*step*scale,lo,hi));
        const trial=await render({...anchor,[field]:value});
        if(trial.score<winner.score) winner=trial;
      }
    }
    return winner;
  }
  const refined=[];
  for(const [j,{recipe}] of starts.entries()){
    status.textContent='Refining color and exposure · '+(j+1)+' of 3';
    const v=await refine(recipe,['exposure','wb','balance','contrast','push','grade','print_ev',
      'bleach','cross_process'],deep?[1.5,.65,.25]:[1,.4]);
    refined.push(v);
    preview(top(refined,1)[0]);
  }
  detail=true; cache.clear();
  input=inputAt(deep?384:256);
  goal=descriptor(reduce(reference,deep?384:256));
  const complete=[];
  for(const [j,{recipe}] of refined.entries()){
    status.textContent='Checking texture and highlights · '+(j+1)+' of 3';
    const fields=['grain','diffusion','halation','exposure','contrast'];
    if(lowKey)fields.push('wb','balance');
    const scales=lowKey?(deep?[.8,.26]:[.60,.27]):(deep?[1,.35]:[.8]);
    const v=await refine(recipe,fields,scales);
    complete.push(v);
    if(!locked.has('calibration')){
      const plain=await render({...v.recipe,calibration:[]});
      const calibration=response(descriptor(plain.image),goal,aligned);
      let calibrated=await render({...plain.recipe,calibration});
      if(!aligned && calibrated.score<v.score && calibration.length){
        const second=response(descriptor(calibrated.image),goal,false);
        if(second.length) {
          // The output is nonlinear around clipping. Test a damped residual
          // against the actual film before accepting a second correction.
          const updated=calibration.map((v,i)=>clamp(v+.7*second[i],-16,16));
          const next=await render({...plain.recipe,calibration:updated});
          if(next.score<calibrated.score)calibrated=next;
        }
      }
      complete.push(calibrated);
    }
    preview(top(complete,1)[0]);
  }
  let ranked=top(complete,3);
  if(ranked.length<3){
    for(const candidate of starts) complete.push(await render(candidate.recipe));
    ranked=top(complete,3);
  }
  // Review the finalists at the largest search resolution. The 256 px
  // preview can erase a narrow rim of scattered light or average grain away.
  if(lowKey&&Math.max(source.width,source.height)>Math.max(input.width,input.height)){
    status.textContent='Checking low-light proofs';
    input=inputAt(448);goal=descriptor(reduce(reference,448));cache.clear();
    const proofs=[];
    for(const v of ranked) proofs.push(await render(v.recipe));
    ranked=proofs.sort((a,b)=>a.score-b.score);
  }
  const evidence=Math.min(1,goal.spread[0]/14+.28);
  for(const v of ranked) v.confidence=clamp(Math.exp(-v.score/11)*(aligned?.97:.76)*evidence,.01,.97);
  return {ranked,aligned,skipped};
}


function referenceMatch(api){
  const {shell,status,start,stop}=panel(api.show,'Match a reference');
  const pick=el('input'); pick.type='file'; pick.accept='image/*,.tiff,.tif,.hdr,.exr,.heif,.heic,.hif,'+rawAccept; pick.hidden=true;
  const choose=button('Choose reference',()=>pick.click());
  const deep=option('Search all '+api.catalog.stocks.length+' films');
  const controls=el('details'),locks=el('div','','row'),inputs={};
  controls.append(el('summary','Lock settings'),locks);
  controls.firstChild.style.cursor='pointer';
  locks.style.marginTop='10px';
  for(const [name,keys] of Object.entries(lockGroups)){
    const {node,box}=option(name);
    locks.append(node); inputs[name]={keys,box};
  }
  const description=el('p','Compare the active photograph with a reference from this device. Quick search tries a short list of films. Nothing is uploaded.');
  const warning=el('small');
  const size=sum(Object.values(api.catalog.profiles).map(p=>p.compressed))/1048576;
  function update(){
    warning.textContent=deep.box.checked?
      'The full search can download up to '+size.toFixed(0)+' MiB of film tables the first time.':
      'The browser may need to download the selected film tables.';
  }
  deep.box.onchange=update;update();
  const a=el('div','','stack'),b=el('div','','stack');
  const preview=el('div','','grid'),results=el('div','','grid'),roll=el('div','','stack');
  const pages=select('Comparison frames',Array.from({length:Math.ceil(api.frames.length/20)},(_,i)=>
    [i,'Frames '+(i*20+1)+' to '+Math.min((i+1)*20,api.frames.length)]));
  pages.value=String(Math.floor(Math.max(0,api.frames.indexOf(api.current))/20));
  pages.hidden=pages.options.length<=1;
  let candidates=[];
  const compare=button('Compare across the roll',start(async check=>{
    const first=Number(pages.value)*20, frames=api.frames.slice(first,first+20);
    setBusy(true);roll.replaceChildren();
    const hint=el('small','A, B and C follow the order above. Choose a print to use its recipe on the active photograph, then Develop the roll to apply it to other frames.');
    roll.append(hint);
    try{
      let skipped=0;
      for(const [index,frame] of frames.entries()){
        check();
        const name=el('small',(first+index+1)+' / '+frame.name);
        name.style.overflowWrap='anywhere';
        const grid=el('div','','grid');
        grid.style.gridTemplateColumns='repeat(3,minmax(0,1fr))';
        roll.append(name,grid);
        status.textContent='Comparing frame '+(index+1)+' of '+frames.length;
        for(const [j,{recipe}] of candidates.entries()){
          const code=String.fromCharCode(65+j);
          try{
            const image=await api.render(frame,{...recipe,seed:frame.settings.seed},{maxSize:240});
            check();
            const card=button('',()=>{api.close();api.apply({...recipe});},'rollProof rim');
            Object.assign(card.style,{display:'grid',gridTemplateColumns:'minmax(0,1fr)',padding:'4px',gap:'4px',minWidth:'0',alignContent:'start',overflowWrap:'anywhere'});
            const label=code+' / '+api.catalog.stocks[recipe.stock].name;
            card.setAttribute('aria-label',frame.name+' / '+label);
            card.append(display(image),el('small',label));
            grid.append(card);
          }catch(error){
            check();
            if(error.name==='AbortError') throw error;
            grid.append(el('small',code+' / Could not develop'));
            skipped++;
          }
        }
      }
      status.textContent=frames.length+' frames compared.'+(skipped?' '+skipped+' images unavailable.':'');
    }finally{if(check.live()) setBusy(false);}
  }));
  let saved=false;
  const saveThree=button('Save three',start(async check=>{
    const title=(file.textContent||'Reference').replace(/\.[^.]+$/,'').slice(0,48);
    saveThree.disabled=true;
    try{
      await api.saveThree(candidates.map(({recipe},i)=>({
        name:title+' · '+('ABC'[i])+' · '+api.catalog.stocks[recipe.stock].name,settings:{...recipe}
      })));
      check();saved=true;status.textContent='Saved three recipes in the local catalog.';
    }catch(e){saveThree.disabled=false;throw e;}
  }));
  saveThree.hidden=!api.saveThree;
  compare.hidden=api.frames.length<2;
  const actions=row(saveThree,pages,compare);
  actions.hidden=true;
  pages.onchange=()=>{roll.replaceChildren();status.textContent='Choose Compare across the roll to develop these frames.';};
  function resetProofs(){
    candidates=[];actions.hidden=true;saved=false;results.replaceChildren();roll.replaceChildren();
  }
  const file=el('small');
  file.style.overflowWrap='anywhere';
  let target;
  preview.append(a,b);
  let busy=false;
  function setBusy(value){
    busy=value;
    submit.disabled=!target||value;
    saveThree.disabled=value||saved;
    choose.disabled=deep.box.disabled=pages.disabled=compare.disabled=value;
    for(const {box} of Object.values(inputs)) box.disabled=value;
    cancel.hidden=!value;
  }
  const submit=button('Find three recipes',start(async check=>{
    if(busy||!target) return;
    setBusy(true); resetProofs();
    const locked=new Set(Object.values(inputs).filter(x=>x.box.checked).flatMap(x=>x.keys));
    try {
      const {ranked,aligned,skipped}=await match(api,target,locked,deep.box.checked,check,status,v=>{
        b.replaceChildren(display(v.image),el('small','Best so far · '+api.catalog.stocks[v.recipe.stock].name));
      });
      check();
      b.replaceChildren(display(ranked[0].image),el('small','Closest · '+api.catalog.stocks[ranked[0].recipe.stock].name));
      candidates=ranked;actions.hidden=compare.hidden&&saveThree.hidden;
      for(const v of ranked){
        const s=v.recipe;
        const title=api.catalog.stocks[s.stock].name;
        const reason=(100*v.confidence).toFixed(0)+'% similarity · '+s.scanner+' · '+signed(s.exposure)+' EV';
        proof(results,title,reason,v.image,s,api);
      }
      status.textContent=(aligned?'Similar framing. ':'Color and texture only. ')+
        'Similarity estimates the look. The film identity remains uncertain. Select a print to edit.'+
        (skipped?' '+skipped+' film profiles were unavailable.':'');
    } finally {if(check.live()) setBusy(false);}
  }),'primary');
  const cancel=button('Stop',()=>{
    stop();setBusy(false);status.textContent='Stopped.';
  });
  const load=blob=>start(async check=>{
    if(!blob||busy) return;
    target=null; setBusy(true); file.textContent=blob.name;
    resetProofs(); a.replaceChildren(); b.replaceChildren();
    status.textContent='Reading reference…';
    try {
      const ref=await sample({blob},448);
      check();target=ref;
      a.append(display(ref),el('small','Reference'));
      status.textContent='Choose search depth or lock parameters before matching.';
    } finally {if(check.live()) setBusy(false);}
  })();
  pick.onchange=()=>{const blob=pick.files[0];pick.value='';load(blob);};
  shell.ondragover=e=>{e.stopPropagation();e.preventDefault();};
  shell.ondrop=e=>{e.stopPropagation();e.preventDefault();if(!busy)load(e.dataTransfer.files[0]);};
  setBusy(false);
  shell.append(description,pick,row(choose,file),preview,deep.node,warning,controls,row(submit,cancel),status,results,actions,roll);
}

// A .cube is a point transform. Use the largest gate and an almost square
// layout so adjacent chart samples are separated by > 1,000 µm. Eight
// bracketing renders interpolate the exact input grid from 8-bit RGB codes.
async function buildCube(api,side,check,status){
  const s=api.settings;
  if(s.invert) throw new Error('Negative inversion cannot be represented by a color LUT.');
  const count=side**3,width=Math.ceil(Math.sqrt(count)),height=Math.ceil(count/width);
  const clean={...s,format:'8x10',scanner:'Neutral',paper:s.print_mode==='Standard'?s.paper:s.print_mode!=='Slide projection',
    print_mode:'Standard',grain:0,halation:0,diffusion:0,protect_skin:0,masks:[],lens:'None',bokeh:0,
    swirl:0,softness:0,ca:0,vignette:0,flare:0,ghosts:0,anamorphic:1,distortion:0,scratches:0,
    leaks:0,pressure:0,texture:0,restore:0,depth_map:'',double_path:''};
  const output=new Float64Array(count*3),weights=new Float32Array(count);
  for(let corner=0;corner<8;corner++){
    check();
    status.textContent='Sampling the color transform · '+(corner+1)+' of 8';
    const data=new Uint8ClampedArray(width*height*4);
    for(let i=0;i<count;++i){
      let pos=i,weight=1;
      for(let axis=0;axis<3;++axis){
        const v=pos%side*255/(side-1),t=v-Math.floor(v);
        const high=(corner>>axis)&1;
        data[i*4+axis]=high?Math.ceil(v):Math.floor(v);
        weight*=high?t:1-t;
        pos=Math.floor(pos/side);
      }
      data[i*4+3]=255;weights[i]=weight;
    }
    const frame=await api.render({width,height,data},clean,{negative:false,linear:true,meterEV:0});
    check();
    if(frame.width!==width||frame.height!==height||frame.data.length!==width*height*3)
      throw new Error('This renderer did not return the complete linear color chart.');
    for(let i=0;i<output.length;i++) output[i]+=frame.data[i]*weights[Math.floor(i/3)];
  }
  const name='Silvercellar-'+filmSlug(api.catalog.stocks[s.stock]);
  const lines=['TITLE "'+name+' sRGB"','LUT_3D_SIZE '+side,'DOMAIN_MIN 0 0 0','DOMAIN_MAX 1 1 1'];
  const encode=value=>{
    if(!Number.isFinite(value)) throw new Error('Invalid color response.');
    const x=clamp(value,0,1);
    return (x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055).toFixed(8);
  };
  for(let i=0;i<output.length;i+=3) lines.push(encode(output[i])+' '+encode(output[i+1])+' '+encode(output[i+2]));
  return {file:new Blob([lines.join('\n')+'\n'],{type:'text/plain'}),name:name+'.cube'};
}

function cube(api){
  const {shell,start,status}=panel(api.show,'Export a color LUT');
  const side=select('LUT size',[[33,'33 × 33 × 33'],[17,'17 × 17 × 17']]);
  const ready=el('div','','row');
  const build=button('Build LUT',start(async check=>{
    build.disabled=side.disabled=true;
    ready.replaceChildren();
    try{
      const {file,name}=await buildCube(api,Number(side.value),check,status);
      check();
      ready.append(button('Save .cube',()=>api.save(file,name),'primary'));
      status.textContent=(Number(side.value)**3).toLocaleString()+' colors sampled · '+name;
    } finally {build.disabled=side.disabled=false;}
  }));
  side.onchange=()=>{ready.replaceChildren();status.textContent='';};
  shell.append(el('h3',api.catalog.stocks[api.settings.stock].name),el('p',
    'sRGB input and output, fixed meter at 0 EV. This LUT retains global film color and tone. The standard print replaces specialised papers. Scanner effects, grain, lighting spread, lens effects and local edits are omitted.'),
    row(side,build),status,ready);
}

// JPEG/PNG streams are already compressed. ZIP STORE keeps each blob immutable,
// needs no worker library and permits a single, user-initiated mobile download.
const crcTable=Uint32Array.from({length:256},(_,v)=>{
  for(let i=0;i<8;i++) v=(v>>>1)^((v&1)?0xedb88320:0);
  return v;
});
async function checksum(blob,check){
  let state=0xffffffff;
  for(let start=0;start<blob.size;start+=1024*1024){
    check();
    const data=new Uint8Array(await blob.slice(start,start+1024*1024).arrayBuffer());
    for(const code of data) state=(state>>>8)^crcTable[(state^code)&255];
  }
  return (state^0xffffffff)>>>0;
}
export function zip(){
  const data=[],directory=[];
  let offset=0,dirSize=0;
  function header(bytes,short,long){
    const a=new DataView(new ArrayBuffer(bytes));
    for(const [n,v] of Object.entries(short)) a.setUint16(+n,v,true);
    for(const [n,v] of Object.entries(long)) a.setUint32(+n,v,true);
    return a.buffer;
  }
  return {
    get bytes(){return offset+dirSize;},
    get count(){return directory.length/2;},
    async add(name,blob,check){
      if(blob.size>0xffffffff||offset+dirSize+blob.size+1024>0xffffffff || this.count>=65534)
        throw new RangeError('This roll is too large for one ZIP file.');
      const file=new TextEncoder().encode(name),n=file.length;
      const crc=await checksum(blob,check);
      const local=header(30,{4:20,6:2048,12:33,26:n},{0:0x04034b50,14:crc,18:blob.size,22:blob.size});
      const entry=header(46,{4:20,6:20,8:2048,14:33,28:n},
        {0:0x02014b50,16:crc,20:blob.size,24:blob.size,42:offset});
      data.push(local,file,blob);
      directory.push(entry,file);
      dirSize+=46+n;
      offset+=30+n+blob.size;
    },
    finish(){
      const end=header(22,{8:this.count,10:this.count},{0:0x06054b50,12:dirSize,16:offset});
      return new Blob([...data,...directory,end],{type:'application/zip'});
    }
  };
}

function batch(api){
  const {shell,status,start,stop}=panel(api.show,'Develop the roll');
  const frames=api.frames.map((frame,i)=>({frame,i,selected:true,scene:null}));
  const recipe=select('Development',[
    ['current','Use active recipe'],['each','Keep individual edits']
  ]);
  const format=select('File type',[['image/jpeg','JPEG'],['image/png','PNG']]);
  const fixed=option('Use the active photograph’s meter for every frame');
  const picks=el('div','','stack');
  Object.assign(picks.style,{maxHeight:'220px',overflow:'auto',gap:'6px'});
  const groups=el('div','','row'),downloads=el('div','','row');
  const active=el('small');
  const all=button('All',()=>choose(()=>true));
  const none=button('None',()=>choose(()=>false));
  const submit=button('Develop',start(develop),'primary');
  const group=button('Group by light',start(classify));
  const cancel=button('Stop',()=>{stop();reset();lock(false);status.textContent='Stopped. No original was changed.';});
  let pending=[],part=0,busy=false;
  const controls=[recipe,format,fixed.box,all,none,group];
  function lock(value){
    busy=value;
    for(const item of controls) item.disabled=value;
    for(const item of frames) item.box.disabled=value;
    for(const item of groups.children) item.disabled=value;
    cancel.hidden=!value;
    refresh();
  }
  function reset(){
    pending=[];part=0;downloads.replaceChildren();status.textContent='';
  }
  function refresh(){
    const count=frames.filter(p=>p.selected).length;
    active.textContent=count+' of '+frames.length+' selected';
    submit.textContent=pending.length?'Develop next part':'Develop';
    submit.disabled=busy||count===0;
  }
  function choose(test){
    for(const item of frames) item.box.checked=item.selected=!!test(item);
    reset();refresh();
  }
  for(const item of frames){
    const {box,node}=option('',true);
    item.box=box;
    const name=el('span',(item.i+1)+' · '+item.frame.name);
    Object.assign(name.style,{flex:'1',minWidth:'90px',overflowWrap:'anywhere'});
    item.reading=el('small');
    node.append(name,item.reading);picks.append(node);
    box.onchange=()=>{item.selected=box.checked;reset();refresh();};
  }
  for(const control of [format,recipe,fixed.box]) control.onchange=()=>{reset();refresh();};
  async function classify(check){
    reset();lock(true);
    try{
      for(const item of frames){
        check();
        status.textContent='Reading light · '+(item.i+1)+' of '+frames.length;
        if(!item.scene) item.scene=analyze(await sample(item.frame,192));
        item.reading.textContent=item.scene.group+' · '+signed(item.scene.ev)+' EV';
      }
      check();
      const stops=frames.map(item=>Math.log2(.0001+item.scene.median)).sort((a,b)=>a-b);
      const median=quantile(stops,.5);
      const mad=quantile(stops.map(v=>Math.abs(v-median)).sort((a,b)=>a-b),.5);
      groups.replaceChildren();
      const lights=new Set();
      for(const item of frames){
        const scene=item.scene;
        const diff=Math.abs(Math.log2(.0001+scene.median)-median);
        item.outlier=frames.length>2&&diff>Math.max(2,3.5*mad);
        if(item.outlier) item.reading.textContent+=' · Outlier';
        lights.add(scene.group);
      }
      for(const light of lights) groups.append(button(light,()=>choose(item=>item.scene.group===light)));
      if(frames.some(i=>i.outlier)) groups.append(button('Outliers',()=>choose(item=>item.outlier)));
      status.textContent='Choose a lighting group or select individual frames. Outliers use relative median brightness.';
    } finally {if(check.live()) lock(false);}
  }
  async function develop(check){
    lock(true);
    downloads.replaceChildren();
    const archive=zip();
    try{
      if(!pending.length) {
        pending=frames.filter(item=>item.selected);
        part=0;
      }
      const meterEV=fixed.box.checked?await activeMeter(api):undefined;
      while(pending.length && archive.bytes<128*1024*1024){
        check();
        const item=pending[0],frame=item.frame;
        const s=recipe.value==='current'?{...api.settings,seed:frame.settings?.seed??api.settings.seed}:frame.settings;
        if(!s) throw new Error('This frame has no saved recipe.');
        status.textContent='Developing '+frame.name+' · '+pending.length+' remaining';
        const file=await api.render(frame,s,{meterEV,mime:format.value},'encode');
        check();
        if(!(file instanceof Blob)||!file.size) throw new Error('The encoder returned an empty file.');
        const ext=file.type==='image/png'?'png':'jpg';
        const name=frame.name.replace(/\.[^./\\]+$/,'').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,90);
        const dest=String(item.i+1).padStart(4,'0')+'-'+name+'-'+filmSlug(api.catalog.stocks[s.stock])+'.'+ext;
        await archive.add(dest,file,check);
        check();pending.shift();
        item.reading.textContent='Ready · '+(file.size/1048576).toFixed(1)+' MiB';
      }
      const file=archive.finish(), name='Silvercellar-roll-'+(++part)+'.zip';
      const download=button('Save ZIP · '+(file.size/1048576).toFixed(1)+' MiB',()=>{
        api.save(file,name);submit.disabled=false;
      },'primary');
      downloads.append(download);
      status.textContent=archive.count+' files ready. '+(pending.length?'Save this ZIP before continuing with '+pending.length+' more frames.':'The originals are unchanged.');
    } catch(error) {
      if(check.live()) pending=[];
      throw error;
    } finally {if(check.live()) lock(false);}
    if(pending.length) submit.disabled=true;
  }
  lock(false);
  shell.append(el('p','Export the selected frames at full size, one at a time. Each frame keeps its own grain seed. Large rolls are split into ZIP downloads at about 128 MiB.'),
    row(recipe,format),fixed.node,row(all,none,group,active),groups,picks,row(submit,cancel),status,downloads);
}

export function tools(api){
  return [
    {id:'suggest',name:'Suggest five developments',run:()=>suggestions(api)},
    {id:'match',name:'Match a reference',run:()=>referenceMatch(api)},
    {name:'Export a .cube LUT',group:'files',run:()=>cube(api)},
    {name:'Virtual rolls',group:'organize',run:async()=>{const {virtualRoll}=await import('./roll.js');virtualRoll(api);}},
    {name:'Develop the roll',group:'organize',run:()=>batch(api)}
  ];
}

export {sample,el,row,button,panel,display,select,option,referenceMatch};
