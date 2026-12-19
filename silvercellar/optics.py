"""Thin lens with a sampled, off-axis entrance pupil. Optical presets are estimates."""
import math
from pathlib import Path
import cv2
import numpy as np
from . import imaging
from .scan import gaussian

# Focal length, maximum aperture denominator, blades, swirl, field RMS µm,
# lateral chromatic displacement at the corner µm, veiling flare, internal ghosts, corner falloff EV.
LENSES={
    "None": (50,1.,8,0,0,0,0,0,0),
    "Helios 44-2": (58,2.,8,.82,10.,10.,.16,.12,1.2),
    "Canon FD": (50,1.4,8,.24,6.,6.,.09,.05,.77),
    "Leica Summicron": (50,2.,10,.13,4.,3.,.04,.02,.52),
    "Super Takumar": (50,1.4,8,.36,7.5,7.,.12,.07,.95),
}


def auxiliary(path,shape):
    image=imaging.read(Path(path))
    return cv2.resize(image,shape[1::-1],interpolation=cv2.INTER_AREA)


def depth(source,s):
    """Depth in metres. A supplied linear map stores proximity, white nearest."""
    if s.depth_map:
        proximity=np.clip(auxiliary(s.depth_map,source.shape).mean(2),0,1)
        return s.focus_m/np.maximum(.05,proximity*2)
    from .masks import subject
    focus=subject(source)
    h,w=source.shape[:2]
    # In the absence of a measured map, use an estimated ground plane and
    # assign the principal subject to the photographer's focus distance.
    ground=np.linspace(.04,1.20,h,dtype='f')[:,None]
    return s.focus_m/(ground+(1-ground)*np.clip(1.3*focus,0,1))


def coc(depth_m,focus_m,focal_mm,f_number):
    """Unsigned thin-lens circle of confusion diameter at the film plane in mm."""
    return focal_mm**2*np.abs(1-focus_m/depth_m)/(f_number*(1000*focus_m-focal_mm))


def _pupil(image,depth_m,radius,swirl,ratio,blades):
    h,w=image.shape[:2]
    output=np.empty_like(image)
    # A deterministic golden-angle disk. At the corners the radial pupil
    # diameter falls, leaving tangential streaks. Opaque foreground samples
    # cannot supply radiance to a distant plane.
    rays=48
    pupil=[]
    for k in range(rays):
        angle=2.399963229728653*k
        r=math.sqrt((k+.5)/rays)
        if blades>=3:
            sector=math.pi/blades
            r*=math.cos(sector)/math.cos((angle+sector)%(2*sector)-sector)
        pupil.append((float(r*math.cos(angle)/ratio),float(r*math.sin(angle))))
    x=np.arange(w,dtype='f')[None,:]
    nx=(x-(w-1)/2)/(.5*math.hypot(w,h))
    inv=1./depth_m
    for first in range(0,h,192):
        t=slice(first,first+192)
        y=np.arange(first,min(first+192,h),dtype='f')[:,None]
        ny=(y-(h-1)/2)/(.5*math.hypot(w,h))
        buf=image[t].copy()
        total=np.ones(buf.shape[:2],'f')
        for u,v in pupil:
            radial=swirl*(nx*u+ny*v)
            mapx=x+radius[t]*(u-radial*nx)
            mapy=y+radius[t]*(v-radial*ny)
            near=cv2.remap(inv,mapx,mapy,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)
            weight=np.clip(1.-(near-inv[t])/(inv[t]*.55),0.,1.)
            sample=cv2.remap(image,mapx,mapy,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)
            buf+=sample*weight[...,None]
            total+=weight
        output[t]=buf/total[...,None]
    return output


def active(s):
    return (s.lens!='None' or s.softness or s.ca or s.vignette or s.flare or s.ghosts
            or s.bokeh or s.swirl or s.distortion or s.anamorphic!=1)


def lens(image,s,pitch):
    f,minimum,blades,swirl,soft,ca,flare,ghost,vig=LENSES[s.lens]
    n=max(s.aperture,minimum)
    openness=minimum/n
    h,w=image.shape[:2]
    center=((w-1)*.5,(h-1)*.5)
    norm=math.hypot(w,h)*.5
    dx=np.arange(w,dtype='f')[None,:]-center[0]
    dy=np.arange(h,dtype='f')[:,None]-center[1]
    r2=(dx*dx+dy*dy)/(norm*norm)
    if ca or s.ca or s.distortion:
        dst=np.empty_like(image)
        for c,sign in enumerate((1,0,-1)):
            coeff=1+s.distortion*r2+sign*(ca+s.ca*16)/(norm*pitch)
            dst[...,c]=cv2.remap(image[...,c],center[0]+dx*coeff,center[1]+dy*coeff,
                                  cv2.INTER_LINEAR,borderMode=cv2.BORDER_REFLECT_101)
        image=dst
    if s.bokeh or s.swirl or s.anamorphic!=1:
        z=depth(image,s)
        amount=s.bokeh or .55
        radius=500*amount*coc(z,s.focus_m,f,n)/pitch
        image=_pupil(image,z,np.minimum(radius,.15*min(h,w)),
                     min(.96,swirl*openness+s.swirl),s.anamorphic,s.blades or blades)
    if soft or s.softness:
        # Quadrature addition of an approximate diffraction core and aberrations.
        sigma=math.hypot(.235*n,soft*openness**1.6+14*s.softness)/pitch
        center_psf=gaussian(image,.45*sigma)
        edge_psf=gaussian(image,1.6*sigma)
        image=cv2.blendLinear(center_psf,edge_psf,1-r2,r2)
    if vig or s.vignette:
        stops=vig*openness**1.3+s.vignette
        image=image*np.exp2(-stops*r2)[...,None]
    if flare or ghost or s.flare or s.ghosts or s.anamorphic!=1:
        small=imaging.resize(image,1024)
        lights=np.maximum(small-.72,0)
        veil=gaussian(lights,22.)
        if s.anamorphic!=1:
            streak=cv2.GaussianBlur(lights,(0,0),65*s.anamorphic,sigmaY=1.)
            veil+=streak*np.float32([.18,.28,.5])*(s.anamorphic-1)
        result=cv2.addWeighted(image,1,cv2.resize(veil,(w,h)),s.flare+flare+.3*(s.anamorphic-1),0)
        for scale,tint in ((-.67,[.74,.93,1.]),(-.31,[1.,.51,.32]),(.45,[.53,1.,.69])):
            sh,sw=lights.shape[:2]
            matrix=cv2.getRotationMatrix2D(((sw-1)/2,(sh-1)/2),0,scale)
            copy=cv2.warpAffine(lights,matrix,(sw,sh))
            copy=gaussian(copy,5+9*abs(scale))*np.float32(tint)
            result=cv2.addWeighted(result,1,cv2.resize(copy,(w,h)),ghost+s.ghosts,0)
        image=result
    return image
