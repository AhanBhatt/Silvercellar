"""Roll selection, camera gate geometry and backwards-compatible Motion projects."""

from dataclasses import replace
import json

import numpy as np
import pytest

from silvercellar import engine, motion_color, motion_films as films, stocks, video
from silvercellar.model import Settings


def test_rolls_use_fitted_profiles_and_existing_project_ids():
    pairs = {
        "7247": ("5247ii", "16mm"),
        "7294": ("100d", "Super 8"),
        "7203": ("5203", "Super 8"),
        "7213": ("5213", "Super 8"),
        "7219": ("5219", "Super 8"),
        "7207": ("5207", "Super 16"),
        "7222": ("5222", "Super 16"),
        "5247": ("5247ii", "35mm cine"),
        "5203": ("5203", "35mm cine"),
        "5219": ("5219", "35mm cine"),
    }
    assert films.RECOMMENDED == tuple("cine-" + code for code in pairs)
    assert films.CATALOG[films.selected(films.initial())].key == "cine-7247"
    assert stocks.CATALOG[Settings.new().stock].key == "ember"
    assert films.CATALOG[:len(stocks.CATALOG)] == stocks.CATALOG
    for i, (emulsion, gate) in enumerate(pairs.values(), len(stocks.CATALOG)):
        grade = Settings(**films.grade(i))
        profile = stocks.CATALOG[grade.stock]
        assert (profile.key, grade.format) == (emulsion, gate)
        assert profile.evidence == stocks.FIT
        assert films.selected(grade) == i
        line = video.Timeline(grade).key(6, Settings(**films.grade(grade.stock)))
        reload = video.Timeline.deserialize(json.loads(json.dumps(line.serialize())))
        assert reload.at(5) == grade
        assert reload.at(6) == Settings(stock=grade.stock, format="35mm")


def test_render_keeps_camera_pitch_and_all_source_pixels(monkeypatch):
    def geometry(frame, grade, **kwargs):
        return engine.crop(frame, grade), engine.pitch(frame, grade)

    monkeypatch.setattr(engine, "render", geometry)
    aperture = {"Super 8": (5.79, 4.01), "16mm": (10.26, 7.49),
                "Super 16": (12.42, 7.44), "35mm cine": (24.90, 18.70)}
    for h, w in [(54, 96), (96, 54), (64, 64)]:
        image = np.zeros((h, w, 3), np.float32)
        for roll in films.ROLLS:
            grade = Settings(stock=roll.stock, format=roll.format)
            frame, pitch = motion_color.develop(image, grade, 3)
            width, height = aperture[roll.format]
            assert frame is image
            assert pitch == pytest.approx(1000 * min(width / max(h, w), height / min(h, w)))


def test_legacy_photo_gates_and_unknown_rolls():
    old = video.Timeline(Settings(format="6x6")).key(2, Settings(format="8x10"))
    restored = video.Timeline.deserialize(old.serialize())
    assert restored.base.format == restored.at(2).format == "35mm"
    for gate in ["Super 8", "unknown"]:
        bad = video.Timeline(Settings()).key(4, Settings(format=gate))
        with pytest.raises(ValueError, match="gate"):
            video.Timeline.deserialize(bad.serialize())


def test_motion_picker_and_reopen(tmp_path, monkeypatch):
    from PySide6.QtCore import Qt
    from PySide6.QtWidgets import QApplication, QDialog, QLabel
    from silvercellar.motion import MotionDialog
    from silvercellar.theme import FilmLibrary
    from validation.video import generate

    source = tmp_path / "source.mp4"
    generate(source)
    clip = video.analyze(source)
    app = QApplication.instance() or QApplication([])
    dialogs = []
    monkeypatch.setattr(QDialog, "open", lambda dialog: dialogs.append(dialog))
    monkeypatch.setattr(MotionDialog, "preview", lambda self: None)

    def make_dialog(**options):
        dialog = MotionDialog(**options)
        dialog.setAttribute(Qt.WA_DontShowOnScreen)
        monkeypatch.setattr(dialog.lane, "submit", lambda *args: dialog.receive((dialog.lane.ticket, "clip", clip)))
        dialog.open_path(source)
        return dialog

    dialog = make_dialog()
    try:
        base = dialog.line.base
        dialog.stock.click()
        picker = dialogs.pop()
        assert isinstance(picker, FilmLibrary)
        original, *cards = picker.cards
        assert original.stock is None
        assert cards[0].isChecked() and cards[0].stock == films.DEFAULT_STOCK
        assert [c.recommended for c in cards] == [True]*len(films.ROLLS) + [False]*len(stocks.CATALOG)
        for query in ["Super 8", "Super8", "super-8"]:
            picker.search.setText(query)
            assert picker.grid.count() == 4
        picker.search.setText("7219")
        assert picker.grid.count() == 1
        card = picker.grid.itemAt(0).widget()
        card.info.click()
        guide = dialogs.pop()
        assert set(films.GUIDE["cine-7219"]) <= {w.text() for w in guide.findChildren(QLabel)}
        guide.reject()
        picker.choose_first()
        assert dialog.line.base == replace(base, **films.grade(card.stock))
        assert dialog.line.base.format == "Super 8"
        project = tmp_path / "clip.scmotion"
        dialog.record(project)
        dialog.open_path(source)
        assert dialog.stock.stock == films.DEFAULT_STOCK
        dialog.open_path(project)
        assert dialog.stock.stock == card.stock and dialog.line.base.format == "Super 8"
        dialog.stock.picked.emit(dialog.line.base.stock)
        assert dialog.line.base.format == "35mm"
    finally:
        dialog.reject()
        app.processEvents()
    explicit = Settings(stock=3, exposure=0.35)
    dialog = make_dialog(settings=explicit)
    try:
        assert dialog.line.base == explicit
    finally:
        dialog.reject()
        app.processEvents()
