"""Capture live Qt paints in an isolated Silvercellar catalog. No compositing."""
import os
os.environ["QT_SCALE_FACTOR"] = "1"
from pathlib import Path
import tempfile
import time

import av
import numpy as np
from PIL import Image
from PySide6.QtCore import QPoint, Qt
from PySide6.QtTest import QTest

from silvercellar.__main__ import app
from silvercellar.window import Window
from silvercellar.model import Settings
from .record import shot
from .gallery import OUT


def record(qt,w,out,stream):
    def wait(fn):
        end = time.monotonic()+60
        while not fn():
            qt.processEvents()
            time.sleep(.002)
            if time.monotonic()>end:
                raise TimeoutError("Waiting for a developed frame")
        for _ in range(4):
            qt.processEvents()
    w.viewer.motion = False
    w.resize(1440,924)
    w.show()
    w.change(Settings(stock=4,seed=417))
    wait(lambda:not w.loading and not w.debounce.isActive() and not w.viewer.positive.isNull())
    QTest.keyClick(w,Qt.Key_M)
    if w.mode!=4:
        w.scope.click()
    s = w.strata
    a,b = s.panes
    wait(lambda:a.batch is not None and not a.pending)
    print(a.surface.backend,flush=True)
    if "OpenGL" not in a.surface.backend:
        raise RuntimeError("This recording documents the native OpenGL path")
    samples = []
    length = 0
    def take(n=2,still=None,gif=False):
        nonlocal length
        wait(lambda:not a.pending and not b.pending and
             (not s.comparing or b.batch is not None))
        if a.issue or b.issue:
            raise ValueError(a.issue or b.issue)
        qt.processEvents()
        image = shot(w)
        if image.size!=(1440,924):
            image = image.resize((1440,924),Image.Resampling.LANCZOS)
        if still:
            image.save(OUT/("strata-"+still+".png"))
        if gif:
            samples.append((image.resize((800,514),Image.Resampling.LANCZOS),n))
        length += n
        for _ in range(n):
            frame = av.VideoFrame.from_image(image)
            for packet in stream.encode(frame):
                out.mux(packet)

    w.modes.pick(0)
    w.fit.click()
    QTest.qWait(90)
    take(28,"frame")
    nav = s.nav.bounds()
    pos = nav.topLeft().toPoint()+QPoint(round(nav.width()*.67),round(nav.height()*.44))
    QTest.mouseClick(s.nav,Qt.LeftButton,pos=pos)
    for _ in range(10):
        s.magnify(1.8)
        # Record each resolved aperture, omitting computation waits.
        wait(lambda:a.detail is not None and a.detail[0][-1]==s.camera.pitch)
        take(3)
    take(18,"photo")
    w.modes.pick(1)
    s.reset()
    QTest.qWait(70)
    take(24,"grains",True)
    origin = a.rect().center()
    QTest.mousePress(a,Qt.LeftButton,pos=origin)
    for i in range(1,43):
        QTest.mouseMove(a,origin+QPoint(i*2,int(95*np.sin(i/23.))))
        take(2,gif=i%3==0)
    QTest.mouseRelease(a,Qt.LeftButton,pos=origin+QPoint(84,92))
    s.reset()
    for _ in range(12):
        s.magnify(1.082)
        take(2)
    for x in range(0,320,5):
        pos = origin+QPoint(x,-x//3)
        k = a.surface.pick(pos.x(),pos.y())
        if k>=0 and a.batch[k]["state"]==2:
            QTest.mouseClick(a,Qt.LeftButton,pos=pos)
            break
    wait(lambda:s.reading.isVisible())
    take(44,"inspect",True)
    s.actual.click()
    wait(lambda:not a.pending and a.detail is not None and a.detail[0][-1]==a.field.pitch)
    QTest.qWait(60)
    take(30,"pixel",True)
    s.actual.click()
    wait(lambda:not a.flat and not a.pending)
    s.appearance.pick(1)
    take(26,"scientific",True)
    s.reset()
    w.modes.pick(2)
    s.magnify(1.95)
    s.tracks["section"][0].setValue(1460)
    QTest.qWait(50)
    for i in range(15):
        s.tracks["separation"][0].setValue(i*19)
        take(2,gif=i%3==0)
    take(30,"section",True)
    for layer in (3,2,1,0):
        s.layers.pick(layer)
        take(10)
    w.modes.pick(3)
    s.appearance.pick(0)
    wait(lambda:s.reading.isVisible() and "Center ray" in s.reading.text())
    take(24,"light")
    s.appearance.pick(1)
    take(20)
    w.modes.pick(1)
    s.reset()
    s.appearance.pick(0)
    w.set_comparison("compare",s)
    s.reference(Settings(stock=5, push=1., exposure=.5))
    s.magnify(1.6)
    QTest.qWait(100)
    take(36,"compare",True)
    origin = a.rect().center()
    QTest.mousePress(a,Qt.LeftButton,pos=origin)
    for i in range(1,23):
        QTest.mouseMove(a,origin-QPoint(i*3,i*2))
        take(2,gif=i%4==0)
    QTest.mouseRelease(a,Qt.LeftButton,pos=origin-QPoint(66,44))
    s.actual.click()
    wait(lambda:not a.pending and not b.pending and a.detail is not None and b.detail is not None)
    QTest.mouseClick(a,Qt.LeftButton,pos=a.rect().center())
    wait(lambda:"B RGB" in s.reading.text())
    take(42,"paired",True)
    s.reset()
    w.fit.click()
    QTest.qWait(200)
    take(40,"prints")
    for packet in stream.encode():
        out.mux(packet)
    images = [s[0] for s in samples]
    images[0].save(OUT/"strata.gif",save_all=True,append_images=images[1:],loop=0,
                   duration=[max(95,round(n*1000/24)) for _,n in samples],optimize=True)
    return length


def main():
    qt=app()
    movie=OUT/"strata.mp4"
    with tempfile.TemporaryDirectory() as temp:
        w=Window(Path(temp))
        w.setAttribute(Qt.WA_DontShowOnScreen)
        try:
            with av.open(str(movie),"w",options={"movflags":"faststart"}) as m:
                stream=m.add_stream("libx264",rate=24)
                stream.cctx.width,stream.cctx.height=1440,924
                stream.cctx.pix_fmt="yuv420p"
                stream.cctx.options={"crf":"17","preset":"fast","threads":"5"}
                length=record(qt,w,m,stream)
        finally:
            w.close()
            qt.processEvents()
    with av.open(str(movie)) as playback:
        assert sum(1 for _ in playback.decode(video=0))==length
    print("Decoded",length,"frames")


if __name__=="__main__":
    main()
