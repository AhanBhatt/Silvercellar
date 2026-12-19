from dataclasses import replace
import pytest
from silvercellar.model import Settings
from silvercellar.catalog import Catalog, atomic_output, destination


def test_equinox_default_keeps_existing_portrait_and_ember_edits(tmp_path):
    c = Catalog(tmp_path)
    src = tmp_path / "prior.jpg"
    portrait = Settings(stock=4, seed=181)
    ember = Settings(stock=54, seed=87, exposure=-.25)
    first = c.add(src, portrait)
    second = c.add(src, ember)
    c.db.close()
    c = Catalog(tmp_path)
    try:
        assert c.add(src) == first
        assert Settings.load(c.frame(first)['edits']) == portrait
        assert Settings.load(c.frame(second)['edits']) == ember
        fresh = c.add(tmp_path / "today.jpg")
        assert Settings.load(c.frame(fresh)['edits']).stock == 54
        assert Settings.load('{"seed": 9}') == Settings(stock=0, seed=9)
    finally:
        c.db.close()


def test_resume_history_and_priorities(tmp_path):
    c = Catalog(tmp_path)
    src = tmp_path / "frame.jpg"
    key = c.add(src)
    assert key == c.add(src)
    base = Settings.load(c.frame(key)['edits'])
    new = replace(base, stock=3, exposure=-1)
    c.edit(key, new)
    c.save("Porch", new)
    assert Settings.load(c.recipes()["Porch"]).seed == 0
    other = c.add(src, new)
    assert other != key and c.frame(other)['version'] == 2
    c.enqueue(c.frames(), tmp_path, 'jpeg')
    assert c.edit(key, direction=-1) == base
    c.prioritize(2)
    assert c.claim()['id'] == 2
    c.db.close()
    c = Catalog(tmp_path)
    assert c.edit(key, direction=1) == new
    job = c.claim()
    assert job['id'] == 2 and destination(job).name == "frame_Daylight-50D.jpg"
    c.update(2, 'done')
    c.clear()
    assert c.claim()['id'] == 1 and not c.claim()
    c.db.close()

def test_atomic_output(tmp_path):
    target = tmp_path / "original.jpg"
    target.write_bytes(b"precious")
    with pytest.raises(RuntimeError):
        with atomic_output(target) as (temp, result):
            temp.write_bytes(b"partial")
            raise RuntimeError()
    assert not temp.exists()
    with atomic_output(target) as (temp, result):
        temp.write_bytes(b"complete")
    assert target.read_bytes() == b"precious"
    assert result[0].name == "original (2).jpg"
    assert result[0].read_bytes() == b"complete"
