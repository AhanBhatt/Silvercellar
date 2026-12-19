"""Analytic ray picking and NumPy software rasterizer for Strata.

No mesh or particle synthesis occurs here. Surface and transport use the same
source grain records as GL. Coordinates are relative to the center of the pane.
"""
from __future__ import annotations

import numpy as np
from PySide6.QtGui import QImage


def _offset(s, data, axis):
    key, shift = ("x", 0) if axis == 0 else ("y", 8)
    if s.cell:
        offset = ((data["seed"] >> shift & 255).astype("f")+.5)/256.
        return ((data["cell_" + key] - s.center[axis]/s.cell).astype("f")+offset)*s.cell
    return data[key]-np.float32(s.center[axis])


def _project(s, half_width, half_height, x=0., y=0.):
    data = s.grains
    R = s.axes
    dx, dy = _offset(s, data, 0), _offset(s, data, 1)
    dz = data['z'] - np.float32(s.center[2]) + (1.-data['layer'].astype('f'))*s.gap
    xx = dx*R[0,0]+dy*R[0,1]+dz*R[0,2]-x
    yy = dx*R[1,0]+dy*R[1,1]+dz*R[1,2]-y
    if s.mode==2:
        r = data["radius"]
        h = data['rz']*1.8
        wx = (abs(R[0,0])+abs(R[0,1]))*r+h*abs(R[0,2])
        wy = (abs(R[1,0])+abs(R[1,1]))*r+h*abs(R[1,2])
    else:
        # A corner of the normalized plate can be sqrt(2) from its center.
        wx = wy = np.where(data['state']==0,1.42,1.19)*np.maximum(
            data['rx'],np.maximum(data['ry'],data['rz']))
        h = data['rz']*1.19
    ok = ((abs(xx) <= half_width+wx) & (abs(yy) <= half_height+wy) &
          (data['z']+h>=s.clip[0]) & (data['z']-h<=s.clip[1]))
    if s.span:
        support = data["radius"] if s.mode==2 else wx
        ok &= (abs(dx)<=s.span+support) & (abs(dy)<=s.span+support)
    if s.layer >= 0:
        ok &= data['layer']==s.layer
    if s.mode==1:
        ok &= abs(dy) <= s.slab + wx
    if s.mode==2 or not s.halide:
        ok &= data["state"]!=0
    if s.mode==2:
        ok &= data["density"]>0.
    n = np.flatnonzero(ok)
    return n,xx[n],yy[n],wx[n],wy[n]


def _slab(lo,hi,p,d,a,b):
    if abs(d)<1.e-7:
        return lo,np.where((p>=a)&(p<=b),hi,-1e6)
    t0,t1=(a-p)/d,(b-p)/d
    return np.maximum(lo,np.minimum(t0,t1)),np.minimum(hi,np.maximum(t0,t1))


