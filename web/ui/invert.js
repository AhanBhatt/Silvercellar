// Silvercellar · GPL-3.0-only
// Negative-to-positive conversion for decoded sRGB scans. See
// silvercellar/darkroom.py for the density transform and defect detector.
import {bitmap} from './bitmap.js';

const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
const linear=Float32Array.from({length:256},(_,i)=>{
  const v=i/255;
  return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;
});
const display=x=>Math.round(255*clamp(x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055,0,1));
const defaults={version:1,exposure:0,contrast:1,wb:0,balance:0,restore:0,base:null};
const inRange=(v,lo,hi)=>Number.isFinite(v)&&lo<=v&&v<=hi;
export function validInversion(s){
  if(s===null)return true;
  return !!s&&typeof s==='object'&&s.version===1&&Object.keys(s).length===Object.keys(defaults).length&&
    Object.keys(defaults).every(k=>Object.hasOwn(s,k))&&inRange(s.exposure,-4,4)&&
    inRange(s.contrast,.5,1.5)&&inRange(s.wb,-1,1)&&inRange(s.balance,-1,1)&&
    inRange(s.restore,0,1)&&(s.base===null||Array.isArray(s.base)&&s.base.length===3&&
    [0,1,2].every(c=>inRange(s.base[c],.0001,1)));
}

// NumPy's default linear quantile interpolation, performed on the linear
// values at the bracketing ranks. The sampling lattice starts at pixel zero.
function endpoints({width:w,height:h,data,linear:rgb}){
  const sx=Math.max(1,Math.floor(w/512)),sy=Math.max(1,Math.floor(h/512));
  if(rgb){
    const count=Math.ceil(w/sx)*Math.ceil(h/sy),samples=new Float32Array(count);
    const base=[],dark=[];
    const q=t=>{
      const i=t*(count-1),lo=Math.floor(i);
      return samples[lo]+(samples[Math.ceil(i)]-samples[lo])*(i-lo);
    };
    for(let c=0;c<3;c++){
      let i=0;
      for(let y=0;y<h;y+=sy)for(let x=0;x<w;x+=sx)samples[i++]=rgb[3*(y*w+x)+c];
      samples.sort();
      base.push(Math.max(.0001,q(.997)));
      dark.push(Math.max(.00001,q(.003)));
    }
    return {base,dark};
  }
  const hist=[new Uint32Array(256),new Uint32Array(256),new Uint32Array(256)];
  let count=0;
  for(let y=0;y<h;y+=sy)for(let x=0;x<w;x+=sx){
    const i=4*(y*w+x);
    hist[0][data[i]]++;hist[1][data[i+1]]++;hist[2][data[i+2]]++;
    count++;
  }
  function quantile(q,minimum){
    const k=q*(count-1),a=Math.floor(k),b=Math.ceil(k);
    return hist.map(row=>{
      let sum=0,i=0;
      while(i<255&&sum+row[i]<=a)sum+=row[i++];
      const low=linear[i];
      while(i<255&&sum+row[i]<=b)sum+=row[i++];
      return Math.max(minimum,low+(linear[i]-low)*(k-a));
    });
  }
  return {base:quantile(.997,.0001),dark:quantile(.003,.00001)};
}

function tables({base,dark},s){
  const tint=.6*s.wb+.48*s.balance;
  return base.map((_,c)=>{
    const clear=s.base?.[c]??base[c];
    const span=Math.max(.16,Math.log10(clear/dark[c]));
    return Uint8ClampedArray.from(linear,t=>{
      const density=Math.log10(clear/Math.max(.00001,t));
      return display(2**((density/span-1)*6.3*s.contrast+s.exposure+(1-c)*tint));
    });
  });
}

