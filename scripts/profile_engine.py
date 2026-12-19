"""Attribute runtime to the scanner and the most costly optional effect.

Run with an idle machine and a connected power supply. Read and meter the
2.16 MP reference night photograph outside the timed region.
"""
import json
from pathlib import Path
from statistics import median
import sys
from time import perf_counter

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from silvercellar.engine import device, meter, render
from silvercellar.imaging import read
from silvercellar.model import DATA, Settings


def time_render(source, backend, grain, ev):
    s = Settings(grain=grain, seed=45)
    elapsed = []
    for _ in range(4):
        start = perf_counter()
        result = render(source, s, meter_ev=ev, backend=backend)
        elapsed.append((perf_counter() - start) * 1000.)
        del result
    return round(median(elapsed[1:]), 2)


if __name__ == '__main__':
    source = read(DATA / 'demos/Hansaplatz.jpg')
    ev = meter(source)
    output = {}
    for backend in (['cpu', 'cuda'] if device() == 'cuda' else ['cpu']):
        output[backend] = {}
        for grain in (0., 1.):
            key = 'with_grain' if grain else 'grain_disabled'
            ms = time_render(source, backend, grain, ev)
            output[backend][key] = ms
            print(backend, key, ms, 'ms', flush=True)
    path = Path(__file__).resolve().parents[1] / 'docs' / 'bottleneck.json'
    path.write_text(json.dumps(output, indent=2) + '\n', encoding='utf-8')
