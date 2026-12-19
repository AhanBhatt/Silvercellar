"""Small deterministic CPU oracles for web/engine/tests/validate.cjs.

Generate from a checkout with the native CPU renderer compiled. A regular
grid, physical boundary pixels and both sides of a GPU tile seam are sampled.
"""
from dataclasses import asdict
import json
from pathlib import Path
import sys

import numpy as np

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT))

from silvercellar.model import Settings
from silvercellar.engine import render, pitch


def source(w,h):
    y,x=np.ogrid[:h,:w]
    # Slanted edges, subpixel periodic structure and broad flat patches.
    u=np.zeros((h,w,3),np.uint8)
    u[:,:,0]=(x//3+3*y)%256
    u[:,:,1]=(y//2+np.where(5*x+y>3*w,120,0))%256
    u[:,:,2]=(31*x+3*y)%256
    v=np.arange(256,dtype='f')/255
    decode=np.where(v<.04045,v/12.92,((v+.055)/1.055)**2.4)
    return decode[u]


def case(name, width=498, height=359, *, max_size=0, negative=False, layer=-1, **kwargs):
    s=Settings(seed=975307,**kwargs)
    img=source(width,height)
    ref=render(img,s,max_size=max_size,meter_ev=0,negative=negative,layer=layer,backend="cpu")
    h,w,_=ref.shape
    x=np.unique([0,1,w//2,w-1,w-2,*range(0,w,17),*range(1560,min(w,1605))])
    y=np.unique([0,1,h//2,h-1,h-2,*range(0,h,23)])
    crop=ref[y[:,None],x]
    assert np.isfinite(crop).all()
    return dict(name=name,width=width,height=height,settings=asdict(s),options=dict(maxSize=max_size,
                negative=negative,layer=layer,meterEV=0),size=[w,h],pitch=pitch(img,s),
                x=x.tolist(),y=y.tolist(),rgb=crop.ravel().tolist())


if __name__=='__main__':
    tests=[
        case("8mm development",stock=1,format="8mm",halation=1.4,grain=.77,push=-.7,contrast=1.2,wb=.2,
             age=11,storage_c=25,exhaustion=.4,temperature=2,seconds=8,cross_process=.15,bleach=.19),
        case("negative",stock=3,format="16mm",negative=True),
        case("green",stock=4,format="16mm",layer=1),
        case("silver",stock=5,format="8mm",scanner="V850",paper=True),
        case("projection",stock=5,format="8mm",print_mode="Slide projection",scanner="Coolscan",grade=2.1),
        case("square preview",stock=4,format="6x6",max_size=170,scanner="Noritsu"),
        case("H&D",stock=3,format="8mm",max_size=272,flash=.15,hdr_ev=1,highlights=.48,hdr_gain=.12),
        case("profile",stock=2,format="8mm",scanner="Drum",calibration=tuple([.01,-.01,.02]*10)),
        case("cinema",stock=4,format="16mm",print_mode="Cinema print",diffusion=.3),
        case("paper",stock=3,format="16mm",print_mode="Photographic paper",grade=1.8,print_ev=-.1),
        case("tile seam",width=1701,height=589,format="8mm",stock=2,scanner="Frontier",diffusion=.12),
    ]
    path=ROOT/".cache/browser-extended.json"
    path.parent.mkdir(exist_ok=True)
    path.write_text(json.dumps(tests,separators=(",",":")),encoding="utf-8")
    print(path,len(tests),"tests")

