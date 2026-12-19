"""Rebuild the process diagrams and measured figures from checked-in records."""
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps
from .gallery import plate, text, OUT, GOLD, PAPER, MUTED, style, render, SEED
from silvercellar import imaging, engine
from silvercellar.model import DATA

GRID="#49453e"
RGB=["#ff896c","#90dcb1","#8dc9ff"]


def record(name):
    return json.loads(Path(f"validation/{name}.json").read_text(encoding="utf-8"))


def page(title, number, h):
    img, draw=plate(1600,h)
    text(draw,46,38,"SILVERCELLAR     /     PLATE  "+number,22,GOLD)
    text(draw,46,86,title,46,PAPER,1)
    return img, draw


def save(img,name):
    img.save(OUT/(name+".png"), optimize=True)


def process():
    img,d=page("One exposure, three ways to inspect the film", "01", 580)
    photo=imaging.read(DATA/"demos/Hansaplatz.jpg")
    raw=imaging.resize(photo,960)
    s=style("5219",exposure=.3,paper=True)
    # Use the same negative for the transmission view, sample and print.
    negative,color=engine.render(raw,s,negative="both")
    region=(.43,.21,355,246,1.3)
    parts=[("Light", "01  /  DIGITAL SOURCE",render(raw)),
           ("Transmission","02  /  NEGATIVE",render(negative)),
           ("Dye clouds","03  /  RED  ·  1.3 µm",render(raw,s,region=region,layer=0)),
           ("Print","04  /  2383",render(color))]
    for i,(label,detail,pic) in enumerate(parts):
        x=46+i*382
        img.paste(ImageOps.fit(pic,(355,246)),(x,174))
        text(d,x,457,label,32,PAPER,1)
        text(d,x,515,detail,22,GOLD)
    save(img,"process")


def architecture():
    img,d=page("Inside the darkroom","02",638)
    rows=[
        ("Photographs", "RAW · TIFF · JPEG · EXR", "Qt editor", "Catalog · versions · rolls", "Worker queue","Preview · proof · export"),
        ("Moving images", "PyAV · OpenFX bridge", "Frame plan","Shots · time · recipe", "Linear RGB","One film renderer"),
        ("Output","ICC · HDR · video", "Scan or print", "Dyes · paper · scanner", "Film plane", "CPU · CUDA · OpenCL")]
    for i,row in enumerate(rows):
        y=168+147*i
        for j in range(3):
            x=46+523*j
            d.rounded_rectangle((x,y,x+455,y+116),9,fill="#25231f",outline=GRID,width=2)
            text(d,x+24,y+18,row[j*2],32,GOLD if j==2 else PAPER,1)
            text(d,x+24,y+72,row[j*2+1],23,MUTED)
            if j<2:
                arrow="→" if i<2 else "←"
                text(d,x+489,y+53,arrow,38,GOLD,3,"mm")
    for y in (284,431):
        d.line((1320,y,1320,y+27),fill=GOLD,width=3)
        d.polygon(((1312,y+20),(1320,y+31),(1328,y+20)),fill=GOLD)
    save(img,"architecture")


def curves():
    img,d=page("VISION3 500T    /    Source readings","03",652)
    for i,ch in enumerate("RGB"):
        x=1302+i*83
        d.ellipse((x,98,x+17,115),fill=RGB[i])
        text(d,x+28,94,ch,26)
    for i,(title,xlab,suffix,xs,ys) in enumerate([
            ("Density  /  D","Exposure · EV","",[-8,-4,0,4,8],[0,1,2,3]),
            ("MTF  /  %","Frequency · cycles/mm","_mtf",[0,20,40,60,80],[0,40,80,120]),
            ("Granularity  /  1000 × σD","Density · D","_rms",[0,1,2,3],[0,10,20,30,40])]):
        table=np.loadtxt(DATA/"curves"/("5219"+suffix+".csv"),delimiter=",",skiprows=1)
        x=102+502*i
        text(d,x-46,185,title,28,PAPER,1)
        X=lambda a:x+403*(a-xs[0])/(xs[-1]-xs[0])
        Y=lambda b:495-235*b/ys[-1]
        for q in ys:
            d.line((x,Y(q),x+403,Y(q)),fill=GRID,width=2)
            text(d,x-14,Y(q),str(q),22,MUTED,anchor="rm")
        for q in xs:
            text(d,X(q),525,str(q),22,MUTED,anchor="mm")
        text(d,x+201,580,xlab,24,GOLD,anchor="mm")
        for j,col in enumerate(RGB):
            u=table[:,j if i==2 else 0]
            v=table[:,j+(3 if i==2 else 1)]*[1,100,1000][i]
            assert v.max()<=ys[-1] and u.max()<=xs[-1]
            pts=[(X(a),Y(b)) for a,b in zip(u,v)]
            d.line(pts,fill=col,width=4)
            for a,b in pts:d.ellipse((a-5,b-5,a+5,b+5),fill=col)
    save(img,"science")


def timing():
    img,d=page("From file to photograph","04",604)
    bench,qt=record("benchmark")["runs"],record("interaction")["runs"]
    for j,(caption,limit) in enumerate([("First preview",500),("Slider to paint · p95",35),("JPEG export",2000)]):
        x=48+j*512
        text(d,x,188,caption,29,PAPER,1)
        for i,(mp,v) in enumerate(bench.items()):
            y=252+86*i
            t=[v['open_s']*1000,qt[mp]['p95_develop_paint'][1],v['export_s']*1000][j]
            target=([150,250,500],[33]*3,[500,1000,2000])[j][i]
            text(d,x,y,mp+" MP",22,MUTED)
            d.rectangle((x+87,y,x+349,y+19),fill=GRID)
            d.rectangle((x+87,y,x+87+t*262/limit,y+19),fill=GOLD)
            k=x+87+262*target/limit
            d.line((k,y-7,k,y+27),fill=PAPER,width=3)
            text(d,x+370,y,f"{t:.1f}",23)
    text(d,48,532,"Milliseconds    /    Light ticks mark the targets    /    Default recipe, JPEG input, 1600 px preview",23,MUTED)
    save(img,"timing")


def compare():
    img,d=page("Portra 400 on Endura","05",602)
    a,b=record("comparison"),record("negs")
    pairs=[("GPU   /   7 warm runs",b,"Silvercellar","Negs","CUDA","WGPU",40),
           ("CPU   /   3 warm runs",a,"Silvercellar-cpu","spektrafilm","CPU","CPU",8000)]
    for i,(label,obs,k1,k2,t1,t2,scale) in enumerate(pairs):
        x=48+i*780
        text(d,x,192,label,25,GOLD)
        for j,(key,backend) in enumerate([(k1,t1),(k2,t2)]):
            ms=obs[key]['warm_median_ms']
            y=265+j*123
            text(d,x,y,key.split("-")[0]+"  ·  "+backend,28,PAPER,1)
            text(d,x+700,y+3,f"{ms:,.2f} ms",26,PAPER,0,"rt")
            d.rectangle((x,y+53,x+700,y+76),fill=GRID)
            d.rectangle((x,y+53,x+700*ms/scale,y+76),fill=GOLD if j==0 else "#adbcba")
    text(d,48,526,"1800 × 1200   /   Median development time   /   Separate scales   /   Negs adapter unspecified",24,MUTED)
    save(img,"comparison")


if __name__=="__main__":
    OUT.mkdir(parents=True,exist_ok=True)
    curves()
    timing()
    compare()
    architecture()
    process()
