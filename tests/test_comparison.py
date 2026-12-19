"""Integrity of image scoring, spatial measurements and masked trial labels."""
import json

import numpy as np
import pytest
from PySide6.QtCore import Qt
from PySide6.QtWidgets import QApplication, QPushButton

from silvercellar import imaging
from validation import blind, quality


def test_spatial_energy_and_identity():
    side = 128
    y, x = np.mgrid[:side, :side]
    field = (np.cos(x*2*np.pi/16)*.1+.2).astype(np.float32)
    result = quality.power_map(field, 2)
    assert np.isclose(np.sum(result["fraction"]), 1.)
    assert np.sum(result["fraction"][1:3]) > .99
    image = np.broadcast_to(field[..., None], (side, side, 3)).copy()
    assert quality.ssim(image, image) == pytest.approx(1., abs=1.e-6)
    damaged = image.copy()
    damaged[:64] = .99
    valid = y >= 64
    assert quality.ssim(image, damaged) < .8
    scores = quality.scores(image, damaged, valid)
    assert scores["ssim_lightness"] == pytest.approx(1., abs=1.e-6)
    assert scores["mean_de00"] == 0.
    with pytest.raises(ValueError, match="dimensions"):
        quality.scores(image, image[1:])


def test_deck_randomization_and_session(tmp_path):
    app = QApplication.instance() or QApplication([])
    custom = []
    for i, name in enumerate(("Alpha", "Beta", "Gamma")):
        path = tmp_path / f"{i}.png"
        imaging.write(path, np.full((64, 96, 3), .1+i*.2, np.float32), "png")
        custom.append((name, path))
    trials = blind.deck(42, custom)
    assert len(trials) == 3 and trials == blind.deck(42, custom)
    assert trials != blind.deck(43, custom)
    assert len(blind.deck(42, custom, True, repeat=2)) == 12
    output = tmp_path/"responses.json"
    dialog = blind.Study(trials, 42, output)
    dialog.setAttribute(Qt.WA_DontShowOnScreen)
    dialog.show()
    app.processEvents()
    choices = {b.text(): b for b in dialog.findChildren(QPushButton)}
    assert not output.exists()
    choices["Choose A"].click()
    assert not output.exists() and not dialog.results.toPlainText()
    choices["Unsure / tie"].click()
    choices["Choose B"].click()
    result = json.loads(output.read_text("utf-8"))
    assert result["seed"] == 42
    assert [t["choice"] for t in result["trials"]] == [trials[0].sides[0].name, None, trials[2].sides[1].name]
    assert str(tmp_path) not in dialog.results.toPlainText()
    dialog.close()
    with pytest.raises(ValueError, match="same file"):
        blind.verify(blind.deck(3, [custom[0], ("Other", custom[0][1])]))
