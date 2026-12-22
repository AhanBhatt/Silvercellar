// Silvercellar · GPL-3.0-only
// Same camera convention and ray intervals as strata_space.py and strata_gl_cpu.py.
// Film units are µm. The screen origin is top left and positive depth points away.

export const ORIGIN = Object.freeze([1,0,0, 0,1,0, 0,0,1]);
export const SECTION = Object.freeze([1,0,0, 0,0,1, 0,-1,0]);
export const STRIDE = 18;

// Rotate about camera axes so crossing a pole never flips a pan or roll gesture.
export function orbit(rotation, dx, dy, roll = false) {
    const r = rotation ?? ORIGIN;
    const a = roll ? [0, 0, dx*.009] : [dy*.008, -dx*.008, 0];
    const angle = Math.hypot(...a);
    if (angle < 1e-12) return Array.from(r);
    const [x,y,z] = a.map(k => k/angle);
    const s = Math.sin(angle), c = Math.cos(angle), t = 1-c;
    const q = [x*x*t+c, x*y*t-z*s, x*z*t+y*s,
               y*x*t+z*s, y*y*t+c, y*z*t-x*s,
               z*x*t-y*s, z*y*t+x*s, z*z*t+c];
    const out = new Array(9);
    for (let row=0; row<9; row+=3) {
        for (let j=0; j<3; ++j) {
            out[row+j] = q[row]*r[j] + q[row+1]*r[j+3] + q[row+2]*r[j+6];
        }
    }
    return out;
}

// Visible prism radius. Request additional sites within two cells of the rim.
export const reach = (width, height, pitch, cell) => .73*Math.hypot(width,height)*pitch + 3*cell;

// At sheet-film coordinates a rounded float32 can be several display pixels
// from the true center. The hash carries two exact sub-cell offsets.
function absolute(raw, address, seed, cell) {
    return cell ? (address+((seed&255)+.5)/256)*cell : raw;
}

export function siteAt(data, seeds, index, cell) {
    if (!Number.isInteger(index) || index<0 || index>=data.length/STRIDE) return null;
    const p = index*STRIDE;
    const seed = seeds[p+16];
    const cell_x = data[p+14], cell_y = data[p+15];
    return {
        index, cell_x, cell_y, seed,
        x: absolute(data[p],cell_x,seed,cell),
        y: absolute(data[p+1],cell_y,seed>>>8,cell),
        z: data[p+2], rx: data[p+3], ry: data[p+4], rz: data[p+5],
        angle: data[p+6], rough: data[p+7], layer: data[p+8], state: data[p+9],
        exposure: data[p+10], probability: data[p+11], density: data[p+12],
        delta: data[p+13], radius: data[p+17]
    };
}

export function findSite(data, address) {
    if (!address) return -1;
    for (let p=0; p<data.length; p+=STRIDE) {
        if (data[p+14]===address.cell_x && data[p+15]===address.cell_y &&
            data[p+8]===address.layer) return p/STRIDE;
    }
    return -1;
}

export function cut(span, p, d, a, b) {
    if (Math.abs(d)<1e-7) return p>=a && p<=b;
    const t0=(a-p)/d, t1=(b-p)/d;
    span[0]=Math.max(span[0], Math.min(t0,t1));
    span[1]=Math.min(span[1], Math.max(t0,t1));
    return span[0]<span[1];
}

// Physical front of a developed site's compact optical support. The light
// shader integrates this support, which extends outside the visible core.
function cloud(span, qx,qy,qz, fx,fy,fz, r,rz, c,s, phase,rough) {
    if (!cut(span,qx,fx,-r,r) || !cut(span,qy,fy,-r,r) ||
        !cut(span,qz,fz,-1.8*rz,1.8*rz)) return Infinity;
    function inside(t, axial) {
        const u=(qx+fx*t)/r, v=(qy+fy*t)/r;
        if (Math.abs(u)>=1 || Math.abs(v)>=1) return axial ? Infinity : false;
        const x=u*c+v*s, y=v*c-u*s;
        const dz=.20*rough*(x+Math.sin(4*x+phase)*Math.sin(3*y))*rz;
        const h=(1+.18*rough*Math.cos(4*y+phase))*rz;
        if (axial) return cut(span,qz,fz,dz-h,dz+h) ? span[0] : Infinity;
        return Math.abs(qz+fz*t-dz)<h;
    }
    if (Math.abs(fz)>.9999999) return inside(0,true);
    const dt=(span[1]-span[0])/24;
    for (let n=0; n<24; n++) {
        let hi=span[0]+(n+.5)*dt;
        if (!inside(hi,false)) continue;
        let lo=Math.max(span[0],hi-dt);
        for (let k=0; k<12; ++k) {
            const mid=(lo+hi)*.5;
            if (inside(mid,false)) hi=mid; else lo=mid;
        }
        return hi;
    }
    return Infinity;
}

