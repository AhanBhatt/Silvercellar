from types import SimpleNamespace
from threading import Event

import numpy as np
import pytest
from silvercellar.strata_space import Camera, plan, TileCache, ruler

film = SimpleNamespace(width=36000, height=24000, thickness=18., cell=2.45, layers=3)


def test_unrestricted_orbit_and_preserved_plane():
    c=Camera()
    for _ in range(2500):
        c.orbit(-2.,3.5)
        c.orbit(3.,0.,True)
    np.testing.assert_allclose(c.rotation@c.rotation.T,np.eye(3),atol=1e-11)
    assert np.linalg.det(c.rotation)==pytest.approx(1.)
    pos=c.center(film)
    pitch=c.pitch
    for name in ("photo","section","light","grains"):
        c.mode=name
        assert np.array_equal(pos,c.center(film)) and c.pitch==pitch
        hull=c.footprint(film,900,650,3.,12.,name=="photo")
        assert len(hull)>=4 and (hull>=0).all() and (hull<=1).all()


def test_zoom_anchor_and_both_ends():
    c=Camera()
    c.mode="photo"
    c.fit(film,1040,712)
    assert c.pitch*1010>=film.width
    delta=np.array([35,-61,0])
    point=c.center(film)+c.pitch*delta
    c.zoom(14.,film,1040,712,*delta[:2])
    np.testing.assert_allclose(point,c.center(film)+c.pitch*delta)
    c.pan(-1e6,1e6,film)
    assert tuple(c.xy)==(1.,0.)
    c.zoom(1e7,film,1040,712)
    assert c.pitch==.003
    assert c.footprint(film,1040,712,0.,10.,True).max()==1
    assert ruler(.025,100)==(80.,'2 µm')


def test_bounded_tile_lod_and_eviction():
    cache=TileCache(120000)
    stop=Event()
    field=SimpleNamespace(**vars(film),tile=lambda *a,**kw:np.zeros(12000,'f'))
    for n in (.003,.07,.32,9.,120.):
        for xy in ((0,0),(.5,.3),(1,1)):
            job=plan(field,(xy[0]*field.width,xy[1]*field.height),n,3840,2160)
            assert len(job.tiles)*3072<=165000
            buf=cache.gather(field,job,stop)
            assert cache.used<=cache.capacity and len(buf)>0
    stop.set()
    assert cache.gather(field,job,stop) is None
