// Silvercellar · GPL-3.0-only
// Coordinates are normalized to the oriented, uncropped source. This module
// is also imported by the processing worker. It never reads the DOM at import.
import {bitmap} from './bitmap.js';

const clamp=(x,lo=0,hi=1)=>Math.max(lo,Math.min(hi,x));
const lum=(r,g,b)=>.2126*r+.7152*g+.0722*b;
const linear=Float32Array.from({length:256},(_,code)=>{
  const x=code/255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
});
const display=Uint8ClampedArray.from({length:65537},(_,i)=>{
  const x=i/65536;return 255*(x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055);
});
const encode=x=>display[Math.round(clamp(x)*65536)];
const toneAt=(d,i)=>Math.sqrt(lum(linear[d[i]],linear[d[i+1]],linear[d[i+2]]));
function skin(d,i){
  const r=d[i],g=d[i+1],b=d[i+2],y=.299*r+.587*g+.114*b;
  // The desktop YCrCb chroma ellipse. Continuous dark threshold prevents
  // flicker in shadow noise. This is a color estimate, not face detection.
  return clamp((y-20)/10)*clamp(1.4-((.713*(r-y)-23)/22)**2-((.564*(b-y)+18)/23)**2);
}

// Average onto a bounded grid before classifying regions. Iterate only over
// the original frame when reducing, never over a full-resolution graph.
export function thumbnail({width,height,data},longEdge){
  const scale=Math.min(1,longEdge/Math.max(width,height));
  const w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));
  const rgb=new Uint8ClampedArray(3*w*h);
  for(let y=0,p=0;y<h;y++){
    const y0=Math.floor(y*height/h),y1=Math.floor((y+1)*height/h);
    for(let x=0;x<w;x++){
      const x0=Math.floor(x*width/w),x1=Math.floor((x+1)*width/w);
      let r=0,g=0,b=0;
      for(let j=y0;j<y1;j++){
        for(let ix=4*(j*width+x0),k=x0;k<x1;k++,ix+=4){
          r+=data[ix];g+=data[ix+1];b+=data[ix+2];
        }
      }
      const n=(x1-x0)*(y1-y0);
      rgb[p++]=r/n;rgb[p++]=g/n;rgb[p++]=b/n;
    }
  }
  return {w,h,rgb};
}
function contrast(d,i,j){
  const a=3*i,b=3*j;
  return ((d[a]-d[b])**2+(d[a+1]-d[b+1])**2+(d[a+2]-d[b+2])**2)/3;
}

// Broken horizons, pale overcast and sunsets. Require a contiguous path to
// the top, stopping at high-contrast boundaries and dark architecture.
function sky({rgb,w,h}){
  const n=w*h,state=new Uint8Array(n),alpha=new Float32Array(n),queue=new Int32Array(n);
  for(let i=0;i<n;i++){
    const r=rgb[3*i],g=rgb[3*i+1],b=rgb[3*i+2];
    const v=Math.max(r,g,b),c=v-Math.min(r,g,b);
    const blue=v>75&&b>=r+5&&b>=g-9;
    const bright=v>112&&c<.35*v;
    const sunset=r>=g&&g>=b&&v>130&&c<.58*v&&i<n*.83;
    if(blue||bright||sunset) state[i]=1;
  }
  const seeds=Math.max(1,Math.ceil(h/16))*w;
  for(let start=0;start<seeds;start++){
    if(!state[start])continue;
    state[start]=0;queue[0]=start;
    let size=1;
    for(let p=0;p<size;p++){
      const i=queue[p];
      for(const j of [i-w,i+w,i-1,i+1]){
        if(!state[j]||(Math.abs(j-i)===1&&w!==1&&Math.floor(i/w)!==Math.floor(j/w)))continue;
        if(contrast(rgb,i,j)>30**2) continue;
        state[j]=0;queue[size++]=j;
      }
    }
    if(size>=Math.max(1,.003*n))for(let p=0;p<size;p++)alpha[queue[p]]=1;
  }
  return soften(alpha,w,h,4);
}
function soften(values,w,h,passes){
  const temp=new Float32Array(w*h);
  for(let pass=0;pass<passes;pass++){
    for(let i=0;i<values.length;i++)temp[i]=.25*((i%w?values[i-1]:values[i])+2*values[i]+
      (i%w<w-1?values[i+1]:values[i]));
    for(let i=0;i<values.length;i++)values[i]=.25*((i>=w?temp[i-w]:temp[i])+2*temp[i]+(temp[i+w]??temp[i]));
  }
  return values;
}

