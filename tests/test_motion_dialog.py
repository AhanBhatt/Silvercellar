"""Hidden Qt integration test using only synthetic frames and a private job record."""

import time

from PySide6.QtCore import Qt
from PySide6.QtWidgets import QApplication

from silvercellar.motion import MotionDialog
from validation.video import generate, inspect


def test_motion_project_edit_and_export(tmp_path):
    source = tmp_path / "demo.mp4"
    generate(source)
    project = tmp_path / "draft.scmotion"
    app = QApplication.instance() or QApplication([])
    w = MotionDialog(path=source)
    w.checkpoint = tmp_path / "last.json"
    w.setAttribute(Qt.WA_DontShowOnScreen)
    w.show()

    def wait(fn, timeout=60):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            app.processEvents()
            if fn():
                return
            time.sleep(0.01)
        raise AssertionError(w.status.text())

    try:
        wait(lambda: not w.screen.image.isNull())
        saved = w.line
        w.stock.originalPicked.emit()
        assert w.stock.stock is None and w.original.isChecked() and w.line == saved
        w.stock.picked.emit(1)
        assert w.stock.stock == 1 and not w.original.isChecked() and not w.line.keys
        w.codec.setCurrentIndex(3)
        w.output.setCurrentIndex(1)
        assert w.line.codec == 4 and w.line.output_curve == 3
        w.codec.setCurrentIndex(0)
        assert w.line.output_curve == 0
        w.toggle_key()
        w.seek(6)
        w.edit(exposure=0.75)
        w.seek(3)
        assert w.line.at(3).exposure == 0.375
        w.record(project)
        w.open_path(project)
        wait(lambda: w.clip and not w.screen.image.isNull())
        assert w.number == 3 and w.line.at(3).exposure == 0.375
        w.toggle_play()
        wait(lambda: not w.playing)
        assert w.number == 11
        target = tmp_path / "finished.mp4"
        w.start_job(target)
        # The CPU-only Windows runner can take several seconds for each of
        # the 12 full-aperture frames. Keep the interaction timeout separate.
        wait(lambda: not w.task, timeout=300)
        assert len(inspect(target)["times"]) == 12
        assert not w.checkpoint.is_file()
    finally:
        w.reject()
