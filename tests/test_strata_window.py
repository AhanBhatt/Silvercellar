"""Exercise actual QWidgets and catalog persistence with a disposable film roll."""
import time

import numpy as np
import pytest
from PySide6.QtCore import Qt, QPoint, QPointF
from PySide6.QtGui import QWheelEvent, QImage
from PySide6.QtTest import QTest

from silvercellar.__main__ import app
from silvercellar.catalog import Catalog
from silvercellar.model import Settings
from silvercellar.window import Window


def wait(check,timeout=45):
    end = time.monotonic()+timeout
    while time.monotonic()<end:
        app_instance.processEvents()
        if check():
            return
        time.sleep(.01)
    raise TimeoutError("Strata did not settle")


@pytest.fixture
def workspace(tmp_path):
    global app_instance
    app_instance = app()
    windows = []
    def open_view():
        w = Window(tmp_path/"private")
        windows.append(w)
        w.setAttribute(Qt.WA_DontShowOnScreen)
        w.resize(1216,832)
        w.show()
        w.viewer.motion = False
        if len(windows)==1:
            w.change(Settings(seed=417,stock=4))
        wait(lambda:not w.viewer.positive.isNull() and not w.loading)
        w.scope.click()
        assert w.mode==4
        p = w.strata.panes[0]
        wait(lambda:p.batch is not None and not p.pending and not w.loading)
        assert not p.issue and len(p.batch)>20
        return w
    yield open_view
    for w in windows:
        if not w.closed:
            w.close()
        app_instance.processEvents()


def test_orbit_pan_rollers_mode_and_reopen(workspace):
    w = workspace()
    s = w.strata
    p = s.panes[0]
    c = s.camera
    first = c.rotation
    origin = p.rect().center()
    def drag(button,d):
        QTest.mousePress(p,button,pos=origin)
        QTest.mouseMove(p,origin+d)
        QTest.mouseRelease(p,button,pos=origin+d)
    drag(Qt.LeftButton,QPoint(15,-20))
    assert not np.allclose(first,c.rotation)
    assert tuple(c.xy)==(.5,.5)
    drag(Qt.RightButton,QPoint(35,-21))
    assert tuple(c.xy)!=(.5,.5)
    wh = QWheelEvent(QPointF(origin),QPointF(p.mapToGlobal(origin)),QPoint(),QPoint(0,120),
                     Qt.NoButton,Qt.NoModifier,Qt.NoScrollPhase,False)
    prior = c.pitch
    app_instance.sendEvent(p,wh)
    assert c.pitch<prior
    pose = c.center(p.field)
    power = c.pitch
    w.modes.buttons[0].click()
    wait(lambda:p.detail is not None and not p.pending)
    assert p.flat and not p.surface.isVisible()
    assert tuple(p.detail[0][:2])==tuple(c.xy)
    assert p.detail[0][-1]==power
    w.modes.buttons[1].click()
    wait(lambda:not p.pending)
    np.testing.assert_array_equal(c.center(p.field)[:2],pose[:2])
    assert c.pitch==power and c.depth==.5
    np.testing.assert_array_equal(c.rotation,np.eye(3))
    c.orbit(15,-20)
    tilted = c.rotation.tolist()
    ids = p.batch.copy()
    w.close()
    # A bookmark written before exit reset could still contain an orbit.
    catalog = Catalog(w.catalog.root)
    try:
        bookmarks = catalog.get("strata_positions")
        saved = bookmarks[str(w.key)]
        saved["angles"]["grains"] = tilted
        saved["depth"] = .32
        catalog.set("strata_positions",bookmarks)
    finally:
        catalog.db.close()
    again = workspace()
    other = again.strata
    np.testing.assert_array_equal(other.camera.rotation,np.eye(3))
    np.testing.assert_array_equal(other.camera.center(other.panes[0].field)[:2],pose[:2])
    assert other.camera.pitch==power and other.camera.depth==.5
    np.testing.assert_array_equal(other.panes[0].batch,ids)


