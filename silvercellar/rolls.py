"""Roll metering, grouping and batch recipe application. No source writes."""
from dataclasses import dataclass, replace
import math
from pathlib import Path
import numpy as np
from . import engine, imaging
from .model import Settings


@dataclass(frozen=True)
class Reading:
    key: int
    group: str
    ev: float
    warmth: float
    span: float
    mid: float


def read_light(key,image):
    a=image[::max(1,len(image)//120), ::max(1,image.shape[1]//160)]
    y=a@np.float32([.2126,.7152,.0722])
    lo,mid,hi=np.log2(np.maximum(.0002,np.quantile(y,[.02,.5,.98])))
    # Reject clipped pixels and deeply saturated objects in the illuminant estimate.
    positive=np.maximum(a,.0001)
    neutral=(positive.max(-1)/positive.min(-1)<4)&(y>.025)&(y<1.)
    warmth=float(np.median(np.log2(positive[...,0][neutral]/positive[...,2][neutral]))) if neutral.any() else 0.
    tone="Low key" if mid < -4.4 else "Bright" if mid > -1.65 else "Mid key"
    color="warm" if warmth>.48 else "cool" if warmth<-.48 else "neutral"
    return Reading(key, tone+" · "+color,engine.meter(a),warmth,float(hi-lo),float(mid))


def analyze(rows, emit=lambda *_:None, stopped=lambda:False):
    cache, readings, errors = {}, {}, {}
    for i,row in enumerate(rows):
        if stopped():
            return {},{}
        key,path=row['id'],row['path']
        try:
            if path not in cache:
                cache[path]=read_light(key,imaging.read(Path(path),384))
            readings[key]=replace(cache[path],key=key)
        except (OSError,ValueError,MemoryError) as err:
            errors[key]=str(err)
        emit(i+1,len(rows))
    return readings, errors


def batch(readings, recipe, rows, auto=True, overrides=None):
    """Adapt toward the group median in log luminance after native metering."""
    overrides=overrides or {}
    groups={}
    for r in readings.values():
        groups.setdefault(r.group,[]).append([r.mid+r.ev,r.warmth,r.span])
    centers={}
    for name,values in groups.items():
        center=np.median(values,axis=0)
        deviation=np.median(np.abs(values-center),axis=0)
        centers[name]=(center,np.maximum(1.4826*deviation,[.35,.22,1.]))
    results, flagged = {}, set()
    for row in rows:
        key=row["id"]
        if key not in readings:
            continue
        r=readings[key]
        center,mad=centers[r.group]
        delta=center-[r.mid+r.ev,r.warmth,r.span]
        if np.max(np.abs(delta/mad))>3.5 or r.span>12 or (len(groups[r.group])==1 and len(readings)>8):
            flagged.add(key)
        exposure=recipe.exposure+overrides.get(key,0.)
        wb=recipe.wb
        if auto:
            exposure+=float(np.clip(.75*delta[0],-.8,.8))
            wb+=float(np.clip(delta[1]/1.2,-.25,.25))
        results[key]=replace(recipe,seed=Settings.load(row['edits']).seed,
                             exposure=max(-4.,min(4.,exposure)),wb=max(-1.,min(1.,wb)))
    return results, flagged


def compare(rows,recipes,emit,stopped):
    """Stream a 20 × 3 matrix with at most one source image in memory."""
    for i,row in enumerate(rows[:20]):
        if stopped(): return
        src=imaging.read(Path(row['path']),384)
        for j,recipe in enumerate(recipes[:3]):
            if stopped(): return
            result=engine.render(src,recipe[row['id']],max_size=272)
            emit(i,j,result)


def apply_batch(catalog, changes):
    # One SQLite transaction, with per-version undo including any local changes.
    with catalog.db:
        for key,settings in changes.items():
            catalog.edit(key,settings,transaction=False)


def save_roll(catalog,name,keys):
    rolls=catalog.get('rolls',{})
    rolls[name]=list(dict.fromkeys(keys))
    catalog.set('rolls',rolls)
