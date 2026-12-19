"""Non-destructive local edits. Coordinates and brush radii are image relative."""
from functools import lru_cache
from threading import Lock
import cv2
import numpy as np
from .model import DATA
from .imaging import resize, display
from .scan import gaussian

KINDS=('Brush','Gradient','Radial','Luminosity','Subject','Sky','Skin')
_LOCK=Lock()


@lru_cache(maxsize=1)
def _model():
    return cv2.dnn.readNetFromONNX(str(DATA/'u2netp.onnx'))


def subject(source):
    sample=display(resize(source,640))
    small=cv2.resize(sample,(320,320),interpolation=cv2.INTER_AREA).astype('f')
    small/=max(1.,float(small.max()))
    small-=np.float32([.485,.456,.406])
    small/=np.float32([.229,.224,.225])
    with _LOCK:
        net=_model()
        net.setInput(cv2.dnn.blobFromImage(small))
        pred=net.forward()[0,0].copy()
    return cv2.resize(np.clip(pred,0,1),source.shape[1::-1],interpolation=cv2.INTER_LINEAR)


def sky(source):
    # Connected sky prior. Restrict to low-texture blue or luminous low-chroma sky.
    rgb=display(resize(source,1024))
    h,w=rgb.shape[:2]
    hue,chroma,v=cv2.split(cv2.cvtColor(rgb,cv2.COLOR_RGB2HSV))
    edges=cv2.Canny(rgb,45,100)
    blue=(hue>85)&(hue<127)&(v>75)
    # Keep warm, smooth high-value sky connected through a sunset gradient.
    # Exclude hard edges so a bright horizon cannot flood dark architecture.
    bright=(chroma<90)&(v>112)
    warm=(hue<30)&(chroma<148)&(v>130)
    bright |= warm & (np.arange(h)[:,None]<.83*h)
    seeds=np.uint8((blue|bright)&(cv2.dilate(edges,np.ones((3,3),'B'))==0))
    n,labels,stats,_=cv2.connectedComponentsWithStats(seeds,8)
    keep=np.zeros(n,np.float32)
    top=np.unique(labels[:max(1,h//16)])
    keep[top[stats[top,4]>w*h*.003]]=1
    keep[0]=0
    return cv2.resize(gaussian(keep[labels],1.25),source.shape[1::-1])


def skin(source):
    a=display(resize(source,1200))
    y,cr,cb=cv2.split(cv2.cvtColor(a,cv2.COLOR_RGB2YCrCb))
    z=((cr.astype('f')-151)/22)**2 + ((cb.astype('f')-110)/23)**2
    return cv2.resize(gaussian(np.clip(1.4-z,0,1)*(y>25),2.),source.shape[1::-1])


def weight(source,mask):
    kind,points,radius,feather,ev,saturation,reverse=mask[:7]
    h,w=source.shape[:2]
    if kind in ('Subject','Sky','Skin'):
        result={'Subject':subject,'Sky':sky,'Skin':skin}[kind](source)
    elif kind=='Brush':
        result=np.zeros((h,w),np.float32)
        r=max(1,round(radius*min(h,w)))
        xy=np.rint(np.float32(points)*[w,h]).astype('i')
        if len(xy)>1: cv2.polylines(result,[xy],False,1.,2*r)
        else: cv2.circle(result,tuple(xy[0]),r,1.,-1)
        result=gaussian(result,r*feather*.45)
    elif kind=='Luminosity':
        y=source@np.float32([.2126,.7152,.0722])
        result=np.clip((radius-np.abs(np.sqrt(np.clip(y,0,1))-points[0][0]))/
                       max(.001,feather*radius),0,1)
    else:
        x0,y0=points[0]
        x1,y1=points[-1]
        dx,dy=(x1-x0)*w,(y1-y0)*h
        x=(np.arange(w,dtype='f')+.5)-x0*w
        y=(np.arange(h,dtype='f')[:,None]+.5)-y0*h
        if kind=='Gradient':
            result=np.clip((x*dx+y*dy)/max(1,dx**2+dy**2),0,1)
        elif kind=='Radial':
            rad=max(radius*min(w,h),np.hypot(dx,dy))
            result=np.clip((1-np.sqrt(x*x+y*y)/float(rad))/max(.005,feather),0,1)
        else:
            raise ValueError("Unknown local mask")
    return 1-result if reverse else result


def apply(src,s,*,out=None,extract=lambda a:a):
    result=src.copy() if out is None else out
    protect=skin(src)*s.protect_skin if s.protect_skin else None
    for mask in s.masks:
        if bool(len(mask)>7 and mask[7]) != (out is not None):
            continue
        alpha=weight(src,mask)
        if protect is not None: alpha*=1-protect
        alpha=extract(alpha[...,None])[...,0]
        ev,sat=mask[4:6]
        for row in range(0,len(result),128):
            block=result[row:row+128]
            a=alpha[row:row+128,:,None]
            if sat:
                grey=(block@np.float32([.2126,.7152,.0722]))[...,None]
                block += (block-grey)*(a*sat)
            if ev: block *= np.exp2(a*ev)
    return result


def protect(source,positive,amount,*,mask=None):
    # Preserve luminance from the scan, mix in the source chromaticity.
    weight=(skin(source) if mask is None else mask)*amount
    y=np.float32([.2126,.7152,.0722])
    for row in range(0,len(positive),128):
        src=source[row:row+128]
        out=positive[row:row+128]
        scale=np.clip((out@y)/np.maximum(src@y,.001),.02,12.)
        out+=(src*scale[...,None]-out)*weight[row:row+128,:,None]
    return positive


def scope(image, parade=False):
    # Count display codes, avoiding monitor-specific transforms in the scopes.
    rgb=display(resize(image,900))
    h,w=rgb.shape[:2]
    out=np.zeros((112,384,3),'B')
    for channel in range(3):
        a=rgb[:,:,channel]
        if parade:
            bins=np.arange(w)*128//w
            pos=((255-a).astype('i')*111//255)*128 + bins
            count=np.bincount(pos.ravel(),minlength=112*128).reshape(112,128)
            out[:,128*channel:128*(channel+1),channel]=np.uint8(255*np.minimum(1,np.sqrt(count/20)))
        else:
            count=np.bincount(a.ravel(),minlength=256)
            levels=110*np.sqrt(count/(max(1,count.max())))
            out[:,:,channel]=np.where(np.arange(111,-1,-1)[:,None]<levels[np.arange(384)*256//384],210,0)
    return out


def clipping(image):
    rgb=image.copy()
    rgb[np.min(image,axis=-1)<=0]=[.005,.16,1.]
    rgb[np.max(image,axis=-1)>=1]=[1.,.045,.005]
    return rgb
