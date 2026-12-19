"""The public browser tables must preserve native values and stock identities."""
import gzip
from hashlib import sha256
import json
from dataclasses import asdict

import numpy as np

from scripts import web_profiles
from silvercellar import darkroom, scan, engine


def test_browser_table_catalog_and_roundtrip(tmp_path,monkeypatch):
    # A shared camera stock, a negative, silver and a reversal exercise every
    # profile layout. Browser parity runs cover all entries at render time.
    all_stocks=web_profiles.CATALOG
    selection=(all_stocks[0],all_stocks[2],all_stocks[4],all_stocks[5],
               next(stock for stock in all_stocks if stock.positive))
    monkeypatch.setattr(web_profiles,"CATALOG",selection)
    web_profiles.build(tmp_path)
    table_dir=tmp_path/"profiles"
    catalog=json.loads((table_dir/"catalog.json").read_text(encoding="utf-8"))
    assert [s['key'] for s in catalog['stocks']]==[s.key for s in selection]
    assert len(catalog['profiles'])==4
    assert catalog['defaults']==json.loads(json.dumps(asdict(web_profiles.Settings())))
    assert catalog['devices']==json.loads(json.dumps(scan.DEVICES))
    assert catalog['prints']==list(darkroom.PRINTS)
    for s,stock in zip(catalog['stocks'],selection):
        assert s['reciprocity']==darkroom.RECIPROCITY.get(stock.key,1.20)
        record=catalog['profiles'][stock.profile]
        payload=gzip.decompress((table_dir/record['file']).read_bytes())
        assert len(payload)==record['size']
        assert sha256(payload).hexdigest()==record['sha256']
        native=engine._profile(stock.profile)
        for name,(offset,count) in record['tables'].items():
            source=engine._other_paper(stock.profile)[0] if name=='other' else native[name]
            assert payload[offset*4:(offset+count)*4]==source.astype('<f4').tobytes()

