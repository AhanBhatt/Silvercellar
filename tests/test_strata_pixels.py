"""Export-grid alignment and the two-way pixel inspection workflow."""
from types import SimpleNamespace
import time

import numpy as np
import pytest
from PySide6.QtCore import Qt, QPointF
from PySide6.QtGui import QImage

from silvercellar.__main__ import app
from silvercellar.model import Settings
from silvercellar.strata_space import Camera
from silvercellar.window import Window
from silvercellar.workers import bitmap


@pytest.mark.parametrize("ratio", (1.,1.25,1.5,1.75,2.))
def test_grid_intersects_frame_on_device_pixel_boundaries(ratio):
    camera = Camera()
    pitch = 245000./3871
    f = SimpleNamespace(pitch=pitch,width=3871*pitch,height=2545*pitch)
    for width,height in [(102,103),(103,106),(1820,780),(3840,2160)]:
        for point in [(0.,0.),(.43,.24),(.5,.5),(.99,.998),(1.,1.)]:
            camera.xy[:] = point
            (l,t),(x,y,w,h,p) = camera.pixel_grid(f,width,height,ratio)
            assert p==pitch
            for offset,center,size,total,display in ((l,x,w,3871,width),(t,y,h,2545,height)):
                first = center*total-size*.5
                assert offset*ratio==pytest.approx(round(offset*ratio),abs=1.e-10)
                assert first==pytest.approx(round(first),abs=1.e-10)
                assert first>=-1.e-10 and first+size<=total+1.e-10 and size>=1
                assert round(offset*ratio+first)>=0
                assert round(offset*ratio+first)+size<=int(display*ratio+.5)
            assert tuple(camera.xy)==point


def pixels(image):
    img = image.convertToFormat(QImage.Format_RGB888)
    data = np.frombuffer(img.constBits(),np.uint8).reshape(img.height(),img.bytesPerLine())
    return data[:,:img.width()*3].copy().reshape(img.height(),img.width(),3)


def test_native_camera_and_rgb(tmp_path):
    qt=app()
    def wait(predicate):
        end=time.monotonic()+90
        while not predicate():
            qt.processEvents()
            if time.monotonic()>end:
                raise TimeoutError(w.status.text()+" / "+w.status.toolTip())
            time.sleep(.005)
        qt.processEvents()

    w=Window(tmp_path)
    w.setAttribute(Qt.WA_DontShowOnScreen)
    w.resize(1199,811)
    w.show()
    try:
        w.change(Settings(stock=4,format="8mm",seed=445))
        wait(lambda:not w.loading and not w.viewer.positive.isNull())
        w.scope.click()
        s=w.strata
        p=s.panes[0]
        wait(lambda:p.batch is not None and not p.pending)
        c,f=s.camera,p.field
        c.xy[:]=(.431289,.608307)
        previous=c.center(f)
        c.orbit(12,-7)
        s.actual.click()
        wait(lambda:p.detail is not None and not p.pending)
        assert c.mode=="photo" and s.actual.isChecked()
        np.testing.assert_array_equal(c.rotations["grains"],np.eye(3))
        assert c.pitch==pytest.approx(f.pitch*p.devicePixelRatioF())
        assert p.detail[0][-1]==f.pitch
        np.testing.assert_array_equal(c.center(f),previous)
        (cx,cy,n,m,pitch),layer,image=p.detail
        assert layer==-1 and image.size().toTuple()==(n,m)
        x0,y0=round(cx*f.width/pitch-n*.5),round(cy*f.height/pitch-m*.5)
        # Sample the composited viewport in its unobstructed center.
        whole = f.region()
        crop = whole[y0:y0+m,x0:x0+n]
        actual=pixels(image)
        expected=pixels(bitmap(crop))
        delta=np.abs(actual.astype(int)-expected)
        assert delta.max()<=1 and delta.mean()<.01
        screen=pixels(p.grab().toImage())
        left,top=p.frame_rect().topLeft().toTuple()
        u,v=round(left*p.devicePixelRatioF())+x0,round(top*p.devicePixelRatioF())+y0
        a,b=n//2,m//2
        np.testing.assert_array_equal(screen[v+b-12:v+b+12,u+a-12:u+a+12],
                                      actual[b-12:b+12,a-12:a+12])
        target=QPointF((u+a+.5)/p.devicePixelRatioF(),(v+b+.5)/p.devicePixelRatioF())
        p.pick_pixel(target)
        wait(lambda:s.reading.isVisible())
        assert f"Pixel  {x0+a}, {y0+b}" in s.reading.text()
        for component in crop[b,a]:
            assert f"{component:.4f}" in s.reading.text()
        s.actual.click()
        wait(lambda: not p.pending)
        assert c.mode=="grains" and c.pitch==.085 and not s.actual.isChecked()
        np.testing.assert_array_equal(c.rotation,np.eye(3))
        np.testing.assert_array_equal(c.center(f),previous)
        # Frame-specific positions survive a round trip through the roll.
        c.orbit(-6,11)
        w.roll.setCurrentRow(1)
        wait(lambda:p.field is not None and p.field.image is not f.image)
        s.camera.xy[:]=(.724,.22)
        w.roll.setCurrentRow(0)
        wait(lambda:p.field is not None and p.field.settings==f.settings and not p.pending)
        np.testing.assert_array_equal(s.camera.center(p.field),previous)
        np.testing.assert_array_equal(s.camera.rotation,np.eye(3))
    finally:
        w.close()
        qt.processEvents()