def _rays(s,a,x,y, *, picking=False):
    """Ray entry, mass and shading inputs. x,y are relative to each projection."""
    R = s.axes.astype('f')
    F = R[2]
    qx,qy,qz = (x*r+y*d for r,d in zip(R[0],R[1]))
    band = 0. if s.mono else (2-a['layer']).astype('f')*6.
    z0,z1 = np.maximum(band,s.clip[0]),np.minimum(band+6.,s.clip[1])
    lo,hi = _slab(np.full_like(qz,-1.e6), np.full_like(qz,1.e6),
                  qz+a['z'],F[2],z0,z1)
    hi=np.where(z1>z0,hi,-1e6)
    if s.span:
        lo,hi=_slab(lo,hi,qx+_offset(s,a,0),F[0],-s.span,s.span)
    if s.span or s.mode==1:
        limit = min(s.span or s.slab,s.slab) if s.mode==1 else s.span
        lo,hi=_slab(lo,hi,qy+_offset(s,a,1),F[1],-limit,limit)
    c,t=np.cos(a['angle']),np.sin(a['angle'])
    phase=(a['seed']&255).astype('f')*(2*np.pi/256.)
    rough=a['rough']
    if s.mode==2:
        r=a["radius"]
        h=1.8*a["rz"]
        for k,d,limit in zip((qx,qy,qz),F,(r,r,h)):
            lo,hi=_slab(lo,hi,k,d,-limit,limit)
        def shape(u,v):
            b=u*c+v*t
            e=v*c-u*t
            return (a['rz']*.20*rough*(b+np.sin(4*b+phase)*np.sin(3*e)),
                    a['rz']*(1+.18*rough*np.cos(4*e+phase)))
        def cdf(x):
            x=np.clip(x,-1.,1.)
            return .5+x*(.75-.25*x*x)
        def kernel(x):
            return np.maximum(1.-x*x,0.)
        if abs(F[2])>.9999999:
            u,v=qx/r,qy/r
            z,h=shape(u,v)
            m=kernel(u)*kernel(v)*abs(cdf((qz+hi*F[2]-z)/h)-cdf((qz+lo*F[2]-z)/h))
            if picking:
                lo=np.maximum(lo,(z-qz)/F[2]-h/abs(F[2]))
        else:
            width=(hi-lo)/24.
            def mass(b):
                u,v=(qx+F[0]*b)/r,(qy+F[1]*b)/r
                z,h=shape(u,v)
                return .75*kernel(u)*kernel(v)*kernel((qz+F[2]*b-z)/h)/h
            m=np.zeros_like(qx)
            front=lo
            for i in range(24):
                b=lo+width*(i+.5)
                value=mass(b)
                if picking:
                    front=np.where((m==0.) & (value>0.),b,front)
                m+=value
            m*=width
            if picking:
                # Find the first physical intersection, not the bounding box.
                back=np.maximum(front-width,lo)
                for _ in range(12):
                    middle=.5*(front+back)
                    inside=mass(middle)>0.
                    front=np.where(inside,middle,front)
                    back=np.where(inside,back,middle)
                lo=front
        return lo, np.where(hi>lo,m,0.), None

    rx,ry,rz=a["rx"],a["ry"],a["rz"]
    ox,oy,oz=(c*qx+t*qy)/rx,(c*qy-t*qx)/ry,qz/rz
    dx,dy,dz=(c*F[0]+t*F[1])/rx,(c*F[1]-t*F[0])/ry,F[2]/rz
    inv=1./np.sqrt(dx*dx+dy*dy+dz*dz)
    mid=-(ox*dx+oy*dy+oz*dz)*inv*inv
    px,py,pz=ox+mid*dx,oy+mid*dy,oz+mid*dz
    r2=px*px+py*py+pz*pz
    # Reproduce the shader's ray/primitive intervals. All lobes use the
    # same grain ID. Clip each before union so a cut in a gap stays empty.
    enter = np.full_like(px, 1.e6)
    leave = np.full_like(px, -1.e6)
    edge = np.zeros_like(px)
    nx,ny,nz = np.zeros((3,len(a)), dtype=px.dtype)
    active = (r2 <= np.where(a['state']==0,2.001,1.4161)) & (hi > lo)
    h = np.flatnonzero(active & (a["state"] == 0))
    if h.size:
        left,right=lo[h],hi[h]
        face=np.zeros((3,len(h)),dtype=px.dtype)
        planes=((0.,0.,1.),(0.,1.,0.),(.8660254,.5,0.),(.8660254,-.5,0.))
        for i,(X,Y,Z) in enumerate(planes):
            b=1. if i==0 else .8660254
            d=X*dx[h]+Y*dy[h]+Z*dz[h]
            o=X*ox[h]+Y*oy[h]+Z*oz[h]
            parallel=abs(d)<1.e-7
            invd=1./np.where(parallel,1.,d)
            start,stop=(-b-o)*invd,(b-o)*invd
            near,far=np.minimum(start,stop),np.maximum(start,stop)
            nearer=(~parallel)&(near>left)
            face[:,nearer]=-np.outer((X,Y,Z),np.sign(d[nearer]))
            left=np.where(parallel,left,np.maximum(left,near))
            right=np.where(parallel,np.where(abs(o)<=b,right,-1.e6),np.minimum(right,far))
        enter[h],leave[h]=left,right
        nx[h],ny[h],nz[h]=face
        x,y=ox[h]+left*dx[h],oy[h]+left*dy[h]
        edge[h]=1.-np.maximum(abs(y),.8660254*abs(x)+.5*abs(y))/.8660254

    g = np.flatnonzero(active & (a["state"] != 0))
    if g.size:
        ux,uy,uz=dx[g]*inv[g],dy[g]*inv[g],dz[g]*inv[g]
        x,y,z=px[g],py[g],pz[g]
        offset=.28+.28*rough[g]
        angle=phase[g]
        for k in range(-1,9):
            if k < 0:
                ex,ey,ez=-x,-y,-z
                r=.91-.19*rough[g]
            else:
                theta=k*2.39996323+angle
                axial=(k-4.)*.217+.085*np.sin(k*4.+angle)
                side=offset*np.sqrt(1.-axial*axial)
                ex,ey,ez=side*np.cos(theta)-x,side*np.sin(theta)-y,offset*axial-z
                r=.535+.077*np.sin(k*4.58+angle*3.)
            proj=ex*ux+ey*uy+ez*uz
            ex,ey,ez=ex-proj*ux,ey-proj*uy,ez-proj*uz
            disc=r*r-(ex*ex+ey*ey+ez*ez)
            half=np.sqrt(np.maximum(0.,disc))
            left=np.maximum(lo[g],mid[g]+(proj-half)*inv[g])
            right=np.minimum(hi[g],mid[g]+(proj+half)*inv[g])
            ok=(disc>0.)&(right>left)
            near=ok&(left<enter[g])
            for target,delta,axis in ((nx,ex,ux),(ny,ey,uy),(nz,ez,uz)):
                target[g]=np.where(near,-(delta+axis*half)/r,target[g])
            enter[g]=np.where(near,left,enter[g])
            leave[g]=np.where(ok,np.maximum(right,leave[g]),leave[g])
            edge[g]=np.where(ok,np.maximum(edge[g],half/r),edge[g])
    path=np.clip((leave-enter)/inv,0.,2.35)
    nx,ny,nz=nx/rx,ny/ry,nz/rz
    nx,ny=c*nx-t*ny,t*nx+c*ny
    size=np.maximum(1.e-8,np.sqrt(nx*nx+ny*ny+nz*nz))
    camera=[(nx*f[0]+ny*f[1]+nz*f[2])/size for f in R]
    j=np.sin(3.5*px+phase)*np.sin(4.5*py-phase+1.8*pz)
    k=np.sin(8*px-4*py+phase)*np.cos(7*py+3.1*pz)
    return enter,path,(*camera,np.clip(edge,0.,1.),j,k)


