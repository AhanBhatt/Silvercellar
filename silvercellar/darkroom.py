"""Pre-exposure and post-film processes. Units are documented in docs/PROCESS.md."""
from dataclasses import replace
import math
import cv2
import numpy as np
from .scan import gaussian
from .stocks import CATALOG
from . import optics

PRINTS=('Standard','Photographic paper','Cinema print','Contact print','Slide projection')
# ILFORD Reciprocity Failure Compensation v2, power on indicated seconds.
RECIPROCITY={'hp5':1.31,'fp4':1.26,'panf':1.33,'delta100':1.26,
             'delta400':1.41,'delta3200':1.33}


def restore(a,amount):
    """Detect narrow defects against a local rank filter, inpaint in linear RGB."""
    grey=a@np.float32([.2126,.7152,.0722])
    low=cv2.medianBlur(grey,5)
    delta=np.abs(grey-low)
    threshold=(.25-.21*amount)*(.35+np.sqrt(np.maximum(low,0)))
    defects=(delta>threshold+2*cv2.medianBlur(delta,5)).astype('B')
    if not defects.any(): return a
    out=np.empty_like(a)
    for c in range(3):
        out[...,c]=cv2.inpaint(a[...,c],defects,2.,cv2.INPAINT_NS)
    return out


def invert(rgb,s):
    """Beer–Lambert removal of orange mask using an estimated clear base."""
    h,w=rgb.shape[:2]
    samples=rgb[::max(1,h//512),::max(1,w//512)].reshape(-1,3)
    base=np.maximum(.0001,np.quantile(samples,.997,axis=0)).astype('f')
    dark=np.maximum(.00001,np.quantile(samples,.003,axis=0)).astype('f')
    span=np.maximum(.16,np.log10(base/dark))
    result=np.empty_like(rgb)
    for i in range(0,h,128):
        block=rgb[i:i+128]
        density=np.log10(base/np.maximum(.00001,block))
        # Normalize channel slopes independently. The end points and positive
        # viewing transform are estimates when no sensitometric strip is given.
        linear=np.exp2((density/span-1.)*6.3*s.contrast+s.exposure)
        result[i:i+128]=linear*np.float32([2**(.6*s.wb+.48*s.balance),1,2**(-.6*s.wb-.48*s.balance)])
    return result


def prepare(image,s,pitch):
    if s.restore: image=restore(image,s.restore)
    if s.hdr_ev or s.highlights:
        image=image*2**s.hdr_ev
        if s.highlights:
            image=image/(1+s.highlights*np.maximum(image-.18,0))
    if s.masks:
        from .masks import apply
        image=apply(image,s)
    if optics.active(s): image=optics.lens(image,s,pitch)
    if s.double_path:
        image=cv2.addWeighted(image,1.,optics.auxiliary(s.double_path,image.shape),2**s.double_ev,0)
    if s.flash: image=image+.018*s.flash
    if s.leaks or s.pressure:
        h,w=image.shape[:2]
        rng=np.random.default_rng(s.seed^11689)
        x=(np.arange(w,dtype='f')[None,:]+.5)*pitch
        y=(np.arange(h,dtype='f')[:,None]+.5)*pitch
        if s.leaks:
            if rng.random()>.5: x=w*pitch-x
            leak=np.exp(-x/float(rng.uniform(900,3100)))*(.55+.43*np.cos(y/2350+rng.uniform(-3,3)))
            image=image+leak[...,None]*np.float32([1.,.23,.055])*s.leaks
        if s.pressure:
            image=image.copy()
            for _ in range(3):
                u,v=rng.uniform(.12,.88,2).tolist()
                r=np.sqrt((x-u*w*pitch)**2+(y-v*h*pitch)**2)
                arc=np.exp(-((r-1100)/95)**2)*np.clip((y-v*h*pitch)/1100,0,1)
                image+=s.pressure*arc[...,None]*np.float32([.15,.1,.13])
    return image


def process(s,ev):
    age=s.age*2**((s.storage_c-20)/10)
    fog=min(.45,.004*age)
    # Fixed-time bath. A Q10 of two is an estimate for developer activity.
    activity=(1.-.8*s.exhaustion)*2**(s.temperature/10)
    push=max(-3.,min(3.,s.push+1.5*math.log2(activity)))
    rec=RECIPROCITY.get(CATALOG[s.stock].key,1.20)
    ev-=min(4.,.028*age)+math.log2(max(1,s.seconds))*(1-1/rec)
    paper=s.paper if s.print_mode=='Standard' else s.print_mode not in ('Slide projection',)
    enlargement=1 if s.print_mode=='Contact print' else s.enlargement
    blur=(.08 if s.print_mode=='Contact print' else
          max(.1,(s.enlarger_f/8)*((1+enlargement)/enlargement)/(9/8)))
    grain = s.grain * {7: 3.55, 8: 2.30, 9: 2.85}.get(CATALOG[s.stock].native, 1.)
    return replace(s,paper=paper,push=push,grain=grain*(1+fog*.8)),ev,fog,blur


def print_view(a,s,pitch,x0,y0):
    h,w=a.shape[:2]
    mode=s.print_mode
    grade=s.grade
    exposure=s.print_ev
    # Color negatives use measured paper and print-film spectral models.
    # Silver, inversion and reversal have a separate estimated viewing route.
    stock=CATALOG[s.stock]
    if s.invert or stock.mono or stock.positive:
        if mode=='Cinema print': grade+=.65
        if mode=='Photographic paper': grade+=.08
    if mode=='Slide projection':
        # Veiling light in the projection room.
        a=cv2.addWeighted(a,.986,gaussian(a,24/pitch),.012,.002)
    if grade!=2 or exposure:
        a=.18*np.power(np.maximum(0,a)/.18,2**((grade-2)*.20))*2**exposure
    if s.texture or s.scratches:
        a=a.copy()

        def coordinate(origin, indices):
            # For an aligned crop use the integer index of the entire frame
            # before the float32 pitch multiply, exactly as the export does.
            offset=round(origin/pitch)
            if abs(offset*pitch-origin)<1.e-7:
                return (offset+indices+.5)*pitch
            return origin+(indices+.5)*pitch

        rng=np.random.default_rng(s.seed^3051741)
        if s.texture:
            paper_scale=1 if mode=='Contact print' else s.enlargement
            period=64./paper_scale
            tile=rng.standard_normal((1024,1024),dtype='f')
            xx=coordinate(x0,np.arange(w,dtype='f'))/period
            for first in range(0,h,256):
                block=a[first:first+256]
                yy=coordinate(y0,first+np.arange(len(block),dtype='f'))/period
                mx,my=np.meshgrid(xx%1024,yy%1024)
                texture=cv2.remap(tile,mx,my,cv2.INTER_LINEAR,borderMode=cv2.BORDER_WRAP)
                block*=1.+texture[...,None]*(.075*s.texture*min(1.,period/pitch))
        if s.scratches:
            from .model import GATES
            rng=np.random.default_rng(s.seed^47731)
            width=GATES[s.format][0]*1000
            x=coordinate(x0,np.arange(w,dtype='f'))
            for _ in range(14):
                pos=float(rng.random()*width)
                strength=float(rng.uniform(-.5,.58))*s.scratches
                sigma=max(4.,.45*pitch)
                a*=1+(strength*min(1.,6./pitch)*np.exp(-.5*((x-pos)/sigma)**2))[None,:,None]
    return a


def before(s):
    return (s.masks or s.restore or s.hdr_ev or s.highlights or s.flash or s.double_path
            or s.leaks or s.pressure or optics.active(s))


def after(s):
    return s.print_mode!='Standard' or s.texture or s.scratches or s.print_ev or s.grade!=2

