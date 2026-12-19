"""Preview acceleration must leave full-resolution comparison pixels unchanged."""
from threading import Event

import numpy as np
from PIL import Image
from PySide6.QtGui import QImage

from silvercellar import imaging, workers
from silvercellar.model import Settings


def test_output_buffer_matches_copy_for_all_strides():
    rng = np.random.default_rng(228)
    for width in (399, 400, 401):
        pixels = rng.uniform(-.1, 1.5, (241, width, 3)).astype('f')
        reference = imaging.display(pixels)
        actual = workers.bitmap(pixels, monitor=False)
        pixels.fill(0)
        expected = QImage(reference.data, width, 241, width * 3, QImage.Format_RGB888)
        assert actual == expected


def test_drag_and_settled_frames_match(tmp_path):
    file = tmp_path / 'input.jpg'
    pixels = np.random.default_rng(712).integers(0, 256, (240, 360, 3), dtype='B')
    Image.fromarray(pixels).save(file)
    np.testing.assert_array_equal(imaging.read(file), imaging._srgb_table(np.dtype('B'))[
        imaging.codecs.jpeg_decode(file.read_bytes(), outcolorspace="RGB")])
    dev = workers.Developer()
    s = Settings(stock=17, seed=4, exposure=.9, grain=.7)
    dragging, settled = {}, {}
    dev.positive_only = True
    dev.process(dragging.__setitem__, Event(), file, s, 0, 320)
    dev.positive_only = False
    dev.process(settled.__setitem__, Event(), file, s, 0, 320)
    assert 'negative' not in dragging and not settled['negative'].isNull()
    for side in ('original', 'positive'):
        assert dragging[side] == settled[side]
