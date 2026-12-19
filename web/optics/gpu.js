// SPDX-License-Identifier: GPL-3.0-only
// Input and output are sRGB. Filtering, the pupil, and added stray light use
// linear half-float intermediate textures. No scene or lens data leaves the worker.
const shader=`
@group(0) @binding(0) var lin:sampler;
@group(0) @binding(1) var a:texture_2d<f32>;
@group(0) @binding(2) var b:texture_2d<f32>;
@group(0) @binding(3) var c:texture_2d<f32>;
@group(0) @binding(4) var<uniform> k:array<vec4f,320>;
@group(0) @binding(5) var dst:texture_storage_2d<rgba16float,write>;
@group(0) @binding(6) var enc:texture_storage_2d<rgba8unorm,write>;
@group(0) @binding(7) var ghost2:texture_2d<f32>;
@group(0) @binding(8) var ghost3:texture_2d<f32>;
fn sampleA(uv:vec2f)->vec3f {return textureSampleLevel(a,lin,uv,0.).rgb;}
fn store(q:vec2u,v:vec3f){textureStore(dst,q,vec4f(v,1));}
fn field(uv:vec2f,size:vec2f)->vec2f{return (uv-.5)*size*2./length(size);}
// OpenCV BORDER_REFLECT_101 turns at the centers of the first and last
// pixels. A mirror-repeat sampler turns half a pixel farther out.
fn reflect101(pos:vec2f,dims:vec2f)->vec2f{
 let limit=max(dims-1.,vec2f(1.));
 let period=2.*limit;
 let q=pos-period*floor(pos/period);
 return min(limit-abs(q-limit),dims-1.);
}
fn refractRGB(pos:vec2f,dims:vec2f)->vec3f{
 // Use float interpolation at high-contrast boundaries. Hardware samplers
 // may quantize the fractional address, producing visible dark-edge errors.
 let p=reflect101(pos,dims);
 let lo=vec2i(floor(p));
 let hi=min(lo+1,vec2i(dims)-1);
 let f=fract(p);
 return mix(mix(textureLoad(a,lo,0).rgb,textureLoad(a,vec2i(hi.x,lo.y),0).rgb,f.x),
            mix(textureLoad(a,vec2i(lo.x,hi.y),0).rgb,textureLoad(a,hi,0).rgb,f.x),f.y);
}
@compute @workgroup_size(8,8)
fn glass(@builtin(global_invocation_id) id:vec3u){
 let q=id.xy;let size=textureDimensions(dst);
 if(any(q>=size)){return;}
 let dims=vec2f(size);
 if(k[0].x==0.&&k[0].y==0.){store(q,sampleA((vec2f(q)+.5)/dims));return;}
 let center=(dims-1.)*.5;
 let diff=vec2f(q)-center;
 let r2=4.*dot(diff,diff)/dot(dims,dims);
 let scale=1.+k[0].x*r2;
 let d=2.*k[0].y/length(dims);
 let base=refractRGB(center+diff*scale,dims);
 if(d==0.){store(q,base);return;}
 store(q,vec3f(refractRGB(center+diff*(scale+d),dims).r,base.g,
               refractRGB(center+diff*(scale-d),dims).b));
}
fn inverseZ(uv:vec2f)->f32{return max(.05,textureSampleLevel(b,lin,uv,0.).x*2.);}
@compute @workgroup_size(8,8)
fn pupil(@builtin(global_invocation_id) id:vec3u){
 let q=id.xy;let size=textureDimensions(dst);
 if(any(q>=size)){return;}
 let dims=vec2f(size);
 let uv=(vec2f(q)+.5)/dims;
 let xy=field(uv,dims);
 let z=inverseZ(uv);
 let radius=min(k[0].z*abs(1.-z),.15*min(dims.x,dims.y));
 var sum=sampleA(uv);var mass=1.;
 for(var i=0u;i<48u;i++){
   let ray=k[i+8u].xy;
   let pos=uv+(ray-k[0].w*dot(xy,ray)*xy)*radius/dims;
   let weight=clamp(1.-(inverseZ(pos)-z)/(.55*z),0.,1.);
   sum+=sampleA(pos)*weight;mass+=weight;
 }
 store(q,sum/mass);
}
fn kernelSample(uv:vec2f,dims:vec2f)->vec3f {
 // The native horizontal streak uses reflected boundaries. Other kernels
 // intentionally repeat the last texel beyond the image.
 if(k[1].w>0.){return sampleA((reflect101(uv*dims-.5,dims)+.5)/dims);}
 return sampleA(uv);
}
@compute @workgroup_size(8,8)
fn convolve(@builtin(global_invocation_id) id:vec3u){
 let q=id.xy;let size=textureDimensions(dst);if(any(q>=size)){return;}
 let uv=(vec2f(q)+.5)/vec2f(size);
 var sum=sampleA(uv)*k[1].x;
 for(var i=0u;i<u32(k[1].y);i++){
    let tap=k[i+8u];
    sum+=tap.z*(kernelSample(uv+tap.xy,vec2f(size))+kernelSample(uv-tap.xy,vec2f(size)));
 }
 store(q,sum);
}
@compute @workgroup_size(8,8)
fn falloff(@builtin(global_invocation_id) id:vec3u){
 let q=id.xy;let size=textureDimensions(dst);if(any(q>=size)){return;}
 let uv=(vec2f(q)+.5)/vec2f(size);let r=field(uv,vec2f(size));
 let r2=dot(r,r);
 let v=mix(sampleA(uv),textureSampleLevel(b,lin,uv,0.).rgb,r2);
 store(q,v*exp2(-k[1].z*r2));
}
@compute @workgroup_size(8,8)
fn lights(@builtin(global_invocation_id) id:vec3u){
 let q=id.xy;let size=textureDimensions(dst);if(any(q>=size)){return;}
 let uv=(vec2f(q)+.5)/vec2f(size);
 if(all(size==textureDimensions(a))){store(q,max(vec3f(0),sampleA(uv)-.72));return;}
 // Area averaging before the threshold prevents a subpixel light from
 // vanishing or dominating the veil when the camera frame exceeds 1024 px.
 let ratio=vec2f(textureDimensions(a))/vec2f(size);
 let start=vec2f(q)*ratio;
 let end=min(vec2f(textureDimensions(a)),vec2f(q+1u)*ratio);
 var v=vec3f(0);
 for(var y=u32(start.y);f32(y)<end.y;y++){
   for(var x=u32(start.x);f32(x)<end.x;x++){
     let p=vec2f(f32(x),f32(y));
     let overlap=min(p+1.,end)-max(p,start);
     v+=textureLoad(a,vec2u(x,y),0).rgb*(overlap.x*overlap.y);
   }
 }
 store(q,max(vec3f(0),v/(ratio.x*ratio.y)-.72));
}
@compute @workgroup_size(8,8)
fn reflection(@builtin(global_invocation_id) id:vec3u){
 let q=id.xy;let size=textureDimensions(dst);if(any(q>=size)){return;}
 let dims=vec2f(size);
 let center=(dims-1.)*.5;
 let pos=center+(vec2f(q)-center)/k[3].x;
 // Bilinear blend to black at each projected image edge, before diffusion.
 let f=clamp(min(pos+1.,dims-pos),vec2f(0),vec2f(1));
 store(q,sampleA((pos+.5)/dims)*f.x*f.y);
}
@compute @workgroup_size(8,8)
fn veil(@builtin(global_invocation_id) id:vec3u){
 let q=id.xy;let size=textureDimensions(dst);if(any(q>=size)){return;}
 let uv=(vec2f(q)+.5)/vec2f(size);
 let ghost=sampleA(uv)*vec3f(.74,.93,1)+textureSampleLevel(ghost2,lin,uv,0.).rgb*vec3f(1,.51,.32)
           +textureSampleLevel(ghost3,lin,uv,0.).rgb*vec3f(.53,1,.69);
 let halo=textureSampleLevel(b,lin,uv,0.).rgb;
 let streak=textureSampleLevel(c,lin,uv,0.).rgb;
 store(q,k[2].y*ghost+(halo+streak*vec3f(.18,.28,.5)*k[2].z)*(k[2].x+.3*k[2].z));
}
@compute @workgroup_size(8,8)
fn finish(@builtin(global_invocation_id) id:vec3u){
 let q=id.xy;let size=textureDimensions(enc);if(any(q>=size)){return;}
 let uv=(vec2f(q)+.5)/vec2f(size);
 var v=sampleA(uv);
 if(k[2].w>0.){v+=textureSampleLevel(b,lin,uv,0.).rgb;}
 let outRgb=select(1.055*pow(max(vec3f(0),v),vec3f(1./2.4))-.055,12.92*v,v<=vec3f(.0031308));
 textureStore(enc,q,vec4f(outRgb,1));
}
`;
const cache=new WeakMap();
async function pipelines(device){
 const module=device.createShaderModule({label:'Silvercellar optics',code:shader});
 const info=await module.getCompilationInfo();
 const error=info.messages.find(m=>m.type==='error');
 if(error)throw Error(error.lineNum+': '+error.message);
 return Object.fromEntries(await Promise.all(['glass','pupil','convolve','falloff','lights','reflection','veil','finish'].map(
   async entryPoint=>[entryPoint,await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint}})])));
}
function taps(p,axis,sigma,size){
 // Paired Gaussian taps. The 2.4× streak needs 312 pairs out to 4 sigma.
 const n=Math.min(624,Math.max(1,Math.floor(Math.round(8*sigma+1)/2)));
 const count=Math.ceil(n/2);
 let mass=1;
 for(let i=0;i<count;i++){
   const d=2*i+1;
   const l=Math.exp(-.5*(d/sigma)**2),h=d>=n?0:Math.exp(-.5*((d+1)/sigma)**2);
   const j=4*(i+8);
   p[j+axis]=(d+h/(l+h))/size;
   p[j+2]=l+h;mass+=2*(l+h);
 }
 p[4]=1/mass;p[5]=count;
 for(let i=0;i<count;i++)p[4*(8+i)+2]/=mass;
}
export async function applyGPU(image,p,depth,device,cancel){
 if(!cache.has(device))cache.set(device,pipelines(device));
 const shaders=await cache.get(device);
 const {width:w,height:h}=image;
 const resources=[],pool=[];
 const tu=GPUTextureUsage,bu=GPUBufferUsage;
 const own=v=>{resources.push(v);return v;};
 const linear=device.createSampler({magFilter:'linear',minFilter:'linear'});
 device.pushErrorScope('out-of-memory');device.pushErrorScope('validation');
 try{
   const make=(width=w,height=h,format='rgba16float',usage=tu.TEXTURE_BINDING|tu.STORAGE_BINDING)=>
     own(device.createTexture({size:[width,height],format,usage}));
   const upload=(pic,x,y,fmt,bpp)=>{
      const t=make(x,y,fmt,tu.COPY_DST|tu.TEXTURE_BINDING);
      device.queue.writeTexture({texture:t},pic,{bytesPerRow:x*bpp},[x,y]);return t;
   };
   const take=(x=w,y=h)=>{
     const i=pool.findIndex(t=>t.width===x&&t.height===y);
     return i<0?make(x,y):pool.splice(i,1)[0];
   };
   const encoder=device.createCommandEncoder();
   const params=()=>{
      const u=new Float32Array(320*4);
      u.set([p.distortion,p.ca,500*p.amount*p.f*p.f/(p.n*(1000*p.focus-p.f)*p.pitch),p.swirl,0,0,p.vig,0,p.flare,p.ghost,p.ratio-1]);
      return u;
   };
   function stage(name,src,target,v=params(),sampler=linear){
     const f=shaders[name],uniform=own(device.createBuffer({size:v.byteLength,usage:bu.UNIFORM|bu.COPY_DST}));
     device.queue.writeBuffer(uniform,0,v);
     const entries=[{binding:0,resource:sampler},...src.map((t,i)=>({binding:i<3?i+1:i+4,resource:t.createView()})),
       ...(name==='lights'?[]:[{binding:4,resource:{buffer:uniform}}]),{binding:name==='finish'?6:5,resource:target.createView()}];
     const bind=device.createBindGroup({layout:f.getBindGroupLayout(0),entries});
     const pass=encoder.beginComputePass();
     pass.setPipeline(f);pass.setBindGroup(0,bind);
     pass.dispatchWorkgroups(Math.ceil(target.width/8),Math.ceil(target.height/8));pass.end();
     return target;
   }
   function blur(input,sx,sy=sx,reflect=false){
     if(sx<.16&&sy<.16)return input;
     const x=params(),y=params();
     x[7]=y[7]=Number(reflect);
     taps(x,0,Math.max(.16,sx),input.width);taps(y,1,Math.max(.16,sy),input.height);
     const mid=stage('convolve',[input],take(input.width,input.height),x);
     const end=stage('convolve',[mid],take(input.width,input.height),y);
     pool.push(mid);return end;
   }
   const camera=upload(image.data,w,h,'rgba8unorm-srgb',4);
   let base=stage('glass',[camera],take());
   if(p.amount){
     const z=upload(depth.data,depth.w,depth.h,'r8unorm',1);
     const v=params();
     for(let i=0;i<48;i++){
       const angle=i*2.399963229728653,sector=Math.PI/p.blades;
       let r=Math.sqrt((i+.5)/48);
       if(p.blades>=3)r*=Math.cos(sector)/Math.cos((angle+sector)%(2*sector)-sector);
       v.set([r*Math.cos(angle)/p.ratio,r*Math.sin(angle)],4*(8+i));
     }
     const old=base;base=stage('pupil',[old,z],take(),v);pool.push(old);
   }
   const lo=blur(base,Math.min(96,p.soft*.45)),hi=blur(base,Math.min(96,p.soft*1.6));
   const final=stage('falloff',[lo,hi],take());
   pool.push(...new Set([base,lo,hi]));
   const v=params();
   let stray=final;
   if(p.flare||p.ghost||p.ratio!==1){
     const sc=Math.min(1,1024/Math.max(w,h)),x=Math.max(1,Math.round(w*sc)),y=Math.max(1,Math.round(h*sc));
     const hot=stage('lights',[final],take(x,y));
     const halo=p.flare||p.ratio!==1?blur(hot,22):hot;
     const streak=p.ratio===1?halo:blur(hot,65*p.ratio,1,true);
     const ghosts=[-.67,-.31,.45].map(scale=>{
       if(!p.ghost)return hot;
       const ghost=params();ghost[12]=scale;
       const warped=stage('reflection',[hot],take(x,y),ghost);
       const result=blur(warped,5+9*Math.abs(scale));
       pool.push(warped);
       return result;
     });
     stray=stage('veil',[ghosts[0],halo,streak,ghosts[1],ghosts[2]],take(x,y));v[11]=1;
   }
   const dest=stage('finish',[final,stray],make(w,h,'rgba8unorm',tu.STORAGE_BINDING|tu.COPY_SRC),v);
   const stride=Math.ceil(w/64)*256;
   const read=own(device.createBuffer({size:stride*h,usage:bu.COPY_DST|bu.MAP_READ}));
   encoder.copyTextureToBuffer({texture:dest},{buffer:read,bytesPerRow:stride},[w,h]);
   device.queue.submit([encoder.finish()]);
   await read.mapAsync(GPUMapMode.READ);
   if(cancel?.())throw new DOMException('Canceled','AbortError');
   const src=new Uint8Array(read.getMappedRange()),data=new Uint8ClampedArray(w*h*4);
   for(let y=0;y<h;y++)data.set(src.subarray(y*stride,y*stride+4*w),4*w*y);
   read.unmap();
   return {data,width:w,height:h};
 }finally{
   for(const t of resources)t.destroy();
   const validation=await device.popErrorScope(),memory=await device.popErrorScope();
   if(validation||memory)throw Error(validation?.message||memory.message);
 }
}
