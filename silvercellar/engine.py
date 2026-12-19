"""Linear-light image development and physical, addressable grain rendering.

All public image arrays are H x W x RGB in extended, linear sRGB. The fourth
output mode "status" instead returns pre-inversion optical densities.
"""
from __future__ import annotations

import ctypes as C
from functools import lru_cache
import math
from itertools import count
from pathlib import Path
import subprocess
import sys
import threading

import numpy as np

from .model import DATA, Settings, GATES

NATIVE = Path(__file__).resolve().parent / "physical"
_LOCK = threading.RLock()
from .stocks import CATALOG, PROFILES as _PROFILES

_ids = count(1)

def cache_id():
    """Assign a generation to worker-owned immutable buffers."""
    return next(_ids)

@lru_cache(maxsize=24)
def _developed_id(source_id, profile_id, stock, ev, wb, push, halo, paper, pitch):
    return cache_id()


class _Geometry(C.Structure):
    _fields_ = ([(s, C.c_double) for s in ("x0", "y0", "pitch", "source_pitch")] +
                [(s, C.c_int) for s in ("w", "h", "ox", "oy", "ow", "oh", "stock", "mode",
                                         "layer", "paper", "preview")] +
                [("seed", C.c_uint32)] +
                [(s, C.c_float) for s in ("exposure", "wb", "push", "halation", "grain",
                                           "contrast", "balance", "spacing")] +
                [(s, C.c_uint64) for s in ("profile_id", "source_id", "developed_id")] +
                [(s,C.c_float) for s in ("fog","cross_process","bleach","print_blur")] +
                [("frame_w", C.c_int), ("frame_h", C.c_int), ("ambient", C.c_float),
                 ("blue_light", C.c_float)])


@lru_cache(maxsize=3)
def _load(which):
    if which == "opencl":
        from . import opencl
        if not opencl.available():
            raise OSError("OpenCL renderer unavailable. " + opencl.diagnostic())
        return opencl
    if which not in ("cpu", "cuda"):
        raise ValueError(f"Unknown renderer {which!r}")
    path = NATIVE / (which + ".dll")
    with _LOCK:
        if not getattr(sys, "frozen", False) and not (NATIVE / "cpu.dll").exists():
            script = NATIVE.parents[1] / "scripts/build-engine.ps1"
            subprocess.run(["powershell", "-NoProfile", "-File", str(script)], check=True,
                           creationflags=subprocess.CREATE_NO_WINDOW)
        lib = C.CDLL(str(path))
        lib.process.argtypes = [C.POINTER(_Geometry)] + [C.c_void_p] * 10
        lib.process.restype = C.c_int
        if not lib.available():
            raise OSError(f"{which} renderer unavailable")
        return lib


@lru_cache(maxsize=1)
def device():
    """Preferred native backend. Explicit backend requests never fall back."""
    import os
    preferred = os.environ.get("SILVERCELLAR_BACKEND", "auto").lower()
    if preferred == "cpu":
        return "cpu"
    for which in ((preferred,) if preferred in ("cuda", "opencl") else ("cuda", "opencl")):
        try:
            _load(which)
            return which
        except OSError:
            continue
    return "cpu"


@lru_cache(maxsize=12)
def _profile(name):
    with np.load(DATA / "profiles" / (name + ".npz"), allow_pickle=False) as src:
        p = {key: np.ascontiguousarray(src[key], dtype=np.float32) for key in src.files}
    p["params"] = np.concatenate([p[k].ravel() for k in ("scatter", "matrix", "mid", "gamma")])
    # Check all native bounds even if a local installation was damaged.
    stock = CATALOG[_PROFILES.index(name)]
    cube = 1 if stock.mono else 53**3 * 3
    p['generation'] = cache_id()
    if stock.positive and (p['view'].size != cube or not np.isfinite(p['view']).all()):
        raise ValueError(f'Invalid reversal table for {name}')
    for key, n in (("params", 25), ("raw", 201**2 * 3), ("curves", 4203), ("pre", 4203),
                   ("sigma", 4203), ("status", cube), ("paper", cube), ("neg", cube)):
        if p[key].size != n or not np.isfinite(p[key]).all():
            raise ValueError(f"Invalid {name} film data ({key}). Reinstall Silvercellar.")
        p[key].flags.writeable = False
    return p


