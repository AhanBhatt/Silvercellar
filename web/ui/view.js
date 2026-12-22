// One continuous film coordinate system. All distances in micrometres, pitch in µm/CSS px.
import {viewport,covers,paint} from './print.js';
import {Renderer} from './client.js';
import {frameGeometry} from '../engine/profile.js';
import {Strata,ORIGIN,SECTION,reach,orbit} from '../scope/strata.js';
const clamp=(n,lo=0,hi=1)=>Math.max(lo,Math.min(hi,n));
const smooth=x=>x*x*(3-2*x);
// Paused video frames use their own viewport, navigation and readings.
// Only the main photo workspace binds to the page's document IDs.
const photoUI=()=>Object.fromEntries(
  ['views','a','b','divider','navmap','location','empty','reading','progress'].map(id=>[id,document.getElementById(id)]));
const mobile=()=>matchMedia('(pointer:coarse)').matches || innerWidth<760;
const exceedsLightBudget=(a,need)=>(2*(need+2*a.cell)*1.2/a.cell+6)**2*a.layers>(mobile()?116000:225000);
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const ratio=()=>Math.min(devicePixelRatio||1,3);
const surface=img=>{
  const c=document.createElement('canvas');
  c.width=img.width;c.height=img.height;
  c.getContext('2d').putImageData(new ImageData(img.data,img.width,img.height),0,0);
  return c;
};
const defaultCut=()=>({near:0,far:100,gap:0,slice:6,layer:-1,lightAngle:230,aperture:0,focus:0,exposure:0});
const start=()=>({x:.5,y:.5,pitch:0,mode:'auto',rotation:ORIGIN,depth:.5,native:false,pan:false,scientific:true,...defaultCut()});

