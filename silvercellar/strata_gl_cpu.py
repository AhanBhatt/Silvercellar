"""Analytic ray picking and NumPy software rasterizer for Strata.

No mesh or particle synthesis occurs here. Surface and transport use the same
source grain records as GL. Coordinates are relative to the center of the pane.
"""
from __future__ import annotations

import numpy as np
from PySide6.QtGui import QImage


def _project(s, half_width, half_height, x=0., y=0.):
    data = s.grains
    R = s.axes
    dx = data['x'] - np.float32(s.center[0])
    dy = data['y'] - np.float32(s.center[1])
    dz = data['z'] - np.float32(s.center[2]) + (1.-data['layer'].astype('f'))*s.gap
    xx = dx*R[0,0]+dy*R[0,1]+dz*R[0,2]-x
    yy = dx*R[1,0]+dy*R[1,1]+dz*R[1,2]-y
    if s.mode==2:
        r = data["radius"]
        h = data['rz']*1.8
        wx = (abs(R[0,0])+abs(R[0,1]))*r+h*abs(R[0,2])
        wy = (abs(R[1,0])+abs(R[1,1]))*r+h*abs(R[1,2])
    else:
        wx = wy = 1.19*np.maximum(data['rx'],np.maximum(data['ry'],data['rz']))
        h = data['rz']*1.19
    ok = ((abs(xx) <= half_width+wx) & (abs(yy) <= half_height+wy) &
          (data['z']+h>=s.clip[0]) & (data['z']-h<=s.clip[1]))
    if s.layer >= 0:
        ok &= data['layer']==s.layer
    if s.mode==1:
        ok &= abs(dy) <= s.slab + wx
    if s.mode==2 or not s.halide:
        ok &= data["state"]!=0
    n = np.flatnonzero(ok)
    return n,xx[n],yy[n],wx[n],wy[n]


def _slab(lo,hi,p,d,a,b):
    if abs(d)<1.e-7:
        return lo,np.where((p>=a)&(p<=b),hi,-1e6)
    t0,t1=(a-p)/d,(b-p)/d
    return np.maximum(lo,np.minimum(t0,t1)),np.minimum(hi,np.maximum(t0,t1))


def _rays(s,a,x,y):
    """Ray entry, mass and shading inputs. x,y are relative to each projection."""
    R = s.axes.astype('f')
    F = R[2]
    qx,qy,qz = (x*r+y*d for r,d in zip(R[0],R[1]))
    band = 0. if s.mono else (2-a['layer']).astype('f')*6.
    z0,z1 = np.maximum(band,s.clip[0]),np.minimum(band+6.,s.clip[1])
    lo,hi = _slab(-1e6,1e6,qz+a['z'],F[2],z0,z1)
    hi=np.where(z1>z0,hi,-1e6)
    if s.mode==1:
        lo,hi=_slab(lo,hi,qy+(a['y']-np.float32(s.center[1])),F[1],-s.slab,s.slab)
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
        else:
            mid=.5*(lo+hi)
            width=.5*(hi-lo)
            m=0.
            for node,weight in zip((.183434642,.525532410,.796666477,.960289856),
                                   (.362683783,.313706646,.222381034,.101228536)):
                for sign in (-1.,1.):
                    b=mid+width*(node*sign)
                    u,v=(qx+F[0]*b)/r,(qy+F[1]*b)/r
                    z,h=shape(u,v)
                    m+=weight*.75*kernel(u)*kernel(v)*kernel((qz+F[2]*b-z)/h)/h
            m*=width
        return lo, np.where(hi>lo,m,0.), None

    rx,ry,rz=a["rx"],a["ry"],a["rz"]
    ox,oy,oz=(c*qx+t*qy)/rx,(c*qy-t*qx)/ry,qz/rz
    dx,dy,dz=(c*F[0]+t*F[1])/rx,(c*F[1]-t*F[0])/ry,F[2]/rz
    inv=1./np.sqrt(dx*dx+dy*dy+dz*dz)
    mid=-(ox*dx+oy*dy+oz*dz)*inv*inv
    px,py,pz=ox+mid*dx,oy+mid*dy,oz+mid*dz
    r2=px*px+py*py+pz*pz
    r=np.sqrt(r2)
    j=np.sin(3.5*px+phase)*np.sin(4.5*py-phase+1.8*pz)
    k=np.sin(8*px-4*py+phase)*np.cos(7*py+3.1*pz)
    radius=.948+rough*(np.where(a['state']==1,.141,.105)*j+.062*k)
    edge=np.maximum(.8660254*abs(px)+.5*abs(py),abs(py))
    radius=np.where(a['state']==0,.966-.16*edge+.095*r+.018*rough*np.sin(7*px+phase),radius)
    half=inv*np.sqrt(np.maximum(radius*radius-r2,0.))
    enter,leave=np.maximum(lo,mid-half),np.minimum(hi,mid+half)
    path=np.clip((leave-enter)/inv,0.,2.35)
    nx,ny,nz=(ox+dx*enter)/rx,(oy+dy*enter)/ry,(oz+dz*enter)/rz
    nx,ny=c*nx-t*ny,t*nx+c*ny
    size=np.maximum(1.e-8,np.sqrt(nx*nx+ny*ny+nz*nz))
    camera=[(nx*f[0]+ny*f[1]+nz*f[2])/size for f in R]
    return enter,path,(*camera,np.minimum(1.,r/np.maximum(radius,.001)),j,k)


