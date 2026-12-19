"""Grain- and spatial-disabled baked-stage fidelity against spektrafilm.simulate."""
from pathlib import Path
import sys
import json

import colour
import numpy as np
import spektrafilm as sf

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from scripts.bake_engine import STOCKS, profile
from silvercellar.engine import render, Settings, device


def lab(rgb):
    values = colour.RGB_to_XYZ(rgb, colourspace='sRGB')
    return colour.XYZ_to_Lab(values)


def compare(backend):
    # Linear sRGB samples from an independent 13-level cube, denser at the toe.
    levels = np.linspace(.025, .98, 13)**2.2
    patches = np.stack(np.meshgrid(levels, levels, levels, indexing="ij"), -1)
    patches = np.ascontiguousarray(patches.reshape(-1, 1, 3), np.float32)
    result = {}
    for i, name in enumerate(list(STOCKS)[:3], start=2):
        params = profile(name)
        reference = sf.simulate(patches, params, digest_params_first=False)
        candidate = render(patches, Settings(stock=i, paper=True, grain=0, halation=0),
                           meter_ev=0., backend=backend, pixel_um=1000.)
        valid = np.all((reference >= 0.) & (reference <= 1.), axis=-1)
        errors = colour.delta_E(lab(reference[valid]), lab(candidate[valid]), method='CIE 2000')
        result[name] = dict(count=int(valid.sum()), mean=float(errors.mean()),
                            p95=float(np.quantile(errors, .95)), max=float(errors.max()))
        print(name, result[name])
    return result


if __name__ == '__main__':
    backend = device()
    scores = dict(backend=backend, paper=compare(backend))
    report = Path(__file__).resolve().parents[1] / 'docs' / 'reference.json'
    report.write_text(json.dumps(scores, indent=2) + '\n', encoding='utf-8')
    if any(v["p95"] >= 1 for v in scores["paper"].values()):
        raise SystemExit('Film stage target exceeded')