export class Workspace{
  cam=start();
  layout='single';
  get pair(){return this.layout!=='single';}
  active=0;
  original=false;
  negative=false;
  views=[];
  constructor(catalog,hooks,ui=photoUI()){
    this.catalog=catalog;
    this.hooks=hooks;
    this.ui=ui;
    const template=document.getElementById('view');
    for(const el of [ui.a,ui.b].filter(Boolean)){
      el.append(template.content.cloneNode(true));
      const v={el,photo:el.querySelector('.photo'),volume:el.querySelector('.volume'),
        badge:el.querySelector('.badge'),scale:el.querySelector('.scale'),target:el.querySelector('.target'),
        revision:0,id:this.views.length};
      this.views.push(v);
    }
    this.gestures();
    this.observer=new ResizeObserver(()=>this.schedule());
    this.observer.observe(ui.views);
    const nav=ui.navmap;
    const move=e=>{
      if(!nav.hasPointerCapture(e.pointerId)||!this.map) return;
      const r=nav.getBoundingClientRect(),{x,y,w,h}=this.map;
      this.stop();this.lastGesture=performance.now();this.cam.x=clamp((e.clientX-r.x-x)/w);this.cam.y=clamp((e.clientY-r.y-y)/h);this.schedule();
    };
    nav.onpointerdown=e=>{nav.setPointerCapture(e.pointerId);move(e);};
    nav.onpointermove=move;
  }
  dispose(){
    this.disposed=true;
    this.observer.disconnect();
    cancelAnimationFrame(this.raf);
    this.resetFrame(null);
  }
  visible(){return this.views.slice(0,this.pair?2:1);}
  resetFrame(frame){
    this.stop();this.clearSelection();this.original=false;this.negative=false;
    this.cam={...start(),...frame?.camera};this.back=null;this.pose=null;this.wasMicro=false;
    for(const v of this.views){
      this.cancel(v);v.info=v.image=v.input=v.details=v.batch=v.source=null;
      v.photo.width=1;v.volume.style.opacity=0;v.volume.hidden=true;v.scale.hidden=v.badge.hidden=v.target.hidden=true;
      if(frame)v.renderer?.invalidate();
      else{
        v.renderer?.close();v.renderer=null;
        v.scope?.dispose();v.scope=null;
      }
    }
    this.frame=frame;this.map=null;
    if(!frame){this.progress();return;}
    if(this.ui.divider)this.splitAt(frame.split);
    this.render();
  }
  splitAt(value){
    this.frame.split=clamp(value);
    const percent=this.frame.split*100;
    this.ui.views.style.setProperty('--split',percent+'%');
    this.ui.divider.setAttribute('aria-valuenow',String(Math.round(percent)));
    // CSS clips the existing canvases. Still notify the recorder and
    // saved session when the divider moves, without repainting both panes.
    this.schedule(true);
  }
  compare(layout){
    const paired=this.pair;
    this.layout=layout;
    this.ui.views.classList.toggle('split',layout==='split');
    // The same two canvases back both layouts. A layout change needs only
    // a redraw at the new dimensions, even while a print is developing.
    this.schedule();
    if(paired===this.pair)return;
    const b=this.views[1];
    b.el.hidden=!this.pair;
    if(this.pair)this.render(1);
    else{
      this.cancel(b);b.renderer?.close();b.renderer=null;
      b.scope?.dispose();b.scope=null;b.batch=b.image=b.info=b.input=b.source=b.details=null;
      if(!this.original&&!this.frame?.aOriginal)this.views[0].input=null;
      this.active=0;
      if(this.selection?.v===b)this.clearSelection();
    }
    this.progress();
  }
  // A's worker already owns the decoded, orientation-correct source. Share
  // it with both views, without developing a second emulsion for Original.
  async input(){
    const a=this.views[0];
    if(a.input)return a.input;
    const rev=a.revision;
    const image=await a.renderer.run(this.frame,a.settings,{},'original');
    if(rev!==a.revision)throw new DOMException('Canceled','AbortError');
    return a.input??=surface(image);
  }
  async previewOriginal(){
    const [a,b]=this.views;
    if(!this.pair||!this.frame.bOriginal||!a.info)return;
    const rev=b.revision;
    b.busy=true;this.progress();
    try{
      const source=await this.input();
      if(rev!==b.revision)return;
      b.input=source;b.info=a.info;
      if(this.selection)this.measure();
      this.schedule();
    }catch(error){if(rev===b.revision)this.failed(error);}
    finally{if(rev===b.revision){b.busy=false;this.progress();}}
  }
  cancel(v){
    clearTimeout(v.timer);clearTimeout(v.regionTimer);
    v.revision++;if(v.renderer)v.renderer.rev++;
    v.busy=false;v.loading=null;v.pending=false;v.nextEdit=false;
  }
  options(v){return {negative:this.negative,layer:this.cam.layer>=0&&!this.catalog.stocks[v.settings.stock].mono?this.cam.layer:-1};}
  edit(index){
    const v=this.views[index];
    // Present completed GPU work while dragging. Coalesce intermediate
    // requests into one latest state instead of waiting for the drag to end.
    if(v.renderer?.backend==='WebGPU'){
      if(v.busy){v.nextEdit=true;return;}
      this.render(index);
    }else this.render(index,180);
  }
  render(index,debounce=0){
    for(const v of this.visible()){
      if(index!==undefined&&index!==v.id) continue;
      this.cancel(v);
      const rev=v.revision;
      v.settings={...(v.id?this.frame.b:this.frame.settings)};
      const source=!!(v.id?this.frame.bOriginal:this.frame.aOriginal);
      if(source!==!!v.source){
        if(this.selection?.v===v)this.clearSelection();
        v.scope?.dispose();v.scope=null;
        if(v.id){v.renderer?.close();v.renderer=null;}
        v.info=v.image=v.input=v.details=v.batch=null;
        v.photo.width=1;v.volume.hidden=v.badge.hidden=v.scale.hidden=true;
        v.volume.style.opacity=0;v.alpha=0;v.failed=false;v.source=source;
      }
      if(source&&v.id){this.previewOriginal();continue;}
      v.renderer??=new Renderer();
      v.renderer.onDevice=()=>this.hooks.device?.();
      v.busy=true;
      v.timer=setTimeout(async()=>{
        try{
          // Use the same grain sampling as the movie at native frame size.
          // Requesting a preview limit puts even small frames in draft mode.
          const limit=mobile()?940:1500;
          const maxSize=this.frame.meterEV!=null&&Math.max(this.frame.blob.width,this.frame.blob.height)<=limit?0:limit;
          const info=await v.renderer.run(this.frame,v.settings,{maxSize,...this.options(v),autoLight:!v.id&&!!this.frame.readLight},source?'original':'preview');
          if(rev!==v.revision)return;
          v.info=info;v.image=surface(info);v.imageNegative=this.negative;v.details=v.batch=null;
          if(source){
            const {format,stock}=v.settings,film=this.catalog.stocks[stock];
            Object.assign(info,frameGeometry(info.width,info.height,format,this.catalog.gates[format]),
              {cell:film.cell,layers:film.mono?1:3});
            v.input=v.image;
          }
          v.reveal=0;v.failed=false;v.lastRegion=null;
          v.busy=false;
          if(this.selection?.v===v&&this.selection.stock!==v.settings.stock)this.clearSelection();
          if(this.selection) this.measure();
          if(this.ui.empty)this.ui.empty.hidden=true;
          this.hooks.done(v);
          if(!v.id)this.previewOriginal();
          this.schedule();
        }catch(e){
          if(rev===v.revision){
            v.busy=false;this.failed(e);
            v.renderer?.close();v.renderer=null;
          }
        }finally{
          if(rev===v.revision&&v.nextEdit&&v.renderer)this.render(v.id);
          this.progress();
        }
      },debounce);
    }
    this.progress();
  }
  progress(){this.ui.progress.hidden=!this.visible().some(v=>v.busy||v.pending||v.loading);}
  failed(e){if(e.name!=='AbortError'){console.error(e);this.hooks.notice(e.message);}}
  fitPitch(){
    const v=this.views[0];
    if(!v.info)return 1;
    const {frameWidth:w,frameHeight:h}=v.info,d=mobile()?12:30;
    return Math.max(w/Math.max(16,v.el.clientWidth-d),h/Math.max(16,v.el.clientHeight-d));
  }
  get pitch(){
    const c=this.cam,i=this.views[0].info;
    return c.native&&i?ratio()*i.frameWidth/i.sourceWidth:c.pitch||this.fitPitch();
  }
  stop(){cancelAnimationFrame(this.motion);this.motion=null;this.goal=null;}
  schedule(dividerOnly=false){
    if(!dividerOnly)this.repaint=true;
    if(!this.disposed&&!this.raf)this.raf=requestAnimationFrame(t=>{
      this.raf=0;
      if(this.repaint){this.repaint=false;this.draw(t);}
      else if(this.views[0].info)this.hooks.drawn();
    });
  }
  resetOrientation(){
    this.cam.rotation=this.cam.mode==='section'?SECTION:ORIGIN;
    this.cam.depth=.5;
    this.pose=null; // Don't restore an old orbit on leaving Cross-section.
  }
  // Use the same boundary for the toolbar and camera. Batch loading can
  // temporarily hide the volume without the user actually leaving Strata.
  inStrata(pitch=this.pitch){
    if(this.blendAt(pitch)<=.45)return false;
    return this.cam.mode!=='light'||this.visible().some(({source,info,el})=>
      !source&&info&&!exceedsLightBudget(info,reach(el.clientWidth,el.clientHeight,pitch,info.cell)));
  }
  fit(){
    this.stop();this.resetOrientation();
    Object.assign(this.cam,{x:.5,y:.5,pitch:0,native:false});this.back=null;this.schedule();
  }
  home(){
    this.stop();this.resetOrientation();
    Object.assign(this.cam,defaultCut(),{pan:false});
    this.clearSelection();this.hooks.sync();this.render();
  }
  // Exponential motion keeps a gesture's anchor fixed, including the transition
  // from the integrated photograph to individual sites.
  zoomTo(dest,dx=0,dy=0,ms=160){
    if(!this.views[0].info)return;
    this.stop();
    const c=this.cam,p=this.pitch,t=performance.now(),startX=c.x,startY=c.y;
    const {frameWidth:w,frameHeight:h}=this.views[0].info;
    c.native=false;
    const fit=this.fitPitch(),end=clamp(dest,.0075,fit);
    const wide=end===fit&&p<fit;
    this.lastGesture=t;
    this.goal=end;
    const animate=now=>{
      const f=ms&&!reduced.matches?clamp((now-t)/ms):1;
      c.pitch=p*Math.pow(end/p,1-(1-f)**3);
      const mix=wide?(c.pitch-p)/(end-p):0;
      c.x=clamp(startX+(wide?(.5-startX)*mix:(p-c.pitch)*dx/w));
      c.y=clamp(startY+(wide?(.5-startY)*mix:(p-c.pitch)*dy/h));
      if(f>=1){this.motion=this.goal=null;c.pitch=end===fit?0:end;}
      else this.motion=requestAnimationFrame(animate);
      // Pinches can leave and re-enter between two animation frames.
      if(!this.inStrata())this.resetOrientation();
      this.schedule();
    };
    animate(ms?t:performance.now());
  }
  zoom(factor,dx=0,dy=0,ms){this.zoomTo((this.goal||this.pitch)/factor,dx,dy,ms);}
  native(){
    this.stop();
    this.cam.native=!this.cam.native;
    if(this.cam.native)this.resetOrientation();
    this.schedule();
  }
  microscope(){
    const c=this.cam;
    if(this.inStrata(this.goal??this.pitch)){
      this.resetOrientation();
      const dest=this.back||this.fitPitch();
      this.zoomTo(dest,0,0,530);
      this.back=null;this.hooks.mode('Film');
    }else{
      this.back=this.goal??this.pitch;c.native=false;
      this.negative=false;
      if(c.mode==='photo')c.mode='auto';
      if(this.views[0].imageNegative)this.render();
      this.hooks.mode('Strata');
      this.zoomTo(.08,0,0,650);
    }
  }
  setMode(mode){
    const c=this.cam;
    if(!['auto','photo'].includes(mode)){
      if(this.negative){this.negative=false;this.render();}
      if(c.native){const p=this.pitch;c.native=false;c.pitch=p;}
    }
    if(mode==='section'&&c.mode!=='section'){this.pose=c.rotation;c.rotation=SECTION;c.depth=.5;}
    else if(mode!=='section'&&c.mode==='section'){c.rotation=this.pose||ORIGIN;c.depth=.5;}
    c.mode=mode;
    if(mode==='photo')this.resetOrientation();
    if(!['auto','photo'].includes(mode)&&this.pitch>this.cell*this.transition)this.microscope();
    this.schedule();
  }
  get cell(){return Math.min(...this.visible().map(v=>v.info?.cell??3));}
  // A given grain already spans more physical pixels on a dense display.
  // Limit the earlier handoff so the 3D renderer stays within its site budget.
  get transition(){return .135*Math.min(4/3,Math.sqrt(ratio()));}
  get blend(){return this.blendAt(this.pitch);}
  blendAt(pitch){
    if(this.cam.native||this.original||this.negative||this.cam.mode==='photo'||this.views[0].failed||this.visible().every(v=>v.source))return 0;
    return smooth(clamp((1-pitch/(this.cell*this.transition))*(.135/.08)));
  }
  pan(dx,dy){
    this.lastGesture=performance.now();
    const c=this.cam,a=this.views[0].info;
    if(!a)return;
    const r=this.inStrata()?c.rotation:ORIGIN,p=this.pitch;
    c.x=clamp(c.x-(dx*r[0]+dy*r[3])*p/a.frameWidth);
    c.y=clamp(c.y-(dx*r[1]+dy*r[4])*p/a.frameHeight);
    c.depth=clamp(c.depth-(dx*r[2]+dy*r[5])*p/(6*a.layers));
    this.schedule();
  }
  gestures(){
    // Track both fingers at the stage, even if one starts on the handle.
    const {views:el,divider:handle}=this.ui,points=new Map();
    let down=null,dragging=false;
    const pane=e=>this.views[+(e.target.closest('.pane')===this.ui.b)];
    const local=(e,v)=>{
      const r=v.el.getBoundingClientRect();
      return [e.clientX-r.x-r.width/2,e.clientY-r.y-r.height/2];
    };
    const divide=e=>{
      const box=el.getBoundingClientRect();
      this.splitAt((e.clientX-box.x)/box.width);
    };
    if(handle)handle.onkeydown=e=>{
      const x=this.frame.split,step=e.shiftKey?.1:.01;
      const move={ArrowLeft:x-step,ArrowRight:x+step,ArrowDown:x-step,ArrowUp:x+step,Home:0,End:1};
      if(Object.hasOwn(move,e.key)){
        e.preventDefault();e.stopPropagation();this.splitAt(move[e.key]);
      }
    };
    el.onwheel=e=>{
      e.preventDefault();
      const v=pane(e),d=e.deltaY*(e.deltaMode===1?18:e.deltaMode===2?v.el.clientHeight:1);
      this.zoom(Math.exp(clamp(-d*(e.ctrlKey?.012:.003),-1.3,1.3)),...local(e,v),110);
    };
    el.oncontextmenu=e=>e.preventDefault();
    el.ondblclick=e=>{
      e.preventDefault();
      if(handle?.contains(e.target))this.splitAt(.5);
      else this.zoom(this.blend>.7?2:5,...local(e,pane(e)),280);
    };
    // Native touch scrolling remains available over a fitted photo. Once a
    // second finger arrives the camera owns this gesture in either direction.
    el.addEventListener('touchstart',e=>{
      if(e.touches.length===2&&e.cancelable)e.preventDefault();
    },{passive:false});
    el.onpointerdown=e=>{
      const v=pane(e);
      if(!this.views[0].info)return;
      this.stop();
      // The handle must receive its own double-click to reset the split.
      // Its captured pointer events still bubble up to the stage.
      const target=handle?.contains(e.target)?handle:el;
      target.setPointerCapture(e.pointerId);
      const start=local(e,v);
      points.set(e.pointerId,{v,pt:start});
      // The last finger lifting from a pinch is not a new orbit gesture.
      if(points.size>1)for(const point of points.values())point.pinched=true;
      dragging=points.size===1&&target===handle;
      down=points.size===1&&!dragging?start:null;
    };
    el.onpointermove=e=>{
      const point=points.get(e.pointerId);
      if(!point)return;
      if(dragging){divide(e);return;}
      const last=point.pt,next=local(e,point.v),dx=next[0]-last[0],dy=next[1]-last[1];
      if(points.size===2){
        const other=[...points.values()].find(p=>p!==point).pt;
        const dist=p=>Math.max(4,Math.hypot(other[0]-p[0],other[1]-p[1]));
        this.zoom(dist(next)/dist(last),(other[0]+last[0])/2,(other[1]+last[1])/2,0);
        this.pan(dx/2,dy/2);
      }else if(points.size===1&&!point.pinched){
        if(down&&Math.hypot(next[0]-down[0],next[1]-down[1])<4)return;
        down=null;
        if(e.pointerType==='touch'&&!this.cam.pitch&&!this.cam.native)return;
        if(this.inStrata()&&!this.cam.pan&&!e.shiftKey&&e.buttons===1)
          this.cam.rotation=orbit(this.cam.rotation,dx,dy,e.altKey);
        else this.pan(dx,dy);
        this.schedule();
      }
      point.pt=next;
    };
    el.onpointercancel=el.onlostpointercapture=e=>{
      if(points.delete(e.pointerId)){down=null;dragging=false;}
    };
    el.onpointerup=e=>{
      const point=points.get(e.pointerId);
      points.delete(e.pointerId);
      if(dragging){divide(e);dragging=false;return;}
      if(point&&down&&e.button===0)this.inspect(point.v,...point.pt);
      down=null;
    };
  }
  async reveal(held){
    this.original=held;this.schedule();
    if(held&&this.views[0].info){
      try{await this.input();this.schedule();}catch(e){this.failed(e);}
    }
  }
  clearSelection(){this.selection=null;this.probe=(this.probe||0)+1;this.ui.reading.hidden=true;}
  inspect(v,dx,dy){
    if(!v.info||v.busy||this.original)return;
    const a=v.info;
    let site,x=this.cam.x*a.frameWidth+dx*this.pitch,y=this.cam.y*a.frameHeight+dy*this.pitch;
    if(v.alpha>.4&&v.scope){
      site=v.scope.pick(dx+v.el.clientWidth/2,dy+v.el.clientHeight/2);
      if(!site){this.clearSelection();this.schedule();return;}
      x=site.x;y=site.y;
    }
    if(x<0||x>=a.frameWidth||y<0||y>=a.frameHeight){this.clearSelection();this.schedule();return;}
    this.selection={v,site,x,y,stock:v.settings.stock};
    this.hooks.mode('Strata');
    this.measure();this.schedule();
  }
  async measure(){
    const sel=this.selection;
    if(!sel)return;
    const id=++this.probe,a=sel.v.info;
    const pitch=a.frameWidth/a.sourceWidth,i=Math.floor(sel.x/pitch),j=Math.floor(sel.y/pitch);
    const label=this.ui.reading;
    const text=()=>{
      const {site:s}=sel;
      const lines=['Pixel  '+i+' × '+j];
      if(s)lines.unshift(['AgX · pre-fix','Metallic silver','Dye cloud'][s.state]+'  /  '+(a.layers===1?'Ag':'RGB'[s.layer]),
        'Site  '+s.cell_x+' · '+s.cell_y,'Depth  '+s.z.toFixed(3)+' µm',
        'Size  '+[s.rx,s.ry,s.rz].map(n=>(2*n).toFixed(2)).join(' × ')+' µm',
        'log H  '+s.exposure.toFixed(2)+'   P '+(100*s.probability).toFixed(1)+'%',
        'D  '+s.density.toFixed(4)+'   ΔD '+s.delta.toFixed(4));
      return lines.join('\n');
    };
    label.hidden=false;label.textContent=text()+'\nMeasuring…';
    const region={x:(i+.5)*pitch,y:(j+.5)*pitch,width:1,height:1,pitch};
    try{
      const values=await Promise.all(this.visible().map(async v=>{
        if(!v.info||v.busy)return '';
        if(v.source){
          const ox=Math.floor((v.input.width-a.sourceWidth)/2);
          const oy=Math.floor((v.input.height-a.sourceHeight)/2);
          const rgb=v.input.getContext('2d').getImageData(ox+i,oy+j,1,1).data;
          const linear=x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
          return 'AB'[v.id]+' RGB  '+[...rgb.slice(0,3)].map(n=>linear(n/255).toFixed(4)).join('  ');
        }
        const img=await v.renderer.run(this.frame,v.settings,{region,linear:true,negative:this.negative});
        return 'AB'[v.id]+' RGB  '+Array.from(img.data.slice(0,3),n=>n.toFixed(4)).join('  ');
      }));
      if(id===this.probe)label.textContent=text()+'\n'+values.join('\n');
    }catch(e){if(id===this.probe)this.failed(e);}
  }