// Seeded foreground estimate. A color histogram from a region around the pin
// competes with a border histogram. Edge-weighted diffusion reduces speckle
// without crossing strong boundaries. A pin can be moved to an off-center subject.
export function subject({rgb,w,h},[cx,cy],radius){
  const n=w*h,fg=new Float32Array(4096),bg=fg.slice(),bins=new Uint16Array(n);
  const d=new Float32Array(n),scale=Math.max(.04,radius)*Math.min(w,h);
  let area=0,border=0;
  for(let i=0;i<n;i++){
    const x=i%w+.5,y=Math.floor(i/w)+.5;
    const k=bins[i]=((rgb[3*i]>>4)<<8)|((rgb[3*i+1]>>4)<<4)|(rgb[3*i+2]>>4);
    d[i]=((x-cx*w)**2+(y-cy*h)**2)/(scale*scale);
    const inside=Math.exp(-d[i]*1.4);
    fg[k]+=inside;area+=inside;
    if(x<w*.08||x>w*.92||y<h*.08||y>h*.92){
      bg[k]+=1-inside;border+=1-inside;
    }
  }
  const prior=new Float32Array(n),right=prior.slice(),down=prior.slice();
  for(let i=0;i<n;i++){
    const k=bins[i],a=fg[k]/Math.max(area,1),b=bg[k]/Math.max(border,1);
    const likelihood=(a+.0003)/(a+b+.0006);
    prior[i]=clamp(1.4*likelihood-.66+.9*Math.exp(-d[i]*.68)-.013*d[i]);
    if(i%w<w-1)right[i]=1/(1+contrast(rgb,i,i+1)/190);
    if(i<n-w)down[i]=1/(1+contrast(rgb,i,i+w)/190);
  }
  const mask=prior.slice();
  for(let pass=0;pass<14;pass++)for(let j=0;j<n;j++){
    const i=pass%2?n-j-1:j;
    const l=right[i-1]||0,u=down[i-w]||0;
    mask[i]=(.14*prior[i]+l*(mask[i-1]||0)+right[i]*(mask[i+1]||0)+
      u*(mask[i-w]||0)+down[i]*(mask[i+w]||0))/(.14+l+u+right[i]+down[i]);
  }
  return soften(mask,w,h,1);
}
function automatic(source,layer,cache){
  const k=layer.kind;
  if(k==='Subject'&&layer.prediction){
    const bytes=Uint8Array.from(atob(layer.prediction),v=>v.charCodeAt(0));
    const mask=new Float32Array(bytes.buffer),m=source.mapping;
    return (x,y)=>{
      const u=clamp(320*(m?(m.x0+(x+.5)*m.p)/m.frameWidth:(x+.5)/source.width)-.5,0,319);
      const v=clamp(320*(m?(m.y0+(y+.5)*m.p)/m.frameHeight:(y+.5)/source.height)-.5,0,319);
      const i=Math.floor(u),j=Math.floor(v),fx=u-i,fy=v-j,a=j*320+i,b=i===319?a:a+1,row=j===319?0:320;
      return clamp((1-fy)*((1-fx)*mask[a]+fx*mask[b])+fy*((1-fx)*mask[a+row]+fx*mask[b+row]))||0;
    };
  }
  if(k!=='Sky'&&k!=='Subject')return null;
  const grid=cache[k+'Grid']??=thumbnail(source,k==='Sky'?720:300);
  const {w,h}=grid;
  const key=k==='Sky'?k:[k,...layer.a,layer.radius].join('/');
  if(cache[key]===undefined){
    if(k==='Subject'&&cache.last)delete cache[cache.last];
    cache[key]=k==='Sky'?sky(grid):subject(grid,layer.a,layer.radius);
    if(k==='Subject')cache.last=key;
  }
  const data=cache[key],rx=w/source.width,ry=h/source.height;
  return (x,y)=>{
    const u=clamp((x+.5)*rx-.5,0,w-1),v=clamp((y+.5)*ry-.5,0,h-1);
    const a=Math.floor(u),b=Math.floor(v),fx=u-a,fy=v-b;
    const i=b*w+a,j=Math.min(i+w,(h-1)*w+a),off=a<w-1?1:0;
    return (1-fy)*((1-fx)*data[i]+fx*data[i+off])+fy*((1-fx)*data[j]+fx*data[j+off]);
  };
}

