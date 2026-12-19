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
    # Artistic scans sharing a response table have no independent density readings.
    assert set(measured) == {s for s in CATALOG[6:]
                             if s.source != 'v1' and not s.source.startswith(('proxy:', 'shared:'))}
    for stock, error in measured.items():
        assert np.mean(error) < .012, stock
        assert np.max(error) < .045, stock


def test_ember_print_adapts_to_full_scene_without_recoloring_negative():
    # Meter and patch are fixed. Only change the area lit around the patch.
    s = Settings(stock=54, grain=0., halation=0.)
    options = dict(meter_ev=0., pixel_um=100., backend='cpu', negative='both')
    night = np.full((96, 128, 3), .004, dtype='f')
    room = np.full_like(night, .42)
    for image in [night, room]:
        image[32:64, 48:80] = [.5, .35, .17]
    neg_n, print_n = engine.render(night, s, **options)
    neg_r, print_r = engine.render(room, s, **options)
    np.testing.assert_array_equal(neg_n[48, 64], neg_r[48, 64])
    assert engine.ember_ambient(night) == 0 and engine.ember_ambient(room) == 1
    assert 0 < engine.ember_ambient((night+room)/2) < 1
    assert print_n[48, 64, 0] > 4 * print_n[48, 64, 2]
    assert 1 < print_r[48, 64, 0] / print_r[48, 64, 2] < 1.7
    # A dark patch within an otherwise bright scene keeps the same scan at zoom.
    room[32:64, 48:80] = [.1, .07, .04]
    _, crop = engine.render(room, s, region=(.5, .5, 16, 16, 100.), **options)
    _, full = engine.render(room, s, **options)
    np.testing.assert_array_equal(crop, full[40:56, 56:72])


def test_aura_blue_light_is_area_weighted_and_print_only():
    # An otherwise dark frame with a small tungsten lamp. Add progressively
    # larger patches of blue light away from the lamp and the center swatch.
    source = np.full((192, 144, 3), .004, dtype='f')
    source[68:78, 12:35] = [1., .61, .19]
    source[88:104, 64:80] = [.013, .015, .035]
    source[6:8, 6:8] = [0., 0., 1.]
    assert engine.aura_light(source) == (0., 0.)
    source[8:24, 10:26] = [.02, .04, .21]
    assert 0 < engine.aura_light(source)[1] < 1
    source[8:40, 10:110] = [.02, .04, .21]
    assert engine.aura_light(source) == (0., 1.)
    assert engine.aura_light(source[:, 8:-8]) == (0., 1.)

    s = Settings(stock=54, grain=0.)
    opts = dict(backend='cpu', negative='both', meter_ev=.52, pixel_um=90.)
    negative, mixed = engine.render(source, s, **opts)
    original, copper = engine.render(source, s, _light=(0., 0.), **opts)
    np.testing.assert_array_equal(negative, original)
    assert mixed[96, 72, 2] > mixed[96, 72, 0] * 4
    assert copper[96, 72, 0] > copper[96, 72, 2]
    _, patch = engine.render(source, s, region=(.5, .5, 24, 24, 90.), **opts)
    np.testing.assert_array_equal(patch, mixed[84:108, 60:84])
    _, tiled = engine.render(source, s, tile_size=48, **opts)
    np.testing.assert_array_equal(tiled, mixed)


@pytest.mark.parametrize('ev', [-2., 0., 1.])
def test_disposable_day_and_night(ev):
    # Creative intent on a synthetic patch strip, not a measured film target.
    patches = [[0.]*3, [.18]*3, [.45]*3, [1.]*3, [.32, .14, .08]]
    chart = np.repeat(np.array([patches], 'f'), 64, axis=1).repeat(256, axis=0)
    s = Settings(stock=55, grain=0., seed=417)
    clean = engine.render(chart, s, meter_ev=ev, backend='cpu')
    black, gray, bright, white, warm = clean[128, 32::64]
    assert black[1] > black[0] > black[2] > 0  # olive floor
    assert gray[1] > gray[0] and bright[2] > bright[1] > bright[0]
    assert white.mean() > bright.mean() > gray.mean() > black.mean()
    assert warm[0] > warm[1] > warm[2]
    assert (clean[0, 160] < bright).all()  # corner falloff
    grain = engine.render(chart, replace(s, grain=1.), meter_ev=ev, backend='cpu')
    assert (grain-clean)[105:151, 145:175].std() > .001


@pytest.mark.parametrize('index,key,name,iso,profile', [
    (53, 'arc', 'Arc 640T', 640, '5219'),
    (54, 'ember', 'Aura 640T', 640, '5219'),
    (55, 'disposable', 'Disposable', 800, 'stock-portra800'),
])
def test_creative_recipes(index, key, name, iso, profile, tmp_path):
    stock = CATALOG[index]
    assert (stock.key, stock.name, stock.evidence, stock.iso) == (key, name, ART, iso)
    assert stock.profile == profile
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
