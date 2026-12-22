// SPDX-License-Identifier: GPL-3.0-only
// The frame domain, interpolation, shot test and independent emulsion seeds
// mirror silvercellar/{motion,video,motion_color}.py.
export const fields={
  exposure:['Exposure',-5,5],wb:['White balance',-1,1],push:['Push / pull',-3,3],
  halation:['Halation',0,3],grain:['Grain',0,3],contrast:['Scan contrast',.4,1.8],
  balance:['Print balance',-1,1]
};
export const curves=['Rec. 709','Linear 709','sRGB','PQ / Rec. 2020','HLG / Rec. 2020',
  'S-Log3 / S-Gamut3.Cine','LogC3 / ARRI Wide Gamut 3'];
export const fresh=base=>({base,keys:[],input_curve:-1,output_curve:0,codec:0,meter:0,audio:true});

export function frameSeed(seed,n){
  let x=(seed+Math.imul(0x9e3779b9,n))>>>0;
  x=Math.imul(x^(x>>>16),0x7feb352d);
  x=Math.imul(x^(x>>>15),0x846ca68b);
  return (x^(x>>>16))>>>0;
}
export function at({base,keys},n){
  const hi=keys.findIndex(([k])=>k>n);
  if(hi<0)return keys.at(-1)?.[1]??base;
  const [a,left]=keys[hi-1]??[0,base],[b,right]=keys[hi];
  if(n===a)return left;
  const t=(n-a)/(b-a),s={...left};
  for(const field in fields)s[field]=left[field]*(1-t)+right[field]*t;
  return s;
}
export function setKey(line,n,grade){
  line.keys=line.keys.filter(([k])=>k!==n);
  if(grade)line.keys.push([n,grade]);
  line.keys.sort((a,b)=>a[0]-b[0]);
}
export function record(clip,line,frame,split=false){
  return {path:clip.name,digest:clip.digest,frame,destination:'',...(split?{split:true}:{}),
    timeline:{...line,base:JSON.stringify(line.base),keys:line.keys.map(([i,s])=>[i,JSON.stringify(s)])}};
}
export function parseProject(project,library){
  const {digest,frame,timeline:q}=project;
  const validate=ok=>{if(!ok)throw Error('Invalid Motion project or unsupported settings.');};
  validate(project.split===undefined||typeof project.split==='boolean');
  validate(typeof digest==='string'&&/^[a-f0-9]{64}$/.test(digest)&&Number.isSafeInteger(frame)&&frame>=0);
  validate(Array.isArray(q?.keys)&&Number.isInteger(q.input_curve)&&q.input_curve>=-1&&q.input_curve<curves.length&&
    [0,3,4].includes(q.output_curve)&&[0,1,2,3,4].includes(q.codec)&&[0,1,2].includes(q.meter)&&typeof q.audio==='boolean');
  const grade=raw=>{
    const s=JSON.parse(raw);
    validate(Number.isInteger(s.stock)&&library.stocks[s.stock]&&Number.isInteger(s.seed)&&typeof s.paper==='boolean');
    for(const [k,[,min,max]] of Object.entries(fields))
      validate(Number.isFinite(s[k])&&s[k]>=min&&s[k]<=max);
    for(const k of Object.keys(s)){
      if(!Object.hasOwn(library.defaults,k)||(!['stock','paper','seed'].includes(k)&&
         !Object.hasOwn(fields,k)&&JSON.stringify(s[k])!==JSON.stringify(library.defaults[k]))){
        throw Error('This project uses an extra desktop setting ('+k+'). Open it in Windows Motion.');
      }
    }
    return {...library.defaults,...s};
  };
  let last=-1;
  const keys=q.keys.map(([i,s])=>{
    validate(Number.isSafeInteger(i)&&i>last);
    last=i;return [i,grade(s)];
  });
  return {base:grade(q.base),keys,input_curve:q.input_curve,output_curve:q.output_curve,
    codec:q.codec,meter:q.meter,audio:q.audio};
}

export function signature(linear){
  const values=new Float32Array(linear.length),hist=new Float64Array(48);
  for(let i=0;i<linear.length;i++){
    const x=linear[i];
    const y=values[i]=Math.max(0,Math.min(1,x<.018?4.5*x:1.099*x**.45-.099));
    hist[(i%3)*16+Math.floor(y*15)]++;
  }
  return {values,hist};
}
export function cut(a,b){
  const x=a.values,y=b.values,n=x.length;
  let pixel=0,hist=0;
  for(let i=0;i<n;i++)pixel+=Math.abs(x[i]-y[i]);
  for(let i=0;i<48;i++)hist+=Math.abs(a.hist[i]-b.hist[i]);
  hist/=2*n;pixel/=n;
  const strong=(pixel>.135&&hist>.45)||(pixel>.39&&hist>.24);
  if(!strong&&(pixel<.09||hist<.30))return false;
  let l=0,r=0,ll=0,rr=0,lr=0;
  for(let i=0;i<n;i+=3){
    const u=(x[i]+x[i+1]+x[i+2])/3,v=(y[i]+y[i+1]+y[i+2])/3;
    l+=u;r+=v;ll+=u*u;rr+=v*v;lr+=u*v;
  }
  const power=Math.sqrt(Math.max(0,ll-l*l*3/n)*Math.max(0,rr-r*r*3/n));
  return power*3/n<1e-5?strong:(lr-l*r*3/n)/power<(strong?.96:.60);
}
export function indexShot(scan,linear,ev){
  const {meters,cuts,last,before}=scan,i=meters.length,s=signature(linear);
  if(last&&cut(last,s)){
    if(before&&cuts.at(-1)===i-1&&!cut(before,s))cuts.pop();
    else cuts.push(i);
  }
  scan.before=last;scan.last=s;meters.push(ev);
}
export function shotLevels({meters,cuts}){
  return cuts.map((i,j)=>{
    const m=meters.slice(i,cuts[j+1]).sort((a,b)=>a-b);
    return (m[(m.length-1)>>1]+m[m.length>>1])/2;
  });
}
export function shotAt(cuts,n){
  let a=0,b=cuts.length;
  while(b-a>1){
    const mid=(a+b)>>1;
    if(cuts[mid]<=n)a=mid;else b=mid;
  }
  return a;
}