// Rasterize a brush as swept circular nibs, independent of event frequency.
// Work on row strips so full-resolution masks need no full-frame float bitmap.
function paint(strip,layer,w,h,top,bottom){
  strip.fill(0);
  for(const stroke of layer.strokes){
    const {points:p,radius,feather,erase}=stroke;
    const r=Math.max(.5,radius*Math.min(w,h)),falloff=Math.max(.75,r*feather);
    for(let j=0;j<p.length;j+=2){
      const ax=p[j]*w,ay=p[j+1]*h,bx=j?p[j-2]*w:ax,by=j?p[j-1]*h:ay;
      const x0=Math.max(0,Math.floor(Math.min(ax,bx)-r)),x1=Math.min(w,Math.ceil(Math.max(ax,bx)+r));
      const y0=Math.max(top,Math.floor(Math.min(ay,by)-r)),y1=Math.min(bottom,Math.ceil(Math.max(ay,by)+r));
      if(y1<=y0)continue;
      const dx=bx-ax,dy=by-ay,den=Math.max(1e-8,dx*dx+dy*dy);
      for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
        const i=(y-top)*w+x,px=x+.5-ax,py=y+.5-ay;
        if(erase?strip[i]===0:strip[i]===1)continue;
        const t=clamp((dx*px+dy*py)/den),dist2=(px-t*dx)**2+(py-t*dy)**2;
        if(dist2>=r*r) continue;
        const a=clamp((r-Math.sqrt(dist2))/falloff);
        strip[i]=erase?Math.min(1-a,strip[i]):Math.max(strip[i],a);
      }
    }
  }
}

function composite(image,layers,overlay,cache){
  const {width:w,height:h,data:d}=image;
  const active=layers.filter(s=>s.enabled&&(s.ev||s.saturation||s.warmth)||s===overlay);
  if(!active.length)return image;
  const rows=Math.min(h,Math.max(1,Math.min(64,Math.floor(524288/w))));
  const rgb=new Float32Array(rows*w*3),brush=new Float32Array(rows*w),selection=overlay?brush.slice():null;
  const compiled=active.map(s=>{
    const x0=s.a[0]*w,y0=s.a[1]*h,dx=s.b[0]*w-x0,dy=s.b[1]*h-y0;
    const scale=Math.max(1,dx*dx+dy*dy);
    const r=Math.max(1,s.radius*Math.min(w,h));
    const auto=automatic(image,s,cache);
    const ramp=new Float32Array(3*1025);
    for(let k=0;k<=1024;k++){
      const v=k/1024;
      ramp[3*k]=2**(v*(s.ev+.45*s.warmth));
      ramp[3*k+1]=2**(v*s.ev);
      ramp[3*k+2]=2**(v*(s.ev-.45*s.warmth));
    }
    return {s,x0,y0,dx,dy,scale,r,auto,ramp};
  });
  const protect=active.some(s=>s.protect||s.kind==='Skin')?brush.slice():null;
  for(let top=0;top<h;top+=rows){
    const bottom=Math.min(top+rows,h),n=w*(bottom-top);
    for(let p=0,i=4*w*top;p<n;p++,i+=4){
      if(image.linear){
        const src=3*(top*w+p);
        rgb[3*p]=image.linear[src];rgb[3*p+1]=image.linear[src+1];rgb[3*p+2]=image.linear[src+2];
      }else{
        rgb[3*p]=linear[d[i]];rgb[3*p+1]=linear[d[i+1]];rgb[3*p+2]=linear[d[i+2]];
      }
      if(protect)protect[p]=skin(d,i);
    }
    for(const {s,x0,y0,dx,dy,scale,r,auto,ramp} of compiled){
      if(s.kind==='Brush')paint(brush,s,w,h,top,bottom);
      for(let y=top,p=0;y<bottom;y++)for(let x=0;x<w;x++,p++){
        const px=x+.5-x0,py=y+.5-y0;
        let a=1;
        switch(s.kind){
          case 'Brush': a=brush[p];break;
          case 'Gradient':a=clamp((px*dx+py*dy)/scale);break;
          case 'Radial':a=clamp((1-Math.sqrt(px*px+py*py)/r)/Math.max(.005,s.feather));break;
          case 'Luminosity':
            a=clamp((s.radius-Math.abs(toneAt(d,(top*w+p)*4)-s.tone))/Math.max(.001,s.radius*s.feather));break;
          case 'Sky':case 'Subject':a=auto(x,y);break;
          case 'Skin':a=protect[p];break;
        }
        a=(s.invert?1-a:a)*s.opacity;
        if(s.protect)a*=1-s.protect*protect[p];
        if(s===overlay)selection[p]=a;
        if(!s.enabled||a<=0)continue;
        const offset=3*p,k=Math.round(a*1024)*3,sat=a*s.saturation;
        const red=rgb[offset],green=rgb[offset+1],blue=rgb[offset+2],gray=lum(red,green,blue);
        rgb[offset]=(red+(red-gray)*sat)*ramp[k];
        rgb[offset+1]=(green+(green-gray)*sat)*ramp[k+1];
        rgb[offset+2]=(blue+(blue-gray)*sat)*ramp[k+2];
      }
    }
    if(image.linear)image.linear.set(rgb.subarray(0,3*n),3*top*w);
    for(let p=0,i=4*top*w;p<n;p++,i+=4){
      const a=selection?.[p]*.64||0;
      d[i]=encode(rgb[p*3])*(1-a)+255*a;
      d[i+1]=encode(rgb[p*3+1])*(1-a)+88*a;
      d[i+2]=encode(rgb[p*3+2])*(1-a)+47*a;
    }
  }
  return image;
}