  requestSites(v,x,y,pitch,w,h){
    const a=v.info;
    if(v.busy||v.loading||v.failed)return;
    const need=reach(w,h,pitch,a.cell)+2*a.cell;
    let stride=1;
    const radius=Math.ceil(need*1.2/a.cell)*a.cell, budget=mobile()?116000:225000;
    while((2*radius/a.cell/stride+4)**2*a.layers>budget)stride*=2;
    if(this.cam.mode==='light'&&stride>1)return;
    const old=v.batch;
    if(old&&old.radius>=need+Math.max(Math.abs(old.x-x),Math.abs(old.y-y))&&old.stride<=stride)return;
    const opts={x,y,radius,stride}, rev=v.revision;
    v.loading=opts;
    this.progress();
    v.renderer.run(this.frame,v.settings,opts,'sites').then(batch=>{
      if(v.revision!==rev)return;
      if(!v.scope)v.scope=new Strata(v.volume,{
        onLost:()=>this.hooks.notice('Graphics context lost. Waiting for restoration.'),
        onRestored:()=>this.schedule(),onError:e=>this.failed(e)
      });
      v.scope.setBatch(batch);
      if(!v.batch)v.reveal=performance.now();
      v.batch=opts;v.count=batch.length/18;
      if(this.selection?.site&&this.selection.v===v){
        const idx=v.scope.findSite(this.selection.site);
        if(idx>=0){this.selection.site=v.scope.siteAt(idx);this.measure();}
      }
    }).catch(e=>{
      if(v.revision!==rev)return;
      v.failed=true;this.failed(e);
    }).finally(()=>{
      if(v.loading===opts)v.loading=null;
      this.progress();this.schedule();
    });
  }

