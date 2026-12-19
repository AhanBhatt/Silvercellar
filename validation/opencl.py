"""Run strict OpenCL on each enumerated GPU and compare against the CPU."""
from dataclasses import replace
import json
import os
from pathlib import Path
from time import perf_counter

import numpy as np

from silvercellar import engine, opencl
from silvercellar.model import Settings
from silvercellar.stocks import CATALOG


def evaluate():
    rng = np.random.default_rng(394)
    data = rng.uniform(0, 1.5, (36, 57, 3)).astype('f')
    settings = Settings(bleach=.12, age=3., cross_process=.1, push=.25,
                        seed=740, wb=.1, contrast=.95, balance=.05)
    profiles = [replace(settings, stock=i, paper=paper)
                for i in range(len(CATALOG)) for paper in (True, False)]
    options = dict(pixel_um=7., meter_ev=0., negative='both')
    expected = [engine.render(data, s, backend='cpu', **options) for s in profiles]
    target = rng.random((2828, 4242, 3), dtype='f')
    results = []
    for adapter in opencl.devices():
        opencl.release()
        os.environ['SILVERCELLAR_OPENCL_DEVICE'] = adapter
        if opencl.name() != adapter:
            raise RuntimeError(opencl.diagnostic())
        errors = []
        for s, cpu in zip(profiles, expected):
            pair = engine.render(data, s, backend='opencl', **options)
            errors.append(abs(np.asarray(cpu)-pair))
        errors = np.asarray(errors)
        assert np.isfinite(errors).all()
        # Include host transfers, spatial tiling and output, exclude image I/O.
        stamps = []
        for _ in range(3):
            start = perf_counter()
            image = engine.render(target, Settings(stock=2), backend='opencl', meter_ev=0.)
            stamps.append(perf_counter()-start)
            assert np.isfinite(image).all()
            del image
        row = dict(adapter=adapter, scan_print_pairs=len(profiles), channels=errors.size,
                   linear_rgb_mean=float(errors.mean()), linear_rgb_p999=float(np.quantile(errors, .999)),
                   linear_rgb_max=float(errors.max()), seconds_4242x2828=stamps)
        print(row)
        results.append(row)
    opencl.release()
    return results


if __name__ == '__main__':
    report = evaluate()
    if not report:
        raise RuntimeError('No OpenCL GPU available')
    Path(__file__).with_suffix('.json').write_text(json.dumps(report, indent=2)+'\n')
