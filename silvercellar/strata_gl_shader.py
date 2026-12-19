"""GLSL 3.30. All geometry is in micrometres. Embedded for offline frozen builds."""

_UNIFORMS = """
uniform vec3 rightAxis, downAxis, forward, center;
uniform vec2 screen, zClip;
uniform float pitch, gap, slab;
uniform int mode, scientific, selected, mono;

// Four vertices per instance frame the grain's true orthographic projection.
// Rays through this rectangle intersect the 3D grain in the fragment stage.
"""

VERTEX = "#version 330 core\n" + _UNIFORMS + """
layout(location=0) in vec4 xyz_rx;
layout(location=1) in vec4 ry_rz_angle_rough;
layout(location=2) in ivec2 layer_state;
layout(location=3) in vec4 energy;
layout(location=4) in uint hash;
layout(location=5) in float radius;
uniform int layerFilter, halide;
flat out vec3 geometry, record, axisX;
flat out vec4 material;
flat out ivec3 flags;
out vec2 xy;

void main(){
    int layer=layer_state.x, state=layer_state.y;
    vec3 point=xyz_rx.xyz-center;
    vec3 r=vec3(xyz_rx.w, ry_rz_angle_rough.xy);
    bool light=mode==2;
    float z=xyz_rx.z;
    float h=light ? r.z*1.8 : r.z*1.19;
    float c=cos(ry_rz_angle_rough.z), s=sin(ry_rz_angle_rough.z);
    vec3 X=vec3(c,s,0.), Y=vec3(-s,c,0.);
    vec3 start=point;
    start.z+=float(1-layer)*gap;
    gl_Position=vec4(3.,3.,0.,1.);
    if((layerFilter>=0 && layer!=layerFilter) ||
       (state==0 && (light || halide==0)) || z+h<zClip.x || z-h>zClip.y ||
       (mode==1 && abs(point.y)>slab+1.19*max(r.x,r.y))) return;

    vec2 P=vec2(dot(start,rightAxis),dot(start,downAxis));
    vec2 ext;
    if(light){
        vec3 box=vec3(radius,radius,h);
        ext=vec2(dot(box,abs(rightAxis)),dot(box,abs(downAxis)));
    }else{
        vec2 ux=vec2(dot(rightAxis,X),dot(downAxis,X))*r.x;
        vec2 uy=vec2(dot(rightAxis,Y),dot(downAxis,Y))*r.y;
        vec2 uz=vec2(rightAxis.z,downAxis.z)*r.z;
        ext=1.19*sqrt(ux*ux+uy*uy+uz*uz);
    }
    if(any(greaterThan(abs(P),.5*pitch*screen+ext))) return;
    xy=ext*(2.*vec2(gl_VertexID&1,gl_VertexID>>1)-1.);
    gl_Position=vec4(2.*(P+xy)/pitch/screen*vec2(1.,-1.),0.,1.);
    geometry=r;
    axisX=X;
    // Relative coordinates avoid rounding when inspecting a large sheet.
    record=vec3(point.y, z, dot(forward,start));
    material=vec4(ry_rz_angle_rough.w, energy.z, radius, float(hash & 255u)*.02454369261);
    flags=ivec3(layer,state,gl_InstanceID==selected ? 1 : 0);
}
"""