// In-place rank 13 of a 5x5 neighborhood. The 4-pixel halo on each side
// supplies both rank filters, including at the boundaries of a row strip.
function median25(values,stride,i,work){
  let p=0;
  for(let row=i-2*stride;row<=i+2*stride;row+=stride){
    for(let j=row-2;j<=row+2;j++)work[p++]=values[j];
  }
  let a=0,b=24;
  while(a<b){
    const pivot=work[(a+b)>>1];
    let l=a,r=b;
    while(l<=r){
      while(work[l]<pivot)l++;
      while(work[r]>pivot)r--;
      if(l<=r){const v=work[l];work[l++]=work[r];work[r--]=v;}
    }
    if(r<12)a=l;
    if(l>12)b=r;
  }
  return work[12];
}
function* defects({width:w,height:h,data,linear:rgb},amount,mask){
  const stride=w+8,rows=Math.max(1,Math.min(64,Math.floor(400000/stride)));
  const gray=new Float32Array(stride*(rows+8)),delta=gray.slice(),work=new Float32Array(25);
  const threshold=.25-.21*amount;
  for(let start=0;start<h;start+=rows){
    const count=Math.min(rows,h-start);
    for(let y=0;y<count+8;y++){
      const src=w*clamp(start+y-4,0,h-1);
      for(let x=0;x<stride;x++){
        const i=(rgb?3:4)*(src+clamp(x-4,0,w-1));
        gray[y*stride+x]=rgb?Math.max(0,.2126*rgb[i]+.7152*rgb[i+1]+.0722*rgb[i+2]):
          .2126*linear[data[i]]+.7152*linear[data[i+1]]+.0722*linear[data[i+2]];
      }
    }
    for(let y=2;y<count+6;y++)for(let x=2;x<stride-2;x++){
      const i=y*stride+x;
      // Replicate the *delta* border separately, as OpenCV medianBlur does.
      if(start+y<4||start+y-4>=h||x<4||x>w+3)continue;
      const low=median25(gray,stride,i,work);
      delta[i]=Math.abs(gray[i]-low);
      if(y>=4&&y<4+count&&delta[i]>threshold*(.35+Math.sqrt(low))){
        const p=(start+y-4)*w+x-4;
        mask[p>>>5]|=1<<(p&31);
      }
    }
    for(let y=2;y<count+6;y++)for(let x=2;x<stride-2;x++){
      if(start+y<4||start+y-4>=h||x<4||x>w+3){
        const row=clamp(start+y-4,0,h-1)-start+4;
        delta[y*stride+x]=delta[row*stride+clamp(x,4,w+3)];
      }
    }
    for(let y=0;y<count;y++)for(let x=0;x<w;x++){
      const p=(start+y)*w+x;
      if(!(mask[p>>>5]&(1<<(p&31))))continue;
      const i=(y+4)*stride+x+4;
      const low=median25(gray,stride,i,work);
      if(delta[i]<=threshold*(.35+Math.sqrt(low))+2*median25(delta,stride,i,work))
        mask[p>>>5]&=~(1<<(p&31));
    }
    yield .8*(start+count)/h;
  }
}

// Reconstruct from intact samples in linear light. Opposing pairs of similar
// color get extra weight to continue edges. This radius-two estimator differs
// from the OpenCV Navier-Stokes inpainting used on Windows.
function* repair({width:w,height:h,data,linear:rgb},mask){
  const read=(p,c)=>rgb?rgb[3*p+c]:linear[data[4*p+c]];
  for(let y=0;y<h;y++){
    for(let x=0;x<w;x++){
      const p=y*w+x;
      if(!(mask[p>>>5]&(1<<(p&31))))continue;
      let r=0,g=0,b=0,sum=0;
      for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
        const d=dx*dx+dy*dy;
        if(!d||d>4||x+dx<0||x+dx>=w||y+dy<0||y+dy>=h)continue;
        const j=p+dy*w+dx,k=p-dy*w-dx;
        if(mask[j>>>5]&(1<<(j&31)))continue;
        const red=read(j,0),green=read(j,1),blue=read(j,2);
        let weight=1/d;
        if(x-dx>=0&&x-dx<w&&y-dy>=0&&y-dy<h&&!(mask[k>>>5]&(1<<(k&31)))){
          const diff=(red-read(k,0))**2+(green-read(k,1))**2+(blue-read(k,2))**2;
          weight*=1+4/(1+60*diff);
        }
        r+=weight*red;g+=weight*green;b+=weight*blue;sum+=weight;
      }
      if(sum>0){
        if(rgb){rgb[3*p]=r/sum;rgb[3*p+1]=g/sum;rgb[3*p+2]=b/sum;}
        data[4*p]=display(r/sum);data[4*p+1]=display(g/sum);data[4*p+2]=display(b/sum);
      }
    }
    if(!(y%64))yield .8+.1*y/h;
  }
}

