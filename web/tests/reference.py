"""Desktop reference for the actual browser validation. No external input."""
from pathlib import Path
from dataclasses import asdict
import json,sys
import numpy as np
ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT))
from silvercellar import engine
from silvercellar.emulsion import Field
from silvercellar.model import Settings
from silvercellar.stocks import CATALOG

def build():
    colors=np.arange(256)/255
    curve=np.where(colors<.04045,colors/12.92,((colors+.055)/1.055)**2.4).astype('f')
    y,x=np.mgrid[0:272,0:384]
    source=curve[np.stack([x%256,y%256,(31*x+3*y)%256],axis=2)]
    tests=[]
    for i,stock in enumerate(CATALOG):
        s=Settings(stock=i,format='8mm',seed=417,exposure=.15,wb=-.22,push=.25,grain=.8,
                   paper=bool(i%2),halation=.77,diffusion=.45 if stock.key=='disposable' else 0.)
        field=Field(source,s,meter_ev=0,backend="cpu")
        region=(.5,.5,20,14,field.pitch)
        out=engine.render(source,s,meter_ev=0,region=region,backend='cpu')
        coded=np.clip(np.round(255*np.where(out<.0031308,out*12.92,
              1.055*np.maximum(0,out)**(1/2.4)-.055)),0,255).astype('B')
        cx,cy=field.width/2,field.height/2
        grains=field.tile(cx-16,cy-16,cx+16,cy+16)
        tests.append(dict(name=stock.name,settings=asdict(s),
            region=dict(x=cx,y=cy,width=20,height=14,pitch=field.pitch),
            rgb=coded.ravel().tolist(),sites=[list(g.tolist()) for g in grains]))
    return tests

if __name__=="__main__":
    (ROOT/'.cache/browser-oracle.json').write_text(json.dumps(build()),encoding="utf-8")