FRAGMENT = "#version 330 core\n" + _UNIFORMS + """
flat in vec3 geometry, record, axisX;
flat in vec4 material;
flat in ivec3 flags;
in vec2 xy;
layout(location=0) out vec4 radiance;
layout(location=1) out vec4 medium;

float sq(float t){return t*t;}
float kernel(float x){return max(1.-x*x,0.);}
float cdf(float p){float t=clamp(p,-1.,1.);return .5+t*(.75-.25*t*t);}

// Intersect the incident ray with one interval in physical film space.
bool cut(inout vec2 span, float p, float d, vec2 bounds){
    if(abs(d)<1e-7) return p>=bounds.x && p<=bounds.y;
    vec2 t=(bounds-p)/d;
    span=vec2(max(span.x,min(t.x,t.y)),min(span.y,max(t.x,t.y)));
    return span.y>span.x;
}

vec2 cloudZ(vec2 uv){
    float s=dot(uv,axisX.xy), t=dot(uv,vec2(-axisX.y,axisX.x));
    float dz=.20*material.x*(s+sin(4.*s+material.w)*sin(3.*t));
    float h=1.+.18*material.x*cos(4.*t+material.w);
    return geometry.z*vec2(dz,h);
}

float mass(vec3 q){
    vec2 uv=q.xy/material.z;
    vec2 d=cloudZ(uv);
    return .75*kernel(uv.x)*kernel(uv.y)*kernel((q.z-d.x)/d.y)/d.y;
}

float density(vec3 q,vec2 span){
    float r=material.z;
    if(!cut(span,q.x,forward.x,vec2(-r,r)) ||
       !cut(span,q.y,forward.y,vec2(-r,r)) ||
       !cut(span,q.z,forward.z,vec2(-1.8,1.8)*geometry.z)) return 0.;
    if(abs(forward.z)>.9999999){
        vec2 uv=q.xy/r, z=cloudZ(uv);
        vec2 u=(q.z+span*forward.z-z.x)/z.y;
        return kernel(uv.x)*kernel(uv.y)*abs(cdf(u.y)-cdf(u.x));
    }
    // Eight-point Gauss-Legendre on the compact support. Integrate the
    // warped, unit-mass depth profile instead of scaling by 1/cos(theta).
    vec3 m=q+forward*(.5*(span.x+span.y));
    float h=.5*(span.y-span.x);
    vec3 v=h*forward;
    return h*(.362683783*(mass(m+.183434642*v)+mass(m-.183434642*v))+
              .313706646*(mass(m+.525532410*v)+mass(m-.525532410*v))+
              .222381034*(mass(m+.796666477*v)+mass(m-.796666477*v))+
              .101228536*(mass(m+.960289856*v)+mass(m-.960289856*v)));
}

vec3 spectrum(){
    if(flags.y==0) return vec3(1.0,.74,.34);
    if(flags.y==1 && scientific==0) return vec3(.46,.51,.55);
    if(mono!=0) return vec3(.77,.9,1.);
    if(scientific!=0) return flags.x==0 ? vec3(1.,.15,.075)
                              : flags.x==1 ? vec3(.052,.86,.44) : vec3(.115,.36,1.);
    return flags.x==0 ? vec3(.03,.58,.72)
          : flags.x==1 ? vec3(.90,.076,.335) : vec3(1.,.609,.082);
}

// Stable angular deviations in crystal coordinates. Both front and back
// roots have the same radius along the viewing chord at the closest point.
float boundary(vec3 p,float phase,float rough,int state){
    float a=sin(3.5*p.x+phase)*sin(4.5*p.y-phase+1.8*p.z);
    float b=sin(8.*p.x-4.*p.y+phase)*cos(7.*p.y+3.1*p.z);
    return .948+rough*((state==1 ? .141 : .105)*a+.062*b);
}

void main(){
    vec3 q=rightAxis*xy.x+downAxis*xy.y;
    vec2 limits=vec2(-1.e6,1.e6);
    vec2 band=vec2(0.,6.)+6.*float(mono!=0 ? 0 : 2-flags.x);
    vec2 clip=vec2(max(band.x,zClip.x),min(band.y,zClip.y));
    if(clip.y<=clip.x || !cut(limits,q.z+record.y,forward.z,clip) ||
       (mode==1 && !cut(limits,q.y+record.x,forward.y,vec2(-slab,slab)))) discard;
    bool marked=flags.z!=0;
    int state=flags.y;
    if(mode==2){
        float m=density(q,limits);
        if(m<=0.) discard;
        vec3 optical=(flags.x==0 ? vec3(1.,0.,0.) :
                      flags.x==1 ? vec3(0.,1.,0.) : vec3(0.,0.,1.));
        if(state==1) optical=vec3(1.);
        radiance=vec4(optical*material.y*m,marked ? m : 0.);
        medium=vec4(0.);
        return;
    }
    vec3 Y=vec3(-axisX.y,axisX.x,0.);
    mat3 local=transpose(mat3(axisX,Y,vec3(0.,0.,1.)));
    vec3 inv=1./geometry;
    vec3 o=(local*q)*inv, d=(local*forward)*inv;
    float dt=inversesqrt(dot(d,d));
    vec3 D=d*dt;
    float t=-dot(o,D);
    vec3 p=o+t*D;
    float dist2=dot(p,p);
    if(dist2>1.4161) discard;
    float phase=material.w, rough=material.x;
    float r=boundary(p,phase,rough,state);
    if(state==0){
        // Six-sided tabular crystals with a cut bevel.
        vec3 h=abs(p);
        float edge=max(.8660254*h.x+.5*h.y,h.y);
        r=.966-.16*edge+.095*sqrt(dist2)+.018*rough*sin(7.*p.x+phase);
    }
    float h2=r*r-dist2;
    if(h2<=0.) discard;
    float h=sqrt(h2);
    float a=max(limits.x,(t-h)*dt), b=min(limits.y,(t+h)*dt);
    if(b<=a) discard;

    vec3 point=o+a*d;
    vec3 n=normalize(transpose(local)*(point*inv));
    vec3 N=vec3(dot(n,rightAxis),dot(n,downAxis),-dot(n,forward));
    bool sliced=a==limits.x;
    if(sliced){
        vec3 hit=abs(q+forward*a+vec3(0.,record.x,record.y));
        vec3 face=mode==1 && abs(hit.y-slab)<.0001 ?
             vec3(0.,1.,0.) : vec3(0.,0.,1.);
        if(dot(face,forward)>0.) face=-face;
        N=vec3(dot(face,rightAxis),dot(face,downAxis),-dot(face,forward));
    }

    float px=min(geometry.x,geometry.y)/pitch;
    // Band-limit the microstructure to the projected image scale.
    float detail=smoothstep(3.,24.,px);
    vec3 f=point*vec3(12.,11.,7.)+phase;
    vec3 bumps=sin(f+sin(f.zxy+2.*phase))*cos(f.yzx);
    float fine=dot(sin(f*3.7+2.*bumps),cos(f.zxy*4.1));
    float fibre=sin(1.5*f.x+sin(f.y*1.8+phase))*sin(f.z+.9*f.y);
    float textureWeight=rough*detail;
    N=normalize(N+textureWeight*(state==1?.45:.23)*bumps);
    if(state==0&&!sliced){
        // A broad, nearly planar top catches the key differently from its edge.
        vec3 flatNormal=normalize(mix(N,normalize(round(N*2.2)),.76));
        N=mix(N,flatNormal,detail);
    }
    float facing=clamp(N.z,0.,1.);
    vec3 key=normalize(vec3(-.58,-.68,.54));
    float diffuse=max(0.,dot(N,key));
    float back=max(0.,dot(N,vec3(.48,.54,-.69)));
    float rim=sq(1.-facing);
    float path=min((b-a)/dt,2.35);
    float tau=state==0?.44:state==1?3.2:.78+min(2.,material.y*6.);
    tau*=path*(1.+textureWeight*(.14*fibre+.06*fine));
    float depth=record.z+a;
    float field=clamp(.5+depth/(25.+2.*gap),0.,1.);
    float vignette=1.-.53*field;
    vec3 tint=spectrum();
    vec3 reflected=tint*(.28+diffuse*.74+rim*.36+back*.23);
    reflected*=1.+textureWeight*(.22*fibre+.075*fine);
    float shine=pow(max(dot(N,normalize(key+vec3(0.,0.,1.))),0.),state==1?23.:36.);
    float edgeHalo=exp(-14.*(1.-sqrt(dist2)/r));
    if(state==1){
        if(scientific==0)reflected*=.26+.33*diffuse;
        reflected+=tint*(.25*rim+.12*abs(fibre)*textureWeight);
    }else if(state==2){
        // Dye clouds are soft absorbing pigment, without shiny boundaries.
        reflected=mix(reflected,tint,.17);
        tau*=.37+.45*path;
    }else{
        reflected+=vec3(.38,.33,.24)*edgeHalo;
    }
    reflected+=vec3(1.,.945,.89)*shine*(state==0?.77:state==1?.54:.11);
    reflected*=vignette;
    if(sliced)reflected+=tint*.2;
    if(marked){
        reflected=mix(reflected,vec3(1.5,.70,.17),.30+edgeHalo*.68);
        tau+=.65+edgeHalo*3.;
    }
    // Weighted blended order-independent transparency, log transmittance.
    float weight=min(1.,tau)*exp2(clamp(-depth*8./(18.+2.*gap),-9.,8.));
    radiance=vec4(reflected*weight,weight);
    medium=vec4(tau,field*weight,marked?1.:0.,0.);
}
"""

QUAD = """#version 330 core
out vec2 uv;
void main(){
    uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
    gl_Position=vec4(uv*2.-1.,0.,1.);
}
"""

COMPOSITE = """#version 330 core
uniform sampler2D lightTex,mediumTex;
uniform int mode,scientific;
in vec2 uv;
out vec4 final;
vec3 srgb(vec3 v){
    v=clamp(v,0.,1.);
    return mix(v*12.92,1.055*pow(v,vec3(1./2.4))-.055,step(.0031308,v));
}
void main(){
    vec4 l=texture(lightTex,uv);
    if(mode==2){
        vec3 T=exp(-2.302585093*l.rgb);
        vec3 color=scientific==0?T:1.-T;
        if(l.a>0.)color=mix(color,vec3(1.,.41,.029),min(.54,l.a*.87));
        final=vec4(srgb(color),1.);
        return;
    }
    vec4 m=texture(mediumTex,uv);
    vec3 field=vec3(.0029,.0041,.0068)*(1.33-.85*dot(uv-.5,uv-.5));
    float T=exp(-m.r);
    vec3 front=l.rgb/max(.000001,l.a);
    vec3 color=field*T+front*(1.-T);
    final=vec4(srgb(color),1.);
}
"""