@lru_cache(maxsize=8)
def _other_paper(name):
    with np.load(DATA/"enlarger"/(name+".npz"), allow_pickle=False) as src:
        table=np.ascontiguousarray(src["paper"],np.float32)
    if table.shape!=(53**3,3) or not np.isfinite(table).all():
        raise ValueError("Invalid spectral enlarger table")
    table.flags.writeable=False
    return table, cache_id()


def meter(image: np.ndarray) -> float:
    """Meter one frame. Bound the lift on low-key scenes and point lights."""
    h, w = image.shape[:2]
    sample = image[::max(1, h // 256), ::max(1, w // 256)]
    y = sample @ np.array([.2126, .7152, .0722], np.float32)
    y = y[np.isfinite(y)]
    if not y.size:
        return 0.
    median, white = np.quantile(y, [.5, .992], overwrite_input=True)
    if white <= .001:
        return 0.
    ev = .3 * math.log2(.18 / max(median, .01)) + .7 * math.log2(.94 / white)
    return float(np.clip(ev, -1.55, .52 if median < .04 else 1.2))


def aura_light(image):
    """Full-frame illumination and blue-light weights for the positive scan."""
    h, w = image.shape[:2]
    sample = image[::max(1, h // 256), ::max(1, w // 256)]
    y = (sample @ np.array([.2126, .7152, .0722], np.float32)).clip(min=0.)
    coverage = np.nan_to_num(y/.45).clip(0., 1.).mean(dtype=np.float64)
    t = float(np.clip((coverage-.29)/.315, 0., 1.))
    # Count the area carrying blue light. A few clipped LEDs or chroma
    # noise in unlit pixels should not change the entire print.
    r, g, b = np.moveaxis(sample, -1, 0)
    excess = (b - np.maximum(r, g) - .006) / (y + .032)
    blue = np.nan_to_num(excess).clip(0., 1.).mean(dtype=np.float64)
    u = float(np.clip((blue-.004)/.014, 0., 1.))
    return t*t*(3.-2.*t), u*u*(3.-2.*u)


def ember_ambient(image):
    """Broad illumination component of the original Aura print meter."""
    return aura_light(image)[0]


def crop(image: np.ndarray, settings: Settings) -> np.ndarray:
    """Fit the uncropped image inside 35 mm, or use a square 6×6 gate."""
    if settings.format == "6x6":
        h, w = image.shape[:2]
        n = min(w, h)
        x, y = (w - n)//2, (h - n)//2
        return image[y:y+n, x:x+n]
    return image


def pitch(image: np.ndarray, settings: Settings) -> float:
    h, w = image.shape[:2]
    if settings.format == "6x6":
        return 56000. / min(h, w)
    width, height = GATES[settings.format]
    return min(1000*width / max(h, w), 1000*height / min(h, w))


def render(image: np.ndarray, settings: Settings, *, meter_ev=None, max_size=None,
           negative=False, progress=None, backend="auto", region=None, layer=-1,
           tile_size=2048, pixel_um=None, source_id=0, _probe=0, _prepared=None, _skin=None, _light=None):
    """Develop a whole frame or a continuous film window.

    region = (center_x, center_y, width_px, height_px, micrometres_per_pixel).
    Centers are relative to the cropped frame. Outside pixels use edge extension.
    layer 0..2 isolates dye transmittance. Pass negative='both' for (negative,
    positive), True for a D65 lightbox, or 'status' for measured density.
    For calibrated target tests set pixel_um and meter_ev explicitly.
    Internal probes return (dye above base, log10 exposure) before grain (2)
    or projected density after grain (3), independent of print and scan.
    A progress(fraction) exception stops the render between tiles.
    """
    if image.ndim != 3 or image.shape[2] != 3 or not image.size:
        raise ValueError("Expected a nonempty RGB photograph")
    if not (0 <= settings.stock < len(CATALOG) and layer in (-1, 0, 1, 2)):
        raise ValueError("Unknown layer or stock")
    if negative not in (False, True, "status", "both") or (layer != -1 and negative):
        raise ValueError("Unknown or incompatible render mode")
    if _probe not in (0, 2, 3) or (_probe and (negative or settings.invert or layer != -1)):
        raise ValueError("Incompatible emulsion probe")
    ev = meter(image) if meter_ev is None else meter_ev
    stock = CATALOG[settings.stock]
    ambient = blue_light = 0.
    if stock.native == 8 and not _probe and negative != "status" and layer < 0:
        ambient, blue_light = aura_light(image) if _light is None else _light
    p = _profile(stock.profile)
    source = crop(image, settings)
    source_pitch = pitch(image, settings) if pixel_um is None else float(pixel_um)
    h, w = source.shape[:2]
    if region is None:
        cx, cy, out_w, out_h = .5, .5, w, h
        if max_size and max(h, w) > max_size:
            from .imaging import resize
            source = resize(source, max_size)
            out_h, out_w = source.shape[:2]
            source_pitch *= max(w, h) / max(out_w, out_h)
            h, w = out_h, out_w
        scale = source_pitch
    else:
        cx, cy, out_w, out_h, scale = region
        out_w, out_h = int(out_w), int(out_h)
    if not (0 < out_w and 0 < out_h and .001 <= scale <= 1e6
            and .001 <= source_pitch <= 1e6 and abs(cx) <= 10 and abs(cy) <= 10
            and abs(ev) < 64):
        raise ValueError("Invalid render geometry or metering")
    from . import darkroom
    original = source
    settings, ev, fog, print_blur = darkroom.process(settings,ev)
    if _prepared is not None:
        if _prepared.shape != source.shape:
            raise ValueError("Prepared source does not match render")
        source = _prepared
        source_id = 0
    elif darkroom.before(settings):
        source = darkroom.prepare(source,settings,source_pitch)
        source_id = 0
    if fog or settings.cross_process or settings.bleach or print_blur!=1:
        source_id=0
    if _prepared is None and settings.diffusion:
        from .scan import diffuse
        source = diffuse(source, settings.diffusion, source_pitch)
        source_id = 0
    x0, y0 = cx*w*source_pitch - out_w*scale*.5, cy*h*source_pitch - out_h*scale*.5
    def extract(a):
        if region is None:
            return a
        from .workers import original_region
        return original_region(a,region,source_pitch,lambda:None)

    def finish(a):
        from .scan import view
        if settings.protect_skin and not stock.mono:
            from .masks import protect
            weight = None if _skin is None else extract(_skin[..., None])[..., 0]
            a=protect(extract(original),a,settings.protect_skin,mask=weight)
        if any(len(m)>7 and m[7] for m in settings.masks):
            from .masks import apply
            a=apply(original,settings,out=a,extract=extract)
        if darkroom.after(settings):
            a=darkroom.print_view(a,settings,scale,x0,y0)
        return view(a,settings,scale)

    if settings.invert:
        # A scanned emulsion already contains dyes, optical spread and grain.
        neg=extract(source)
        if negative=="status":
            return -np.log10(np.maximum(1.e-8,neg))
        if layer>=0:
            return np.repeat(neg[...,layer,None],3,axis=2)
        if negative is True:
            return neg
        pos=finish(extract(darkroom.invert(source,settings)))
        if progress: progress(1.)
        return (neg,pos) if negative=="both" else pos
    halo = {0: 103., 1: 103., 4: 65., 7: 520., 8: 295.}.get(stock.native, 50.)
    halo = max(halo, float(p["scatter"][:6].max()))
    # The development state is keyed to the source pixel at a cloud's
    # centre. Include these neighbouring pixels before optical convolution.
    cloud_padding = math.ceil(1.9*(stock.spacing or 3.65) / source_pitch) if settings.grain else 0
    padding = (cloud_padding + min(128, math.ceil(3 * halo / source_pitch)) +
               min(128, math.ceil(3 * float(p["scatter"][9]) / source_pitch)) +
               (min(128, math.ceil(13.2 * print_blur / source_pitch)) if settings.paper else 0) + 2)
    chosen = device() if backend == "auto" else backend
    native = _load(chosen)
    s = settings
    exposure = 2.**(ev+s.exposure+stock.exposure) * (500./640. if stock.native in (0,1,7,8) else 1.)
    scanner = p["paper"] if s.paper and negative != "status" else (
        p['view'] if stock.positive and negative != "status" else p["status"])
    # A worker supplies a unique ID only for an immutable resized source.
    if region or max(w,h) > tile_size or pixel_um or negative=="status" or layer>=0:
        source_id = 0
    generation = p['generation']
    if s.paper and not (stock.positive or stock.mono) and negative != "status":
        cinema_primary = stock.native in (0,1,2,3,7,8)
        cinema_requested = s.print_mode == "Cinema print"
        paper_requested = s.print_mode == "Photographic paper"
        if (cinema_primary and paper_requested) or (not cinema_primary and cinema_requested):
            scanner,generation = _other_paper(stock.profile)
    if _probe:
        source_id = 0
        scanner, generation = p["status"], p["generation"]
    developed_id = _developed_id(source_id, generation, s.stock, exposure, s.wb, s.push,
                                  s.halation, s.paper, source_pitch) if source_id else 0
    positive = np.empty((out_h, out_w, 3), np.float32)
    neg = np.empty_like(positive) if negative in (True, "both") or _probe == 2 else None
    finished = 0
    if progress:
        progress(0.)

    def tile(x, y, tw, th):
        nonlocal finished
        left, top = x0+x*scale, y0+y*scale

        def bounds(offset, size, limit):
            start = math.floor(offset/source_pitch)-padding
            end = math.ceil((offset+size*scale)/source_pitch)+padding
            return min(limit-1, max(start, 0)), max(1, min(end, limit))

        x1, x2 = bounds(left, tw, w)
        y1, y2 = bounds(top, th, h)
        error = None
        if (x2-x1)*(y2-y1) <= 6_000_000:
            try:
                src = np.ascontiguousarray(source[y1:y2, x1:x2], dtype=np.float32)
                direct = tw==out_w
                out = positive[y:y+th] if direct else np.empty((th, tw, 3), np.float32)
                lightbox = None if neg is None else neg[y:y+th] if direct else np.empty_like(out)
                plan = _Geometry(left, top, scale, source_pitch, x2-x1, y2-y1, x1, y1,
                                 tw, th, stock.native, _probe or int(negative == "status"), layer, int(s.paper),
                                 int((bool(max_size) and region is None) or scale > 1000),
                                 s.seed, exposure, 2.**(.60*s.wb), s.push, s.halation*stock.halation,
                                 s.grain, s.contrast, 2.**(.48*s.balance), stock.spacing,
                                 generation, source_id, developed_id, fog, s.cross_process, s.bleach, print_blur,
                                 w, h, ambient, blue_light)
                pointers = [a.ctypes.data if a is not None else None for a in
                            (p["params"], src, out, lightbox, p["raw"], p["curves"],
                             p["pre"], p["sigma"], scanner, p["neg"])]
                error = native.process(C.byref(plan), *pointers)
                retry = error not in (0, -1, 2) or (error and max(tw, th) <= 128)
                if retry and backend == "auto" and chosen in ("cuda","opencl"):
                    error = _load("cpu").process(C.byref(plan), *pointers)
                if error not in (0, -1, 2):
                    raise RuntimeError(f"{chosen} render failed ({error})")
            except MemoryError:
                error = -1
            if error == 0:
                if not direct:
                    positive[y:y+th, x:x+tw] = out
                if not direct and neg is not None:
                    neg[y:y+th, x:x+tw] = lightbox
                finished += tw*th
                if progress:
                    progress(finished / (out_h*out_w))
                return
            # Release the failed large request before allocating two smaller ones.
            src = out = lightbox = None
        if max(tw, th) <= 16:
            raise MemoryError(f"Could not allocate {chosen} tile ({error})")
        if tw > th:
            m = tw//2
            tile(x, y, m, th)
            tile(x+m, y, tw-m, th)
        else:
            m = th//2
            tile(x, y, tw, m)
            tile(x, y+m, tw, th-m)

    step = max(1, min(2048, int(tile_size)))
    for y in range(0, out_h, step):
        for x in range(0, out_w, step):
            tile(x, y, min(out_w-x, step), min(out_h-y, step))
    if _probe:
        return (positive, neg) if _probe == 2 else positive
    if layer<0 and negative in (False,"both"):
        positive = finish(positive)
    if negative == "both":
        return neg, positive
    return neg if negative is True else positive