def _depth(s,a):
    z=a['z']+(1.-a['layer'].astype('f'))*s.gap
    x, y, d = s.axes[2].astype('f')
    return _offset(s, a, 0)*x+_offset(s, a, 1)*y+(z-np.float32(s.center[2]))*d


def pick(scene, x, y):
    """Intersect a single ray without reading a framebuffer or stalling the GPU."""
    n,u,v,_,_=_project(scene,0.,0.,x*scene.pitch,y*scene.pitch)
    if not n.size:
        return -1
    grains=scene.grains[n]
    front,path,_=_rays(scene,grains,-u,-v,picking=True)
    keep=np.flatnonzero(path>0.)
    if not keep.size:
        return -1
    return int(n[keep[np.argmin((_depth(scene,grains)+front)[keep])]])


def _shade(s,a,marked,enter,path,extra):
    state=a["state"]
    if s.mode==2:
        density=path*a['density']
        channels=[density*((a['layer']==i)|(state==1)) for i in range(3)]
        return *channels,path*marked
    nx,ny,nz,f,j,k=extra
    if s.azimuth:
        c,t=np.cos(s.azimuth),np.sin(s.azimuth)
        nx,ny=c*nx+t*ny,c*ny-t*nx
    diffuse=np.maximum(0.,-.58*nx-.68*ny-.54*nz)
    rim=(1.-np.clip(-nz,0.,1.))**2
    depth=_depth(s,a)+enter
    field=np.clip(.5+depth/(22.+2.*s.gap),0.,1.)
    edge=np.exp(-8.*f)
    tau=np.where(state==0,.53,np.where(state==1,3.8,.24+np.minimum(.88,a['density']*5.)))
    tau*=path*np.where(state==2,.26+.58*path,1.)
    tau+=marked*(.65+edge*3.)
    weight=np.minimum(tau,1.)*np.exp2(np.clip(-8.*depth/(18.+2.*s.gap),-9.,8.))
    if s.scientific:
        colors=[[1.,.15,.075],[.052,.86,.44],[.115,.36,1.]]
        if s.mono:
            colors[0]=[.77,.9,1.]
    else:
        colors=[[.054,.57,.77],[.89,.083,.32],[1.,.59,.09]]
    shade=np.asarray(colors,dtype='f')[a['layer']]
    shade[state==0]=[1.,.74,.34]
    level=(.28+.74*diffuse+.36*rim)*(1.+a['rough']*(.14*j+.08*k))
    if not s.scientific:
        silver=state==1
        shade[silver]=[.46,.51,.55]
        level[silver]*=.26+.33*diffuse[silver]
    highlight=np.maximum(0.,-.329*nx-.389*ny-.861*nz)**30
    scalar=level*(1.-.68*field)
    opacity=marked*(.30+edge*.68)
    outputs=[]
    # A cheaper, local-coordinate texture for the software path.
    cloud=(state==2)
    detail=np.clip((a['ry']/s.pitch-3.)/15.,0.,1.)
    fibre=np.sin(j*12.+k*18.+a['angle'])*np.cos(k*7.-j*12.)
    fibre=detail*(.52*j+.86*fibre)
    tau[cloud]*=np.exp(.61*fibre[cloud])
    scalar[cloud]*=np.exp(.45*fibre[cloud])
    specular=np.where(cloud,.03,.48)
    for i,tint in enumerate((1.5,.70,.17)):
        col=shade[:,i]*scalar+specular*highlight
        outputs.append(((1.-opacity)*col+tint*opacity)*weight)
    if s.aperture:
        return *outputs,weight,tau,depth*weight
    return *outputs,weight,tau


