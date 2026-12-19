"""Time Qt slider press through the viewer paint event, with a temporary catalog."""
from pathlib import Path
import argparse
import json
import tempfile
from time import perf_counter
import numpy as np
from PySide6.QtCore import Qt, QPoint
from PySide6.QtTest import QTest

from silvercellar.__main__ import app
from silvercellar.window import Window
from silvercellar.viewer import Viewer


def run(photo):
    qt = app()
    def wait(ready):
        timeout = perf_counter()+30
        while not ready():
            if perf_counter() > timeout:
                raise TimeoutError('Preview did not reach the viewer')
            qt.processEvents()
    painted = []
    developed = []
    original = Viewer.paintEvent
    develop = Viewer.develop
    def record(self, event):
        original(self, event)
        painted.append((self.positive.cacheKey(), perf_counter()))
    def update(self, image):
        develop(self, image)
        developed.append(perf_counter())
    Viewer.paintEvent = record
    Viewer.develop = update
    with tempfile.TemporaryDirectory() as root:
        window = Window(Path(root))
        window.setAttribute(Qt.WA_DontShowOnScreen)
        window.resize(1280, 768)
        window.show()
        try:
            wait(lambda: not window.loading and not window.pending)
            start = perf_counter()
            window.import_files([str(photo)])
            wait(lambda: not window.loading and not window.viewer.positive.isNull())
            open_ms = (perf_counter()-start)*1000
            wait(lambda: not window.pending and window.viewer.alpha == 1.)
            track = window.rail.tracks['exposure']
            events = []
            for value in range(16):
                key = window.viewer.positive.cacheKey()
                point = QPoint(int(track.width()*(.25+value/32)), 8)
                start = perf_counter()
                if not value:
                    QTest.mousePress(track, Qt.LeftButton, Qt.NoModifier, point, 0)
                else:
                    QTest.mouseMove(track, point, 0)
                wait(lambda: painted[-1][0] != key)
                events.append([round((developed[-1]-start)*1000, 3),
                               round((painted[-1][1]-start)*1000, 3)])
            QTest.mouseRelease(track, Qt.LeftButton, Qt.NoModifier, point, 0)
            dims = [window.viewer.positive.width(), window.viewer.positive.height()]
            return {'open_ms': round(open_ms, 2), 'preview': dims, 'events_ms': events,
                    'median_develop_paint': np.median(events, 0).round(3).tolist(),
                    'p95_develop_paint': np.quantile(events, .95, axis=0).round(3).tolist()}
        finally:
            window.close()
            qt.processEvents()
            Viewer.paintEvent = original
            Viewer.develop = develop


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('photo', type=Path)
    print(json.dumps(run(parser.parse_args().photo)))
