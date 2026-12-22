// SPDX-License-Identifier: GPL-3.0-only
// CPU analogue of silvercellar/strata_gl_cpu.py. Project each site's bounds,
// trace its analytic support and accumulate in linear light. Picking shares
// exactly the same site buffer, camera, slab tests and lobe intersections.
import {core,cut,STRIDE,siteAt} from './geometry.js';
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const kernel=x=>Math.max(0,1-x*x);
const cdf=x=>{const t=clamp(x,-1,1);return .5+t*(.75-.25*t*t);};
const scientific=[[1,.15,.075],[.052,.86,.44],[.115,.36,1]];
const optical=[[.054,.57,.77],[.89,.083,.32],[1,.59,.09]];
const paper=[.0039,.0055,.009],highlight=[1.5,.7,.17];

function integrate(span,qx,qy,qz,fx,fy,fz,r,rz,c,s,phase,rough){
  if(!cut(span,qx,fx,-r,r)||!cut(span,qy,fy,-r,r)||!cut(span,qz,fz,-1.8*rz,1.8*rz))return 0;
  const axial=Math.abs(fz)>.9999999,step=(span[1]-span[0])/24;
  let total=0;
  for(let k=0;k<24;k++){
    const t=span[0]+(k+.5)*step,x=(qx+t*fx)/r,y=(qy+t*fy)/r;
    const a=x*c+y*s,b=y*c-x*s;
    const dz=.20*rough*(a+Math.sin(4*a+phase)*Math.sin(3*b))*rz;
    const h=(1+.18*rough*Math.cos(4*b+phase))*rz;
    const area=kernel(x)*kernel(y);
    if(axial)return area*Math.abs(cdf((qz+span[1]*fz-dz)/h)-cdf((qz+span[0]*fz-dz)/h));
    total+=.75*area*kernel((qz+t*fz-dz)/h)/h;
  }
  return total*step;
}

