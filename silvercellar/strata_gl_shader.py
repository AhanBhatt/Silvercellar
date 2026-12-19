"""GLSL 3.30. All geometry is in micrometres. Embedded for offline frozen builds."""

_UNIFORMS = """
uniform vec3 rightAxis, downAxis, forward, center;
uniform vec2 screen, zClip;
uniform float pitch, gap, slab, prism;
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
layout(location=6) in ivec2 cell;
uniform vec2 originCell, originFraction;
uniform float cellSize;
uniform int layerFilter, halide;
flat out vec3 geometry, axisX;
flat out vec4 material, record;
flat out ivec3 flags;
out vec2 xy;

void main(){
    int layer=layer_state.x, state=layer_state.y;
    vec3 point=xyz_rx.xyz-center;
    if(cellSize>0.){
        vec2 fraction=(vec2(hash & 255u,(hash>>8u) & 255u)+.5)/256.;
        point.xy=(vec2(cell)-originCell+(fraction-originFraction))*cellSize;
    }
    vec3 r=vec3(xyz_rx.w, ry_rz_angle_rough.xy);
    bool light=mode==2;
    float z=xyz_rx.z;
    float h=light ? r.z*1.8 : r.z*1.19;
    float c=cos(ry_rz_angle_rough.z), s=sin(ry_rz_angle_rough.z);
    vec3 X=vec3(c,s,0.), Y=vec3(-s,c,0.);
    vec3 start=point;
    start.z+=float(1-layer)*gap;
    gl_Position=vec4(3.,3.,0.,1.);
    float support=light ? radius : 1.19*max(r.x,r.y);
    if(prism>0. && max(abs(point.x),abs(point.y))>prism+support)return;
    if((layerFilter>=0 && layer!=layerFilter) ||
       (state==0 && (light || halide==0)) || (light && energy.z<=0.) || z+h<zClip.x || z-h>zClip.y ||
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
        // A plate has flat faces. Its XY extrema also occur at both Z caps.
        ext=state==0 ? sqrt(ux*ux+uy*uy)+abs(uz) : 1.19*sqrt(ux*ux+uy*uy+uz*uz);
    }
    if(any(greaterThan(abs(P),.5*pitch*screen+ext))) return;
    xy=ext*(2.*vec2(gl_VertexID&1,gl_VertexID>>1)-1.);
    gl_Position=vec4(2.*(P+xy)/pitch/screen*vec2(1.,-1.),0.,1.);
    geometry=r;
    axisX=X;
    // Relative coordinates avoid rounding when inspecting a large sheet.
    record=vec4(point.xy, z, dot(forward,start));
    material=vec4(ry_rz_angle_rough.w, energy.z, radius, float(hash & 255u)*.02454369261);
    flags=ivec3(layer,state,gl_InstanceID==selected ? 1 : 0);
}
"""

