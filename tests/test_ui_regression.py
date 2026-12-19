"""Darkroom viewport, thumbnail and queue regression tests with a private catalog."""
from pathlib import Path
from threading import Event
import time

import numpy as np
import pytest
from PySide6.QtCore import Qt, QPointF
from PySide6.QtGui import QImage, QColor
from PySide6.QtWidgets import QWidget

from silvercellar import engine, imaging
from silvercellar.__main__ import app
from silvercellar.catalog import Catalog
from silvercellar.exports import Queue
from silvercellar.model import Settings
from silvercellar.viewer import Viewer
from silvercellar.window import DEMOS, Window
from silvercellar.workers import Developer, bitmap, original_region


@pytest.fixture(scope="module")
def qt():
    return app()


def wait(qt, ready):
    deadline = time.monotonic() + 60
    while time.monotonic() < deadline:
        qt.processEvents()
        if ready():
            return
        time.sleep(.01)
    raise AssertionError("Timed out waiting for a development job")


def test_scope_preserves_fit_and_zoom(qt,tmp_path):
    w = Window(tmp_path/"strata")
    w.setAttribute(Qt.WA_DontShowOnScreen)
    w.show()
    v = w.viewer
    try:
        for zoom, center in [(1., QPointF(.5, .5)), (4., QPointF(.67, .35))]:
            v.zoom, v.center = zoom, center
            w.scope.click()
            w.strata.camera.xy[:] = (.01,.98)
            w.scope.click()
            assert (v.zoom, v.center) == (zoom, center)
    finally:
        w.close()
        qt.processEvents()


def test_zoom_samples_all_views_at_native_coordinates(qt):
    dev = Developer()
    s = Settings(format='6x6', grain=0.)
    events = {}
    source = imaging.read(DEMOS[0])
    pitch = engine.pitch(source, s)
    crop = engine.crop(source, s)
    roi = (.5, .5, 140, 90, pitch)
    dev.process(events.__setitem__, Event(), DEMOS[0], s, 5, 1600, roi)
    area, positive, before, negative = events['detail']
    h, w = crop.shape[:2]
    assert roi == area
    assert before == bitmap(crop[h//2-45:h//2+45, w//2-70:w//2+70].copy())
    assert positive.size() == before.size() == negative.size()
    assert positive != before and negative != before
    tiny = np.arange(12, dtype=np.float32).reshape(2, 2, 3)
    sampled = original_region(tiny, (.5, .5, 3, 3, 1.), 1., lambda: None)
    np.testing.assert_allclose(sampled[1, 1], tiny.mean(axis=(0, 1)))
    np.testing.assert_allclose(sampled[0, 0], tiny[0, 0])


def test_split_space_and_negative_draw_zoom_details(qt):
    def color_image(color):
        result = QImage(300, 200, QImage.Format_RGB888)
        result.fill(QColor(color))
        return result

    v = Viewer()
    v.setAttribute(Qt.WA_DontShowOnScreen)
    v.resize(300, 200)
    v.show()
    qt.processEvents()
    try:
        v.original = v.positive = v.negative = color_image("black")
        v.zoom = 2.
        v.detail_original = color_image("red")
        v.detail = color_image("green")
        v.detail_negative = color_image("blue")
        for held, neg, split, colors in [
            (False, False, True, ("red", "green")),
            (False, True, True, ("red", "blue")),
            (True, True, False, ("red", "red")),
        ]:
            v.negative_mode = neg
            v.compare("split" if split else "single")
            v.reveal(held)
            result = v.grab().toImage()
            for i, color in enumerate(colors):
                assert result.pixelColor(result.width()*(1+2*i)//4, result.height()//2) == QColor(color)
        v.reset()
        assert all(pic.isNull() for pic in (v.detail, v.detail_original, v.detail_negative))
    finally:
        v.close()


def test_light_table_catches_updates_from_other_modes(qt, tmp_path):
    w = Window(tmp_path / "catalog")
    w.setAttribute(Qt.WA_DontShowOnScreen)
    w.show()
    try:
        wait(qt, lambda: not w.pending and not w.loading)
        key = w.key
        old = w.thumbs[key]
        w.switch(4)
        w.rail.apply(exposure=-2.)
        w.rail.apply(exposure=-3.)
        w.switch(3)
        wait(qt, lambda: not w.pending and key in w.thumbs)
        assert old != w.thumbs[key]
        assert not w.table.cards[key, False].pixmap().isNull()
        w.switch(0)
        w.rail.apply(exposure=1.)
        w.roll.setCurrentRow(1)
        wait(qt, lambda: not w.pending and key in w.thumbs)
        assert old != w.thumbs[key]
    finally:
        w.close()
        qt.processEvents()


@pytest.mark.parametrize("outcome", ["done", "error", "queued", "cancelled"])
def test_export_shutdown_pending_signal(qt, tmp_path, monkeypatch, outcome):
    parent = QWidget()
    db = parent.catalog = Catalog(tmp_path / "catalog")
    queue = Queue(parent)
    path = tmp_path / 'source.jpg'
    if outcome != 'error':
        path.write_bytes(b'test original')
    key = db.add(path)
    db.enqueue([db.frame(key)], tmp_path / "output", "original")
    if outcome in ("queued", "cancelled"):
        started = Event()
        def paused_write(emit, stop, job, control):
            started.set()
            assert control.wait(timeout=10)
            emit('halted', None)
            return 'halted', None
        monkeypatch.setattr("silvercellar.exports.export_job", paused_write)
    try:
        queue.pump()
        if outcome in ("queued", "cancelled"):
            assert started.wait(timeout=10)
            if outcome == "cancelled":
                queue.action(queue.current, outcome)
        else:
            # Deliberately hold back queued Qt signals until the window closes.
            queue.worker.future.result(timeout=10)
        queue.shutdown()
        qt.processEvents()
        stored = db.jobs()[0]
        assert stored['state'] == outcome
        if outcome == "done":
            assert Path(stored['result']).read_bytes() == path.read_bytes()
        elif outcome == "error":
            assert stored['result']
    finally:
        queue.shutdown()
        db.db.close()
        parent.close()