// Mutate the decoded source once, before metering and film development.
// Always restart from the initial file when the frame's edits change.
export function adjust(image,layers=[]){
  if(image.mapping){
    const {frameWidth,frameHeight,p,x0,y0}=image.mapping,{width:w,height:h}=image;
    const scale=Math.min(frameWidth,frameHeight)/(p*Math.min(w,h));
    const map=(n,i)=>i%2?(n*frameHeight-y0)/(h*p):(n*frameWidth-x0)/(w*p);
    layers=layers.map(s=>({...s,a:s.a.map(map),b:s.b.map(map),radius:s.kind==='Radial'?s.radius*scale:s.radius,
      strokes:s.strokes.map(t=>({...t,radius:t.radius*scale,points:t.points.map(map)}))}));
  }
  return layers?.length?composite(image,layers,null,{}):image;
}

const instructions={
  Gradient:'Drag from the clear end to the full effect.',
  Radial:'Drag from the center to the outer edge.',
  Brush:'Paint on the photograph. Use Erase to trim the selection.',
  Luminosity:'Tap the photograph to sample a tone, or set it below.',
  Subject:'Tap the subject. An estimate uses the pinned colors, edges and background.',
  Sky:'An estimate follows bright or blue regions connected to the top edge.',
  Skin:'An estimate selects skin-like colors. Similar colors can also be affected.',
  Frame:'The adjustment covers the whole photograph.'
};
const fresh=kind=>({
  kind,enabled:true,invert:false,opacity:1,ev:.4,saturation:0,warmth:0,protect:0,
  a:[.5,kind==='Gradient'?.7:.5],b:[.5,.22],tone:.5,
  radius:kind==='Brush'?.07:kind==='Subject'?.21:.28,feather:.6,strokes:[]
});
function make(tag,text,css){
  const node=document.createElement(tag);
  if(text)node.textContent=text;
  if(css)node.className=css;
  return node;
}
function group(...children){
  const el=make('div','','row');el.append(...children);return el;
}
function action(name,fn,css='rim'){
  const el=make('button',name,css);el.type='button';el.onclick=fn;return el;
}
function select(name,pairs){
  const el=make('select');el.setAttribute('aria-label',name);
  for(const [k,v] of pairs)el.add(new Option(v,k));
  return el;
}
function toggle(label,fn){
  const el=make('label'),input=make('input');
  input.type='checkbox';input.onchange=()=>fn(input.checked);
  el.append(input,document.createTextNode(label));
  return [el,input];
}
function pressed(el,v){el.setAttribute('aria-pressed',String(!!v));}


