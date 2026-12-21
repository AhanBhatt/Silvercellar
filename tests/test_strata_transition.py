"""From an arbitrary imported photograph to the 3D emulsion, and back."""
import time
import numpy as np
import pytest
from PySide6.QtCore import QPoint, QPointF, Qt
from PySide6.QtGui import QImage, QWheelEvent
from PySide6.QtTest import QTest
from PySide6.QtWidgets import QApplication

from silvercellar.__main__ import app
from silvercellar.window import Window, DEMOS


@pytest.fixture
def workspace(tmp_path):
    qt=app()
    sample=tmp_path/"portrait.jpg"
    assert QImage(str(DEMOS[0])).scaled(293,397).save(str(sample))
    w=Window(tmp_path/"catalog",[sample])
    w.setAttribute(Qt.WA_DontShowOnScreen)
    w.resize(1127,795)
    w.viewer.motion=False
    w.show()
    def wait(test):
        until=time.monotonic()+60
        while not test():
            qt.processEvents()
            if time.monotonic()>until:
                raise TimeoutError(w.status.text()+w.status.toolTip())
            time.sleep(.005)
        qt.processEvents()
    try:
        wait(lambda:not w.loading and not w.viewer.positive.isNull())
        yield w,wait
    finally:
        w.close()
        qt.processEvents()


def wheel(widget,point,n,*,pixels=False,shift=False):
    pixel,angle=(QPoint(0,60*n),QPoint()) if pixels else (QPoint(),QPoint(0,120*n))
    event=QWheelEvent(point,widget.mapToGlobal(point),pixel,angle,Qt.NoButton,
                      Qt.ShiftModifier if shift else Qt.NoModifier,Qt.NoScrollPhase,False)
    QApplication.sendEvent(widget,event)


@pytest.mark.parametrize("expanded,point,fit_button",[(True,(.083,.909),False),(False,(.956,.127),True)])
def test_wheel_follows_full_frame_into_sites(workspace,expanded,point,fit_button):
    w,wait=workspace
    v=w.viewer
    if not expanded:
        w.panel.click()
        QApplication.processEvents()
    start=v.bounds()
    here=start.topLeft()+QPointF(start.width()*point[0],start.height()*point[1])
    origin=v.mapTo(w,QPointF())
    shape=v.size()
    initial=v.screen_pitch()
    source=w.developer.source
    for i in range(1,33):
        target=v if w.mode==0 else w.strata.panes[0]
        wheel(target,here,1,pixels=i%2==0)
        if w.mode==0:
            continue
        s=w.strata
        p=s.panes[0]
        c=s.camera
        assert s.through and c.mode=="grains"
        assert p.field.image is source
        assert p.size()==shape and p.mapTo(w,QPointF())==origin
        assert c.pitch==pytest.approx(initial/(1.25**i))
        d=np.array((here-QPointF(p.width()/2,p.height()/2)).toTuple())
        coords=c.xy+c.pitch*d/(p.field.width,p.field.height)
        np.testing.assert_allclose(coords,point,rtol=0.,atol=1.e-10)
        if not p.flat and 0<s.grain_opacity()<1:
            wait(lambda:p.batch is not None and not p.pending and p.detail is not None)
            assert p.surface.isVisible()
            assert 0<p.volume_opacity()<1
            break
    else:
        pytest.fail("Wheel never reached the photo/grain transition")
    s.magnify(4,p)
    wait(lambda:not p.pending)
    assert p.volume_opacity()==1
    assert p.surface.scene.grains is p.batch and len(p.batch)>0
    assert p.surface.scene.scientific and s.appearance.buttons[1].isChecked()
    np.testing.assert_array_equal(c.rotation,np.eye(3))
    c.orbit(17,12)
    if fit_button:
        w.fit.click()
    else:
        s.magnify(.0001,p)
    assert w.mode==0 and v.zoom==1 and w.panel.isChecked()==expanded
    np.testing.assert_array_equal(c.rotation,np.eye(3))


def test_photo_wheel_and_microscope_optics(workspace):
    w,wait=workspace
    w.scope.click()
    s=w.strata
    p=s.panes[0]
    wait(lambda:p.batch is not None and not p.pending)
    assert p.surface.scene.scientific and s.appearance.buttons[1].isChecked()
    s.appearance.buttons[0].click()
    w.modes.pick(0)
    s.fit()
    s.magnify(s.camera.pitch/(p.field.cell*.14))
    midpoint=QPointF(p.width()/2,p.height()/2)
    wheel(p,midpoint,1,shift=True)
    assert s.camera.mode=="photo" and p.flat
    s.magnify(.5)
    wheel(p,midpoint,3)
    wait(lambda:not p.pending)
    assert not p.flat and s.camera.mode=="grains" and w.modes.buttons[1].isChecked()
    assert not p.surface.scene.scientific and s.appearance.buttons[0].isChecked()
    wait(lambda:s.objective.isVisible())
    s.objective.click()
    assert s.optics.isVisible()
    s.tracks["aperture"][0].setValue(30)
    s.tracks["focus"][0].setValue(-121)
    s.tracks["angle"][0].setValue(8030)
    s.tracks["lamp"][0].setValue(50)
    scene=p.surface.scene
    assert (scene.angle,scene.lamp,scene.aperture,scene.focus)==(80.30,.5,.3,-1.21)
    s.reset()
    assert p.surface.scene.aperture==0 and p.surface.scene.lamp==0
    w.modes.pick(3)
    wait(lambda:not s.optics.isVisible() and not s.objective.isVisible())
    w.scope.click()
    assert w.mode==0 and w.viewer.zoom==1