FRAGMENT = "#version 330 core\n" + _UNIFORMS + """
uniform vec3 illumination;
uniform float lamp;
uniform int focusEnabled;
flat in vec3 geometry, axisX;
flat in vec4 material, record;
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
    // Midpoint integration on the clipped support. Equally spaced samples
    // resolve the compact parabola's derivative breaks near its two ends.
    float stepSize=(span.y-span.x)/24.;
    vec3 start=q+forward*(span.x+.5*stepSize), delta=forward*stepSize;
    float total=0.;
    for(int i=0;i<24;i++)total+=mass(start+float(i)*delta);
    return total*stepSize;
}

vec3 spectrum(){
    if(flags.y==0) return vec3(1.0,.74,.34);
    if(flags.y==1 && scientific==0) return vec3(.46,.51,.55);
    if(mono!=0) return vec3(.77,.9,1.);
    if(scientific!=0) return flags.x==0 ? vec3(1.,.15,.075)
                              : flags.x==1 ? vec3(.052,.86,.44) : vec3(.115,.36,1.);
    return flags.x==0 ? vec3(.054,.57,.77)
          : flags.x==1 ? vec3(.89,.083,.32) : vec3(1.,.59,.09);
}

// One core and a spiral of overlapping lobes in grain-local coordinates.
// These surfaces are fixed to the grain as the observer orbits. All distances
// are in units of the corresponding radius, before applying anisotropic scale.
bool aggregate(vec3 p,vec3 D,float t,float dt,vec2 limits,
               out vec2 hit,out vec3 normal,out float edge){
    float phase=material.w, rough=material.x;
    hit=vec2(1.e6,-1.e6);
    edge=0.;
    for(int i=-1;i<9;i++){
        vec3 offset=vec3(0.);
        float r=.91-.19*rough;
        if(i>=0){
            float k=float(i);
            float angle=k*2.39996323+phase;
            float z=(k-4.)*.217+.085*sin(k*4.+phase);
            float side=sqrt(1.-z*z);
            offset=vec3(side*cos(angle),side*sin(angle),z)*(.28+.28*rough);
            r=.535+.077*sin(k*4.58+phase*3.);
        }
        vec3 rel=offset-p;
        float mid=dot(rel,D);
        vec3 closest=rel-mid*D;
        float disc=r*r-dot(closest,closest);
        if(disc<=0.)continue;
        float h=sqrt(disc);
        vec2 bounds=(t+mid+vec2(-h,h))*dt;
        vec2 part=vec2(max(limits.x,bounds.x),min(limits.y,bounds.y));
        if(part.y<=part.x)continue;
        if(part.x<hit.x){
            normal=-(closest+D*h)/r;
            hit.x=part.x;
        }
        hit.y=max(hit.y,part.y);
        edge=max(edge,h/r);
    }
    return hit.y>hit.x;
}

// Halide is a thin hexagonal plate. Clip four parallel plane pairs, including
// the two basal faces. With the inverse scale its top and side remain distinct.
bool plate(vec3 o,vec3 d,inout vec2 hit,out vec3 normal,out float edge){
    const vec3 planes[4]=vec3[4](vec3(0.,0.,1.),vec3(0.,1.,0.),
                vec3(.8660254,.5,0.),vec3(.8660254,-.5,0.));
    normal=vec3(0.,0.,1.);
    edge=1.;
    for(int i=0;i<4;i++){
        vec3 n=planes[i];
        float b=i==0?1.:.8660254;
        float den=dot(d,n);
        float before=hit.x;
        if(!cut(hit,dot(o,n),den,vec2(-b,b)))return false;
        if(hit.x>before)normal=-sign(den)*n;
    }
    vec3 p=o+hit.x*d;
    for(int i=1;i<4;i++)edge=min(edge,1.-abs(dot(p,planes[i]))/.8660254);
    return true;
}

// Trilinear value noise on the actual surface. Hash only the local lattice,
// never screen coordinates or time. No secondary point population is made.
vec4 lattice(uvec4 h){
    h^=h>>16u;
    h*=0x7feb352du;
    h^=h>>15u;
    h*=0x846ca68bu;
    h^=h>>16u;
    return vec4(h)*(2./4294967296.)-1.;
}
float structure(vec3 x){
    uvec3 g=uvec3(ivec3(floor(x)));
    vec3 t=fract(x);
    t=t*t*(3.-2.*t);
    uvec4 k=g.x+g.y*173u+g.z*5191u+uvec4(0u,1u,173u,174u);
    vec4 n=mix(lattice(k),lattice(k+5191u),t.z);
    return mix(mix(n.x,n.y,t.x),mix(n.z,n.w,t.x),t.y);
}

void main(){
    vec3 q=rightAxis*xy.x+downAxis*xy.y;
    vec2 limits=vec2(-1.e6,1.e6);
    vec2 band=vec2(0.,6.)+6.*float(mono!=0 ? 0 : 2-flags.x);
    vec2 clip=vec2(max(band.x,zClip.x),min(band.y,zClip.y));
    float yLimit=mode==1 ? (prism>0. ? min(prism,slab) : slab) : prism;
    if(clip.y<=clip.x || !cut(limits,q.z+record.z,forward.z,clip) ||
       (prism>0. && !cut(limits,q.x+record.x,forward.x,vec2(-prism,prism))) ||
       ((mode==1 || prism>0.) && !cut(limits,q.y+record.y,forward.y,vec2(-yLimit,yLimit)))) discard;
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
    if(dist2>(state==0 ? 2.001 : 1.4161)) discard;
    float phase=material.w, rough=material.x;
    vec2 hit=limits;
    vec3 normal;
    float edge;
    if(state==0){
        if(!plate(o,d,hit,normal,edge))discard;
    }else if(!aggregate(p,D,t,dt,limits,hit,normal,edge))discard;
    float a=hit.x,b=hit.y;
    vec3 point=o+a*d;
    vec3 n=normalize(transpose(local)*(normal*inv));
    vec3 N=vec3(dot(n,rightAxis),dot(n,downAxis),-dot(n,forward));
    bool sliced=a==limits.x;
    if(sliced){
        vec3 hit=abs(q+forward*a+record.xyz);
        vec3 face=prism>0. && abs(hit.x-prism)<.0001 ? vec3(1.,0.,0.) :
             (mode==1 || prism>0.) && abs(hit.y-yLimit)<.0001 ?
             vec3(0.,1.,0.) : vec3(0.,0.,1.);
        if(dot(face,forward)>0.) face=-face;
        N=vec3(dot(face,rightAxis),dot(face,downAxis),-dot(face,forward));
    }

    float px=min(geometry.x,geometry.y)/pitch;
    // Grain-local texture. Fade the small structures before they alias.
    float detail=smoothstep(3.,18.,px), fine=smoothstep(14.,56.,px);
    vec3 f=point+vec3(phase,.73*phase,-.11*phase);
    float ridge=structure(f*4.);
    float cluster=structure(.87*ridge+f*11.);
    float pore=structure(f*39.+cluster);
    float textureWeight=rough*detail;
    float fibre=detail*(ridge+.64*cluster+fine*.58*pore);
    vec3 bumps=sin(f*17.+cluster*2.)*cos(f.yzx*13.+ridge);
    N=normalize(N+textureWeight*(state==1?.52:state==2?.21:.07)*bumps);
    float facing=clamp(N.z,0.,1.);
    vec3 key=normalize(illumination);
    float diffuse=max(0.,dot(N,key));
    float rim=sq(1.-facing);
    float path=min((b-a)/dt,2.35);
    float depth=record.w+a;
    float field=clamp(.5+depth/(22.+2.*gap),0.,1.);
    vec3 tint=spectrum();
    float shine=pow(max(dot(N,normalize(key+vec3(0.,0.,1.))),0.),state==1?19.:37.);
    float edgeHalo=exp(-8.*max(edge,0.));
    float tau;
    vec3 reflected;
    if(state==1){
        // The side-lit silver aggregate has a dark body with bright facets.
        tau=3.8*path;
        float metal=scientific==0?.33:1.;
        reflected=tint*(metal*(.13+diffuse*.70)+.37*rim);
        reflected*=exp(.54*fibre);
        reflected+=vec3(.9,.96,1.)*(.69*shine+.14*rim*abs(pore)*fine);
    }else if(state==2){
        // Optical depth and subsurface illumination soften the cloud edge.
        float pigment=.24+min(.88,material.y*5.);
        tau=path*(.26+.58*path)*pigment*exp(.61*fibre);
        float scatter=exp(-.87*path);
        float wrap=.5+.5*dot(N,key);
        vec3 reflectedLight=mix(tint*tint,tint,.53+.44*wrap);
        reflected=reflectedLight*(.17+.68*wrap*wrap+.38*scatter+.11*rim);
        reflected*=exp(.42*fibre);
        reflected+=vec3(.20,.22,.24)*(.18*shine+.11*scatter*rim);
    }else{
        tau=.53*path;
        reflected=tint*(.25+.66*diffuse+.21*rim+.18*fibre);
        reflected+=vec3(.73,.64,.42)*(.90*shine+.56*edgeHalo);
    }
    reflected*=1.-.68*field;
    if(sliced)reflected+=tint*.16;
    if(marked){
        reflected=mix(reflected,vec3(1.5,.70,.17),.30+edgeHalo*.68);
        tau+=.65+edgeHalo*3.;
    }
    // Weighted blended order-independent transparency, log transmittance.
    float weight=min(1.,tau)*exp2(clamp(-depth*8./(18.+2.*gap),-9.,8.));
    float plane=focusEnabled==1 ? .5+depth/(22.+2.*gap) : field;
    radiance=vec4(reflected*weight*lamp,weight);
    medium=vec4(tau,plane*weight,marked?1.:0.,weight);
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
uniform float focus, blurFactor, depthScale;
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
    // Neighbourhood depth only affects the illustrative core view. Keep
    // transport unfiltered so its per-pixel values remain directly testable.
    vec2 texel=1./vec2(textureSize(mediumTex,0));
    float z=m.g/max(.000001,m.a);
    float shadow=0., selection=0.;
    for(int i=0;i<8;i++){
        float angle=float(i)*2.399963;
        vec2 v=vec2(cos(angle),sin(angle));
        vec2 q=clamp(uv+texel*v*(2.+1.4*float(i)),vec2(0.),vec2(1.));
        vec4 n=texture(mediumTex,q);
        float delta=clamp(z,0.,1.)-clamp(n.g/max(.000001,n.a),0.,1.);
        shadow+=min(n.r,1.)*smoothstep(.005,.14,delta);
        vec2 a=clamp(uv+texel*v*2.,vec2(0.),vec2(1.));
        selection=max(selection,abs(m.b-texture(mediumTex,a).b));
    }
    vec3 color=field*T+front*(1.-T)*(1.-.083*shadow);
    color=mix(color,vec3(1.,.61,.15),.96*selection);
    if(blurFactor>0.){
        // Signed camera depth of the weighted visible surface in µm.
        float depth=(z-.5)*depthScale;
        float radius=m.a>0. ? min(1.,abs(depth-focus)*blurFactor) : 0.;
        final=vec4(color,radius);
    }else final=vec4(srgb(color),1.);
}
"""

FOCUS = """#version 330 core
uniform sampler2D surface;
uniform vec2 disk;
in vec2 uv;
out vec4 result;
void main() {
    vec4 center=texture(surface,uv);
    vec3 sum=center.rgb;
    float weight=1.;
    vec2 direction=vec2(.8660254,.5);
    const mat2 turn=mat2(-.7373689,.6754903,-.6754903,-.7373689);
    for(int n=0;n<28;n++) {
        float dist=(float(n)+.5)/28.;
        vec4 sampleColor=texture(surface,clamp(uv+direction*disk*dist,vec2(0.),vec2(1.)));
        float radius=max(sampleColor.a,center.a);
        float inside=1.-smoothstep(radius*.79,radius+.05,dist);
        float coverage=min(1.,radius*20.);
        float w=inside*coverage*min(1.75,2.*dist/(.05+radius));
        sum+=sampleColor.rgb*w;
        weight+=w;
        direction=turn*direction;
    }
    vec3 linear=clamp(sum/weight,0.,1.);
    vec3 srgb=mix(linear*12.92,1.055*pow(linear,vec3(1./2.4))-.055,step(.0031308,linear));
    result=vec4(srgb,1.);
}
"""
