"""Source parity plus real driver integration where a GPU is installed."""
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
import os

import numpy as np
import pytest

from scripts.bake_opencl import source
from silvercellar import engine, opencl
from silvercellar.model import Settings
from silvercellar.opencl_kernels import SOURCE


def test_shared_native_kernels():
    assert SOURCE == source()


def test_cpu_override_and_unavailable(monkeypatch):
    def unavailable(which):
        raise OSError('GPU unavailable')
    monkeypatch.setattr(engine, '_load', unavailable)
    for backend in ('cpu', 'opencl', 'auto'):
        monkeypatch.setenv('SILVERCELLAR_BACKEND', backend)
        engine.device.cache_clear()
        assert engine.device() == 'cpu'
    engine.device.cache_clear()


@pytest.fixture(scope='module')
def driver():
    if os.getenv('SILVERCELLAR_BACKEND', '').lower() == 'cpu':
        pytest.skip('CPU-only environment')
    if not opencl.available():
        pytest.skip(opencl.diagnostic())
    assert opencl.name()
    yield
    opencl.release()


def test_opencl_tiles_and_layers(driver):
    photo = np.random.default_rng(52).random((61, 111, 3), dtype='f')
    for index in (0, 5, 17, 44, 53, 54, 55):
        s = Settings(stock=index, seed=3, age=6, cross_process=.3, bleach=.17, paper=True)
        for variant in (dict(negative='both'), dict(negative='status'), dict(layer=1),
                        dict(region=(.05, .95, 34, 41, 2.2))):
            params = dict(pixel_um=7., meter_ev=.5, **variant)
            expected = engine.render(photo, s, backend='cpu', **params)
            actual = engine.render(photo, s, backend='opencl', tile_size=48, **params)
            np.testing.assert_allclose(actual, expected, atol=2.e-4, rtol=1.e-4)


def test_opencl_parallel_cached_edits(driver):
    image = np.random.default_rng(9).random((80, 101, 3), dtype='f')
    source_id = engine.cache_id()
    s = Settings(stock=2, seed=9)
    options = [s, replace(s, grain=0), replace(s, grain=0., paper=True),
               replace(s, grain=0, balance=.4), replace(s, exposure=.5), replace(s, stock=5)]
    def render(settings):
        return engine.render(image, settings, source_id=source_id, backend='opencl', max_size=110)
    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(render, options))
    for settings, actual in zip(options, results):
        expected = engine.render(image, settings, backend='cpu', max_size=110)
        np.testing.assert_allclose(actual, expected, atol=1.e-4, rtol=1.e-4)
