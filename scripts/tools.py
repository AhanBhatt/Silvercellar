"""Prepare build tools or regenerate vendored artwork from pinned sources."""
import hashlib
import json
from io import BytesIO
from pathlib import Path
import sys
import tarfile
from urllib.request import urlopen
import zipfile

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".cache"
DATA = ROOT / "silvercellar" / "data"

def fetch(name):
    entry = json.loads((ROOT / "scripts/tools.json").read_text())[name]
    CACHE.mkdir(exist_ok=True)
    path = CACHE / name
    if not path.exists():
        with urlopen(entry["url"], timeout=90) as response:
            path.write_bytes(response.read())
    if hashlib.sha256(path.read_bytes()).hexdigest() != entry["sha256"]:
        raise ValueError(f"Checksum failed for {path}")
    return path

def artwork():
    from PIL import Image
    from PySide6.QtSvg import QSvgRenderer
    from PySide6.QtGui import QImage, QPainter
    from PySide6.QtCore import QBuffer, QIODevice
    target = DATA / "icons"
    target.mkdir(exist_ok=True)
    icons = """folder-open folder-plus panels-top-left columns-2 image grid-2x2 grid-3x3
        panel-right sliders-horizontal undo-2 redo-2 rotate-ccw copy plus minus check
        chevron-down chevron-left chevron-right x scan microscope zoom-in zoom-out eye
        layers download list-ordered pause play arrow-up-to-line loader-circle circle-help
        bookmark bookmark-plus trash-2 info ellipsis settings-2 images aperture film
        save clipboard-paste sun focus maximize-2 crop circle-check triangle-alert move
        square-split-horizontal camera command keyboard flask-conical""".split()
    with tarfile.open(fetch("lucide.tgz")) as package:
        for icon in icons:
            name = f"{icon}.svg"
            (target / name).write_bytes(package.extractfile("package/icons/" + name).read())
        (DATA / "licenses/Lucide.txt").write_bytes(package.extractfile("package/LICENSE").read())
    im = QImage(256, 256, QImage.Format.Format_ARGB32)
    im.fill(0)
    painter = QPainter(im)
    QSvgRenderer(str(DATA / "mark.svg")).render(painter)
    painter.end()
    buf = QBuffer()
    buf.open(QIODevice.OpenModeFlag.WriteOnly)
    im.save(buf, "PNG")
    Image.open(BytesIO(bytes(buf.data()))).save(DATA / "Silvercellar.ico", sizes=[(n,n) for n in (16,24,32,48,64,128,256)])

if __name__ == "__main__":
    for task in sys.argv[1:]:
        if task == "artwork":
            artwork()
        elif task in {"inno", "gh"}:
            with zipfile.ZipFile(fetch(task + ".zip")) as archive:
                archive.extractall(CACHE / task)
        else:
            raise SystemExit("Use tools.py artwork, inno or gh")
