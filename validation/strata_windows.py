"""Compare native-pitch Strata windows with seven actual linear TIFF exports."""
from __future__ import annotations

import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event

import numpy as np
import tifffile

from silvercellar import engine, imaging, workers
from silvercellar.emulsion import Field
from silvercellar.model import DATA, SCANNERS, Settings


def run(backend):
    os.environ["SILVERCELLAR_BACKEND"] = backend
    engine.device.cache_clear()
    if engine.device() != backend:
        raise RuntimeError(f"Requested backend unavailable: {backend}")
    source = DATA / "demos" / "Hansaplatz.jpg"
    image = imaging.read(source)
    h, w = image.shape[:2]
    windows = [(0, 0, 49, 64), (w-48, 0, 48, 64), (w-48, h-65, 48, 65),
               (0, h-66, 48, 66), (w//2, h//2, 51, 57), (-9, h-68, 42, 76), (w-46, -18, 59, 52)]
    mask = ("Gradient", ((.26, .14), (.78, .46)), .6, .35, .66, .22, False)
    rows = []
    for k, scanner in enumerate(SCANNERS):
        mode = "Slide projection" if k % 2 else "Photographic paper"
        s = Settings(scanner=scanner, masks=(mask, mask+(True,)), stock=2, format="8mm",
                     seed=43129, texture=.9, scratches=.8, enlargement=9.7,
                     print_mode=mode, protect_skin=.79)
        with TemporaryDirectory() as dest:
            job = dict(path=str(source), kind="tiff32", edits=s.dump(), strip=True, dest=dest)
            state, path = workers.export_job(lambda *args: None, Event(), job, Event())
            if state != "done":
                raise RuntimeError(f"Export failed for {scanner}")
            pixels = tifffile.imread(path)
        if pixels.shape != image.shape or pixels.dtype != np.float32:
            raise ValueError("Unexpected TIFF dimensions or sample type")
        field = Field(image, s, backend=backend)
        maximum = []
        for x, y, m, n in windows:
            sample = field.region(((x+m*.5)/w, (y+n*.5)/h, m, n, field.pitch))
            # Compare only samples inside the exposed frame.
            left, top, right, bottom = max(x, 0), max(y, 0), min(w, x+m), min(h, y+n)
            actual = sample[top-y:bottom-y, left-x:right-x]
            expected = pixels[top:bottom, left:right]
            np.testing.assert_allclose(actual, expected, rtol=0., atol=2.e-6, equal_nan=False)
            maximum.append(float(np.max(np.abs(actual-expected))))
        rows.append(dict(scanner=scanner, print_mode=mode, max_abs_linear_rgb=maximum))
    return dict(backend=backend, source=source.name, sha256=sha256(source.read_bytes()).hexdigest(),
                width=w, height=h, pitch_um=field.pitch, windows_xywh=windows, exports=rows)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--backend", choices=("cpu", "cuda", "opencl"), default="cpu")
    parser.add_argument("--out", type=Path, default=Path(__file__).with_suffix(".json"))
    args = parser.parse_args()
    args.out.write_text(json.dumps(run(args.backend), allow_nan=False, indent=2)+"\n", encoding="utf-8")
    print(f"Wrote {args.out}")
