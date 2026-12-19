"""Generate explanatory plates from the emulsion field and recorded measurements."""
import json
from pathlib import Path
import numpy as np
from PIL import Image

from .gallery import plate, text, GOLD, PAPER, MUTED, OUT
from silvercellar import imaging, emulsion
from silvercellar.model import DATA, Settings

BLUE,GREEN,RED = "#8bbdff", "#80dbbb", "#ef9189"
LINE = "#393831"


def section():
    src = imaging.read(DATA/"demos"/"Hansaplatz.jpg")
    f = emulsion.Field(src,Settings(stock=4,seed=417),backend="cpu")
    # A thin horizontal cut at the selected site's depth through the photo.
    x0,y = 24176.,10601.625
    rows = f.tile(x0-33,y-9,x0+33,y+9)
    x = x0+(np.arange(1152)+.5)/24-24
    z = (np.arange(432)+.5)/24
    density = np.zeros((3,len(z),len(x)))
    for r in rows[rows["state"]==2]:
        ix = np.nonzero(abs(x-r["x"])<r["radius"])[0]
        if not len(ix) or abs(y-r["y"])>=r["radius"]:
            continue
        density[r["layer"]][:,ix] += emulsion.profile(r,x[ix],y,z[:,None])
    peak = density.max()
    ink = np.array([[234,94,82],[52,215,154],[66,146,245]])
    rgb = np.clip((density/peak).transpose(1,2,0)**.52@ink+[17,19,23],0,255)
    canvas,d = plate(1800,964)
    text(d,62,48,"S I L V E R C E L L A R     /     S T R A T A                                      01     THE COATING",23,GOLD)
    text(d,60,108,"Light through three records",60,PAPER,1)
    text(d,66,200,"Hansaplatz    ·    Portrait 400    ·    35 mm    ·    seed 417    ·    y = 10.601625 mm",24,MUTED)
    X,Y=120,300
    canvas.paste(Image.fromarray(rgb.astype("u1")),(X,Y))
    for i in range(4):
        yy=Y+144*i
        d.line((X,yy,X+1152,yy),LINE,2)
        text(d,96,yy,str(i*6),24,MUTED,anchor="rm")
    text(d,X,255,"DEPTH  /  µm",21,MUTED)
    text(d,X+1150,255,"LIGHT ENTERS  ↓",21,GOLD,anchor="rt")
    for i,(name,tint,dye) in enumerate([("Blue",BLUE,"yellow dye"),("Green",GREEN,"magenta dye"),("Red",RED,"cyan dye")]):
        yy=Y+144*i
        text(d,1316,yy+32,name+" sensitivity",32,tint,1)
        text(d,1316,yy+82,dye,24,MUTED)
    for i in range(7):
        px=X+i*192
        d.line((px,733,px,746),PAPER,2)
        text(d,px,755,str(i*8),22,MUTED,anchor="mt")
    text(d,1330,756,"Distance on film  /  µm",22,MUTED)
    text(d,66,828,"Each point sums the developed density at that depth. Color identifies the sensitivity record.",27,PAPER,1)
    text(d,66,892,f"Estimated geometry    ·    peak {peak:.3f} D/µm    ·    display exponent 0.52    ·    true X/Z scale",22,MUTED)
    canvas.save(OUT/"strata-density.png")


def charts():
    data=json.loads(Path("validation/strata.json").read_text())
    canvas,d=plate(1800,820)
    text(d,64,48,"S I L V E R C E L L A R     /     S T R A T A                                      02     MEASUREMENTS",23,GOLD)
    text(d,60,100,"What reaches the scanner",60,PAPER,1)
    text(d,65,190,"Kodak VISION3 500T  5219    ·    green record    ·    chart readings and simulated response",25,MUTED)
    for j,(key,title,xlabel,ymax) in enumerate([("wedge","Optical density","Exposure  /  stops",3.),
                                            ("mtf","Modulation transfer","Spatial frequency  /  cycles per mm",1.2),
                                            ("rms","RMS granularity  × 1000","Exposure  /  stops",20.)]):
        rec=data["chart"]["5219"][key]
        x = np.array(rec["x"])
        y1,y2 = [np.array(rec[k])[:,1] for k in ("target","measured")]
        assert max(y1.max(),y2.max())<=ymax
        x0 = 122+j*565
        text(d,x0-46,275,title,31,PAPER,1)
        for t in np.linspace(0.,1.,5):
            y=615-t*260
            d.line((x0,y,x0+435,y),LINE,1)
            text(d,x0-12,y,f"{ymax*t:g}",19,MUTED,anchor="rm")
        xx = (x-x[0])/(x[-1]-x[0])*435+x0
        for i in range(len(x)):
            if len(x)>8 and i%3:
                continue
            text(d,xx[i],630,f"{x[i]:g}",20,MUTED,anchor="mt")
        for values,color in ((y2,GOLD),(y1,GREEN)):
            yy = 615-values/ymax*260
            if color==GOLD:
                d.line(list(zip(xx,yy)),color,4)
            else:
                for px,py in zip(xx,yy):
                    d.ellipse((px-6,py-6,px+6,py+6),outline=color,width=3)
        text(d,x0+217,675,xlabel,20,MUTED,anchor="mt")
    text(d,68,748,"○   Manufacturer chart",23,GREEN,3)
    text(d,415,748,"—   Simulation",23,GOLD,3)
    text(d,715,749,"Same-chart checks. Profile fitting uses these data.",23,MUTED)
    canvas.save(OUT/"strata-response.png")


def timing():
    results=json.loads(Path("validation/strata-navigation.json").read_text())
    canvas,d=plate(1800,790)
    text(d,62,48,"S I L V E R C E L L A R     /     S T R A T A                                      03     NAVIGATION",23,GOLD)
    text(d,60,105,"Frame time across the workbench",58,PAPER,1)
    text(d,65,198,f"{results['frames_per_trial']} frames per view   ·   {results['viewport'][0]} × {results['viewport'][1]} viewport   ·   Qt frame swaps   ·   milliseconds",24,MUTED)
    end=max(25,5*np.ceil(max(row["p95_ms"] for row in results["trials"])/5))
    def xpos(ms):
        return 346+ms*882/end
    for t in np.arange(0,end+1,5):
        x=xpos(t)
        d.line((x,295,x,677),LINE,1)
        text(d,x,265,f"{t:g}",20,MUTED,anchor="mt")
    for x,name in [(1330,"p50"),(1485,"p95"),(1660,"FPS")]:
        text(d,x,265,name,22,MUTED,anchor="mt")
    for i,r in enumerate(results["trials"]):
        y=337+i*76
        text(d,68,y,r["name"],30,PAPER,1,"lm")
        d.rectangle((346,y-12,xpos(r["p95_ms"]),y+12),"#77522f")
        d.rectangle((346,y-12,xpos(r["p50_ms"]),y+12),GOLD)
        for x,k in [(1330,"p50_ms"),(1485,"p95_ms"),(1660,"fps")]:
            text(d,x,y,f"{r[k]:.2f}",26,PAPER,anchor="mm")
    d.line((xpos(1000/60),298,xpos(1000/60),676),GREEN,3)
    text(d,68,715,"Green line     16.67 ms per frame at 60 Hz",23,GREEN)
    text(d,815,715,"Amber     median and 95th percentile",23,GOLD)
    canvas.save(OUT/"strata-timing.png")


if __name__=="__main__":
    section()
    charts()
    if Path("validation/strata-navigation.json").exists():
        timing()
