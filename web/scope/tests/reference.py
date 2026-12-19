"""Generate a transient corpus from desktop Qt OpenGL and the real film field.

The web test loads exactly these 72-byte records so its pixel comparison isolates
the graphics implementation. Separate tests compare the browser film engine.
"""
from pathlib import Path
import os
import sys

import numpy as np

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT))
os.environ["QT_SCALE_FACTOR"] = "1"
os.environ["SILVERCELLAR_STRATA"] = "gl"

from PySide6.QtCore import Qt
from PySide6.QtGui import QImage
from silvercellar import emulsion, imaging
from silvercellar.__main__ import app
from silvercellar.model import Settings, DATA
from silvercellar.strata_gl import create_surface
from silvercellar.strata_space import spin


def main():
    out = ROOT / ".cache" / "scope-web"
    out.mkdir(exist_ok=True, parents=True)
    source = imaging.read(DATA / "demos" / "Hansaplatz.jpg")
    field = emulsion.Field(source, Settings(stock=4, seed=417), backend="cpu")
    assert (field.cell,field.width,field.height) == (3.,36000.,24000.)
    center = np.array([18000.,12000.,9.])
    batch = field.tile(17920,11920,18080,12080)
    raw = batch.view("<f4").reshape(-1,18).copy()
    for index, name in [(8,"layer"),(9,"state"),(14,"cell_x"),(15,"cell_y")]:
        raw[:,index] = batch[name]
    raw.tofile(out / "sites.bin")
    print(len(batch), "sites",flush=True)

    qt = app()
    surface = create_surface()
    surface.setAttribute(Qt.WA_DontShowOnScreen)
    surface.resize(640,360)
    surface.show()
    try:
        qt.processEvents()
        assert surface.backend.startswith("OpenGL"), surface.diagnostic
        print(surface.backend)
        for name in ("grains","section","light","scientific"):
            rotation = (np.eye(3) if name=="light" else spin(-np.pi/2,0,0) if name=="section"
                        else spin(-58*.008,31*.008,0))
            surface.present(batch,center,rotation,.085,mode="grains" if name=="scientific" else name,
                            cell=field.cell,scientific=name in ("section","scientific"),
                            section_um=12.,separation=2. if name=="section" else 0.)
            image = surface.capture().convertToFormat(QImage.Format_RGBA8888)
            assert image.size().toTuple()==(640,360), "Run at 100% system scaling."
            image.save(str(out / (name+".png")))
            pixels = np.frombuffer(image.constBits(),np.uint8).reshape(360,640,4)
            pixels[:,:,:3].tofile(out / (name+".bin"))
    finally:
        surface.close()
        qt.processEvents()


if __name__=="__main__":
    main()
