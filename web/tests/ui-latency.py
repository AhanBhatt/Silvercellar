"""Run as Python from the repository root with NODE_PATH set for Playwright."""
from pathlib import Path
from PIL import Image, ImageOps
from statistics import median
import hashlib, json, subprocess

dest=Path(".cache/browser-latency")
dest.mkdir(parents=True,exist_ok=True)
sizes={12:(4242,2828),24:(6000,4000),48:(8484,5656)}
with Image.open("silvercellar/data/demos/Hansaplatz.jpg") as source:
    for mp,dims in sizes.items():
        ImageOps.fit(source.convert("RGB"),dims,method=Image.Resampling.LANCZOS).save(
            dest/f"{mp}.jpg",quality=95,subsampling=0)
subprocess.run(["node",str(Path(__file__).with_suffix(".cjs"))],check=True)
data=json.loads((dest/"timings.json").read_text())
for mp,dims in sizes.items():
    row=data["cases"][str(mp)]
    row["input_sha256"]=hashlib.sha256((dest/f"{mp}.jpg").read_bytes()).hexdigest()
    with Image.open(dest/f"{mp}-output.jpg") as image:
        assert image.size==dims and image.format=="JPEG"
        image.load()
    row["median_edit_ms"]=round(median(row["edits_ms"]),2)
(dest/"results.json").write_text(json.dumps(data,indent=2)+"\n",encoding="utf8")

