// Draw immediately after Workspace.draw, while both WebGL drawing buffers
// are still valid. Only the visible film panes are recorded, never the page,
// the user's desktop, a microphone or photographs elsewhere in their roll.
const background='#101113', gold='#ffb463';
const stamp=()=>new Date().toISOString().slice(0,-1).replace(/[:.]/g,'-');
const MAX_BYTES=128*1024*1024;
const MAX_MS=120000;

function surface(rect,movie){
  const w=rect.width,h=rect.height;
  const mobile=matchMedia('(pointer:coarse)').matches;
  const long=movie?(mobile?1280:1920):4096,short=movie?(mobile?720:1080):4096;
  const scale=Math.min(devicePixelRatio||1,3,long/Math.max(w,h),short/Math.min(w,h),Math.sqrt(12000000/w/h));
  const canvas=document.createElement('canvas');
  // Many video encoders require both dimensions to be even.
  const size=n=>movie?Math.max(2,2*Math.round(n*scale/2)):Math.max(1,Math.round(n*scale));
  canvas.width=size(w);canvas.height=size(h);
  const ctx=canvas.getContext('2d',{alpha:false});
  if(!ctx)throw Error('Could not allocate a capture canvas.');
  return ctx;
}

function overlays(ctx,v,w,h,right){
  const compact=w<410,pad=compact?8:16,tall=compact?24:30;
  const inset=compact?8:12,space=w-2*pad;
  ctx.textBaseline='middle';
  ctx.lineWidth=1;
  const left=width=>right?w-pad-width:pad;
  const box=(top,width)=>{
    ctx.beginPath();
    if(ctx.roundRect)ctx.roundRect(left(width),top,width,tall,6);
    else ctx.rect(left(width),top,width,tall);
    ctx.fillStyle='#131416db';ctx.fill();
    ctx.strokeStyle='#ffffff22';ctx.stroke();
    ctx.fillStyle='#e9e8e6';
    return top+tall/2;
  };
  if(!v.badge.hidden&&space>2*inset+10){
    const text=v.badge.textContent;
    ctx.font='500 '+(compact?10:12)+'px system-ui, sans-serif';
    const width=Math.min(space,2*inset+ctx.measureText(text).width);
    const mid=box(pad,width);
    ctx.fillText(text,left(width)+inset,mid,space-2*inset);
  }
  if(!v.scale.hidden){
    // Use the workspace's own physical length and unit, including µm to mm.
    const length=parseFloat(v.scale.firstElementChild.style.width);
    const text=v.scale.lastElementChild.textContent;
    ctx.font=(compact?10:12)+'px monospace';
    const width=2*inset+length+10+ctx.measureText(text).width;
    if(length>0&&width<=space){
      const x=left(width)+inset,y=box(h-pad-tall,width);
      ctx.fillText(text,x+length+10,y);
      ctx.strokeStyle=gold;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+length,y);
      for(const edge of [x,x+length]){ctx.moveTo(edge,y-4);ctx.lineTo(edge,y+4);}
      ctx.stroke();
    }
  }
  if(!v.target.hidden){
    const x=parseFloat(v.target.style.left),y=parseFloat(v.target.style.top);
    ctx.strokeStyle=gold;ctx.lineWidth=1.5;ctx.beginPath();ctx.arc(x,y,9,0,2*Math.PI);ctx.stroke();
  }
}

function compose(ctx,rect,views,split){
  // A video keeps the initial encoder size even if the phone rotates or
  // Compare switches to a wipe. Fit the new area without cropping.
  const {width:W,height:H}=ctx.canvas;
  const scale=Math.min(W/rect.width,H/rect.height);
  ctx.fillStyle=background;ctx.fillRect(0,0,W,H);
  ctx.save();
  try{
    ctx.translate((W-rect.width*scale)/2,(H-rect.height*scale)/2);
    ctx.scale(scale,scale);
    if(views.length>1){ctx.fillStyle='#555';ctx.fillRect(0,0,rect.width,rect.height);}
    for(const v of views){
      const p=v.photo.getBoundingClientRect(),w=v.el.clientWidth,h=v.el.clientHeight;
      if(!w||!h)continue;
      ctx.save();
      try{
        ctx.translate(p.left-rect.left,p.top-rect.top);ctx.scale(p.width/w,p.height/h);
        ctx.beginPath();
        if(split===null)ctx.rect(0,0,w,h);
        else ctx.rect(v.id?w*split:0,0,w*(v.id?1-split:split),h);
        ctx.clip();
        ctx.fillStyle=background;ctx.fillRect(0,0,w,h);
        if(!v.info)continue;
        if(v.alpha<1)ctx.drawImage(v.photo,0,0,w,h);
        if(v.alpha>0){
          ctx.globalAlpha=v.alpha;ctx.drawImage(v.volume,0,0,w,h);ctx.globalAlpha=1;
        }
        overlays(ctx,v,w,h,split!==null&&v.id);
      }finally{ctx.restore();}
    }
    if(split!==null){
      ctx.fillStyle='#fffb';ctx.fillRect(rect.width*split-1,0,2,rect.height);
    }
  }finally{ctx.restore();}
}

