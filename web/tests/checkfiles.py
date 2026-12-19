"""Compare full images, all RGB8 channels. Run from the repository root."""
import hashlib, json, sys
from pathlib import Path
import cv2, numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parents[2]))
from silvercellar import engine, imaging
from silvercellar.model import Settings

optics='--optics' in sys.argv
d=Path('.cache/optics-files' if optics else '.cache/browser-files')
info=json.loads((d/'info.json').read_text())
for row in info['result']:
    key=row['label']
    frame=(d/(key+'.silverframe')).read_bytes()
    assert frame[:12]==b'SILVERFRAME1'
    end=16+int.from_bytes(frame[12:16],'big')
    data=json.loads(frame[16:end])
    original=d/(key+'.jpg')
    original.write_bytes(frame[end:])
    row['source_sha256']=hashlib.sha256(frame[end:]).hexdigest()
    recipe=Settings.load(json.dumps(data['a']['settings']))
    assert not data['masks'] and recipe.stock==row['stock']
    assert recipe.lens==row.get('lens','None')
    row['seed']=recipe.seed
    target=cv2.imread(str(d/(key+'.png')),cv2.IMREAD_UNCHANGED)
    row['pixels']=[target.shape[1],target.shape[0]]
    assert target.dtype==np.uint8
    for variant,path in [('jpeg',original),('browser_rgb',d/(key+'-input.png'))]:
        image=imaging.read(path)
        result=engine.render(image,recipe,backend='cuda')
        out=d/(key+'-'+variant+'-native.png')
        imaging.write(out,result,'png',source=path)
        native=cv2.imread(str(out),cv2.IMREAD_UNCHANGED)
        assert native.dtype==np.uint16
        diff=np.abs(np.rint(native.astype(np.float32)/257)-target[:,:,:3])
        row[variant]=dict(mean_abs=float(diff.mean(dtype=np.float64)),p99=float(np.percentile(diff,99)),peak=int(diff.max()),
                          channels=diff.size,above1=int(np.count_nonzero(diff>1)))
    print(row)
    # Optical effects pass through an additional RGB8 boundary on the web.
    # Check the tail and the maximum on both the original and decode control.
    for variant in ('jpeg','browser_rgb'):
        error=row[variant]
        assert error['p99']<=1 and error['peak']<=(8 if optics else 3), 'Review decoder or render differences'
(d/'results.json').write_text(json.dumps(info,indent=2)+'\n',encoding='utf8')

