"""Rebuild the photographic plates with Silvercellar. Run as python -m scripts.gallery."""
from pathlib import Path
from dataclasses import replace
import json
import numpy as np
from PIL import Image, ImageFont, ImageDraw, ImageOps
from silvercellar import imaging, engine, advisor
from silvercellar.model import DATA, Settings
from silvercellar.stocks import CATALOG

OUT=Path("docs/gallery")
FONT=Path("C:/Windows/Fonts")
BLACK="#11110f"
PAPER="#f1e9d7"
GOLD="#ffad5e"
MUTED="#bcb7aa"
FONTS=("consola.ttf","georgia.ttf","georgiai.ttf","segoeuib.ttf")
PICS=Path(".cache/io")
SEED=212067
LOOKS={f.key:i for i,f in enumerate(CATALOG)}


def text(draw,x,y,message,size=24,color=PAPER,face=0,anchor="lt"):
    font=ImageFont.truetype(str(FONT/FONTS[face]),size)
    draw.text((x,y),message,font=font,anchor=anchor,fill=color)


def plate(width,height):
    canvas=Image.new("RGB",(width,height),BLACK)
    return canvas,ImageDraw.Draw(canvas)


def read(name):
    return imaging.read(DATA/"demos"/name) if name.endswith("jpg") else imaging.read(PICS/name)


def render(a,s=None,**kw):
    if s is not None: a=engine.render(a,s,**kw)
    return Image.fromarray(imaging.display(a))


def keep(image,name):
    image.save(OUT/(name+".jpg"),quality=95,subsampling=0,optimize=True)


def style(key,**kwargs):
    return Settings(stock=LOOKS[key],seed=SEED,**kwargs)


def hero(image):
    canvas,d=plate(1800,670)
    scene=ImageOps.fit(image,(1170,610),centering=(.5,.43))
    canvas.paste(scene,(600,30))
    # Original geometric aperture mark, type hand-set over the matte.
    d.rounded_rectangle((57,77,141,161),16,fill=GOLD)
    for y in (93,118,143):
        d.rounded_rectangle((74,y,124,y+7),3,fill=BLACK)
    d.rectangle((74,96,81,120),fill=BLACK)
    d.rectangle((117,122,124,147),fill=BLACK)
    text(d,165,96,"S I L V E R   /   0 2",22,GOLD)
    text(d,165,130,"DIGITAL DARKROOM",20,MUTED)
    text(d,47,231,"Silver",119,PAPER,1)
    text(d,48,339,"cellar",130,PAPER,2)
    d.line((56,523,543,523),fill="#625945",width=2)
    text(d,57,554,"FILM    /    PRINT    /    MOTION",23,GOLD)
    text(d,57,599,"Hamburg   ·   Daylight 50D",24,MUTED)
    keep(canvas,"cover")


def pair(a,b,name,left,right):
    board,d=plate(1600,600)
    for i,(img,caption) in enumerate(((a,left),(b,right))):
        x=22+790*i
        board.paste(ImageOps.fit(img,(766,502)),(x,20))
        text(d,x,548,("01     " if i==0 else "02     ")+caption,23,GOLD if i else PAPER)
    keep(board,name)


def sheet(a):
    columns=7
    rows=(len(CATALOG)+columns-1)//columns
    canvas,d=plate(columns*334+30,rows*260+120)
    text(d,30,32,"STOCK INDEX    /    ONE METER READING",26,GOLD)
    text(d,canvas.width-30,32,"HAMBURG    ·    35 MM",25,PAPER,0,"rt")
    ev=engine.meter(a)
    for i,stock in enumerate(CATALOG):
        x,y=30+334*(i%columns),96+260*(i//columns)
        photo=render(a,Settings(stock=i,seed=SEED),max_size=370,meter_ev=ev)
        canvas.paste(ImageOps.fit(photo,(306,202)),(x,y))
        text(d,x,y+216,f"{i+1:02}",18,GOLD)
        text(d,x+36,y+216,stock.name,18,PAPER)
    keep(canvas,"sheet")


def details(night,flowers):
    s=style("night",exposure=.55)
    base=render(night,replace(s,halation=0))
    glow=render(night,replace(s,halation=2))
    area=(40,40,550,380)
    pair(base.crop(area),glow.crop(area),"halation","Backing return off","Night 640T   /   200%")
    region=(.43,.21,760,500,.9)
    pair(render(night,replace(s,grain=0),region=region,layer=0),
         render(night,s,region=region,layer=0),"grain","Red layer transmission   /   smooth",
         "Same layer   /   0.9 µm per sample")
    a=imaging.resize(flowers,1400)
    clean=style("portra",exposure=.4)
    pair(render(a,clean),render(a,replace(clean,lens='Helios 44-2',bokeh=.88,
         aperture=2.,focus_m=.82,diffusion=.22)),"lens","Portrait 400","58 mm   /   estimated depth and pupil")


def matching(a):
    source=imaging.resize(a,1100)
    reference=engine.render(source,style("hp5",contrast=1.08,grain=.8),max_size=1100)
    matches=advisor.match(source,reference,Settings(seed=SEED))
    full,d=plate(1600,967)
    text(d,32,32,"A CONTROLLED REFERENCE MATCH    /    THREE RECIPES",26,GOLD)
    for k,(title,pic) in enumerate((("Digital source",render(source)),("Target   /   Silver 400",render(reference)))):
        x=32+779*k
        full.paste(ImageOps.fit(pic,(755,426)),(x,94))
        text(d,x,540,title,22,PAPER)
    for i,match in enumerate(matches):
        x=32+i*519
        full.paste(ImageOps.fit(render(source,match.settings,max_size=1100),(497,301)),(x,590))
        text(d,x,909,f"{'ABC'[i]}   ·   {CATALOG[match.settings.stock].name}",22,GOLD)
        (OUT/f"match-{i+1}.json").write_text(json.dumps(json.loads(match.settings.dump()),indent=2)+"\n")
    keep(full,"match")


def main():
    OUT.mkdir(exist_ok=True,parents=True)
    harbor,night,flowers,lake=[read(k) for k in ("804.NEF","Hansaplatz.jpg","2088.ARW","4264.DNG")]
    day=render(harbor,style("5203",exposure=.35,contrast=1.11,balance=.09))
    hero(day)
    shots=[("harbor",harbor,day,"Hamburg   /   D40X","Daylight 50D"),
           ("night",night,render(night,style("night",exposure=.22)),"Hansaplatz   /   digital","Night 640T"),
           ("flowers",flowers,render(flowers,style("gold",exposure=.55,paper=True)),"Geranium   /   Sony DSLR-A500","Gold 200   /   print"),
           ("lake",lake,render(lake,style("hp5",contrast=1.12)),"Lakeside   /   ProRAW","Silver 400")]
    for name,source,out,title,caption in shots:
        raw=render(source)
        keep(raw,name+"-source")
        keep(out,name+"-film")
        pair(raw,out,name,title,caption)
    details(night,flowers)
    sheet(harbor)
    matching(harbor)
    print("Photographic plates written to",OUT)


if __name__=="__main__":main()