def _defocus(scene,linear,depth,sx,sy,stop):
    """Gather the same bounded, golden-angle pupil as the GPU in linear light."""
    import cv2
    from .strata_gl import BLUR_CAP
    h,w=linear.shape[:2]
    cap=BLUR_CAP*(scene.logical_pitch or scene.pitch)
    z=depth[5]/np.maximum(depth[3],1.e-6)
    radius=np.minimum(1.,np.abs(z-scene.focus)*scene.blur_slope/cap)
    radius[depth[3]==0.]=0.
    plane=np.dstack((linear,radius.reshape(h,w)))
    x=np.arange(w,dtype='f')[None,:]
    y=np.arange(h,dtype='f')[:,None]
    result=linear.copy()
    weights=np.ones((h,w),dtype='f')
    for n in range(28):
        if stop is not None and stop.is_set():
            return None
        dist=(n+.5)/28.
        angle=np.pi/6+n*2.39996323
        dx=np.float32(np.cos(angle)*dist*cap/sx)
        dy=np.float32(np.sin(angle)*dist*cap/sy)
        sample=cv2.remap(plane,np.broadcast_to(x+dx,(h,w)),np.broadcast_to(y-dy,(h,w)),
                         cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)
        r=np.maximum(plane[:,:,3],sample[:,:,3])
        t=np.clip((dist-.79*r)/(.05+.21*r),0.,1.)
        weight=(1.-t*t*(3.-2.*t))*np.minimum(1.,20.*r)*np.minimum(1.75,2.*dist/(.05+r))
        result+=sample[:,:,:3]*weight[:,:,None]
        weights+=weight
    return result/weights[:,:,None]