// Four pairs of plane intersections for the precursor plate or the union of
// the ten local ellipsoids for silver/dye. Never select a silhouette rectangle.
export function core(span, state, ox,oy,oz, dx,dy,dz, phase,rough, surface) {
    if (state===0) {
        const b=.8660254;
        if (cut(span,oz,dz,-1,1) && cut(span,oy,dy,-b,b) &&
            cut(span,b*ox+.5*oy,b*dx+.5*dy,-b,b) &&
            cut(span,b*ox-.5*oy,b*dx-.5*dy,-b,b)) {
            if(surface){
                const x=ox+span[0]*dx,y=oy+span[0]*dy,z=oz+span[0]*dz;
                const edge=Math.max(Math.abs(y),b*Math.abs(x)+.5*Math.abs(y));
                const face=Math.abs(z)>=edge/b-1e-6,side=Math.abs(y)>=edge-1e-6;
                surface[0]=face||side?0:b*Math.sign(x);
                surface[1]=face?0:(side?1:.5)*Math.sign(y);
                surface[2]=face?Math.sign(z):0;
                surface[3]=1-edge/b;surface[4]=span[1];
            }
            return span[0];
        }
        return Infinity;
    }
    const inv=1/Math.hypot(dx,dy,dz);
    dx*=inv; dy*=inv; dz*=inv;
    const mid=-(ox*dx+oy*dy+oz*dz);
    const px=ox+mid*dx, py=oy+mid*dy, pz=oz+mid*dz;
    if (px*px+py*py+pz*pz > 1.4161) return Infinity;
    let first=Infinity;
    for (let k=-1; k<9; ++k) {
        let x=-px, y=-py, z=-pz, r=.91-.19*rough;
        if (k>=0) {
            const angle=k*2.39996323+phase;
            const height=(k-4)*.217+.085*Math.sin(k*4+phase);
            const offset=.28+.28*rough;
            const side=Math.sqrt(1-height*height)*offset;
            x+=side*Math.cos(angle);
            y+=side*Math.sin(angle);
            z+=height*offset;
            r=.535+.077*Math.sin(k*4.58+phase*3);
        }
        const hit=x*dx+y*dy+z*dz;
        x-=hit*dx; y-=hit*dy; z-=hit*dz;
        const disc=r*r-(x*x+y*y+z*z);
        if (disc<=0) continue;
        const half=Math.sqrt(disc);
        const entry=Math.max(span[0],(mid+hit-half)*inv);
        const exit=Math.min(span[1],(mid+hit+half)*inv);
        if (entry<exit) {
            if(surface){
                if(entry<first){
                    surface[0]=-(x+half*dx)/r;surface[1]=-(y+half*dy)/r;surface[2]=-(z+half*dz)/r;
                }
                surface[3]=Math.max(surface[3],half/r);surface[4]=Math.max(surface[4],exit);
            }
            first=Math.min(first,entry);
        }
    }
    return first;
}

// One physical ray on demand. This avoids a framebuffer read and leaves the
// animation pipeline asynchronous. Only projected candidates need full tests.
export function pick(data, seeds, view, x, y) {
    const {center,width,height,pitch,rotation,cell,near,far,mode,mono,gap,prism}=view;
    if (!(x>=0 && x<width && y>=0 && y<height)) return null;
    const [ux,uy,uz,vx,vy,vz,fx,fy,fz]=rotation;
    const px=(x-width/2)*pitch, py=(y-height/2)*pitch;
    const yLimit=mode===1 ? Math.min(view.slice/2,prism) : prism;
    const span=[0,0];
    let closest=Infinity, found=-1;
    for (let p=0; p<data.length; p+=STRIDE) {
        const layer=data[p+8], state=data[p+9];
        if (view.layer>=0 && layer!==view.layer) continue;
        if (state===0 && (mode===2 || !view.halide)) continue;
        if (mode===2 && data[p+12]<=0) continue;
        const z=data[p+2], rx=data[p+3],ry=data[p+4],rz=data[p+5];
        const seed=seeds[p+16];
        const dx=absolute(data[p],data[p+14],seed,cell)-center[0];
        const dy=absolute(data[p+1],data[p+15],seed>>>8,cell)-center[1];
        const dz=z-center[2]+(1-layer)*gap;
        const radius=data[p+17];
        const ext=mode===2 ? Math.sqrt(2*radius*radius+3.24*rz*rz)
                          : (state===0?1.42:1.19)*Math.max(rx,ry,rz);
        if (Math.abs(dx)>prism+ext || Math.abs(dy)>yLimit+ext) continue;
        const u=px-(dx*ux+dy*uy+dz*uz);
        if (Math.abs(u)>ext) continue;
        const v=py-(dx*vx+dy*vy+dz*vz);
        if (Math.abs(v)>ext) continue;
        const qx=u*ux+v*vx, qy=u*uy+v*vy, qz=u*uz+v*vz;
        const band=mono?0:(2-layer)*6;
        const low=Math.max(band,near), high=Math.min(band+6,far);
        span[0]=-1e6; span[1]=1e6;
        if (high<=low || !cut(span,qz+z,fz,low,high) ||
            !cut(span,qx+dx,fx,-prism,prism) ||
            !cut(span,qy+dy,fy,-yLimit,yLimit)) continue;
        const c=Math.cos(data[p+6]), s=Math.sin(data[p+6]);
        const phase=(seed&255)*.02454369261, rough=data[p+7];
        const a=mode===2
            ? cloud(span,qx,qy,qz,fx,fy,fz,radius,rz,c,s,phase,rough)
            : core(span,state,(c*qx+s*qy)/rx,(c*qy-s*qx)/ry,qz/rz,
                   (c*fx+s*fy)/rx,(c*fy-s*fx)/ry,fz/rz,phase,rough);
        const depth=fx*dx+fy*dy+fz*dz+a;
        if (depth<closest) { closest=depth; found=p/STRIDE; }
    }
    return siteAt(data,seeds,found,cell);
}
