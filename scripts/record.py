"""Record actual Qt widgets during reproducible edits. No user catalog or desktop recording."""
import os
os.environ['QT_SCALE_FACTOR']='1'
from pathlib import Path
from tempfile import TemporaryDirectory
import time
import numpy as np
from PIL import Image,ImageOps
import av
from PySide6.QtGui import QImage
from PySide6.QtCore import Qt
from silvercellar.__main__ import app
from silvercellar.window import Window
from silvercellar.model import Settings
from silvercellar.advisor_ui import AdvisorDialog
from silvercellar.studio import Studio
from silvercellar.roll_ui import RollDialog
from scripts.gallery import OUT, PICS, style


def shot(w):
    image=w.grab().toImage().convertToFormat(QImage.Format_RGB888)
    return Image.frombytes("RGB",(image.width(),image.height()),image.constBits(),"raw","RGB",image.bytesPerLine())


def main(develop_only=False):
    qt=app()
    OUT.mkdir(parents=True,exist_ok=True)
    def wait(fn):
        end=time.monotonic()+120
        while not fn():
            qt.processEvents()
            if time.monotonic()>end:raise TimeoutError("Waiting for a render")
            time.sleep(.006)
        for _ in range(5): qt.processEvents()
    def encode(movie,records):
        with av.open(str(OUT/(movie+".mp4")),'w',options={"movflags":"faststart"}) as m:
            stream=m.add_stream("libx264",rate=24)
            stream.cctx.width=1440
            stream.cctx.height=924
            stream.cctx.pix_fmt="yuv420p"
            stream.cctx.options={"crf":"17","preset":"fast","threads":"4"}
            for img,n in records:
                for i in range(n):
                    for packet in stream.encode(av.VideoFrame.from_image(img)):
                        m.mux(packet)
            for packet in stream.encode(): m.mux(packet)
        with av.open(str(OUT/(movie+'.mp4'))) as data:
            assert sum(1 for _ in data.decode(video=0))==sum(n for _,n in records)
    def gif(name,records):
        gif=[x.resize((810,520),Image.Resampling.LANCZOS) for x,n in records]
        gif[0].save(OUT/(name+'.gif'),save_all=True,append_images=gif[1:],loop=0,
            duration=[round(n*1000/24) for _,n in records],optimize=True)
    with TemporaryDirectory() as tmp:
        w=Window(Path(tmp))
        w.setAttribute(Qt.WA_DontShowOnScreen)
        w.resize(1440,924)
        w.viewer.motion=False
        w.show()
        def ready():
            wait(lambda:not w.loading and not w.debounce.isActive() and not w.viewer.positive.isNull())
        def snap(n,widget=None,title=None):
            qt.processEvents()
            frame=shot(widget or w)
            if title: frame.resize((1440,924),Image.Resampling.LANCZOS).save(OUT/(title+'.png'))
            records.append((ImageOps.pad(frame,(1440,924),color='#141516',method=Image.Resampling.LANCZOS),n))
        def dialog(dlg):
            dlg.setAttribute(Qt.WA_DontShowOnScreen)
            dlg.resize(1440,924)
            dlg.show()
            qt.processEvents()
            return dlg
        try:
            ready()
            w.import_files([PICS/"804.NEF",PICS/"2088.ARW",PICS/"4264.DNG"])
            rows=w.catalog.frames()
            w.select(next(r["id"] for r in rows if r["path"].endswith("804.NEF")),True)
            w.change(style("5203",exposure=.35,contrast=1.11,balance=.09))
            ready()
            wait(lambda:not w.pending)
            records=[]
            snap(36,title="develop")
            w.split.click()
            for value in np.r_[np.linspace(.1,.9,17),np.linspace(.9,.1,17)]:
                w.viewer.divider.move_to(float(value))
                snap(2)
            w.split.click()
            snap(24)
            w.split.click()
            w.switch(1)
            wait(lambda:len(w.comparison.tiles)==6)
            snap(40)
            w.sheet_page(1)
            wait(lambda:len(w.comparison.tiles)==6)
            snap(38,title="stocks")
            w.apply_tile(2)
            ready()
            snap(35)
            w.switch(2)
            wait(lambda:len(w.comparison.tiles)==5)
            snap(36)
            w.apply_tile(2)
            ready()
            w.negative.click()
            snap(27)
            w.negative.click()
            snap(25)
            w.scope_mode()
            wait(lambda:w.strata.panes[0].batch is not None)
            snap(48,title="microscope")
            w.scope_mode()
            ready()
            snap(32)
            gif("develop",records)
            encode("develop",records)
            if develop_only:
                return
            records=[]
            snap(30)
            dlg=dialog(AdvisorDialog(w,w.path,w.settings,"suggest"))
            wait(lambda:not dlg.busy and len(dlg.matches)==5)
            snap(42,dlg,"suggest")
            dlg.choose(2)
            snap(35,dlg)
            dlg.set_target(OUT/"lake-film.jpg")
            wait(lambda:not dlg.busy and len(dlg.matches)==3)
            snap(66,dlg,"reference")
            dlg.choose(1)
            snap(42,dlg)
            dlg.save_all()
            dlg.finish()
            w.change(dlg.settings)
            ready()
            snap(42)
            studio=dialog(Studio(w,w.path,w.settings,3))
            wait(lambda:studio.apply_button.isEnabled())
            studio.kind.setCurrentText("Sky")
            studio.overlay.setChecked(True)
            studio.local[2].setValue(-.85)
            studio.draw(((.5,.5),))
            studio.request()
            wait(lambda:studio.apply_button.isEnabled())
            snap(48,studio,"sky")
            studio.overlay.setChecked(False)
            studio.scopes.pick(1)
            studio.request()
            wait(lambda:studio.apply_button.isEnabled())
            snap(40,studio)
            studio.accept()
            w.change(studio.settings)
            ready()
            snap(32)
            # Exercise twenty actual files. The additional views are crops of our four plates.
            for i in range(15):
                name=("night","harbor","lake","flowers")[i%4]
                with Image.open(OUT/(name+"-source.jpg")) as src:
                    crop=ImageOps.fit(src,(840,520) if i%2 else (520,660),centering=(i/15,.5))
                    path=Path(tmp)/f"{name}-{i}.jpg"
                    crop.save(path,quality=96)
                    w.catalog.add(path)
            roll=dialog(RollDialog(w))
            wait(lambda:roll.compare.isEnabled())
            for k,c in enumerate(roll.selectors):c.setCurrentIndex((1,c.count()-6,c.count()-3)[k])
            roll.proof()
            wait(lambda:len(roll.sheet.tiles)==60)
            assert roll.sheet.isVisible() and roll.sheet.rows==20
            snap(72,roll,"roll")
            roll.fit_button.click()
            snap(52,roll,"review")
            roll.reject()
            snap(32)
            gif("match",records)
            encode("match",records)
        finally:
            w.close()
            qt.processEvents()


if __name__=="__main__":
    import argparse
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--develop-only",action="store_true")
    main(**vars(args.parse_args()))