function encoder(stream,rate){
  // The available containers and hardware encoders vary by OS and browser.
  for(const mimeType of ['video/mp4;codecs=avc1.4d0028','video/webm;codecs=vp8','video/mp4','video/webm','']){
    if(mimeType&&MediaRecorder.isTypeSupported&&!MediaRecorder.isTypeSupported(mimeType))continue;
    try{return new MediaRecorder(stream,{...(mimeType?{mimeType}:{}),videoBitsPerSecond:rate});}
    catch{/* Try the next container. */}
  }
  throw Error('This browser has no supported video encoder. Try a still image.');
}

export function recording({work,save,notice,onChange=()=>{}}){
  const stage=document.getElementById('views');
  let live=null,pending=false;
  function ready(){
    if(!work.visible().every(v=>v.info)||!stage.clientWidth||!stage.clientHeight){
      notice('Wait until the photograph is visible.');return false;
    }
    return true;
  }
  function still(){
    if(!pending&&ready()){pending=true;work.schedule();}
  }
  function finish(s,reason){
    if(live!==s)return;
    live=null;
    clearTimeout(s.limit);clearTimeout(s.tail);clearInterval(s.heartbeat);
    if(s.recorder.state!=='inactive')s.recorder.stop();
    for(const t of s.stream.getTracks())t.stop();
    onChange(false);
    if(reason)notice(reason);
  }
  function toggle(){
    if(live){finish(live);return;}
    if(!ready())return;
    if(!globalThis.MediaRecorder||!HTMLCanvasElement.prototype.captureStream){
      notice('Video capture is unavailable in this browser. Try a still image.');return;
    }
    let stream;
    try{
      const ctx=surface(stage.getBoundingClientRect(),true),c=ctx.canvas;
      stream=c.captureStream(30);
      const rate=Math.round(Math.min(9000000,Math.max(2000000,c.width*c.height*5)));
      const recorder=encoder(stream,rate);
      const s={stream,ctx,recorder,parts:[],bytes:0,painted:0};
      recorder.ondataavailable=e=>{
        if(!e.data.size)return;
        s.parts.push(e.data);s.bytes+=e.data.size;
        if(s.bytes>=MAX_BYTES)finish(s,'Recording stopped at the memory limit.');
      };
      recorder.onerror=()=>{
        s.error=true;finish(s);notice('Video encoding failed. Try a still image.');
      };
      recorder.onstop=()=>{
        finish(s);
        if(s.error)return;
        if(!s.parts.length||!s.painted){notice('No frames were captured. Try recording a longer clip.');return;}
        const type=(s.parts[0].type||recorder.mimeType).split(';')[0];
        save(new Blob(s.parts,{type}),'Silvercellar-Strata-'+stamp()+(type==='video/mp4'?'.mp4':'.webm'));
      };
      recorder.start(1000);
      live=s;
      // Preserve a pause on a static frame without rerunning the microscope.
      s.heartbeat=setInterval(()=>{
        if(s.painted&&performance.now()-s.painted>200)ctx.drawImage(c,0,0,1,1,0,0,1,1);
      },250);
      s.limit=setTimeout(()=>finish(s,'Recording stopped after two minutes.'),MAX_MS);
      onChange(true);work.schedule();
    }catch(e){
      if(live)finish(live);
      else if(stream)for(const t of stream.getTracks())t.stop();
      notice(e.message||'Video capture could not start.');
    }
  }
  function drawn(){
    if(!live&&!pending)return;
    try{
      const rect=stage.getBoundingClientRect();
      if(!rect.width||!rect.height)return;
      const views=work.visible();
      const split=work.pair&&document.getElementById('divider').offsetWidth?work.frame.split:null;
      if(pending){
        pending=false;
        const ctx=surface(rect,false);
        compose(ctx,rect,views,split);
        ctx.canvas.toBlob(blob=>{
          if(blob)save(blob,'Silvercellar-Strata-'+stamp()+'.png');
          else notice('Could not save a still image.');
        },'image/png');
      }
      if(live){
        // Bound copy cost during a fast drag. Always request the final pose.
        const now=performance.now(),remain=live.painted+31-now;
        clearTimeout(live.tail);
        if(live.painted&&remain>0){live.tail=setTimeout(()=>work.schedule(),remain);return;}
        compose(live.ctx,rect,views,split);
        live.painted=now;
      }
    }catch(e){
      pending=false;
      if(live){live.error=true;finish(live);}
      notice(e.message||'Could not capture the film view.');
    }
  }
  return {toggle,still,drawn,active:()=>!!live};
}
