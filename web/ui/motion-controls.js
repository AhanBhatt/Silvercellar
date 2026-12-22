// SPDX-License-Identifier: GPL-3.0-only
// The ruler, thumbnail strip and keys share the frame slider's pixel origin.
import {shotAt} from '../motion/timeline.js';
const art={
  down:'M5 9l7 7 7-7',
  open:'M2 18V5h7l2 3h11v10z M2 11h20',
  save:'M4 3h13l4 4v14H3V3zM8 3v6h8V3M7 21v-8h10v8',
  send:'M12 3v12m-5-7 5-5 5 5M4 13v7h16v-7',
  key:'M12 2l10 10-10 10L2 12z',
  film:'M3 4h18v16H3zM7 4v16m10-16v16M3 9h4m10 0h4M3 15h4m10 0h4',
  split:'M9 4H2v16h7m6-16h7v16h-7M12 2v20',
  original:'M2 12c4-10 16-10 20 0-4 10-16 10-20 0ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  zoom:'M16 16l6 6M19 10.5a8.5 8.5 0 1 1-17 0 8.5 8.5 0 1 1 17 0M7 10.5h7m-3.5-3.5v7',
  scope:'M10 2h5v11h-5z M12.5 13v2M7 5a8 8 0 0 0 4 15h6M4 22h16M15 17h6',
  prev:'M5 5v14M19 5 8 12l11 7Z',next:'M19 5v14M5 5l11 7-11 7Z',
  back:'M15 5l-7 7 7 7',forward:'M9 5l7 7-7 7',
  play:'M6 3l15 9-15 9Z',pause:'M6 4h4v16H6zM14 4h4v16h-4z',
  undo:'M9 5L3 11l6 6M4 11h10q7 0 7 8',redo:'M15 5l6 6-6 6M20 11H10q-7 0-7 8',
  reset:'M4 3v6h6M4 9a8.6 8.6 0 1 1 0 7',
  expand:'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6',
  close:'M5 5l14 14M5 19 19 5',
  audio:'M3 9h4l5-5v16l-5-5H3zM16 9l6 6m0-6-6 6',
  clip:'M2 9h20v12H2zM2 9V5l19-3 1 4-20 3M7 5l3 3m3-4 3 3m-6 6 5 2.5-5 2.5Z'
};
export function icon(name){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
  svg.setAttribute('class','moIcon');
  const path=document.createElementNS(svg.namespaceURI,'path');
  path.setAttribute('d',art[name]);svg.append(path);
  return svg;
}
export const node=(tag,text='',style='')=>{
  const el=document.createElement(tag);el.className=style;el.textContent=text;return el;
};
export function group(style,...items){
  const div=node('div','',style);div.append(...items);return div;
}
export function control(label,symbol,fn,style='',short=false){
  const b=node('button','','moButton '+style);
  b.type='button';b.title=label;b.setAttribute('aria-label',label);
  if(symbol)b.append(icon(symbol));
  if(!short)b.append(node('span',label));
  b.onclick=fn;return b;
}
export function stamp(seconds,ms=true){
  return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,Math.floor(seconds)%60]
    .map(n=>String(n).padStart(2,'0')).join(':')+
    (ms?'.'+String(Math.floor(seconds*1000)%1000).padStart(3,'0'):'');
}

export function timeline(seek){
  const track=node('input'),strip=node('canvas'),ticks=node('canvas');
  track.type='range';track.min=0;track.step=1;track.setAttribute('aria-label','Video frame');
  track.oninput=()=>seek(+track.value);
  strip.className='moFrames';ticks.className='moMarks';
  const ruler=group('moRuler'),cursor=group('moCursor');
  const root=group('moTimeline',ruler,group('moTrack',strip,ticks,cursor,track));
  let source,recipe,keyList,width=0;
  function paint(ctx,canvas,w,h){
    canvas.width=w;canvas.height=h;ctx.clearRect(0,0,w,h);
  }
  function render(){
    if(!source)return;
    const ratio=Math.min(2,devicePixelRatio||1);
    const w=Math.round(strip.clientWidth*ratio),h=Math.round(strip.clientHeight*ratio);
    if(!w||!h)return;
    const length=source.pts.length;
    width=w;
    const ctx=strip.getContext('2d');
    paint(ctx,strip,w,h);
    const thumbs=source.thumbs||[],count=Math.max(1,Math.round(w/h/1.72));
    const tmp=node('canvas');
    for(let j=0;thumbs.length&&j<count;j++){
      const pos=(j+.5)/count*(length-1);
      const t=thumbs.reduce((a,b)=>Math.abs(a.n-pos)<Math.abs(b.n-pos)?a:b);
      tmp.width=t.width;tmp.height=t.height;
      tmp.getContext('2d').putImageData(new ImageData(t.data,t.width,t.height),0,0);
      const scale=Math.max(h/tmp.height,(w/count)/tmp.width),sw=w/count/scale,sh=h/scale;
      ctx.drawImage(tmp,(tmp.width-sw)/2,(tmp.height-sh)/2,sw,sh,Math.round(j*w/count),0,Math.ceil(w/count)-1,h);
    }
    ruler.replaceChildren();
    const step=Math.min(length-1,8,Math.max(2,Math.floor(strip.clientWidth/100)));
    const duration=(source.pts[length-1]-source.pts[0])*source.timeBase;
    for(let j=0;j<=step;j++){
      const n=step?Math.round((length-1)*j/step):0;
      const seconds=(source.pts[n]-source.pts[0])*source.timeBase;
      const s=duration<step?seconds.toFixed(duration<step/10?3:1)+'s':
        stamp(seconds,false).slice(duration<3600?3:0);
      ruler.append(node('span',s));
    }
    marks();
  }
  function marks(){
    const h=strip.height,ctx=ticks.getContext('2d'),d=Math.min(2,devicePixelRatio||1);
    paint(ctx,ticks,width,h);
    const pos=n=>Math.round((width-1)*n/Math.max(1,source.pts.length-1));
    ctx.fillStyle='#e0e3ec';
    for(const i of source.cuts.slice(1))ctx.fillRect(pos(i)-d,0,2*d,h);
    ctx.fillStyle='#ffb463';ctx.strokeStyle='#181818';ctx.lineWidth=d;
    for(const [i] of recipe.keys){
      ctx.save();ctx.translate(Math.max(8*d,Math.min(width-8*d,pos(i))),h-9*d);
      ctx.rotate(Math.PI/4);ctx.fillRect(-5*d,-5*d,10*d,10*d);ctx.strokeRect(-5*d,-5*d,10*d,10*d);ctx.restore();
    }
    keyList=recipe.keys;
  }
  const resize=new ResizeObserver(render);resize.observe(strip);
  return {root,track,close:()=>resize.disconnect(),sync(clip,line,n){
    if(clip!==source){source=clip;recipe=line;render();}
    else if(line.keys!==keyList){recipe=line;marks();}
    track.max=clip.pts.length-1;track.value=n;
    track.setAttribute('aria-valuetext','Frame '+(n+1)+', shot '+(shotAt(clip.cuts,n)+1));
    cursor.style.left=(100*n/Math.max(1,clip.pts.length-1))+'%';
  }};
}