def _depth(s,a):
    z=a['z']+(1.-a['layer'].astype('f'))*s.gap
    return sum((v-np.float32(p))*f for v,p,f in zip((a['x'],a['y'],z),s.center,s.axes[2]))


def pick(scene, x, y):
    """Intersect a single ray without reading a framebuffer or stalling the GPU."""
    n,u,v,_,_=_project(scene,0.,0.,x*scene.pitch,y*scene.pitch)
    if not n.size:
        return -1
    grains=scene.grains[n]
    front,path,_=_rays(scene,grains,-u,-v)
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
    diffuse=np.maximum(0.,-.58*nx-.68*ny-.54*nz)
    rim=(1.-np.clip(-nz,0.,1.))**2
    depth=_depth(s,a)+enter
    field=np.clip(.5+depth/(25.+2.*s.gap),0.,1.)
    edge=np.exp(-14.*(1.-f))
    tau=np.where(state==0,.44,np.where(state==1,3.2,.78+np.minimum(2.,a['density']*6.)))
    tau*=path*np.where(state==2,.37+.45*path,1.)
    tau+=marked*(.65+edge*3.)
    weight=np.minimum(tau,1.)*np.exp2(np.clip(-8.*depth/(18.+2.*s.gap),-9.,8.))
    if s.scientific:
        colors=[[1.,.15,.075],[.052,.86,.44],[.115,.36,1.]]
        if s.mono:
            colors[0]=[.77,.9,1.]
    else:
        colors=[[.03,.58,.72],[.90,.076,.335],[1.,.609,.082]]
    shade=np.asarray(colors,dtype='f')[a['layer']]
    shade[state==0]=[1.,.74,.34]
    level=(.28+.74*diffuse+.36*rim)*(1.+a['rough']*(.14*j+.08*k))
    if not s.scientific:
        silver=state==1
        shade[silver]=[.46,.51,.55]
        level[silver]*=.26+.33*diffuse[silver]
    highlight=np.maximum(0.,-.329*nx-.389*ny-.861*nz)**30
    scalar=level*(1.-.53*field)
    opacity=marked*(.30+edge*.68)
    outputs=[]
    for i,tint in enumerate((1.5,.70,.17)):
        col=shade[:,i]*scalar+.48*highlight
        outputs.append(((1.-opacity)*col+tint*opacity)*weight)
    return *outputs,weight,tau


def _blocks(lengths, cap=65536):
    """Expand screen rectangles in fixed-size blocks, even when deeply zoomed."""
    ends=np.cumsum(lengths)
    if not len(ends):
        return
    for start in range(0,int(ends[-1]),cap):
        q=np.arange(start,min(start+cap,ends[-1]))
        i=np.searchsorted(ends,q,side='right')
        yield i,q-(ends[i]-lengths[i])


def raster(scene, width, height):
    """Depth-aware software renderer. Limit work by adjusting sampling, not identities."""
    width,height=max(1,width),max(1,height)
    n,u,v,dx,dy=_project(scene,.5*width*scene.pitch,.5*height*scene.pitch)
    work=float(np.sum(4.*dx*dy,dtype=np.float64))/scene.pitch**2
    scale=min(1.,(400_000/max(width*height,work))**.5)
    w,h=max(1,round(width*scale)),max(1,round(height*scale))
    sx,sy=scene.pitch*width/w,scene.pitch*height/h
    x0=np.clip(np.ceil((u-dx)/sx+w*.5-.5),0,w).astype(int)
    x1=np.clip(np.ceil((u+dx)/sx+w*.5-.5),0,w).astype(int)
    y0=np.clip(np.ceil((v-dy)/sy+h*.5-.5),0,h).astype(int)
    y1=np.clip(np.ceil((v+dy)/sy+h*.5-.5),0,h).astype(int)
    ww=x1-x0
    dst=np.zeros((5,h*w),dtype='f')
    for i,q in _blocks(ww*(y1-y0)):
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
        rgb=bg*trans+dst[:3]*(1.-trans)/np.maximum(dst[3],1.e-6)
    rgb=np.clip(rgb,0.,1.)
    code=np.where(rgb<.0031308,12.92*rgb,1.055*rgb**(1./2.4)-.055)
    arr=np.ascontiguousarray((code.T.reshape(h,w,3)*255+.5).astype('u1'))
    return QImage(arr.data,w,h,arr.strides[0],QImage.Format_RGB888).copy()
