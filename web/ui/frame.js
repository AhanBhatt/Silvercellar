// Single-frame archive. Keep original bytes separate from the bounded JSON header.
// A portable recipe never includes the source, masks or seed.
const magic='SILVERFRAME1',limit=8*1024*1024;
const check=value=>{if(!value)throw new Error('Invalid or unsupported Silverframe file.');};
const number=(v,lo=0,hi=1)=>Number.isFinite(v)&&v>=lo&&v<=hi;
const point=v=>Array.isArray(v)&&v.length===2&&v.every(n=>number(n));
const brush=s=>number(s.radius,.0001,1)&&number(s.feather);
function validate(camera,masks){
  const c=camera;
  check(number(c.x)&&number(c.y)&&number(c.depth)&&number(c.pitch,0,1e6)&&(!c.pitch||c.pitch>=.001));
  check(['photo','auto','grains','light','section'].includes(c.mode));
  check(Array.isArray(c.rotation)&&c.rotation.length===9&&c.rotation.every(n=>number(n,-1.001,1.001)));
  check(typeof c.pan==='boolean'&&typeof c.native==='boolean'&&typeof c.scientific==='boolean');
  check([-1,0,1,2].includes(c.layer));
  for(const key of ['near','far','gap','slice','lightAngle','aperture','focus','exposure']){
    const input=document.getElementById('micro-'+key);
    check(number(c[key],+input.min,+input.max));
  }
  check(Array.isArray(masks)&&masks.length<=128);
  for(const m of masks){
    check(['Frame','Gradient','Radial','Brush','Luminosity','Subject','Sky','Skin'].includes(m.kind));
    check(brush(m)&&point(m.a)&&point(m.b)&&number(m.tone)&&number(m.protect)&&number(m.opacity));
    check(typeof m.enabled==='boolean'&&typeof m.invert==='boolean');
    check(m.print===undefined||typeof m.print==='boolean');
    if(m.prediction!==undefined)check(m.kind==='Subject'&&typeof m.prediction==='string'&&m.prediction.length===546136&&atob(m.prediction).length===409600);
    check(number(m.ev,-4,4)&&number(m.warmth,-1)&&number(m.saturation,-1));
    check(Array.isArray(m.strokes));
    for(const s of m.strokes)check(brush(s)&&typeof s.erase==='boolean'&&Array.isArray(s.points)&&
      s.points.length%2===0&&s.points.every(n=>number(n)));
  }
}
export async function fileDigest(blob){
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()));
  return Array.from(hash,n=>n.toString(16).padStart(2,'0')).join('');
}
export function pack(frame,work,library,handoff){
  const preset=s=>({silvercellar:2,film:library.stocks[s.stock].key,settings:s});
  const {blob,name,masks,second}=frame;
  validate(work.cam,masks);
  const meta={name,original:blob.name||name+'.jpg',mime:blob.type,bytes:blob.size,a:preset(frame.settings),
    b:preset(frame.b),aOriginal:frame.aOriginal,bOriginal:frame.bOriginal,split:frame.split,camera:work.cam,pair:work.pair,layout:work.layout,active:work.pair?work.active:0,masks,
    negativeScan:frame.negativeScan,depthMap:frame.depthMap?{w:frame.depthMap.w,h:frame.depthMap.h,data:Array.from(frame.depthMap.data)}:null};
  if(second)meta.second={name:second.name||'second',bytes:second.size,mime:second.type};
  if(handoff)meta.handoff=handoff;
  const bytes=new TextEncoder().encode(JSON.stringify(meta));
  if(bytes.length>limit)throw new Error('The mask paths exceed the 8 MiB project header limit.');
  const header=new DataView(new ArrayBuffer(4));
  header.setUint32(0,bytes.length);
  return new Blob([magic,header,bytes,blob,...(second?[second]:[])],{type:'application/octet-stream'});
}
export async function unpack(file,parseRecipe){
  check(await file.slice(0,12).text()===magic);
  const len=new DataView(await file.slice(12,16).arrayBuffer()).getUint32(0);
  check(len<=limit&&len+16<file.size);
  const m=JSON.parse(await file.slice(16,16+len).text());
  const second=m.second;
  if(second)check(typeof second.name==='string'&&typeof second.mime==='string'&&second.mime.length<160&&
    Number.isSafeInteger(second.bytes)&&second.bytes>0);
  check(Number.isSafeInteger(m.bytes)&&m.bytes>0&&m.bytes===file.size-16-len-(second?.bytes||0)&&
    typeof m.name==='string'&&typeof m.original==='string');
  check(typeof m.mime==='string'&&m.mime.length<160&&typeof m.pair==='boolean');
  // Older paired frames have only the divider position. Reopen it in Split.
  const layout=m.layout===undefined?(m.pair?'split':'single'):m.layout;
  check(m.pair?layout==='split'||layout==='compare':layout==='single');
  // Archives saved before the active pane was recorded reopen on side A.
  const active=m.active===undefined?0:m.active;
  // Legacy files always contain a second development. Their B remains visible.
  const aOriginal=m.aOriginal===undefined?false:m.aOriginal;
  const bOriginal=m.bOriginal===undefined?false:m.bOriginal;
  const split=m.split===undefined?.5:m.split;
  check(typeof aOriginal==='boolean'&&typeof bOriginal==='boolean'&&number(split));
  check(active===0||(m.pair&&!bOriginal&&active===1));
  validate(m.camera,m.masks);
  if(m.negativeScan!=null)check((await import('./invert.js')).validInversion(m.negativeScan));
  let depthMap=null;
  if(m.depthMap){
    const {w,h,data}=m.depthMap;
    check(Number.isInteger(w)&&w>0&&w<=768&&Number.isInteger(h)&&h>0&&h<=768);
    check(Array.isArray(data)&&data.length===w*h&&data.every(n=>Number.isInteger(n)&&n>=0&&n<256));
    depthMap={w,h,data:new Uint8Array(data),id:crypto.randomUUID()};
  }
  const seed=m.a.settings.seed;
  check(Number.isInteger(seed)&&number(seed,0,0x7fffffff));
  const a={...parseRecipe(m.a),seed},b={...parseRecipe(m.b),seed};
  check(a.format===b.format);
  const end=16+len+m.bytes;
  const blob=new File([file.slice(16+len,end)],m.original,{type:m.mime});
  const extra=second?new File([file.slice(end)],second.name,{type:second.mime}):null;
  if(m.handoff){
    check(/^[a-f0-9]{64}$/.test(m.handoff.output)&&m.handoff.source===await fileDigest(blob));
    if(extra)check(m.handoff.second===await fileDigest(extra));
  }
  return {blob,second:extra,handoff:m.handoff,a,b,depthMap,name:m.name,masks:m.masks,negativeScan:m.negativeScan??null,camera:m.camera,layout,active,aOriginal,bOriginal,split};
}
