from dataclasses import replace
import numpy as np
import pytest
from silvercellar import engine, imaging, rolls
from silvercellar.catalog import Catalog
from silvercellar.model import DATA,Settings,GATES,SCANNERS

def test_roll_512_and_twenty(tmp_path):
    db=Catalog(tmp_path)
    for i in range(512):
        db.add(DATA/'demos/Hansaplatz.jpg',Settings(seed=i))
    rows=db.frames()
    info,errors=rolls.analyze(rows)
    assert len(info)==512 and not errors
    info[1]=replace(info[1],mid=-9)
    plans,flags=rolls.batch(info,Settings(stock=4),rows,overrides={7:.7})
    assert 1 in flags and plans[7].exposure==pytest.approx(.7)
    rolls.save_roll(db,"test",plans)
    assert len(db.get("rolls")["test"])==512
    rolls.apply_batch(db,plans)
    assert Settings.load(db.frame(7)['edits']).seed==6
    assert db.edit(7,direction=-1)==Settings(seed=6)
    with pytest.raises(TypeError):
        rolls.apply_batch(db,{7:Settings(stock=4),-99:Settings()})
    assert Settings.load(db.frame(7)['edits']).stock==0
    tiles={}
    def emit(i,j,a):
        tiles[i,j]=float(np.mean(a))
    versions=[{k:replace(s,stock=idx) for k,s in plans.items()} for idx in (2,3,4)]
    rolls.compare(rows,versions,emit,lambda:False)
    assert len(tiles)==60 and len(set(tiles[0,j] for j in range(3)))==3
    db.db.close()

def test_scans_formats_and_dyes():
    source=imaging.read(DATA/'demos/Hansaplatz.jpg',280)
    for fmt,(w,h) in GATES.items():
        s=Settings(format=fmt)
        crop=engine.crop(source,s)
        assert engine.pitch(source,s)==pytest.approx(min(w*1000/crop.shape[1],h*1000/crop.shape[0]))
    views=[engine.render(source,Settings(scanner=k),max_size=260,negative="both") for k in SCANNERS]
    assert all(np.array_equal(pair[0],views[0][0]) for pair in views)
    assert len({a.tobytes() for _,a in views})==len(views)
    assert not np.array_equal(views[0][0],engine.render(source,Settings(diffusion=.9),max_size=260,negative=True))

