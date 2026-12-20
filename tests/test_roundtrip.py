"""A local editor host exercises real TIFF and Qt boundaries without Adobe software."""
from dataclasses import replace
import threading
import time

import numpy as np
import pytest
from PySide6.QtCore import Qt
from PySide6.QtWidgets import QApplication, QMessageBox
import tifffile

from silvercellar import imaging
from silvercellar.roundtrip import Editor, Session, check_tiff, digest
from silvercellar.workers import Interrupted


@pytest.fixture
def host(tmp_path):
    path = tmp_path / "Café garden - host copy.tif"
    pixels = np.linspace(0, .8, 192 * 128 * 3, dtype=np.float32).reshape(128, 192, 3)
    imaging.write(path, pixels, "tiff16")
    return path


def test_real_host_return_and_reopen(host, tmp_path, monkeypatch):
    app = QApplication.instance() or QApplication([])
    target = host.with_name("Søndags sol.tiff")
    session = Session.begin(host, target)
    assert session.settings.stock == 54
    existing = digest(host)
    errors = []
    monkeypatch.setattr(QMessageBox, "warning", lambda _, title, message: errors.append(message))
    editor = Editor(tmp_path / "session", session)
    editor.setAttribute(Qt.WA_DontShowOnScreen)
    editor.show()
    assert len(editor.catalog.frames()) == 1
    editor.change(replace(editor.settings, stock=2, exposure=.65))
    editor.export.click()
    deadline = time.monotonic() + 90
    while not editor.closed and time.monotonic() < deadline and not errors:
        app.processEvents()
        time.sleep(.01)
    assert not errors
    assert editor.returned and editor.closed
    assert target.is_file() and digest(target) != existing == digest(host)
    check_tiff(target)
    resumed = Session.begin(target, "--editor-copy")
    assert digest(resumed.source) == existing
    assert resumed.settings.stock == 2 and resumed.settings.exposure == .65
    assert resumed.settings.seed == session.settings.seed
    revised = replace(resumed.settings, exposure=-1.)
    resumed.publish(lambda *_: None, threading.Event(), revised)
    again = Session.begin(target, "--editor-copy")
    assert again.settings == revised
    assert digest(again.source) == digest(host) == existing
    assert again.source == resumed.source


def test_decline_and_close_keeps_host_copy(host, tmp_path, monkeypatch):
    app = QApplication.instance() or QApplication([])
    monkeypatch.setattr(QMessageBox, "question", lambda *_: QMessageBox.No)
    session = Session.begin(host, "--editor-copy")
    editor = Editor(tmp_path / "cancel", session)
    editor.setAttribute(Qt.WA_DontShowOnScreen)
    editor.show()
    editor.export.click()
    app.processEvents()
    editor.close()
    assert not editor.returned and digest(host) == session.initial
    assert not session.archive.exists()


def test_guard_races_and_cancellation(host):
    with pytest.raises(FileExistsError):
        Session.begin(host, host)
    session = Session.begin(host)
    stop = threading.Event()
    stop.set()
    with pytest.raises(Interrupted):
        session.publish(lambda *_: None, stop, session.settings)
    assert not session.target.exists()
    session.target.write_bytes(b"reserved")
    with pytest.raises(FileExistsError):
        session.publish(lambda *_: None, stop, session.settings)
    assert session.target.read_bytes() == b"reserved"
    host.write_bytes(b"changed")
    with pytest.raises(ValueError, match="changed"):
        session.verify()


def test_tiff_type_guards(tmp_path):
    path = tmp_path / "host.tif"
    for pixels in (np.zeros((8, 8, 3), np.uint8), np.zeros((8, 8, 4), np.uint16),
                   np.zeros((2, 8, 8, 3), np.uint16)):
        tifffile.imwrite(path, pixels, photometric="rgb")
        with pytest.raises(ValueError):
            Session.begin(path, "--editor-copy")
    tifffile.imwrite(path, np.zeros((8, 8, 3), np.uint16), photometric="rgb",
                     extratags=[(37724, "B", 8, b"8BIMabcd", False)])
    with pytest.raises(ValueError):
        Session.begin(path, "--editor-copy")
    with pytest.raises(ValueError):
        Session.begin(path.rename(path.with_suffix(".jpg")), "--editor-copy")

