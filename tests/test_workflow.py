"""Cross-stage invariants over actual photographs and GUI worker entry points."""
from dataclasses import replace
from threading import Event
from pathlib import Path

import numpy as np
import pytest
import tifffile
from PIL import Image

from silvercellar import engine, imaging
from silvercellar.model import Settings, DATA
from silvercellar.workers import Developer, export_job


@pytest.fixture
def photograph(tmp_path):
    sample = DATA / "demos" / "Hansaplatz.jpg"
    dest = tmp_path / "frame.jpg"
    with Image.open(sample) as image:
        image.resize((720,480),Image.Resampling.LANCZOS).save(
            dest,quality=97,subsampling=0,icc_profile=image.info["icc_profile"])
    return dest


def test_one_meter_reading_for_two_sheets_and_full_preview(photograph,monkeypatch):
    develop=Developer()
    source=imaging.read(photograph)
    expected=engine.meter(source)
    calls=[]
    def meter(image):
        np.testing.assert_array_equal(image,source)
        calls.append(1)
        return expected
    records=[]
    def draw(image,s,**options):
        records.append((s,options["meter_ev"]))
        return (image,image) if options.get("negative")=="both" else image
    monkeypatch.setattr(engine,"meter",meter)
    monkeypatch.setattr(engine,"render",draw)
    initial=Settings(exposure=.38,push=-.5,wb=.2,seed=452)
    s=replace(initial,format="6x6")
    for mode,edits in [(0,initial),(1,s),(2,s)]:
        develop.process(lambda *_: None,Event(),photograph,edits,mode,340)
    assert calls==[1]
    assert len(records)==12
    assert all(ev==expected for _,ev in records)
    assert [edits for edits,_ in records[1:7]]==[replace(s,stock=i) for i in range(6)]
    assert [edits for edits,_ in records[7:]]==[replace(s,exposure=i) for i in range(-2,3)]
    records.clear()
    develop.process(lambda *_: None,Event(),photograph,replace(s,stock=54),1,340)
    assert [edits.stock for edits,_ in records]==list(range(50,56))


@pytest.mark.parametrize("gate,stock,paper",[("35mm",0,False),("6x6",4,True)])
def test_float_export_matches_native_and_microscope(photograph,tmp_path,gate,stock,paper):
    before=photograph.read_bytes()
    image=imaging.read(photograph)
    edits=Settings(stock=stock,format=gate,paper=paper,exposure=-.25,seed=211)
    job=dict(path=str(photograph),edits=edits.dump(),kind="tiff32",dest=str(tmp_path),strip=True)
    events=[]
    export_job(lambda topic,value:events.append((topic,value)),Event(),job,Event())
    assert events[-1][0]=="done"
    path=Path(events[-1][1])
    result=tifffile.imread(path)
    ref=engine.render(image,edits)
    np.testing.assert_array_equal(result,ref)
    h,w=result.shape[:2]
    region=(.5,.5,100,80,engine.pitch(image,edits))
    microscope=engine.render(image,edits,region=region)
    np.testing.assert_allclose(result[h//2-40:h//2+40,w//2-50:w//2+50],microscope,rtol=0,atol=1e-6)
    assert photograph.read_bytes()==before
    assert path.parent==tmp_path


def test_pause_does_not_publish_partial_file(photograph,tmp_path):
    job=dict(path=str(photograph),edits=Settings.new().dump(),kind="png",dest=str(tmp_path),strip=True)
    control=Event()
    def pause(topic,value):
        if topic=="progress" and value[0]>=.92:
            control.set()
    assert export_job(pause,Event(),job,control)==("halted",None)
    assert list(tmp_path.iterdir())==[photograph]
    control.clear()
    status,result=export_job(lambda *_:None,Event(),job,control)
    assert status=="done" and Path(result).is_file()
