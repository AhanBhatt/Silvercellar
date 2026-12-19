"""Measure baked film response with the shipping renderer. No data downloads."""
import csv
from pathlib import Path
import sys

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from silvercellar.engine import render
from silvercellar.stocks import CATALOG
from silvercellar.model import Settings


def checks():
    with (ROOT / 'validation/stock_checks.csv').open() as f:
        rows = list(csv.DictReader(f))
    for index, stock in enumerate(CATALOG):
        series = [row for row in rows if row['stock'] == stock.key]
        if not series:
            continue
        u = np.array([float(row['log_exposure']) for row in series])
        channel = np.array([int(row['channel']) for row in series])
        target = np.array([float(row['density']) for row in series])
        patches = np.full((1, len(u), 3), .18, np.float32) * 10**u[None, :, None]
        settings = Settings(stock=index, grain=0, halation=0)
        result = render(patches, settings, negative='status', meter_ev=0, pixel_um=1000, backend='cpu')
        actual = result[0, np.arange(len(u)), channel]
        yield stock, abs(actual-target)


if __name__ == '__main__':
    samples = []
    with (ROOT / 'validation/stock_errors.csv').open('w', newline='') as f:
        report = csv.writer(f, lineterminator='\n')
        report.writerow(['stock', 'source', 'evidence', 'n', 'mean_D', 'p95_D', 'max_D'])
        for stock, errors in checks():
            report.writerow([stock.key, stock.source, stock.evidence, len(errors),
                             f'{errors.mean():.6f}', f'{np.quantile(errors, .95):.6f}',
                             f'{errors.max():.6f}'])
            samples.extend(errors)
    print(len(samples), 'held-out samples. Overall MAE', np.mean(samples))
