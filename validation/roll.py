"""Load and develop 512 distinct rasters with the unmodified application worker."""
from tempfile import TemporaryDirectory
from pathlib import Path
from time import perf_counter
import hashlib
import json
from PIL import Image
import numpy as np
from silvercellar.model import DATA,Settings
from silvercellar import rolls,imaging
from silvercellar.catalog import Catalog
from .benchmark import Memory


def main():
    with TemporaryDirectory() as root:
        path=Path(root)
        db=Catalog(path/"catalog")
        original=imaging.read(DATA/"demos/Hansaplatz.jpg",448)
        files=set()
        for i in range(512):
            data=np.roll(original,i%45,axis=1)*np.float32(2**(-2.4+4.8*i/511))
            data*=np.float32([1.45,1.,.79] if i%2 else [.52,1.,1.3])
            photo=path/f"frame-{i:04d}.jpg"
            Image.fromarray(imaging.display(data)).save(photo,quality=90)
            files.add(hashlib.sha256(photo.read_bytes()).hexdigest())
            db.add(photo)
        assert len(files)==512
        with Memory() as mem:
            start=perf_counter()
            rows=db.frames()
            readings,errors=rolls.analyze(rows)
            assert len(readings)==512 and not errors
            t=perf_counter()
            plans=[rolls.batch(readings,Settings(stock=idx),rows)[0] for idx in (2,3,4)]
            rolls.apply_batch(db,plans[0])
            assert all(Settings.load(row['edits']).stock==2 for row in db.frames())
            committed=perf_counter()
            tiles=[]
            rolls.compare(rows,plans,lambda i,j,a:tiles.append((i,j,a.shape)),lambda:False)
            assert len(tiles)==60
            end=perf_counter()
        db.db.close()
        result=dict(rasters=len(files),shape=original.shape,groups=len(set(r.group for r in readings.values())),
                    analysis_s=t-start,batch_s=committed-t,comparison_s=end-committed,
                    proof_count=len(tiles),peak_mib=mem.rss_peak)
        print(result)
        Path('validation/roll.json').write_text(json.dumps(result,indent=2)+'\n')


if __name__=='__main__':main()
