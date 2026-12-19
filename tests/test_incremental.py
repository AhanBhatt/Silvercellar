from dataclasses import replace
import numpy as np
import pytest
from silvercellar import engine, imaging
from silvercellar.model import Settings


def test_exact_srgb_and_display():
    data = np.random.default_rng(99).uniform(-.2,1.2,(900,800,3)).astype('f')
    np.testing.assert_array_equal(imaging._fast8(data), imaging._integer(data,np.uint8))
    expected = imaging._display_table()[np.rint(np.clip(data,0,1)*65535).astype('H')]
    np.testing.assert_array_equal(imaging.display(data), expected)


def test_settings_migrate():
    old = Settings.load('{"seed":5, "stock":2}')
    assert old == Settings(seed=5,stock=2)
    updated = replace(old, calibration=tuple(range(30)), masks=(('brush', ((.1,.1),)),))
    assert Settings.load(updated.dump()) == updated


@pytest.mark.skipif(engine.device()!='cuda',reason='requires CUDA')
def test_cached_development_matches_fresh():
    s = Settings(stock=3)
    rng = np.random.default_rng(53)
    im = rng.random((136,173,3), dtype=np.float32)
    token = engine.cache_id()
    for changes in ({},dict(contrast=1.1),dict(grain=.3),dict(halation=.2),
                    dict(paper=True),dict(stock=5),dict(stock=0),dict(balance=.3)):
        params=replace(s,**changes)
        warm = engine.render(im,params,negative="both",source_id=token)
        warm2 = engine.render(im,replace(params,grain=.8),negative="both",source_id=token)
        engine.render(im,params)
        for a,b in zip(warm, engine.render(im,params,negative="both")):
            np.testing.assert_array_equal(a,b)
        for a,b in zip(warm2,engine.render(im,replace(params,grain=.8),negative="both")):
            np.testing.assert_array_equal(a,b)