function focus(image,w,h,v,sx,sy){
  const out=image.slice(),cap=v.pitch*15,slope=Math.tan(Math.asin(v.aperture/1.5));
  for(let i=0;i<image.length;i+=6)image[i+5]=image[i+3]?Math.min(1,Math.abs(image[i+5]/image[i+3]-v.focus)*slope/cap):0;
  for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i+=6){
    let sum=1;
    for(let j=0;j<28;j++){
      const d=(j+.5)/28,theta=Math.PI/6+j*2.39996323;
      const px=clamp(x+Math.cos(theta)*d*cap/sx,0,w-1),py=clamp(y-Math.sin(theta)*d*cap/sy,0,h-1);
      const a=Math.floor(px),b=Math.floor(py),u=px-a,t=py-b,n=(a+b*w)*6;
      const row=b+1<h?6*w:0,next=a+1<w?6:0;
      const sample=k=>(image[n+k]*(1-u)+image[n+next+k]*u)*(1-t)+(image[n+row+k]*(1-u)+image[n+row+next+k]*u)*t;
      const r=Math.max(image[i+5],sample(5)),z=clamp((d-.79*r)/(.05+.21*r));
      const weight=(1-z*z*(3-2*z))*Math.min(1,20*r)*Math.min(1.75,2*d/(.05+r));
      if(weight>0){for(let k=0;k<3;k++)out[i+k]+=sample(k)*weight;sum+=weight;}
    }
    for(let k=0;k<3;k++)out[i+k]/=sum;
  }
  return out;
}
export function raster(ctx,v,data,seeds){
  const {width,height,rotation,mode,prism,center,near,far,mono,scientific:science}=v;
  const [ux,uy,uz,vx,vy,vz,fx,fy,fz]=rotation;
  const light=mode===2,slab=mode===1?Math.min(v.slice/2,prism):prism;
  const halfW=width*v.pitch/2,halfH=height*v.pitch/2;
  const sites=[];
  let work=0;
  for(let p=0;p<data.length;p+=STRIDE){
    if((v.layer>=0&&data[p+8]!==v.layer)||(!data[p+9]&&(light||!v.halide))||(light&&data[p+12]<=0))continue;
    const a=siteAt(data,seeds,p/STRIDE,v.cell);
    const dx=a.x-center[0],dy=a.y-center[1],dz=a.z-center[2]+(1-a.layer)*v.gap;
    const x=dx*ux+dy*uy+dz*uz,y=dx*vx+dy*vy+dz*vz;
    const ext=(a.state===0?1.42:1.19)*Math.max(a.rx,a.ry,a.rz);
    const rx=light?(Math.abs(ux)+Math.abs(uy))*a.radius+Math.abs(uz)*a.rz*1.8:ext;
    const ry=light?(Math.abs(vx)+Math.abs(vy))*a.radius+Math.abs(vz)*a.rz*1.8:ext;
    if(Math.abs(x)>halfW+rx||Math.abs(y)>halfH+ry||Math.abs(dx)>prism+(light?a.radius:ext)||Math.abs(dy)>slab+(light?a.radius:ext))continue;
    const band=mono?0:(2-a.layer)*6,lo=Math.max(band,near),hi=Math.min(band+6,far);
    if(hi<=lo)continue;
    work+=(Math.min(x+rx,halfW)-Math.max(x-rx,-halfW))*(Math.min(y+ry,halfH)-Math.max(y-ry,-halfH))/(v.pitch*v.pitch);
    sites.push({a,x,y,dx,dy,dz,rx,ry,lo,hi});
  }
  // Same 600k ray budget as desktop, independent of canvas device scale.
  const scale=Math.min(1,Math.sqrt(600000/Math.max(width*height,work)));
  const w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));
  const sx=2*halfW/w,sy=2*halfH/h,span=[0,0],face=[0,0,0,0,0];
  const pixels=new Float32Array(w*h*6);
  const phi=v.lightAngle*Math.PI/180,lx=.84*Math.cos(phi),ly=.84*Math.sin(phi);
  for(const {a,x,y,dx,dy,dz,rx,ry,lo,hi} of sites){
    const left=Math.max(0,Math.ceil((x-rx)/sx+w/2-.5)),right=Math.min(w,Math.ceil((x+rx)/sx+w/2-.5));
    const top=Math.max(0,Math.ceil((y-ry)/sy+h/2-.5)),bottom=Math.min(h,Math.ceil((y+ry)/sy+h/2-.5));
    const c=Math.cos(a.angle),s=Math.sin(a.angle),phase=(a.seed&255)*.02454369261;
    const marked=a.index===v.selected,state=a.state,axisX=(c*fx+s*fy)/a.rx,axisY=(c*fy-s*fx)/a.ry,axisZ=fz/a.rz;
    const norm=Math.hypot(axisX,axisY,axisZ);
    const tint=!state?[1,.74,.34]:state===1&&!science?[.46,.51,.55]:mono?[.77,.9,1]:(science?scientific:optical)[a.layer];
    for(let j=top;j<bottom;j++)for(let i=left;i<right;i++){
      const u=(i+.5-w/2)*sx-x,t=(j+.5-h/2)*sy-y,n=6*(j*w+i);
      const qx=u*ux+t*vx,qy=u*uy+t*vy,qz=u*uz+t*vz;
      span[0]=-1e6;span[1]=1e6;
      if(!cut(span,qz+a.z,fz,lo,hi)||!cut(span,qx+dx,fx,-prism,prism)||!cut(span,qy+dy,fy,-slab,slab))continue;
      if(light){
        const mass=integrate(span,qx,qy,qz,fx,fy,fz,a.radius,a.rz,c,s,phase,a.rough);
        for(let k=0;k<3;k++)if(state===1||a.layer===k)pixels[n+k]+=a.density*mass;
        if(marked)pixels[n+3]+=mass;
        continue;
      }
      face[3]=0;face[4]=-1e6;
      const ox=(c*qx+s*qy)/a.rx,oy=(c*qy-s*qx)/a.ry,oz=qz/a.rz;
      const entry=core(span,state,ox,oy,oz,axisX,axisY,axisZ,phase,a.rough,face);
      if(!Number.isFinite(entry))continue;
      const path=clamp((face[4]-entry)*norm,0,2.35),depth=fx*dx+fy*dy+fz*dz+entry;
      const X=c*face[0]/a.rx-s*face[1]/a.ry,Y=s*face[0]/a.rx+c*face[1]/a.ry,Z=face[2]/a.rz;
      const len=Math.max(1e-8,Math.hypot(X,Y,Z));
      const nx=(X*ux+Y*uy+Z*uz)/len,ny=(X*vx+Y*vy+Z*vz)/len,nz=(X*fx+Y*fy+Z*fz)/len;
      const rim=(1-clamp(-nz))**2,diffuse=clamp(nx*lx+ny*ly-.54*nz),edge=Math.exp(-8*clamp(face[3]));
      const mid=-(ox*axisX+oy*axisY+oz*axisZ)/(norm*norm);
      const px=ox+mid*axisX,py=oy+mid*axisY,pz=oz+mid*axisZ;
      const grain=Math.sin(3.5*px+phase)*Math.sin(4.5*py-phase+1.8*pz),fleck=Math.sin(8*px-4*py+phase)*Math.cos(7*py+3.1*pz);
      let tau=(!state?.53:state===1?3.8:.24+Math.min(.88,a.density*5))*path*(state===2?.26+.58*path:1);
      if(marked)tau+=.65+edge*3;
      const weight=Math.min(tau,1)*2**clamp(-8*depth/(18+2*v.gap),-9,8);
      let level=(.28+.74*diffuse+.36*rim)*(1+a.rough*(.14*grain+.08*fleck))*(1-.68*clamp(.5+depth/(22+2*v.gap)));
      if(!science&&state===1)level*=.26+.33*diffuse;
      if(state===2){
        const fiber=clamp((a.ry/v.pitch-3)/15)*(.52*grain+.86*Math.sin(grain*12+fleck*18+a.angle)*Math.cos(fleck*7-grain*12));
        tau*=Math.exp(.61*fiber);level*=Math.exp(.45*fiber);
      }
      const shine=(state===2?.03:.48)*Math.max(0,-.329*nx-.389*ny-.861*nz)**30,mark=marked?.30+edge*.68:0;
      for(let k=0;k<3;k++)pixels[n+k]+=((1-mark)*(tint[k]*level+shine)+highlight[k]*mark)*weight;
      pixels[n+3]+=weight;pixels[n+4]+=tau;pixels[n+5]+=depth*weight;
    }
  }
  for(let n=0;n<pixels.length;n+=6){
    const transmission=Math.exp(-pixels[n+4]),mark=Math.min(.54,.87*pixels[n+3]);
    for(let k=0;k<3;k++){
      if(light){
        const t=10**(-pixels[n+k]);
        pixels[n+k]=(science?1-t:t)*(1-mark)+[1,.41,.029][k]*mark;
      }else pixels[n+k]=paper[k]*transmission+pixels[n+k]*(1-transmission)*2**v.exposure/Math.max(1e-6,pixels[n+3]);
    }
  }
  const rgb=v.aperture?focus(pixels,w,h,v,sx,sy):pixels;
  const img=new ImageData(w,h);
  for(let i=0,j=0;i<rgb.length;i+=6){
    for(let k=0;k<3;k++){
      const a=clamp(rgb[i+k]);
      img.data[j++]=255*(a<.0031308?12.92*a:1.055*a**(1/2.4)-.055);
    }
    img.data[j++]=255;
  }
  ctx.canvas.width=w;ctx.canvas.height=h;
  ctx.putImageData(img,0,0);
  return true;
}