def test_picking_clipping_and_probe(workspace):
    w = workspace()
    s = w.strata
    p = s.panes[0]
    s.appearance.pick(1)
    origin = p.rect().center()
    for i in range(0,220,4):
        pos = origin+QPoint(i,i//3)
        k = p.surface.pick(pos.x(),pos.y())
        if k>=0:
            break
    assert k>=0
    QTest.mouseClick(p,Qt.LeftButton,pos=pos)
    wait(lambda:s.reading.isVisible())
    assert p.selected==k
    assert "ΔD/px" in s.reading.text() and "T/base" in s.reading.text()
    assert "Frame seed 417" in s.reading.toolTip()
    f = p.field
    sample = f.inspect(p.batch[k])
    x,y = [(sample[i]+.5)*f.pitch for i in ("pixel_x","pixel_y")]
    for value in f.ray(x,y,views=False)["transmission"]:
        assert f"{value:.1%}" in s.reading.text()
    key = p.selected_id
    w.modes.pick(0)
    assert p.selection is not None
    w.modes.pick(1)
    assert p.selected_id==key
    s.tracks["separation"][0].setValue(260)
    assert p.surface.scene.gap==2.6
    s.tracks["near"][0].setValue(45)
    s.tracks["far"][0].setValue(75)
    assert p.surface.scene.clip==pytest.approx((8.1,13.5))
    w.modes.pick(2)
    s.tracks["section"][0].setValue(410)
    assert p.surface.scene.mode==1 and p.surface.scene.slab==2.05
    s.reset()
    w.modes.pick(3)
    wait(lambda:s.reading.isVisible() and "Center ray" in s.reading.text())
    assert p.surface.scene.mode==2 and tuple(p.surface.scene.clip)==(0.,18.)
    ticket = p.probe.ticket
    s.camera.orbit(14.,-5.)
    s.refresh()
    assert p.probe.ticket==ticket and s.reading.isVisible()
    s.camera.pan(21.,0.,p.field)
    s.refresh()
    assert not s.reading.isVisible()
    wait(lambda:s.reading.isVisible() and p.probe.ticket!=ticket)
    frame = p.surface.capture().convertToFormat(QImage.Format_RGBA8888)
    assert np.frombuffer(frame.constBits(),dtype=np.uint8).reshape(-1,4)[:,:3].std()>1.
    w.fit.click()
    assert not s.reading.isVisible()


def test_two_stocks_navigator_and_undo(workspace):
    w = workspace()
    s = w.strata
    p,b = s.panes
    assert w.dual.text().strip()=="Split"
    w.dual.click()
    wait(lambda:b.batch is not None and not b.pending)
    handle=s.stage.divider
    assert handle.isVisible() and w.dual.text().strip()=="Compare"
    origin=handle.rect().center()
    QTest.mousePress(handle,Qt.LeftButton,pos=origin)
    QTest.mouseMove(handle,origin+QPoint(72,0))
    QTest.mouseRelease(handle,Qt.LeftButton,pos=origin)
    assert p.width()==b.width()==s.stage.width()
    assert p.mapTo(s.stage,QPoint())==b.mapTo(s.stage,QPoint())
    assert p.parent().width()==b.parent().x()==s.stage.width()//2+72
    original = w.settings
    s.recipes[1].knobs[0].setValue(1.25)
    wait(lambda:b.batch is not None and not b.pending)
    w.dual.click()
    assert not handle.isVisible() and w.dual.text().strip()=="Default view"
    assert p.width()==b.width()<s.stage.width()/2 and b.parent().x()>p.width()
    assert b.field.settings.exposure==1.25 and w.settings==original
    w.fit.click()
    assert p.flat and b.flat and s.camera.fitted
    bounds = s.nav.bounds()
    where = bounds.topLeft()+QPointF(.87*bounds.width(),.15*bounds.height())
    QTest.mouseClick(s.nav,Qt.LeftButton,pos=where.toPoint())
    assert s.camera.xy==pytest.approx([.87,.15],abs=.008)
    s.reset()
    wait(lambda:not p.pending and not b.pending)
    for v in p,b:
        np.testing.assert_allclose(v.surface.scene.center[:2],s.camera.center(p.field)[:2])
        assert v.surface.scene.pitch==s.camera.pitch
    s.recipes[0].knobs[1].setValue(.5)
    wait(lambda:p.field is not None and p.field.settings.push==.5 and not p.pending)
    assert w.settings.push==.5 and b.field.settings.exposure==1.25
    w.history(-1)
    assert w.settings==original
    w.dual.click()
    assert w.dual.text().strip()=="Split" and not b.isVisible()
    assert p.width()==s.stage.width() and p.isVisible()
    w.scope.click()
    assert w.rail.isVisible()
    assert p.field is None and b.field is None


def test_inverted_scan_retains_photo_only(workspace):
    w = workspace()
    p = w.strata.panes[0]
    w.change(Settings(invert=True,seed=4))
    wait(lambda:p.field is not None and p.field.settings.invert and not p.overview.isNull())
    assert p.flat and p.batch is None and not p.surface.isVisible()

def test_selected_address_survives_development_and_compare(workspace):
    w = workspace()
    s = w.strata
    p,b = s.panes
    s.appearance.pick(1)
    pos = p.rect().center()
    for i in range(96):
        q = pos + QPoint(2*i,i)
        if p.surface.pick(q.x(),q.y())>=0:
            QTest.mouseClick(p,Qt.LeftButton,pos=q)
            break
    wait(lambda:s.reading.isVisible())
    address,marker = p.selected_id,p.selection.copy()
    reading = s.reading.text()
    w.dual.click()
    wait(lambda:b.batch is not None and not b.pending)
    wait(lambda:"B RGB" in s.reading.text())
    assert s.reading.isVisible() and s.reading.text().startswith(reading)
    previous_b = s.reading.text().split("B RGB")[-1]
    s.recipes[1].knobs[0].setValue(-1.25)
    wait(lambda:"B RGB" in s.reading.text() and s.reading.text().split("B RGB")[-1]!=previous_b)
    assert s.reading.text().startswith(reading)
    s.recipes[0].knobs[0].setValue(.75)
    wait(lambda:p.field and p.field.settings.exposure==.75 and s.reading.isVisible() and not p.pending)
    assert p.selected_id==address and p.selected>=0
    assert reading!=s.reading.text() and "RGB" in s.reading.text()
    np.testing.assert_array_equal(marker,p.selection)
    w.dual.click()
    w.dual.click()
    assert s.reading.isVisible()
    s.actual.click()
    wait(lambda:p.detail is not None and not p.pending)
    assert p.selected_id==address and s.reading.isVisible()
    s.actual.click()
    assert p.selected_id==address and not p.flat