def _blocks(lengths, cap=65536):
    """Expand screen rectangles in fixed-size blocks, even when deeply zoomed."""
    ends=np.cumsum(lengths)
    if not len(ends):
        return
    for start in range(0,int(ends[-1]),cap):
        q=np.arange(start,min(start+cap,ends[-1]))
        i=np.searchsorted(ends,q,side='right')
        yield i,q-(ends[i]-lengths[i])


def raster(scene, width, height, *, stop=None, budget=600_000):
    """Depth-aware software renderer. Limit work by adjusting sampling, not identities."""
    if stop is not None and stop.is_set():
        return None
    width,height=max(1,width),max(1,height)
    pitch_y=scene.pixel_height or scene.pitch
    n,u,v,dx,dy=_project(scene,.5*width*scene.pitch,.5*height*pitch_y)
    # A single enlarged grain can cover the entire viewport. Only count
    # the actually visible part of the conservative bound in the budget.
    def coverage(centers, extents, size, pitch):
        half = size*pitch*.5
        return np.minimum(centers+extents, half)-np.maximum(centers-extents, -half)
    footprint=coverage(u,dx,width,scene.pitch)*coverage(v,dy,height,pitch_y)
    work=float(np.sum(footprint,dtype='d'))/(scene.pitch*pitch_y)
    scale=min(1.,(budget/max(width*height,work))**.5)
    w,h=max(1,round(width*scale)),max(1,round(height*scale))
    sx,sy=scene.pitch*width/w,pitch_y*height/h
    x0=np.clip(np.ceil((u-dx)/sx+w*.5-.5),0,w).astype(int)
    x1=np.clip(np.ceil((u+dx)/sx+w*.5-.5),0,w).astype(int)
    y0=np.clip(np.ceil((v-dy)/sy+h*.5-.5),0,h).astype(int)
    y1=np.clip(np.ceil((v+dy)/sy+h*.5-.5),0,h).astype(int)
    ww=x1-x0
    dst=np.zeros((6 if scene.blur_slope else 5,h*w),dtype='f')
    for i,q in _blocks(ww*(y1-y0)):
        if stop is not None and stop.is_set():
            return None
        x,y=x0[i]+q%ww[i],y0[i]+q//ww[i]
        rows=n[i]
        grains=scene.grains[rows]
        px=(x+.5-w*.5).astype('f')*sx-u[i]
        py=(y+.5-h*.5).astype('f')*sy-v[i]
        hit,path,normal=_rays(scene,grains,px,py)
        values=_shade(scene,grains,rows==scene.selected,hit,path,normal)
        valid=path>0.
        ind=(x+w*y)[valid]
        for target,src in zip(dst,values):
            np.add.at(target,ind,src[valid])
    if scene.mode==2:
        rgb=np.exp(-np.log(10.)*dst[:3])
        if scene.scientific:
            rgb=1.-rgb
        highlight=np.minimum(.54,.87*dst[3])
        rgb=rgb*(1.-highlight)+np.array([[1.],[.41],[.029]],'f')*highlight
    else:
        trans=np.exp(-dst[4])
        bg=np.array([[.0039],[.0055],[.009]],'f')
        rgb=bg*trans+dst[:3]*(1.-trans)*np.float32(2.**scene.lamp)/np.maximum(dst[3],1.e-6)
        if scene.blur_slope:
            image=_defocus(scene,rgb.T.reshape(h,w,3),dst,sx,sy,stop)
            if image is None:
                return None
            rgb=image.reshape(-1,3).T
    rgb=np.clip(rgb,0.,1.)
    code=np.where(rgb<.0031308,12.92*rgb,1.055*rgb**(1./2.4)-.055)
    arr=np.ascontiguousarray((code.T.reshape(h,w,3)*255+.5).astype('u1'))
    return QImage(arr.data,w,h,arr.strides[0],QImage.Format_RGB888).copy()