  requestDetail(v,x,y,pitch,w,h){
    clearTimeout(v.regionTimer);
    if(v.busy)return;
    const c=this.cam,now=performance.now();
    const moving=!c.native&&(this.motion||now-this.lastGesture<100);
    // One in flight per pane. Always revisit the final camera, even if no
    // further pointer events arrive or the moving pass was already adequate.
    if(moving&&!this.motion)v.regionTimer=setTimeout(()=>this.schedule(),105);
    const needed=(c.native||c.pitch)&&!this.original&&v.alpha<1&&
      !(this.blend===1&&v.loading);
    const region=needed&&viewport(v,x,y,pitch,w,h,c.native,moving,mobile());
    const old=v.pending;
    if(old){
      if(!old.discarded&&(!needed||Math.abs(old.x-x)>old.width*old.pitch ||
         Math.abs(old.y-y)>old.height*old.pitch || region&&old.pitch>region.pitch*4)){
        old.discarded=true;v.renderer.discardViewport();
      }
      return;
    }
    if(!region)return;
    const key=JSON.stringify([c.native,region]);
    if(v.lastRegion===key)return;
    // Request the next tile before the visible area runs off the current
    // one. Waiting for the last covered pixel flashes the overview while
    // panning at high magnification or reversing a pinch.
    const guard=pitch*(v.renderer.backend==='WebAssembly'?1.10:1.19);
    if(moving&&v.details?.some(z=>z.pitch<=region.pitch*1.25&&covers(z,x,y,w*guard,h*guard)))return;
    const rev=v.revision,native=c.native;
    const start=async()=>{
      v.pending={...region};this.progress();
      try{
        const opts={region,viewport:!native,...this.options(v)};
        const img=await v.renderer.run(this.frame,v.settings,opts);
        if(rev!==v.revision||v.pending.discarded)return;
        const layer={...region,bitmap:surface(img),native};
        // Retain at most three views for reversing a pinch. Release the
        // evicted canvas immediately on memory-constrained browsers.
        v.details??=[];
        v.details.unshift(layer);
        if(v.details.length>3)v.details.pop().bitmap.width=1;
        v.lastRegion=key;
      }catch(e){
        if(rev===v.revision&&e.name!=='AbortError'){v.lastRegion=key;this.failed(e);}
      }finally{
        if(rev===v.revision)v.pending=false;
        this.progress();this.schedule();
      }
    };
    if(native)v.regionTimer=setTimeout(start,30);
    else start();
  }