def test_zoom_back_from_photo_clears_orbit(workspace):
    w,wait=workspace
    w.scope.click()
    s=w.strata
    p,c=s.panes[0],s.camera
    wait(lambda:p.batch is not None and not p.pending)
    midpoint=QPointF(p.width()/2,p.height()/2)
    c.xy[:]=(.41,.58)
    c.depth=.32
    c.orbit(17,-12)
    rotated=c.rotation.copy()
    s.tracks["separation"][0].setValue(210)
    wheel(p,midpoint,-1)
    assert not p.flat and c.depth==.32
    np.testing.assert_array_equal(c.rotation,rotated)
    # Stop as soon as the integrated image replaces the grains, well before Fit.
    wheel(p,midpoint,-8)
    assert p.flat and not c.fitted
    wheel(p,midpoint,9)
    wait(lambda:not p.pending)
    assert not p.flat and c.mode=="grains"
    assert tuple(c.xy)==(.41,.58) and c.depth==.5
    assert p.surface.scene.gap==2.1 and p.surface.scene.scientific
    np.testing.assert_array_equal(p.surface.scene.axes,np.eye(3))


def test_reverse_zoom_halfway_through_grain_fade(workspace):
    w,wait=workspace
    w.scope.click()
    s=w.strata
    p,c=s.panes[0],s.camera
    wait(lambda:p.batch is not None and not p.pending)
    midpoint=QPointF(p.width()/2,p.height()/2)
    c.orbit(17,-12)
    rotated=c.rotation.copy()
    s.magnify(c.pitch/(p.field.cell*.09),p)
    assert s.grain_opacity()>.45
    np.testing.assert_array_equal(c.rotation,rotated)
    wheel(p,midpoint,-1)
    assert not p.flat and 0<s.grain_opacity()<=.45
    np.testing.assert_array_equal(c.rotation,np.eye(3))
    # Dragging the visible photo should pan it without starting a new orbit.
    origin=midpoint.toPoint()
    QTest.mousePress(p,Qt.LeftButton,pos=origin)
    QTest.mouseMove(p,origin+QPoint(20,10))
    QTest.mouseRelease(p,Qt.LeftButton,pos=origin+QPoint(20,10))
    assert tuple(c.xy)!=(.5,.5)
    np.testing.assert_array_equal(c.rotation,np.eye(3))
    wheel(p,midpoint,1)
    wait(lambda:not p.pending)
    np.testing.assert_array_equal(p.surface.scene.axes,np.eye(3))

    # Section has no partial fade. It remains interactive at the same scale.
    w.modes.pick(2)
    section=c.rotation.copy()
    c.orbit(12,18)
    rotated=c.rotation.copy()
    wheel(p,midpoint,-1)
    assert not p.flat
    np.testing.assert_array_equal(c.rotation,rotated)
    wheel(p,midpoint,-1)
    assert p.flat
    np.testing.assert_array_equal(c.rotation,section)


def test_fit_restores_section_and_hidden_angles(workspace):
    w,wait=workspace
    w.scope.click()
    s=w.strata
    p,c=s.panes[0],s.camera
    wait(lambda:p.batch is not None and not p.pending)
    section=c.rotations["section"].copy()
    for mode in (1,3,2):
        w.modes.pick(mode)
        c.orbit(12,23)
    w.fit.click()
    s.magnify(c.pitch/.085)
    assert not p.flat and c.mode=="section"
    np.testing.assert_array_equal(c.rotation,section)
    for mode in ("grains","light"):
        np.testing.assert_array_equal(c.rotations[mode],np.eye(3))


def test_close_strata_clears_orbit_before_saving_or_reopening(workspace):
    w,wait=workspace
    w.scope.click()
    s=w.strata
    p,c=s.panes[0],s.camera
    wait(lambda:p.batch is not None and not p.pending)
    section=c.rotations["section"].copy()
    c.xy[:]=(.41,.58)
    c.depth=.32
    for mode in (1,3,2):
        w.modes.pick(mode)
        c.orbit(17,-12)
    s.tracks["separation"][0].setValue(210)
    w.scope.click()
    assert w.mode==0 and c.depth==.5
    np.testing.assert_array_equal(c.rotation,section)
    for mode in ("grains","light"):
        np.testing.assert_array_equal(c.rotations[mode],np.eye(3))
    for bookmark in (w.catalog.get("strata"),w.catalog.get("strata_positions")[str(w.key)]):
        assert bookmark["depth"]==.5
        np.testing.assert_array_equal(bookmark["angles"]["grains"],np.eye(3))
    w.scope.click()
    wait(lambda:p.batch is not None and not p.pending)
    assert tuple(c.xy)==(.41,.58) and p.surface.scene.gap==2.1
    np.testing.assert_array_equal(p.surface.scene.axes,section)
    w.modes.pick(1)
    np.testing.assert_array_equal(p.surface.scene.axes,np.eye(3))
