"""The full catalog uses the same shipping scan and print paths as an edit."""
from dataclasses import replace
import json

import numpy as np
import pytest

from scripts.validate_stocks import checks
from silvercellar import engine, exchange
from silvercellar.model import Settings
from silvercellar.stocks import CATALOG, PROFILES, STOCKS, FIT, EST, ART


def test_catalog_identity():
    assert PROFILES[:6] == ('5219', '5219', '5219', '5203', 'portra', 'hp5')
    assert len(set(STOCKS)) == len(set(s.key for s in CATALOG)) == len(CATALOG)
    assert len({s.profile for s in CATALOG if s.evidence == FIT}) >= 40
    assert {s.brand for s in CATALOG} >= {
        'Kodak', 'Fujifilm', 'Ilford', 'Agfa', 'CineStill', 'Polaroid', 'Lomography'}
    assert all(s.evidence in (FIT, EST, ART) for s in CATALOG)
    assert not any(s.evidence == FIT and s.source.startswith('proxy:') for s in CATALOG)
    assert all(s.spacing > 0 for s in CATALOG[6:])


def test_density_interpolation():
    measured = dict(checks())
    # Artistic scans sharing 5219 have no independent density readings.
    assert set(measured) == {s for s in CATALOG[6:]
                             if s.source != 'v1' and not s.source.startswith('proxy:')}
    for stock, error in measured.items():
        assert np.mean(error) < .012, stock
        assert np.max(error) < .045, stock


@pytest.mark.parametrize('index,key,name', [(53, 'arc', 'Arc 640T'), (54, 'ember', 'Ember 640T')])
def test_creative_tungsten_recipes(index, key, name, tmp_path):
    stock = CATALOG[index]
    assert (stock.key, stock.name, stock.evidence, stock.iso) == (key, name, ART, 640)
    assert stock.profile == '5219'
    path = tmp_path / (key + '.silver')
    settings = Settings(stock=index, seed=123, exposure=-.25, grain=1.2)
    exchange.save_recipe(path, settings)
    saved = json.loads(path.read_text(encoding='utf-8'))
    assert saved['film'] == key and saved['settings']['seed'] == 0
    # Shared files use the stable key even if the sender used another index.
    saved['settings']['stock'] = 0
    path.write_text(json.dumps(saved), encoding='utf-8')
    assert exchange.load_recipe(path, 417) == replace(settings, seed=417)


def test_scanner_paths_and_polarity():
    gray = np.array([.03, .09, .18, .36, .72])[:, None].repeat(3, axis=1)
    patches = np.vstack((gray, .35*np.eye(3)+.055))[None, :, :].astype('f')
    kwargs = dict(backend='cpu', pixel_um=1000., meter_ev=0.)
    results = []
    for i, stock in enumerate(CATALOG):
        s = Settings(stock=i, grain=0, halation=0)
        assert Settings.load(s.dump()) == s
        neg, normal = engine.render(patches, s, negative='both', **kwargs)
        density = engine.render(patches, s, negative='status', **kwargs)
        paper = engine.render(patches, replace(s, paper=True), **kwargs)
        assert all(np.isfinite(a).all() for a in [neg, normal, density, paper]), stock
        assert normal[0, 3].mean() > normal[0, 1].mean() + .07, stock
        assert (density[0, 3] < density[0, 1]).all() == stock.positive, stock
        assert not np.allclose(paper, normal), stock
        assert np.allclose(normal[..., 0], normal[..., 1]) == stock.mono, stock
        results.append(normal.round(4).tobytes())
    assert len(set(results)) == len(CATALOG)


def test_gpu_and_cpu_for_new_profiles():
    if engine.device() != 'cuda':
        pytest.skip('No CUDA device')
    source = np.random.default_rng(2048).uniform(.025, .75, (23, 33, 3)).astype('f')
    for i, stock in enumerate(CATALOG[6:], 6):
        s = Settings(stock=i, grain=.8, seed=55)
        for paper in (True, False):
            settings = replace(s, paper=paper)
            options = dict(meter_ev=0., pixel_um=9., negative='both')
            cpu = engine.render(source, settings, backend='cpu', **options)
            gpu = engine.render(source, settings, backend='cuda', **options)
            np.testing.assert_allclose(cpu, gpu, atol=1.e-4, rtol=1.e-4, err_msg=stock.name)