  draw(now){
    const c=this.cam,pitch=this.pitch,alpha=this.blend;
    this.ui.views.classList.toggle('fitted',!c.pitch&&!c.native);
    if(!this.views[0].info)return;
    for(const v of this.visible()){
      const a=v.info;
      if(!a)continue;
      const w=v.el.clientWidth,h=v.el.clientHeight,t=a.layers*6;
      if(!w||!h)continue;
      const x=c.x*a.frameWidth,y=c.y*a.frameHeight;
      const setSize=(el,r)=>{
        const W=Math.round(w*r),H=Math.round(h*r);
        if(el.width!==W||el.height!==H){el.width=W;el.height=H;}
      };
      setSize(v.photo,ratio());
      const left=w/2-x/pitch,top=h/2-y/pitch,fw=a.frameWidth/pitch,fh=a.frameHeight/pitch;
      const need=reach(w,h,pitch,a.cell);
      const lightLimit=!v.source&&c.mode==='light'&&exceedsLightBudget(a,need);
      // Fetch grains before they become visible, without advancing the
      // blend or changing the point under the fingers.
      const approaching=pitch<this.cell*this.transition*1.2&&!c.native&&!this.original&&!this.negative&&c.mode!=='photo';
      if((alpha>0||approaching)&&!v.source&&!lightLimit)
        this.requestSites(v,x,y,Math.min(pitch,this.cell*this.transition),w,h);
      v.alpha=0;
      if(alpha>0&&!lightLimit&&v.batch&&!v.failed&&v.batch.radius>=need+Math.max(Math.abs(v.batch.x-x),Math.abs(v.batch.y-y))
        &&(c.mode!=='light'||v.batch.stride===1)){
        v.volume.hidden=false;
        setSize(v.volume,Math.min(ratio(),Math.sqrt((mobile()?1300000:3300000)/(w*h))));
        const selected=this.selection?.v===v?v.scope.findSite(this.selection.site):-1;
        try{
          const painted=v.scope.draw({...c,width:w,height:h,pitch,cell:a.cell,mono:a.layers===1,
            layer:a.layers===1?-1:c.layer,near:t*c.near/100,far:t*c.far/100,selected,center:[x,y,c.depth*t]});
          const reveal=reduced.matches?1:smooth(clamp((now-v.reveal)/155));
          if(painted)v.alpha=alpha*reveal;
          if(reveal<1)this.schedule();
        }catch(e){v.failed=true;this.failed(e);}
      }
      v.volume.style.opacity=String(v.alpha);
      if(v.alpha<1){
        const ctx=v.photo.getContext('2d');
        const r=ratio();
        ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,v.photo.width,v.photo.height);
        ctx.save();
        const l=c.native?Math.round(left*r):left*r,b=c.native?Math.round(top*r):top*r;
        ctx.beginPath();ctx.rect(l,b,fw*r,fh*r);ctx.clip();
        const orig=v.source?v.input:this.original&&this.views[0].input;
        if(orig){
          const d=orig.width-a.sourceWidth,e=orig.height-a.sourceHeight;
          const dx=fw*r/a.sourceWidth,dy=fh*r/a.sourceHeight;
          paint(ctx,orig,l-Math.floor(d/2)*dx,b-Math.floor(e/2)*dy,orig.width*dx,orig.height*dy);
        }else{
          // A tile is useful only while it covers the view. A stale patch
          // must never sit over Fit or obscure a more detailed sample.
          const z=(c.pitch||c.native)&&v.details?.find(z=>c.native?
            z.native&&covers(z,x,y,(v.photo.width-1)*z.pitch,(v.photo.height-1)*z.pitch):
            covers(z,x,y,w*pitch,h*pitch));
          if(z){
            const sx=w*r/2+(z.x-x-z.width*z.pitch/2)/pitch*r;
            const sy=h*r/2+(z.y-y-z.height*z.pitch/2)/pitch*r;
            if(c.native)ctx.drawImage(z.bitmap,Math.round(sx),Math.round(sy));
            else paint(ctx,z.bitmap,sx,sy,z.width*z.pitch/pitch*r,z.height*z.pitch/pitch*r);
          }else paint(ctx,v.image,l,b,fw*r,fh*r);
        }
        // Keep guides registered to the film gate and outside all exported pixels.
        if(this.grid){
          ctx.beginPath();
          for(const t of [1/3,2/3]){
            ctx.moveTo(l+t*fw*r,b);ctx.lineTo(l+t*fw*r,b+fh*r);
            ctx.moveTo(l,b+t*fh*r);ctx.lineTo(l+fw*r,b+t*fh*r);
          }
          ctx.lineWidth=2*r;ctx.strokeStyle='rgba(0,0,0,.36)';ctx.stroke();
          ctx.lineWidth=r;ctx.strokeStyle='rgba(255,255,255,.75)';ctx.stroke();
        }
        ctx.restore();
      }
      if(!v.source)this.requestDetail(v,x,y,pitch,w,h);
      const target=v.target,sel=this.selection;
      target.hidden=!sel||v.alpha>.4||this.original;
      if(!target.hidden){
        target.style.left=(w/2+(sel.x-x)/pitch)+'px';
        target.style.top=(h/2+(sel.y-y)/pitch)+'px';
      }
      const micro=v.alpha>.25;
      v.badge.hidden=!(this.pair||micro||this.original||c.native||this.negative||lightLimit||v.failed);
      const tag=this.pair?'AB'[v.id]+(this.original||v.source?'':'   ·   '+this.catalog.stocks[v.settings.stock].name):'';
      const caption=this.original||v.source?'Original':this.negative?'Negative':v.failed?'Photo only':lightLimit?'Zoom in for transmission':
        c.native?(v.pending?'1:1 · Resolving':'1:1'):micro?((c.mode==='light'?(c.scientific?'Absorption':'Transmission'):
          c.mode==='section'?'Cross-section':'Strata')+(v.batch.stride>1?' · '+v.batch.stride+'× subsample':'')):'';
      v.badge.textContent=[tag,caption].filter(Boolean).join('   ·   ');
      v.scale.hidden=!micro&&pitch>this.fitPitch()*.75;
      const extent=pitch*Math.min(104,w*.21),unit=10**Math.floor(Math.log10(extent));
      const scale=[5,2,1].find(n=>n*unit<=extent)*unit;
      v.scale.firstElementChild.style.width=(scale/pitch)+'px';
      v.scale.lastElementChild.textContent=scale>=1000?+(scale/1000).toPrecision(3)+' mm':+scale.toPrecision(3)+' µm';
    }
    this.mapView();this.hooks.drawn();
  }

  mapView(){
    const {navmap:nav,location}=this.ui,v=this.views[0],a=v.info;
    if(!a||!nav.clientWidth)return;
    const r=ratio(),W=nav.clientWidth,H=nav.clientHeight;
    const width=Math.round(W*r),height=Math.round(H*r);
    if(nav.width!==width)nav.width=width;
    if(nav.height!==height)nav.height=height;
    const ctx=nav.getContext('2d'),p=Math.max(a.frameWidth/W,a.frameHeight/H);
    const w=a.frameWidth/p,h=a.frameHeight/p,x=(W-w)/2,y=(H-h)/2;
    this.map={x,y,w,h};
    ctx.clearRect(0,0,width,height);
    ctx.save();ctx.scale(r,r);ctx.drawImage(v.image,x,y,w,h);
    const px=x+w*this.cam.x,py=y+h*this.cam.y;
    const dw=v.el.clientWidth*this.pitch/p,dh=v.el.clientHeight*this.pitch/p;
    ctx.beginPath();ctx.rect(x-1,y-1,w+2,h+2);ctx.clip();
    for(const [color,width] of [['#1119',3],['#ffbc71',1.3]]){
      ctx.strokeStyle=color;ctx.lineWidth=width;
      ctx.strokeRect(px-dw/2,py-dh/2,dw,dh);
      if(dw<14||dh<14){
        ctx.beginPath();ctx.arc(px,py,5,0,Math.PI*2);ctx.stroke();
      }
    }
    ctx.restore();
    if(location)location.textContent=(this.cam.x*a.frameWidth/1000).toFixed(3)+' × '+
      (this.cam.y*a.frameHeight/1000).toFixed(3)+' mm · '+this.pitch.toPrecision(3)+' µm/px';
  }
}
