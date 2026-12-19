"""Time the portable Negs renderer and Silvercellar at matching film-plane pitch."""
import argparse
from pathlib import Path
import hashlib
import json
import re
import statistics
import subprocess
from time import perf_counter
from urllib.request import urlretrieve
import zipfile

import numpy as np
from silvercellar import engine, imaging
from silvercellar.model import Settings, DATA

URL="https://github.com/noahhaasis/negs/releases/download/v0.21.0/Negs-0.21.0-windows-x64-portable.zip"
SHA="3c30e53a88bf247b5cba9faa39fceae7ae7941c608593455819d243fffc9a164"
CACHE=Path(".cache")
NEGS=CACHE/"negs"


def acquire():
    path=CACHE/"negs.zip"
    CACHE.mkdir(exist_ok=True)
    if not path.exists():
        urlretrieve(URL,path)
    with path.open("rb") as f:
        if hashlib.file_digest(f,"sha256").hexdigest()!=SHA:
            raise ValueError("Wrong Negs release")
    with zipfile.ZipFile(path) as z:
        z.extractall(NEGS)


def benchmark(iterations):
    from colour import delta_E, XYZ_to_Lab, sRGB_to_XYZ
    src=DATA/"demos/Hansaplatz.jpg"
    test=CACHE/"negs-in.png"
    imaging.write(test,imaging.read(src),'png')
    image=imaging.read(test)
    params=CACHE/"negs-params.json"
    params.write_text(json.dumps(dict(camera=dict(auto_exposure=False,film_format_mm=36.))))
    out=CACHE/"negs-out.tif"
    cmd=[NEGS/"spektrafilm.exe","process","--data-dir",NEGS/"data",test,"-o",out,
         "--film","kodak_portra_400","--paper","kodak_portra_endura","--bit-depth","16",
         "--no-metadata","--params",params,"--timings","--iters",str(iterations+1)]
    log=subprocess.run(cmd,capture_output=True,text=True,check=True)
    logs=log.stderr+log.stdout
    print(logs)
    ms=[int(x) for x in re.findall(r'Pipeline \(iter \d+\): (\d+) ms',logs)]
    assert len(ms)==iterations+1
    times=[]
    s=Settings(stock=4,paper=True,seed=1234567)
    for _ in range(iterations+1):
        start=perf_counter()
        result=engine.render(image,s,meter_ev=0.)
        times.append(round(1000*(perf_counter()-start),3))
    dest=CACHE/"silver-portra.tif"
    imaging.write(dest,result,'tiff16')
    a,b=imaging.read(dest),imaging.read(out)
    assert a.shape==b.shape==image.shape
    def lab(x):
        return XYZ_to_Lab(sRGB_to_XYZ(x,apply_cctf_decoding=False))
    # Pixel distance between two implementations, never a truth score.
    errors=[]
    for i in range(0,len(a),80):
        errors.append(delta_E(lab(a[i:i+80]),lab(b[i:i+80]),method='CIE 2000'))
    err=np.concatenate(errors)
    report={'Negs':dict(release='0.21.0',archive_sha256=SHA,backend=re.search(r'Backend: (.+)',logs)[1],
                        pipeline_ms=ms,warm_median_ms=statistics.median(ms[1:])),
            'Silvercellar':dict(backend=engine.device(),pipeline_ms=times,warm_median_ms=statistics.median(times[1:])),
            'photo':src.name,'source_sha256':hashlib.sha256(src.read_bytes()).hexdigest(),
            'shape':image.shape,'camera':json.loads(params.read_text())['camera'],
            'difference_de00':dict(mean=float(err.mean()),p95=float(np.percentile(err,95)))}
    Path("validation/negs.json").write_text(json.dumps(report,indent=2)+"\n")
    print(report)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument("--fetch",action="store_true")
    if parser.parse_args().fetch: acquire()
    benchmark(7)
