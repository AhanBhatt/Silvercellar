// SPDX-License-Identifier: GPL-3.0-only
// Port of silvercellar/physical/renderer.cu and emulsion.py. The scanner
// and 3D stream share the same lattice, event, radius and emulsion state.
export const film = /* wgsl */ `
struct Params {
    tile: vec4f,       // source width, height, left and top (sampled pixels)
    outputBox: vec4f,  // width, height, sampled pitch and output pitch (µm)
    film: vec4f,       // cell size, isolated layer, native stock and preview flag
    light: vec4f,      // exposure, white balance, push and grain strength
    tone: vec4f,       // contrast, color balance, halation and age fog
    print: vec4f,      // paper, enlarger blur, cross-process and bleach
    layout0: vec4u,    // seed, scan table, negative table, negative mode
    maps: vec4u,       // raw, curve, pre and sigma table offsets
    hdr: vec4f,        // exposure gain, compression, flash and HDR gain
    aperture: vec4f,   // integer and fractional cell coordinates of output sample 0
    source: vec4f,     // sample 0, output stride and Aura broad light
    decode: vec4f,     // uploaded dimensions, pixel offset in original image
    scale: vec4f,      // reduction factors and top-left rounding remainder
    printer: vec4f,    // grade contrast, print exposure, projection, linear readback
    scanner: vec4f,    // unsharp strength, flare floor, gamma, saturation
    gains: vec4f,      // scanner gains + active
    kernel: vec4u,     // stage in/out, taps, weight offset
    gain: vec4f,       // per channel factors + additive mode
    grid: vec4f,       // sampled frame size at exposure, then first cell, stride, layers
    size: vec4u,       // site count x,y and stage buffer dimensions
    flags: vec4f,      // lens diffusion gain, calibration flag, blur axis, Aura blue light
    calibration: array<vec4f,10>,
    camera: vec2f,     // linear RGB32F source, video transfer (-1 for normal readback)
    resident: vec2u,   // camera buffer stride and tile offset in pixels
}
@group(0) @binding(0) var<uniform> g: Params;
@group(0) @binding(1) var<storage,read> table: array<f32>;
@group(0) @binding(2) var<storage,read> photo: array<u32>;
@group(0) @binding(3) var<storage,read_write> raw: array<vec4f>;
@group(0) @binding(4) var<storage,read_write> signal: array<vec4f>;
@group(0) @binding(5) var<storage,read_write> dye: array<vec4f>;
@group(0) @binding(6) var<storage,read_write> scratch: array<vec4f>;
@group(0) @binding(7) var<storage,read_write> result: array<u32>;
@group(0) @binding(8) var<storage,read> weights: array<vec4f>;
const LUMA = vec3f(.2126,.7152,.0722);
const GOLDEN = 0x9e3779b9u;
const LOG10 = 3.32192809489;
fn mono() -> bool { return g.film.z==5.; }
fn cellHash(v: u32) -> u32 {
    var n=v;
    n=(n^(n>>16u))*0x7feb352du;
    n=(n^(n>>15u))*0x846ca68bu;
    return n^(n>>16u);
}
fn randomByte(seed: u32, n: u32) -> f32 {
    return (f32((seed>>n)&255u)+.5)/256.;
}
fn siteHash(i: vec2i,c:u32) -> u32 {
    let key=cellHash(g.layout0.x+c*GOLDEN);
    return cellHash(bitcast<u32>(i.x)^cellHash(bitcast<u32>(i.y)^key));
}
fn offset(h:u32) -> vec2f {
    return vec2f(randomByte(h,0u),randomByte(h,8u));
}
fn probability(d:f32) -> f32 { return clamp(.14+.37*d,.12,.87); }
fn threshold(h:u32) -> f32 { return f32(cellHash(h^GOLDEN)>>8u)/16777216.; }
fn support(h:u32) -> f32 { return 1.03+f32((h>>16u)&255u)*(.86/255.); }
fn readRGB(i:u32) -> vec3f { return vec3f(table[i],table[i+1],table[i+2]); }
fn curve(base:u32, x:f32,c:u32) -> f32 {
    let u=clamp((x+3.)*200.,0.,1399.9998);
    let i=base+u32(u)*3+c;
    return mix(table[i],table[i+3],fract(u));
}
fn curveRGB(base:u32, x:vec3f) -> vec3f {
    return vec3f(curve(base,x.r,0),curve(base,x.g,1),curve(base,x.b,2));
}
fn lookup(base:u32, d:vec3f) -> vec3f {
    let a=clamp((d+.15)*20.,vec3f(0.),vec3f(51.99999));
    let b=vec3u(a);
    let f=fract(a);
    let i=base+3*((b.x*53+b.y)*53+b.z);
    let j=i+53*53*3;
    let r=mix(mix(readRGB(i),readRGB(i+3),f.z),mix(readRGB(i+159),readRGB(i+162),f.z),f.y);
    let s=mix(mix(readRGB(j),readRGB(j+3),f.z),mix(readRGB(j+159),readRGB(j+162),f.z),f.y);
    return mix(r,s,f.x);
}
fn decode(index:u32) -> vec3f {
    let i=index+g.resident.y;
    if (g.camera.x>0.) {
        let j=3u*i;
        return bitcast<vec3f>(vec3u(photo[j],photo[j+1],photo[j+2]));
    }
    let d=unpack4x8unorm(photo[i]).rgb;
    return select(pow((d+.055)/1.055,vec3f(2.4)), d/12.92, d<=vec3f(.04045));
}
fn sampleSource(q:vec2u) -> vec3f {
    let stride=g.resident.x;
    if (all(g.scale.xy==vec2f(1.))) { return decode(q.y*stride+q.x); }
    // Linear-light area integral, including fractional boundary pixels.
    let start=vec2f(q)*g.scale.xy+g.scale.zw;
    let end=min(start+g.scale.xy,g.decode.xy);
    var sum=vec3f(0.);
    for (var j=u32(start.y);j<u32(ceil(end.y));j++) {
        let fy=min(f32(j+1),end.y)-max(f32(j),start.y);
        for (var i=u32(start.x);i<u32(ceil(end.x));i++) {
            let fx=min(f32(i+1),end.x)-max(f32(i),start.x);
            sum+=decode(j*stride+i)*(fx*fy);
        }
    }
    return sum/(g.scale.x*g.scale.y);
}
fn sourceIndex(q:vec2u) -> u32 { return q.y*u32(g.tile.x)+q.x; }
// GPU division may compile to a rounded reciprocal times x. Right on a
// source edge that can move a grain to the other photosite. Near an integer
// boundary compute the low bits of b*pitch - x exactly in pitch-significand
// units. The high bits cancel (distance at most a few ULPs). Round up to b
// within half an ULP immediately below b, as for IEEE binary32 division.
fn photoBin(x:f32,pitch:f32) -> i32 {
    let q=x/pitch;
    let edge=round(q);
    if (edge<1. || abs(q-edge)>1.e-6*q || edge>8388608.) {return i32(floor(q));}
    if (x<pitch) {return 0;}
    let b=u32(edge);
    let u=bitcast<u32>(x);
    let v=bitcast<u32>(pitch);
    let shift=(u>>23u)-(v>>23u);
    let m=(v&0x7fffffu)|0x800000u;
    let pos=((u&0x7fffffu)|0x800000u)<<shift;
    let err=bitcast<i32>(b*m-pos);
    let power=32u-countLeadingZeros(b-1u);
    let threshold=i32(m>>(25u-power));
    return i32(b)-select(0,1,err>threshold);
}
fn indexAt(xy:vec2f) -> u32 {
    let pix=xy*g.film.x;
    let coord=vec2i(photoBin(pix.x,g.outputBox.z),photoBin(pix.y,g.outputBox.z))-vec2i(g.tile.zw);
    return sourceIndex(vec2u(clamp(coord,vec2i(0),vec2i(g.tile.xy)-1)));
}
fn halo() -> vec3f {
    if (g.film.z==7.) {return vec3f(.025,.15,.31)*g.tone.z;}
    if (g.film.z==8.) {return vec3f(.55,.14,.045)*g.tone.z;}
    let gain=select(vec3f(.015,.005,0.),vec3f(.28,.059,.007),g.film.z<=1.)*g.tone.z;
    return select(gain,gain.rrr,mono());
}
@compute @workgroup_size(8,8)
fn prepare(@builtin(global_invocation_id) id: vec3u) {
    if (any(id.xy>=vec2u(g.tile.xy))) {return;}
    let i=sourceIndex(id.xy);
    var rgb=sampleSource(id.xy)*g.hdr.x;
    rgb=rgb/(1.+g.hdr.y*max(vec3f(0.),rgb-.18));
    raw[i]=vec4f(rgb+g.hdr.z,1.);
}
@compute @workgroup_size(8,8)
fn expose(@builtin(global_invocation_id) id:vec3u) {
    if (any(id.xy>=vec2u(g.tile.xy))) {return;}
    let i=sourceIndex(id.xy);
    var inputRGB=raw[i].rgb;
    if (g.flags.x>0.) { inputRGB=mix(inputRGB,signal[i].rgb,g.flags.x); }
    let rgb=inputRGB*vec3f(g.light.y,1.,1./g.light.y);
    let total=max(1.e-12,rgb.r+rgb.g+rgb.b);
    let k=clamp(rgb.gr/total*120.+40.,vec2f(0.),vec2f(200.));
    let f=fract(k);
    let a=g.maps.x+(u32(k.y)*201+u32(k.x))*3;
    let b=a+201*3;
    let c=mix(mix(readRGB(a),readRGB(a+3),f.x),mix(readRGB(b),readRGB(b+3),f.x),f.y);
    var light=total;
    if (g.film.z==9.) {
        let frame=g.grid.xy;
        let d=2.*(g.tile.zw+vec2f(id.xy))+1.-frame;
        let v=1.+.44*dot(d,d)/dot(frame,frame);
        light/=v*v;
    }
    raw[i]=vec4f(max(vec3f(0.),c*light*g.light.x),1.);
}
fn stage(n:u32,i:u32) -> vec3f {
    switch n {
        case 0u: {return raw[i].rgb;}
        case 1u: {return signal[i].rgb;}
        case 2u: {return dye[i].rgb;}
        default: {return scratch[i].rgb;}
    }
}
fn storeStage(n:u32,i:u32,value:vec3f) {
    switch n {
        case 0u: {raw[i]=vec4f(value,1.);}
        case 1u: {signal[i]=vec4f(value,1.);}
        case 2u: {dye[i]=vec4f(value,1.);}
        default: {scratch[i]=vec4f(value,1.);}
    }
}
@compute @workgroup_size(8,8)
fn convolve(@builtin(global_invocation_id) id:vec3u) {
    if (any(id.xy>=g.size.zw)) {return;}
    let i=id.y*g.size.z+id.x;
    let xdir=g.flags.z==0.;
    let pos=select(id.y,id.x,xdir);
    let maximum=select(g.size.w,g.size.z,xdir)-1;
    let stride=select(g.size.z,1u,xdir);
    var sum=stage(g.kernel.x,i)*weights[g.kernel.w].rgb;
    for (var j=1u;j<=g.kernel.z;j++) {
        let left=i-min(j,pos)*stride;
        let right=i+min(j,maximum-pos)*stride;
        sum+=(stage(g.kernel.x,left)+stage(g.kernel.x,right))*weights[g.kernel.w+j].rgb;
    }
    sum*=g.gain.rgb;
    if (g.gain.w>0.) { sum+=stage(g.kernel.y,i); }
    storeStage(g.kernel.y,i,sum);
}
@compute @workgroup_size(8,8)
fn spill(@builtin(global_invocation_id) id:vec3u) {
    if (any(id.xy>=vec2u(g.tile.xy))) {return;}
    let i=sourceIndex(id.xy);
    raw[i]=max(vec4f(0.),raw[i]-1.85);
}
@compute @workgroup_size(8,8)
fn inhibit(@builtin(global_invocation_id) id:vec3u) {
    if (any(id.xy>=vec2u(g.tile.xy))) {return;}
    let i=sourceIndex(id.xy);
    let e=log2(max(signal[i].rgb/(1.+halo()),vec3f(1.e-10)))/LOG10;
    let d=curveRGB(g.maps.y,e);
    raw[i]=vec4f(e,1.);
    dye[i]=vec4f(d.r*readRGB(10)+d.g*readRGB(13)+d.b*readRGB(16),1.);
}
@compute @workgroup_size(8,8)
fn develop(@builtin(global_invocation_id) id:vec3u) {
    if (any(id.xy>=vec2u(g.tile.xy))) {return;}
    let i=sourceIndex(id.xy);
    let e=raw[i].rgb-select(signal[i].rgb,vec3f(0.),mono());
    raw[i]=vec4f(e,1.);
    let d=curveRGB(g.maps.z,e);
    let push=g.light.z;
    var color=max(vec3f(-.02),(d+.035*push)*(1.+.105*push)+.008*max(0.,push));
    color+=g.tone.w*select(vec3f(.83,1.,1.31),vec3f(1.),mono())*max(vec3f(0.),1.-d*.44);
    if (!mono()) {
        color=max(vec3f(-.02),color+g.print.z*((d-.52)*vec3f(.24,.36,.07)+vec3f(-.019,.035,-.019)));
        let silver=dot(color,vec3f(.24,.60,.16));
        color+=g.print.w*(.58*silver-.25*color);
    }
    dye[i]=vec4f(color,1.);
}
`;
export const project = /* wgsl */ `
fn mass(t:f32, aperture:f32, r:f32) -> f32 {
    if (abs(t)>=aperture+r) {return 0.;}
    if (abs(t)<=aperture-r) {return 1.;}
    let a=clamp((t-aperture)/r,-1.,1.);
    let b=clamp((t+aperture)/r,-1.,1.);
    let width=select(b-a,2.*aperture/r,abs(t)<r-aperture);
    return width*(.75-.25*(a*a+a*b+b*b));
}
// Use local cell offsets even when the camera is hundreds of thousands
// of µm from the origin. Sub-cell site identity is invariant under zoom.
fn grains(base:vec2i,f:vec2f,c:u32) -> f32 {
    let side=g.outputBox.w/g.film.x;
    let aperture=.5*side;
    let start=vec2i(floor(f-aperture-1.9));
    let stop=vec2i(floor(f+aperture+1.9));
    let jump=select(1,1+i32(side/12.),g.film.w>0.);
    var sum=0.;
    for (var j=start.y;j<=stop.y;j+=jump) {
        for (var i=start.x;i<=stop.x;i+=jump) {
            let local=vec2i(i,j);
            let xy=base+local;
            let h=siteHash(xy,c);
            let pos=offset(h);
            let r=support(h);
            let delta=f-(vec2f(local)+pos);
            let coverage=mass(delta.x,aperture,r)*mass(delta.y,aperture,r);
            if (coverage<=0.) {continue;}
            let px=indexAt(vec2f(xy)+pos);
            let p=probability(dye[px][c]);
            let event=select(0.,1.,threshold(h)<p);
            sum+=coverage*(event-p)*inverseSqrt(p*(1.-p));
        }
    }
    return sum*(45.*f32(jump))/(g.film.x*side*side);
}
fn interpolate(src:u32, coord:vec2f) -> vec3f {
    let a=clamp(coord,vec2f(0.),g.tile.xy-1.);
    let f=fract(a);
    let i=vec2u(a);
    let j=min(i+1,vec2u(g.tile.xy)-1);
    return mix(mix(stage(src,sourceIndex(i)),stage(src,sourceIndex(vec2u(j.x,i.y))),f.x),
               mix(stage(src,sourceIndex(vec2u(i.x,j.y))),stage(src,sourceIndex(j)),f.x), f.y);
}
fn dyeWeight(d:vec3f) -> vec3f {
    if (g.film.z==7. || g.film.z==8.) {return smoothstep(vec3f(0.),vec3f(.19),d);}
    return vec3f(1.);
}
fn response(q:vec2u) -> vec3f {
    let coord=g.source.xy+vec2f(q)*g.source.z;
    var base=interpolate(2,coord);
    var residual=vec3f(0.);
    if (g.light.w>0.) {
        let t=g.aperture.zw+vec2f(q)*(g.outputBox.w/g.film.x);
        let b=vec2i(g.aperture.xy)+vec2i(floor(t));
        let f=fract(t);
        let red=grains(b,f,0);
        var noise=vec3f(red);
        if (!mono()) {
            let n=vec3f(red,grains(b,f,1),grains(b,f,2));
            noise=.96*n+.28*n.gbr;
        }
        residual=noise*curveRGB(g.maps.w,base)*dyeWeight(base)*g.light.w*(1.+.15*g.light.z);
    }
    if (g.film.y>=0.) {return vec3f(exp2(-LOG10*(base+residual)[u32(g.film.y)]));}
    if (g.layout0.w!=0u) {
        if (mono()) {return vec3f(exp2(-LOG10*(base.r+residual.r+table[g.layout0.z])));}
        return lookup(g.layout0.z,base+residual);
    }
    let paper=g.print.x>0.;
    if (paper && g.outputBox.z<13.*g.print.y) {base=interpolate(1,coord);}
    var d=base+residual;
    if (!mono()) {
        let neutral=dot(residual,vec3f(.28,.58,.14));
        d=base+mix(vec3f(neutral),residual,select(vec3f(.4,.4,.21),vec3f(.64),g.film.z==7.));
        if (g.source.w>0.) {d=mix(d,base,.22*g.source.w);}
    }
    var rgb=vec3f(0.);
    if (mono()) {rgb=vec3f(d.r+table[g.layout0.y]);}
    else {rgb=lookup(g.layout0.y,d);}
    if (mono() || (!paper && g.film.z!=6.)) {
        let gamma=readRGB(22)*select(1.,1.33,paper);
        let exposed=.215*exp2(LOG10*gamma*(rgb-readRGB(19)));
        rgb=.0011+exposed/(1.+.925*exposed);
    }
    let y=dot(rgb,LUMA);
    if (g.film.z==7.) {
        let t=max(vec3f(0.),mix(vec3f(y),rgb,vec3f(.68,.74,.62))-vec3f(.0046,.00432,.0041));
        rgb=vec3f(
            t.r*(.092+1.27*t.r*t.r/(.0144+t.r*t.r))+.87*max(0.,rgb.r-2.1*rgb.g),
            t.g*(1.06+.95*t.g/(t.g+.015)/(1.+4.8*t.g)),
            t.b*(1.17+7.0/(1.+12.*t.b+105.*t.b*t.b)));
    } else if (g.film.z==8.) {
        let scanRGB=rgb;
        let t=max(vec3f(0.),mix(vec3f(y),rgb,vec3f(.52,.79,.68))-vec3f(.0049,.014,.049));
        rgb=t*vec3f(
            1.04+1.79/(1.+18.*t.r),
            .61+.92*t.g*t.g*t.g/(.235+t.g*t.g*t.g),
            .058+1.6*t.b*t.b/(.15+t.b*t.b));
        let shoulder=clamp((y-.44)*3.5,0.,1.);
        rgb.b+=.21*shoulder*shoulder*(3.-2.*shoulder);
        if (g.flags.w>0.) {
            // Mixed light. Preserve the blue record and the warm return
            // around strong exposures in the same scan.
            let r=scanRGB.r;
            let green=scanRGB.g;
            let b=scanRGB.b;
            let rose=max(0.,r-green-.0035);
            let cool=max(0.,b-green);
            let glow=rose/(1.+120.*r*r);
            let mixed=vec3f(
                max(0.,r-.014)*(.98+.61/(1.+5.*r)+.44*r*r)+5.*glow-.46*r*rose+.055*cool,
                max(0.,green-.0095)*(1.09+.36/(1.+10.*green)+.17*green*green)+.30*rose+.58*glow+.11*cool,
                max(0.,mix(b,green,.44)-.003)*(1.21+3.82/(1.+38.*b))+.46*r*rose);
            rgb=mix(rgb,mixed,g.flags.w);
        }
        if (g.source.w>0.) {
            let l=max(0.,y-.004);
            let key=l*(.553+.139/(l+.088))*(1.-.55/(1.+520.*l*l));
            let cool=key*.21/(1.+12.*l*l);
            let cyan=clamp((scanRGB.b-scanRGB.r)/(y+.04),0.,1.);
            let sat=.45+cyan*vec3f(.56,.4,.15);
            let day=max(vec3f(0.),key+cool*vec3f(-.76,.05,1.24)+sat*(scanRGB-y));
            rgb=mix(rgb,day,g.source.w);
        }
    } else if (g.film.z==9.) {
        let warm=clamp((rgb.r-rgb.g)/(y+.05),0.,1.);
        let high=y*y/(y*y+.22);
        let t=max(vec3f(0.),mix(vec3f(y),rgb,.82+.15*warm));
        rgb=vec3f(.013,.019,.008)+t*t/(t+.012)*vec3f(.76+.35*high+.27*warm,1.04+.21*high,1.24-.14*warm);
    }
    if (g.film.z<=1.) {
        let shadows=1./(1.+5.*y);
        rgb*=vec3f(1.06-.19*shadows,.92,.92+.58*shadows);
    }
    if (g.film.z==1.) {
        let shadows=exp(-y*9.);
        rgb*=1.+shadows*vec3f(-.21,.015,.4);
        rgb.b+=.0018*shadows;
    }
    let contrast=g.tone.x*select(1.,1.16,g.film.z==1.);
    if (contrast!=1.) {rgb=.18*pow(max(vec3f(0.),rgb)/.18,vec3f(contrast));}
    return rgb*vec3f(g.tone.y,1.,1./g.tone.y);
}
@compute @workgroup_size(8,8)
fn scan(@builtin(global_invocation_id) id:vec3u) {
    if (any(id.xy>=vec2u(g.outputBox.xy))) {return;}
    scratch[id.y*u32(g.outputBox.x)+id.x]=vec4f(response(id.xy),1.);
}
@compute @workgroup_size(8,8)
fn printGrade(@builtin(global_invocation_id) id:vec3u) {
    if (any(id.xy>=vec2u(g.outputBox.xy))) {return;}
    let i=id.y*u32(g.outputBox.x)+id.x;
    var a=scratch[i].rgb;
    if (g.printer.z>0.) {a=.986*a+.012*dye[i].rgb+.002;}
    if (g.printer.x!=1. || g.printer.y!=1.) {
        a=.18*pow(max(vec3f(0.),a)/.18,vec3f(g.printer.x))*g.printer.y;
    }
    scratch[i]=vec4f(a,1.);
}
fn applyCalibration(rgb:vec3f) -> vec3f {
    let a=clamp(rgb,vec3f(0.),vec3f(1.));
    let y=dot(a,LUMA);
    let c=sqrt(a*a.gbr);
    let delta=g.calibration[0].rgb+a.r*g.calibration[1].rgb+a.g*g.calibration[2].rgb
        +a.b*g.calibration[3].rgb+c.r*g.calibration[4].rgb+c.g*g.calibration[5].rgb
        +c.b*g.calibration[6].rgb+sqrt(y)*g.calibration[7].rgb
        +y*y*(g.calibration[8].rgb+y*g.calibration[9].rgb);
    return rgb+clamp(delta,vec3f(-.4),vec3f(.4));
}
// Motion RGB48 output. Mirror motion/color.js after the scanner, while the
// full-precision scene-linear samples are still on the GPU.
fn videoCode(rgb:vec3f,curve:f32) -> vec3f {
    if (curve==0.) {
        // The nearest f32 to .018 lies just below the double-precision knee.
        return select(1.099*pow(max(rgb,vec3f(0.)),vec3f(.45))-.099,4.5*rgb,rgb<=vec3f(.018));
    }
    let wide=max(vec3f(0.),vec3f(
        dot(rgb,vec3f(.6274039,.32928304,.04331307)),
        dot(rgb,vec3f(.06909729,.9195404,.01136232)),
        dot(rgb,vec3f(.01639144,.08801331,.89559525))));
    if (curve==3.) {
        let p=pow(wide*(203./10000.),vec3f(2610./16384.));
        // In PQ, c2-c3 = 1-c1. Factor out 1 so rounding two nearly
        // equal large terms doesn't get amplified by the final exponent.
        return pow(1.-(21./128.)*(1.-p)/(1.+(2392./128.)*p),vec3f(2523./32.));
    }
    let y=wide*3.17955;
    return select(.17883277*log(max(y,vec3f(1.))-.28466892)+.55991073,.5*sqrt(y),y<=vec3f(1.));
}
@compute @workgroup_size(8,8)
fn finish(@builtin(global_invocation_id) id:vec3u) {
    if (any(id.xy>=vec2u(g.outputBox.xy))) {return;}
    let i=id.y*u32(g.outputBox.x)+id.x;
    var a=scratch[i].rgb;
    if (g.layout0.w==0u && g.film.y<0.) {
        if (g.gains.w>0.) {
            a=dye[i].rgb*(1.+g.scanner.x)-g.scanner.x*signal[i].rgb;
            a=max(vec3f(0.),g.gains.rgb*mix(vec3f(dot(a,LUMA)),a,g.scanner.w));
            if (g.scanner.z!=1.) {a=.18*pow(a/.18,vec3f(g.scanner.z));}
            a+=g.scanner.y;
        }
        if (g.flags.y>0.) {a=applyCalibration(a);}
        if (g.hdr.w!=0.) {a*=exp2(g.hdr.w*smoothstep(.18,1.,dot(a,LUMA)));}
    }
    if (g.camera.y>=0.) {
        // Storage words are 32 bits wide. Use the fourth 16-bit channel
        // to flag invalid linear samples before packing can hide them.
        if (any((bitcast<vec3u>(a)&vec3u(0x7f800000u))==vec3u(0x7f800000u))) {
            result[i*2+1]=0xffff0000u;
            return;
        }
        let code=videoCode(a,g.camera.y);
        result[i*2]=pack2x16unorm(code.rg);
        result[i*2+1]=pack2x16unorm(vec2f(code.b,0.));
    } else if (g.printer.w>0.) {
        result[i*3]=bitcast<u32>(a.r);
        result[i*3+1]=bitcast<u32>(a.g);
        result[i*3+2]=bitcast<u32>(a.b);
    } else {
        let s=select(1.055*pow(max(a,vec3f(0.)),vec3f(1./2.4))-.055,12.92*a,a<=vec3f(.0031308));
        result[i]=pack4x8unorm(vec4f(s,1.));
    }
}
`;
export const inspect = /* wgsl */ `
@compute @workgroup_size(8,8)
fn sites(@builtin(global_invocation_id) id:vec3u) {
    if (any(id.xy>=g.size.xy)) {return;}
    let c=id.z;
    let ij=vec2i(g.grid.xy)+vec2i(id.xy)*i32(g.grid.z);
    let h=siteHash(ij,c);
    let center=vec2f(ij)+offset(h);
    let px=indexAt(center);
    let radius=support(h)*g.film.x;
    let d=dye[px][c];
    let p=probability(d);
    let u=threshold(h);
    let v0=randomByte(h,24);
    let rho=select(.65,-.65,g.film.z==6.);
    let a=rho*(1.-2.*u);
    let v=2.*v0/(1.+a+sqrt((1.+a)*(1.+a)-4.*a*v0));
    let z=(g.grid.w-1.-f32(c))*6.+.6+4.8*v;
    let event=u<p;
    let isDye=event && !mono();
    let shape=cellHash(h^0xce23c999u);
    let dim=cellHash(h^0x4788b5d1u);
    let normal=(randomByte(dim,0)+randomByte(dim,8)+randomByte(dim,16)+randomByte(dim,24)-2.)*sqrt(3.);
    let precursor=clamp(.20*g.film.x*exp(.47*normal),.17,2.);
    let rx=select(precursor,.34*radius,isDye);
    let ry=rx*(.55+.44*randomByte(shape,16));
    let depth=randomByte(shape,24);
    let halfHeight=select(select(.05+.015*depth,precursor*(.3+.5*depth),event),.64+depth*.66,isDye);
    let rz=min(halfHeight,.55*(.6+4.8*min(v,1.-v)));
    let massScale=.75/radius;
    let scale=curve(g.maps.w,d,c)*dyeWeight(vec3f(d)).x*g.light.w*(1.+.15*g.light.z)*45.*g.film.x*
              massScale*massScale*select(.96,1.,mono())*inverseSqrt(p*(1.-p));
    let i=((c*g.size.y+id.y)*g.size.x+id.x)*18;
    result[i]=bitcast<u32>(center.x*g.film.x);
    result[i+1]=bitcast<u32>(center.y*g.film.x);
    result[i+2]=bitcast<u32>(z);
    result[i+3]=bitcast<u32>(rx);
    result[i+4]=bitcast<u32>(ry);
    result[i+5]=bitcast<u32>(rz);
    result[i+6]=bitcast<u32>(6.283185307*randomByte(shape,0));
    result[i+7]=bitcast<u32>(.3+.7*randomByte(shape,8));
    result[i+8]=bitcast<u32>(f32(c));
    result[i+9]=bitcast<u32>(select(0.,select(2.,1.,mono()),event));
    result[i+10]=bitcast<u32>(raw[px][c]);
    result[i+11]=bitcast<u32>(p+rho*(1.-2.*v)*p*(1.-p));
    result[i+12]=bitcast<u32>(select(0.,scale,event));
    result[i+13]=bitcast<u32>(scale*(select(0.,1.,event)-p));
    result[i+14]=bitcast<u32>(f32(ij.x));
    result[i+15]=bitcast<u32>(f32(ij.y));
    result[i+16]=h;
    result[i+17]=bitcast<u32>(radius);
}
`;