function* convert(image,s){
  if(!validInversion(s))throw new TypeError('Invalid negative scan settings.');
  if(!s)return image;
  if(s.restore){
    const mask=new Uint32Array(Math.ceil(image.width*image.height/32));
    yield* defects(image,s.restore,mask);
    yield* repair(image,mask);
  }
  const range=endpoints(image),d=image.data;
  if(image.linear){
    const clear=s.base??range.base,rgb=image.linear,tint=.6*s.wb+.48*s.balance;
    const span=clear.map((v,c)=>Math.max(.16,Math.log10(v/range.dark[c])));
    for(let i=0,j=0;i<d.length;i+=4){
      for(let c=0;c<3;c++,j++){
        const density=Math.log10(clear[c]/Math.max(.00001,rgb[j]));
        rgb[j]=2**((density/span[c]-1)*6.3*s.contrast+s.exposure+(1-c)*tint);
        d[i+c]=display(rgb[j]);
      }
      if(!(i%1048576))yield .9+.1*i/d.length;
    }
    return image;
  }
  const [red,green,blue]=tables(range,s);
  for(let i=0;i<d.length;i+=4){
    d[i]=red[d[i]];d[i+1]=green[d[i+1]];d[i+2]=blue[d[i+2]];
    if(!(i%1048576))yield .9+.1*i/d.length;
  }
  return image;
}

export function invert(image,s){
  const steps=convert(image,s);
  while(!steps.next().done){/* Synchronous in the development worker. */}
  return image;
}

function el(tag,text,css){
  const p=document.createElement(tag);
  if(text)p.textContent=text;
  if(css)p.className=css;
  return p;
}
function row(...items){
  const p=el('div','','row');p.append(...items);return p;
}
function button(text,on,css='rim'){
  const p=el('button',text,css);p.type='button';p.onclick=on;return p;
}
function patch(bmp,x,y){
  const crop=el('canvas');
  const w=crop.width=Math.min(9,bmp.width),h=crop.height=Math.min(9,bmp.height);
  const ctx=crop.getContext('2d');
  const sx=clamp(Math.floor(x*bmp.width-w/2),0,bmp.width-w);
  const sy=clamp(Math.floor(y*bmp.height-h/2),0,bmp.height-h);
  ctx.drawImage(bmp,sx,sy,w,h,0,0,w,h);
  const {data}=ctx.getImageData(0,0,w,h);
  return [0,1,2].map(c=>{
    const codes=Uint8Array.from({length:w*h},(_,i)=>data[4*i+c]);
    codes.sort();return Math.max(.0001,linear[codes[codes.length>>1]]);
  });
}

async function positive(frame,s,progress,check){
  const bmp=await bitmap(frame.blob);
  const page=el('canvas');
  try{
    check();
    const {width:w,height:h}=bmp;
    if(w*h>128*1024*1024)throw new Error('The browser supports scans up to 128 MP.');
    page.width=w;page.height=h;
    const ctx=page.getContext('2d',{willReadFrequently:true,colorSpace:'srgb'});
    if(!ctx)throw new Error('The image exceeds this browser’s canvas limits.');
    ctx.fillStyle='#000';ctx.fillRect(0,0,w,h);ctx.drawImage(bmp,0,0);bmp.close();
    const data=ctx.getImageData(0,0,w,h);
    let last=performance.now();
    for(const f of convert(data,s)){
      if(performance.now()-last>22){
        progress(Math.round(f*100)+'% converted');
        await new Promise(resolve=>setTimeout(resolve,0));
        check();last=performance.now();
      }
    }
    ctx.putImageData(data,0,0);
    progress('Encoding PNG…');
    const result=await new Promise(resolve=>page.toBlob(resolve,'image/png'));
    if(!result?.size)throw new Error('The browser could not encode this scan.');
    return result;
  }finally{bmp.close();page.width=1;}
}

