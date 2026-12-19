"""Renderer invariants independent of the held-out sensitometry suite."""
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace

import numpy as np
import pytest

from silvercellar import engine
from silvercellar.model import Settings
from silvercellar.stocks import CATALOG


@pytest.fixture
def target():
    y, x = np.mgrid[:73, :113]
    rgb = np.stack([.01 + x / 112, .02 + y / 73, .2 + x*y / 10000], -1).astype("f")
    rgb[34:39, 48:65] = 4.
    return rgb


def test_original_and_format(target):
    original = target.copy()
    s = Settings(format="6x6")
    assert np.array_equal(engine.crop(target, s), target[:, 20:93])
    assert engine.pitch(target, s) == pytest.approx(56000 / 73)
    assert engine.pitch(target, Settings()) == pytest.approx(36000 / 113)
    frame = engine.render(target, s, max_size=45)
    assert frame.shape == (45, 45, 3)
    assert np.array_equal(target, original)


@pytest.mark.parametrize("stock", [*range(6), 53, 54, 55])
def test_repeatability_and_stage_separation(stock, target):
    s = Settings(stock=stock, seed=192)
    kwargs = {"meter_ev": 0., "backend": "cpu", "pixel_um": 6.}
    neg, scan = engine.render(target, s, negative="both", **kwargs)
    assert np.isfinite(scan).all()
    assert scan.dtype == np.float32
    assert np.array_equal(scan, engine.render(target, s, **kwargs))
    assert np.array_equal(neg, engine.render(target, s, negative=True, **kwargs))
    assert not np.array_equal(scan, engine.render(target, replace(s, seed=193), **kwargs))
    neg2, print_scan = engine.render(target, replace(s, paper=True, balance=.2, contrast=1.1),
                                     negative="both", **kwargs)
    assert np.array_equal(neg, neg2)
    assert not np.allclose(scan, print_scan)
    if stock == 5:
        assert np.array_equal(scan[..., 0], scan[..., 1])
        assert np.array_equal(scan[..., 1], scan[..., 2])


@pytest.mark.parametrize("backend", ["cpu", "cuda"])
@pytest.mark.parametrize("stock", [0, 53, 54, 55])
def test_overlapping_tiles_and_region(backend, stock):
    if backend == "cuda" and engine.device() != "cuda":
        pytest.skip("CUDA device unavailable")
    rng = np.random.default_rng(14)
    source = rng.uniform(0, 1.5, size=(173, 243, 3)).astype('f')
    settings = Settings(stock=stock, paper=True, seed=471)
    kwargs = {"backend": backend, "meter_ev": 0., "pixel_um": 8.}
    whole = engine.render(source, settings, **kwargs)
    tiled = engine.render(source, settings, tile_size=87, **kwargs)
    assert np.array_equal(whole, tiled)
    roi = engine.render(source, settings, region=(.5, .5, 47, 25, 8.), **kwargs)
    assert np.array_equal(whole[74:99, 98:145], roi)
    edge = engine.render(source, settings, region=(0., 1., 43, 33, 1.), **kwargs)
    assert np.isfinite(edge).all()


def test_subpixel_grain_matches_integrated_density():
    image = np.full((48, 52, 3), .18, np.float32)
    s = Settings(stock=2)
    kwargs = {"backend": "cpu", "meter_ev": 0., "pixel_um": 6., "layer": 0}
    coarse = engine.render(image, s, **kwargs)[18:30, 20:32]
    micro = engine.render(image, s, region=(.5, .5, 96, 96, .75), **kwargs)
    # The scanner integrates the same density residuals, before transmission
    # and before the nonlinear viewing transform. Use a geometric mean here.
    down = -np.log10(micro[..., 0]).reshape(12, 8, 12, 8).mean((1, 3))
    np.testing.assert_allclose(-np.log10(coarse[..., 0]), down, atol=4e-6)
    assert micro[:8, :8].std() > .001
    green = engine.render(image, s, region=(.5, .5, 96, 96, .75), layer=1,
                          meter_ev=0., pixel_um=6., backend="cpu")
    assert not np.array_equal(micro, green)


@pytest.mark.parametrize("stock", [0, 53, 54])
def test_controls_and_speed_rating(target, stock):
    s = Settings(stock=stock, grain=0., halation=0.)
    kwargs = {"meter_ev": 0., "backend": "cpu", "pixel_um": 4., "negative": "status"}
    measured = engine.render(target, s, **kwargs)
    slower = replace(s, stock=2, exposure=CATALOG[stock].exposure + np.log2(500/640))
    # Arc and Equinox have different coating spread. For EI only, use patches
    # wide enough to isolate exposure from spatial filtering.
    patches = dict(kwargs, pixel_um=1000.) if stock in (53, 54) else kwargs
    np.testing.assert_allclose(engine.render(target, s, **patches),
                               engine.render(target, slower, **patches), atol=1e-6)
    for changes in [dict(halation=2.), dict(push=1.), dict(exposure=.5), dict(wb=.8)]:
        assert not np.allclose(measured, engine.render(target, replace(s, **changes), **kwargs))
    assert np.array_equal(measured, engine.render(target, replace(s, seed=400), **kwargs))


def test_progress_failure_and_thread_isolation(target):
    common = {"meter_ev": 0., "pixel_um": 5.}
    seen = []

    def stop(frac):
        seen.append(frac)
        if frac > 0.:
            raise InterruptedError

    with pytest.raises(InterruptedError):
        engine.render(target, Settings(), progress=stop, tile_size=40, **common)
    assert seen[0] == 0. and 0. < seen[-1] < 1.
    with ThreadPoolExecutor(max_workers=2) as pool:
        pair = [pool.submit(engine.render, target, Settings(seed=seed), **common) for seed in (0, 3)]
        for seed, job in zip((0, 3), pair):
            assert np.array_equal(job.result(), engine.render(target, Settings(seed=seed), **common))


def test_memory_backoff(monkeypatch, target):
    native = engine._load("cpu")

    class Small:
        def process(self, plan, *pointers):
            return 2 if plan._obj.ow > 60 else native.process(plan, *pointers)

    common = {"meter_ev": 0., "pixel_um": 8., "backend": "cpu"}
    reference = engine.render(target, Settings(), **common)
    monkeypatch.setattr(engine, "_load", lambda _: Small())
    progress = []
    retried = engine.render(target, Settings(), progress=progress.append, **common)
    assert np.array_equal(reference, retried)
    assert progress == sorted(progress) and progress[-1] == 1.
    assert len(progress) > 2
