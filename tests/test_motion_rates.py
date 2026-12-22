"""Synthetic footage for the Motion export clock and its Qt selector."""

from dataclasses import replace
from fractions import Fraction
import json

import av
import numpy as np
import pytest

from silvercellar import motion_films, video
from silvercellar.model import Settings
from validation.video import generate, inspect


@pytest.fixture
def clip(tmp_path):
    source = tmp_path / "vfr.mp4"
    generate(source, variable=True)
    return video.analyze(source)


def test_rate_is_optional_and_limited_by_metadata_and_timestamps(clip, tmp_path):
    old = video.Timeline(Settings()).serialize()
    assert "output_fps" not in old
    line = video.Timeline.deserialize(old)
    assert line.output_fps == 0
    assert video.export_plan(clip, 0).pts == clip.pts
    for invalid in (True, None, "18", -1, 17, float("nan"), float("inf")):
        with pytest.raises(ValueError, match="frame rate"):
            video.Timeline.deserialize(dict(old, output_fps=invalid))
    ntsc = replace(clip, rate=Fraction(24000, 1001))
    assert ntsc.source_fps == 24000 / 1001
    declared_fast = replace(clip, rate=Fraction(60))
    assert declared_fast.source_fps == 24
    for source, fps in ((ntsc, 24), (declared_fast, 25)):
        with pytest.raises(ValueError, match="frame rate"):
            video.export(source, replace(line, output_fps=fps), tmp_path / "bad.mp4")
    assert not list(tmp_path.glob(".silvercellar-*"))


@pytest.mark.parametrize("codec", [0, 1, 2])
def test_reduced_export_samples_source_grade_and_preserves_audio(clip, codec, monkeypatch, tmp_path):
    line = video.Timeline(Settings(), codec=codec, output_fps=18).key(6, Settings(exposure=1))
    selected = []

    def trace(rgb, grade, n, meter, **kw):
        selected.append((n, grade, meter))
        return rgb

    monkeypatch.setattr(video, "develop", trace)
    target = video.export(clip, line, tmp_path / ("movie" + line.extension), chunk_size=4)
    # Frame 4 arrives after the third 18 fps tick in this VFR source.
    indices = [0, 1, 2, 3, 5, 6, 8, 9, 10]
    assert selected == [(n, line.at(n), clip.exposure(n, line)) for n in indices]
    proof = inspect(target)
    np.testing.assert_allclose(proof["times"], np.arange(9) / 18, atol=1e-6)
    assert proof["onset_s"] == pytest.approx(0.25, abs=0.001)
    with av.open(target) as result:
        stream = result.streams.video[0]
        assert stream.duration * stream.time_base == clip.duration
        assert stream.average_rate == 18


def test_resume_handles_a_held_frame_on_a_chunk_boundary(clip, monkeypatch, tmp_path):
    fps = 24000 / 1001
    line = video.Timeline(Settings(), output_fps=fps)
    plan = video.export_plan(clip, fps)
    assert plan.indices[:5] == (0, 0, 2, 3, 3)
    selected = []

    def trace(rgb, grade, n, meter, **kw):
        selected.append(n)
        return rgb

    def pause(n, total):
        if n == 5:
            raise InterruptedError

    monkeypatch.setattr(video, "develop", trace)
    target = tmp_path / "resumed.mp4"
    with pytest.raises(InterruptedError):
        video.export(clip, line, target, progress=pause, chunk_size=4)
    selected.clear()
    progress = []
    saved = video.Timeline.deserialize(json.loads(json.dumps(line.serialize())))
    video.export(clip, saved, target, progress=lambda i, n: progress.append((i, n)), chunk_size=4)
    assert tuple(selected) == plan.indices[4:]
    assert progress[0] == (4, len(plan)) and progress[-1] == (len(plan), len(plan))
    np.testing.assert_allclose(inspect(target)["times"], np.arange(len(plan)) / fps, atol=1e-6)
    assert not list(tmp_path.glob(".silvercellar-*"))


def test_motion_fps_choices_and_reopening(clip, tmp_path, monkeypatch):
    from PySide6.QtWidgets import QApplication
    from silvercellar.motion import MotionDialog

    app = QApplication.instance() or QApplication([])
    dialog = MotionDialog()
    monkeypatch.setattr(dialog, "preview", lambda: None)
    ntsc = replace(clip, rate=Fraction(24000, 1001))
    monkeypatch.setattr(dialog.lane, "submit", lambda *args: dialog.receive((dialog.lane.ticket, "clip", ntsc)))
    try:
        dialog.open_path(clip.path)
        menu = dialog.fps
        choices = [menu.itemData(i) for i in range(menu.count())]
        assert choices[0] == 0 and 18 in choices and max(choices) < ntsc.source_fps
        menu.setCurrentIndex(choices.index(18))
        assert dialog.line.output_fps == 18
        project = tmp_path / "project.scmotion"
        dialog.record(project)
        dialog.original.setChecked(True)
        dialog.open_path(clip.path)
        assert dialog.line.output_fps == 0 and not dialog.original.isChecked()
        assert motion_films.selected(dialog.line.base) == motion_films.DEFAULT_STOCK
        dialog.open_path(project)
        assert menu.currentData() == dialog.line.output_fps == 18
        invalid = json.loads(project.read_text(encoding="utf-8"))
        invalid["timeline"]["output_fps"] = 24
        project.write_text(json.dumps(invalid), encoding="utf-8")
        dialog.open_path(project)
        assert dialog.clip is None and not dialog.export_btn.isEnabled()
        assert "frame rate" in dialog.status.text()
    finally:
        dialog.reject()
        app.processEvents()