// The dialog works on a private copy. Only Apply changes the frame.
export async function masks({show,close,frame,apply}){
  const root=show('Local adjustments',true),box=make('div','','local-editor');
  root.append(box);
  const sheet=box.closest('dialog');
  const live=()=>box.isConnected&&(!sheet||sheet.open);
  const canvas=make('canvas'),stage=make('div','','local-stage'),rail=make('div','','local-rail');
  const ctx=canvas.getContext('2d',{willReadFrequently:true,colorSpace:'srgb'});
  canvas.setAttribute('aria-label','Local selection on source photograph');
  stage.append(canvas);
  const note=make('small','Reading source…');
  note.setAttribute('role','status');
  box.append(note);
  let bmp;
  try{
    bmp=await bitmap(frame.blob);
    if(!live())return;
    const scale=Math.min(1,780/bmp.width,680/bmp.height);
    canvas.width=Math.max(1,Math.round(bmp.width*scale));
    canvas.height=Math.max(1,Math.round(bmp.height*scale));
    ctx.imageSmoothingQuality='high';
    ctx.fillStyle='#000';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(bmp,0,0,canvas.width,canvas.height);
  }catch{
    note.textContent='This photograph could not be opened. Choose another image.';
    return;
  }finally{bmp?.close();}
  const w=canvas.width,h=canvas.height;
  const source=ctx.getImageData(0,0,w,h),preview=ctx.createImageData(w,h),cache={};
  if(frame.negativeScan)(await import('./invert.js')).invert(source,frame.negativeScan);
  const draft=structuredClone(frame.masks||[]);
  if(!draft.length)draft.push(fresh('Gradient'));
  let index=draft.length-1,overlay=false,original=false,erase=false,raf=0,gesture=null;
  const current=()=>draft[index];
  const signed=v=>(v>0?'+':'')+v.toFixed(2);
  const pct=v=>Math.round(v*100)+'%';
  const list=select('Adjustment',[]),kind=select('Selection type',Object.keys(instructions).map(t=>[t,t]));
  const add=action('Add mask',()=>{
    draft.push(fresh('Gradient'));index=draft.length-1;sync();
  });
  const remove=action('Remove',()=>{
    draft.splice(index,1);index=Math.min(index,draft.length-1);sync();
  });
  const commit=action('Apply',()=>{if(live()){close();apply(draft);}},'primary');
  const cancel=action('Cancel',close);
  const maskView=action('Overlay',()=>{original=false;overlay=!overlay;redraw();});
  const before=action('Original',()=>{original=!original;redraw();});
  const eraseBtn=action('Erase',()=>{erase=!erase;redraw();});
  const back=action('Undo stroke',()=>{current().strokes.pop();redraw();});
  const [enabled,enabledBox]=toggle('Enabled',v=>{current().enabled=v;redraw();});
  const [invert,invertBox]=toggle('Invert',v=>{current().invert=v;redraw();});
  const [print,printBox]=toggle('Dodge / burn on print',v=>{current().print=v;sync();});
  const detect=action('Detect subject · U²-Net',async()=>{
    const layer=current(),buffer=make('canvas');buffer.width=buffer.height=320;
    const context=buffer.getContext('2d'),copy=make('canvas');
    copy.width=w;copy.height=h;copy.getContext('2d').putImageData(source,0,0);
    context.imageSmoothingQuality='high';context.drawImage(copy,0,0,320,320);
    const runner=new Worker(new URL('./subject-worker.js',import.meta.url));
    const cleanup=()=>{runner.terminate();sheet.removeEventListener('close',cleanup);};
    sheet.addEventListener('close',cleanup);
    detect.disabled=commit.disabled=true;note.textContent='Detecting the subject on this device…';
    try{
      const result=await new Promise((resolve,reject)=>{
        runner.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data.prediction);
        runner.onerror=e=>reject(Error(e.message||'Subject detection unavailable.'));
        runner.postMessage(context.getImageData(0,0,320,320).data);
      });
      if(!live())return;
      layer.prediction=result;overlay=true;sync();
    }catch(e){note.textContent=e.message;}
    finally{cleanup();detect.disabled=commit.disabled=false;}
  });
  const fields=[];
  function slider(key,label,min,max,step,format=pct){
    const range=make('input'),name=make('span',label),output=make('output');
    range.type='range';range.min=min;range.max=max;range.step=step;
    range.setAttribute('aria-label',label);
    const row=make('label','','local-slider');
    row.append(name,output,range);
    const update=()=>{
      const v=current()[key];
      range.value=v;output.textContent=format(v);
      range.style.setProperty('--fill',pct((v-min)/(max-min)));
    };
    range.oninput=()=>{
      current()[key]=Number(range.value);original=false;
      if(key==='ev')list.options[index].textContent=title(current(),index);
      update();redraw();
    };
    fields.push({key,row,name,update});
    return row;
  }
  const tone=slider('tone','Tone',0,1,.005);
  const radius=slider('radius','Radius',.005,1,.005);
  const feather=slider('feather','Feather',0,1,.01);
  const color=make('div','','local-params');
  color.append(slider('ev','Exposure',-4,4,.05,v=>signed(v)+' EV'),
    slider('saturation','Saturation',-1,1,.01),slider('warmth','Warmth',-1,1,.01),
    slider('opacity','Opacity',0,1,.01),slider('protect','Protect skin',0,1,.01));
  const controls=make('div','','local-params');
  const nib=group(eraseBtn,back);
  controls.append(kind,detect,group(enabled,invert),print,nib,tone,radius,feather,color);
  rail.append(list,group(add,remove),controls);
  const view=make('div','','local-preview');
  const info=make('small','Source preview before film and cropping. Local adjustments stay with this frame.');
  view.append(stage,group(maskView,before),note,info);
  box.replaceChildren(view,rail);
  const bottom=group(cancel,commit);
  bottom.classList.add('local-actions');root.append(bottom);
  const title=(s,i)=>(i+1)+' · '+s.kind+'  '+signed(s.ev)+' EV';
  list.onchange=()=>{index=+list.value;sync();};
  kind.onchange=()=>{
    const s=current(),next=fresh(kind.value);
    for(const key of ['ev','saturation','warmth','protect','opacity','enabled','invert','print'])next[key]=s[key];
    if(next.kind==='Skin')next.protect=0;
    draft[index]=next;sync();
  };
  function sync(){
    erase=original=false;gesture=null;
    const s=current();
    remove.disabled=maskView.disabled=!s;
    controls.hidden=list.hidden=!s;
    add.disabled=draft.length>=100;
    list.replaceChildren();
    draft.forEach((v,i)=>list.add(new Option(title(v,i),i)));
    list.value=String(index);
    if(!s){
      overlay=false;note.textContent='No local adjustments. Add a mask or apply to clear all edits.';redraw();return;
    }
    kind.value=s.kind;enabledBox.checked=s.enabled;invertBox.checked=s.invert;
    printBox.checked=!!s.print;detect.hidden=s.kind!=='Subject';
    info.textContent=s.print?'The overlay shows mask placement. Apply to see the adjustment on the developed print.':'Source preview before film and cropping. Local adjustments stay with this frame.';
    nib.hidden=s.kind!=='Brush';
    for(const f of fields){
      if(f.key==='radius'){
        f.row.hidden=!['Brush','Radial','Subject','Luminosity'].includes(s.kind);
        f.name.textContent=s.kind==='Luminosity'?'Tone width':s.kind==='Subject'?'Search radius':'Radius';
      }
      if(f.key==='tone')f.row.hidden=s.kind!=='Luminosity';
      if(f.key==='feather')f.row.hidden=!['Brush','Radial','Luminosity'].includes(s.kind);
      if(f.key==='protect')f.row.hidden=s.kind==='Skin';
      f.update();
    }
    note.textContent=s.prediction?'U²-Net subject mask. Tap a point to switch back to manual selection.':instructions[s.kind];
    redraw();
  }
  function redraw(){
    if(!live())return;
    const s=current();
    pressed(maskView,overlay&&!original);pressed(before,original);pressed(eraseBtn,erase);
    back.disabled=!s?.strokes.length;
    if(!raf)raf=requestAnimationFrame(()=>{
      raf=0;
      if(!live())return;
      if(original){ctx.putImageData(source,0,0);return;}
      preview.data.set(source.data);
      const active=current();
      composite(preview,draft,overlay?active:null,cache);
      ctx.putImageData(preview,0,0);
      if(!active)return;
      const {kind,a,b,radius}=active;
      const x=a[0]*w,y=a[1]*h;
      const unit=w/Math.max(1,canvas.clientWidth);
      const line=fn=>{
        ctx.beginPath();fn();ctx.strokeStyle='#101115aa';ctx.lineWidth=3*unit;ctx.stroke();
        ctx.strokeStyle='#fff';ctx.lineWidth=1.15*unit;ctx.stroke();
      };
      const circle=(x,y,r)=>line(()=>ctx.arc(x,y,r,0,Math.PI*2));
      if(kind==='Gradient'){
        line(()=>{ctx.moveTo(x,y);ctx.lineTo(b[0]*w,b[1]*h);});
        circle(b[0]*w,b[1]*h,5*unit);
        ctx.fillStyle='#ffb463';ctx.fill();
      }
      if(['Gradient','Radial','Subject'].includes(kind))circle(x,y,4*unit);
      if(kind==='Radial'||kind==='Subject')circle(x,y,radius*Math.min(w,h));
      if(kind==='Brush'&&gesture)circle(gesture.x*w,gesture.y*h,radius*Math.min(w,h));
    });
  }
  function point(event){
    const bounds=canvas.getBoundingClientRect();
    return [clamp((event.clientX-bounds.left)/bounds.width),clamp((event.clientY-bounds.top)/bounds.height)];
  }
  function drag(event,start=false){
    if(gesture?.id!==event.pointerId)return;
    const s=current(),[x,y]=point(event);
    if(s.kind==='Subject'&&start&&s.prediction){delete s.prediction;note.textContent=instructions.Subject;}
    gesture.x=x;gesture.y=y;
    if(s.kind==='Brush'){
      const p=s.strokes.at(-1).points;
      const min=Math.max(.9,s.radius*Math.min(w,h)*.08);
      if(p.length&&Math.hypot((x-p.at(-2))*w,(y-p.at(-1))*h)<min)return;
      p.push(x,y);
    }else if(s.kind==='Gradient'){
      if(start){
        const near=([x1,y1])=>Math.hypot((x1-x)*w,(y1-y)*h)<16*w/canvas.clientWidth;
        if(near(s.a))gesture.handle='a';
        else if(near(s.b))gesture.handle='b';
        else {s.a=[x,y];gesture.handle='b';}
      }else s[gesture.handle]=[x,y];
    }else if(s.kind==='Radial'){
      if(start)s.a=[x,y];
      else {
        s.radius=clamp(Math.hypot((x-s.a[0])*w,(y-s.a[1])*h)/Math.min(w,h),.005,1);
        fields.find(f=>f.key==='radius').update();
      }
    }else if(s.kind==='Subject')s.a=[x,y];
    else if(s.kind==='Luminosity'){
      const i=Math.min(w-1,Math.floor(x*w))+w*Math.min(h-1,Math.floor(y*h));
      s.tone=toneAt(source.data,i*4);fields.find(f=>f.key==='tone').update();
    }
    redraw();
  }
  canvas.onpointerdown=event=>{
    const s=current();
    if(!s||gesture||event.button!==0||!['Brush','Gradient','Radial','Luminosity','Subject'].includes(s.kind))return;
    event.preventDefault();canvas.setPointerCapture(event.pointerId);
    original=false;gesture={id:event.pointerId};
    if(s.kind==='Brush')s.strokes.push({erase,radius:s.radius,feather:s.feather,points:[]});
    drag(event,true);
  };
  canvas.onpointermove=e=>{if(gesture)drag(e);};
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>{
    if(gesture?.id===e.pointerId){gesture=null;redraw();}
  };
  sync();
}

