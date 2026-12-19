"""Build a searchable offline library of real, exposure-matched film proofs."""
from pathlib import Path
import json

from PIL import Image

from silvercellar import engine
from silvercellar.stocks import CATALOG
from silvercellar.model import Settings
from .gallery import OUT, SEED, keep, read, render, style


def main():
    root=OUT/"proofs"
    root.mkdir(exist_ok=True,parents=True)
    src=read("804.NEF")
    meter=engine.meter(src)
    records=[]
    for i,s in enumerate(CATALOG):
        filename=f"proofs/{i+1:02d}-{s.key}.jpg"
        result=render(src,Settings(stock=i,seed=SEED),max_size=1280,meter_ev=meter)
        result.save(OUT/filename,quality=94,subsampling=0,optimize=True)
        with Image.open(OUT/filename) as proof:
            assert max(proof.size)==1280
            proof.verify()
        records.append(dict(n=f"{i+1:02d}",file=filename,brand=s.brand,name=s.name,
            category=s.category,evidence=s.evidence,process=s.process,iso=s.iso,
            description=s.description,retired=s.discontinued,color=s.color))
    base=Path(__file__).with_suffix(".html").read_text(encoding="utf-8-sig")
    data=json.dumps(records,ensure_ascii=False,indent=1).replace("<","\\u003c")
    page=base.replace("/* STOCK_DATA */",data).replace("{{stock_count}}",str(len(records)))
    (OUT/"library.html").write_text(page,encoding="utf-8",newline="\n")
    night=read("Hansaplatz.jpg")
    for key in ("arc","ember","disposable"):
        keep(render(night,style(key)),key+"-print")
    print(len(records),"proofs | amber light, Hamburg | meter EV",meter)


if __name__=="__main__":
    main()
