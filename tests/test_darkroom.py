from dataclasses import replace
from pathlib import Path
import pytest
import numpy as np

from silvercellar import darkroom,engine,imaging,masks,optics
from silvercellar.model import Settings, DATA


@pytest.fixture(scope="module")
def photo():
    return imaging.read(DATA/'demos/Hansaplatz.jpg',320)


def proof(a,**changes):
    return engine.render(a,Settings(**changes),max_size=320,pixel_um=9.,meter_ev=0.)


@pytest.mark.parametrize("opts",[dict(age=15,storage_c=27),dict(temperature=4.),dict(exhaustion=.8),
    dict(cross_process=.4),dict(bleach=.7),dict(seconds=500.),dict(flash=.4),dict(pressure=.6),
    dict(scratches=.5),dict(leaks=.7),dict(double_path=str(DATA/'demos/Urban Street 02.jpg')),
    dict(anamorphic=1.8),dict(vignette=.9),dict(ghosts=.8),dict(grade=3.),dict(texture=.4),
    dict(print_ev=.7),dict(print_mode="Contact print"),dict(restore=.85),dict(distortion=-.15),
    dict(softness=.8),dict(print_mode="Slide projection"),dict(protect_skin=.9)])
def test_finite_and_repeatable(photo,opts):
    original=photo.copy()
    if 'scratches' in opts: opts['format']='8mm'
    a=proof(photo,**opts)
    assert np.isfinite(a).all() and not np.array_equal(a,proof(photo))
    np.testing.assert_array_equal(a,proof(photo,**opts))
    np.testing.assert_array_equal(photo,original)


def test_lens_and_focus(photo):
    assert optics.coc(3.,3.,58,2.)==0
    assert optics.coc(10.,3.,58,2.)==2*optics.coc(10.,3.,58,4.)
    for lens in list(optics.LENSES)[1:]:
        assert not np.array_equal(proof(photo),proof(photo,lens=lens,bokeh=.4,blades=5))
    assert darkroom.process(Settings(stock=5,seconds=10**1.31),0.)[1]==pytest.approx(-.31*np.log2(10.))


def test_invert_and_remove_base():
    wedge=np.linspace(0.,1.,200,dtype='f')[None,:,None]
    scan=np.float32([.8,.44,.15])*10**(-wedge)
    neg,pos=engine.render(scan,Settings(invert=True),negative='both')
    np.testing.assert_array_equal(neg,scan)
    assert (np.diff(pos[0,:,0])>0).all()
    np.testing.assert_allclose(pos[...,0],pos[...,2],atol=.00001)


@pytest.mark.parametrize("kind",masks.KINDS)
def test_local(photo,kind):
    mask=(kind,((.25,.35),(.7,.73)),.2,.5,.8,.1,False)
    w=masks.weight(photo,mask)
    assert 0<=w.min() and w.max()<=1.001
    np.testing.assert_allclose(masks.weight(photo,mask[:-1]+(True,))+w,1,atol=1e-6)
    assert masks.scope(photo,True).shape==(112,384,3)
    assert np.isfinite(proof(photo,masks=(mask,))).all()


def test_spectral_paper_swap(photo):
    from silvercellar.stocks import CATALOG
    # Every negative can reach Endura as well as 2383, retaining identical dyes.
    for i,stock in enumerate(CATALOG):
        if stock.mono or stock.positive: continue
        params=Settings(stock=i,print_mode="Photographic paper")
        token=engine.cache_id()
        kwargs=dict(negative="both",max_size=90,source_id=token)
        neg1,a=engine.render(photo,params,**kwargs)
        neg2,b=engine.render(photo,replace(params,print_mode="Cinema print"),**kwargs)
        np.testing.assert_array_equal(neg1,neg2)
        assert not np.allclose(a,b),stock.name
        assert np.isfinite(a).all() and np.isfinite(b).all()