export async function inversion({show,close,frame,apply,save}){
  const root=show('Invert a negative',true),box=el('div','','local-editor');
  root.append(box);
  const dialog=root.closest('dialog');
  const live=()=>box.isConnected&&(!dialog||dialog.open);
  const check=()=>{if(!live())throw new DOMException('Closed','AbortError');};
  const status=el('small','Reading the scan…');
  status.setAttribute('role','status');box.append(status);
  const s=structuredClone(frame.negativeScan||defaults);
  const canvas=el('canvas'),stage=el('div','','local-stage');
  canvas.setAttribute('aria-label','Negative scan preview');
  canvas.style.touchAction='none';
  const ctx=canvas.getContext('2d',{willReadFrequently:true,colorSpace:'srgb'});
  let bmp;
  try{
    bmp=await bitmap(frame.blob);check();
    const ratio=Math.min(1,760/bmp.width,650/bmp.height);
    canvas.width=Math.max(1,Math.round(ratio*bmp.width));
    canvas.height=Math.max(1,Math.round(ratio*bmp.height));
    ctx.fillStyle='#000';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(bmp,0,0,canvas.width,canvas.height);
  }catch(e){
    if(live())status.textContent=e.message;
    return;
  }finally{bmp?.close();}
  stage.append(canvas);
  const raw=ctx.getImageData(0,0,canvas.width,canvas.height);
  const processed=ctx.createImageData(canvas.width,canvas.height);
  let corrected=raw,levels=endpoints(raw),strength=0,picking=false,source=false;
  let raf=0,repairTimer,working=false;
  const commit=button('Apply',()=>{close();apply({...s});},'primary');
  const clear=button('Remove inversion',()=>{close();apply(null);});
  clear.hidden=!frame.negativeScan;
  const rail=el('div','','local-rail'),view=el('div','','local-preview');
  const panel=el('div','','local-params');
  const code=el('small');
  code.style.fontVariantNumeric='tabular-nums';
  const swatch=el('span');
  Object.assign(swatch.style,{borderRadius:'5px',width:'27px',height:'23px',border:'1px solid #fff4'});
  const hint=el('small');
  const automatic=button('Auto base',()=>{s.base=null;picking=source=false;invalidate();});
  const pick=button('Pick base',()=>{picking=!picking;source=false;redraw();});
  const original=button('Show scan',()=>{source=!source;picking=false;redraw();});
  const ready=el('div','','row');
  function busy(value){
    working=value;
    for(const node of box.querySelectorAll('input,button'))node.disabled=value;
    commit.disabled=clear.disabled=value;
  }
  const build=button('Prepare positive PNG',async()=>{
    busy(true);ready.replaceChildren();
    status.textContent='Decoding full scan…';
    try{
      const file=await positive(frame,s,msg=>{status.textContent=msg;},check);
      check();
      const name=frame.name.replace(/\.[^./\\]+$/,'').replace(/[\\/:*?"<>|]/g,'_');
      ready.append(button('Save positive PNG',()=>save(file,name+'-positive.png'),'primary'));
      status.textContent='Ready to save · '+(file.size/1048576).toFixed(1)+' MiB';
    }catch(e){if(live())status.textContent=e.message;}
    finally{if(live())busy(false);}
  });
  // The magnifier is only a guide. Read the picked colors from the original
  // file so a narrow frame edge cannot mix with the scaled preview.
  const loupe=el('canvas');
  stage.style.position='relative';
  loupe.width=loupe.height=92;
  loupe.hidden=true;
  Object.assign(loupe.style,{position:'absolute',top:'8px',pointerEvents:'none',
    border:'1px solid white',borderRadius:'50%',boxShadow:'0 2px 8px #0008'});
  stage.append(loupe);
  const glass=loupe.getContext('2d');
  function magnify(e){
    if(!picking||working)return;
    const r=canvas.getBoundingClientRect();
    const x=clamp((e.clientX-r.left)/r.width,0,1),y=clamp((e.clientY-r.top)/r.height,0,1);
    loupe.style.left=x<.5?'auto':'8px';loupe.style.right=x<.5?'8px':'auto';
    loupe.hidden=false;
    glass.fillStyle='#222';glass.fillRect(0,0,92,92);glass.imageSmoothingEnabled=false;
    glass.drawImage(canvas,x*canvas.width-11.5,y*canvas.height-11.5,23,23,0,0,92,92);
    glass.lineWidth=3;glass.strokeStyle='#0009';glass.strokeRect(40,40,12,12);
    glass.lineWidth=1;glass.strokeStyle='#fff';glass.strokeRect(40,40,12,12);
  }
  canvas.onpointerdown=e=>{
    if(!picking||working||!e.isPrimary||e.button!==0)return;
    canvas.setPointerCapture(e.pointerId);magnify(e);
  };
  canvas.onpointermove=e=>{if(e.isPrimary)magnify(e);};
  canvas.onpointerleave=canvas.onpointercancel=()=>{loupe.hidden=true;};
  canvas.onpointerup=async e=>{
    loupe.hidden=true;
    if(!canvas.hasPointerCapture(e.pointerId))return;
    if(working||!picking)return;
    const r=canvas.getBoundingClientRect(),x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height;
    status.textContent='Sampling the full scan…';busy(true);
    let b;
    try{
      b=await bitmap(frame.blob);check();
      const v=patch(b,x,y);
      if(v.some((n,c)=>n<=levels.dark[c]))throw new Error('Select a lighter patch of clear film.');
      s.base=v;source=picking=false;invalidate();
    }catch(error){if(live())status.textContent=error.message;}
    finally{b?.close();if(live())busy(false);}
  };
  function slider(key,label,lo,hi,step){
    const input=el('input'),value=el('output'),line=el('label','','local-slider');
    input.type='range';input.min=lo;input.max=hi;input.step=step;input.value=s[key];
    input.setAttribute('aria-label',label);
    function displayValue(){
      value.textContent=key==='restore'?Math.round(s[key]*100)+'%':
        (lo<0&&s[key]>0?'+':'')+s[key].toFixed(2)+(key==='exposure'?' EV':'');
      input.style.setProperty('--fill',(100*(s[key]-lo)/(hi-lo))+'%');
    }
    displayValue();
    input.oninput=()=>{
      s[key]=+input.value;
      source=picking=false;displayValue();invalidate();
    };
    line.append(el('span',label),value,input);panel.append(line);
  }
  slider('exposure','Exposure',-4,4,.05);
  slider('contrast','Contrast',.5,1.5,.01);
  slider('wb','White balance',-1,1,.01);
  slider('balance','Color balance',-1,1,.01);
  slider('restore','Dust repair',0,1,.01);
  function redraw(){
    if(raf)return;
    raf=requestAnimationFrame(()=>{
      raf=0;if(!live())return;
      const visible=picking||source;
      if(!picking)loupe.hidden=true;
      original.setAttribute('aria-pressed',String(source));
      pick.setAttribute('aria-pressed',String(picking));
      automatic.setAttribute('aria-pressed',String(!s.base));
      canvas.style.cursor=picking?'crosshair':'default';
      const rgb=(s.base||levels.base).map(display);
      swatch.style.background='rgb('+rgb.join(',')+')';
      code.textContent=(s.base?'Sampled':'Estimated')+' RGB '+rgb.join(' / ');
      hint.textContent=picking?'Tap clear film or drag to position the sampler and release. The median of a 9 × 9 patch sets the base.':
        'The preview estimates density limits on a smaller scan. Full-size conversion recalculates them. Check fine detail with dust repair off and on.';
      if(visible){ctx.putImageData(raw,0,0);return;}
      const [red,green,blue]=tables(levels,s);
      const input=corrected.data,d=processed.data;
      for(let i=0;i<d.length;i+=4){
        d[i]=red[input[i]];d[i+1]=green[input[i+1]];d[i+2]=blue[input[i+2]];d[i+3]=255;
      }
      ctx.putImageData(processed,0,0);
    });
  }
  function invalidate(){
    ready.replaceChildren();status.textContent='';
    clearTimeout(repairTimer);
    if(s.restore!==strength){
      repairTimer=setTimeout(()=>{
        if(!live())return;
        corrected=ctx.createImageData(raw.width,raw.height);corrected.data.set(raw.data);
        strength=s.restore;
        if(strength){
          const mask=new Uint32Array(Math.ceil(raw.width*raw.height/32));
          for(const ignored of defects(raw,strength,mask)){/* bounded preview */}
          for(const ignored of repair(corrected,mask)){/* bounded preview */}
        }
        levels=endpoints(corrected);redraw();
      },130);
    }
    redraw();
  }
  view.append(stage,row(original,pick,automatic),row(swatch,code),hint);
  rail.append(el('h3','Scan conversion'),panel,el('small',
    'Save the positive directly for a plain inversion. Apply sends it through local edits and the selected film. Strata then shows the simulated film.'),
    build,ready,status);
  const actions=row(clear,button('Cancel',close),commit);
  actions.classList.add('local-actions');
  box.replaceChildren(view,rail);root.append(actions);
  invalidate();
}

