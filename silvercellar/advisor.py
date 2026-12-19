"""Offline scene analysis and reference matching against the actual renderer."""
from __future__ import annotations

from dataclasses import dataclass, fields, replace
from pathlib import Path
import math

import cv2
import numpy as np

from . import engine, imaging
from .model import DATA, SCANNERS, STOCKS, Settings


LUMA = np.float32([.2126, .7152, .0722])
LOCKS = {
    "stock": "Stock", "paper": "Paper", "scanner": "Scanner",
    "exposure": "Exposure", "push": "Development", "wb": "White balance",
    "balance": "Print balance", "contrast": "Contrast", "grain": "Grain",
    "halation": "Halation", "diffusion": "Diffusion",
    "calibration": "Color response",
}
LIMITS = {
    "exposure": (-4, 4, .65), "contrast": (.5, 1.5, .19), "push": (-2, 2, .8),
    "wb": (-1, 1, .39), "balance": (-1, 1, .34), "grain": (0, 2, .85),
    "halation": (0, 2, .9), "diffusion": (0, 1, .48),
    "bleach": (0, 1, .33), "cross_process": (0, 1, .33),
    "grade": (0, 5, .7), "print_ev": (-4, 4, .42),
}
# A single user-facing lock also covers the corresponding Studio controls.
GROUPS = {"paper": ("print_mode", "grade", "print_ev"), "push": ("bleach", "cross_process")}


@dataclass(frozen=True)
class Choice:
    title: str
    reason: str
    settings: Settings
    score: float = 0.
    confidence: float | None = None


@dataclass(frozen=True)
class Lamplight:
    """Creative scene cue from display values, not a color temperature measurement."""
    dark: float
    lit: float
    warmth: float

    def development(self, current: Settings) -> Settings:
        from .exchange import load_recipe
        # Resolve by stable film key. Preserve local edits outside this look.
        look = load_recipe(DATA / "Lamplight.silver", current.seed)
        defaults = Settings()
        changes = {f.name: getattr(look, f.name) for f in fields(look)
                   if getattr(look, f.name) != getattr(defaults, f.name)}
        offset = .25 * math.log2(.033 / self.lit) + (self.dark - .61) * .75
        ev = .05 * math.floor(.5 + max(-.35, min(.35, offset)) / .05)
        wb = round(max(-.36, min(0., (.27 - self.warmth) * 1.4)), 2)
        changes.update(stock=look.stock, scanner=look.scanner, print_mode=look.print_mode,
                       exposure=round(look.exposure + ev, 2),
                       wb=round(look.wb + wb, 2), highlights=look.highlights,
                       vignette=look.vignette - (.4 if self.dark > .70 else 0.),
                       grade=look.grade - (.5 if self.dark > .72 else 0.))
        return replace(current, **changes)


def _lamplight(image):
    # Use the browser detector's sampling grid, before the analysis thumbnail
    # can blur small bright sources into their surroundings.
    h, w = image.shape[:2]
    sample = image[::max(1, h//160), ::max(1, w//160)]
    r, g, b = cv2.split(imaging.display(sample).astype(np.float64))
    y = .2126*r + .7152*g + .0722*b
    dark, lit = float((y < 30).mean()), float((y > 205).mean())
    if dark < .32 or not .002 <= lit <= .13:
        return None
    mid = (y >= 35) & (y <= 185)
    if mid.mean() < .10:
        return None
    # Exclude clipped lamps and deep shadows from the color estimate.
    r, g, b = r[mid], g[mid], b[mid]
    warm = float(np.mean((r-b)/(r+b+16)))
    if .14 <= warm <= .49 and ((r > b+15) & (r > g) & (g >= b)).mean() >= .55:
        return Lamplight(dark, lit, warm)
    return None


@dataclass(frozen=True)
class Scene:
    median: float
    span: float
    clipped: float
    ev: float
    warmth: float
    skin: float
    night: bool
    hdr: bool
    center: float
    sharp: float
    phone: bool
    processed: bool
    lamplight: Lamplight | None = None

    @property
    def summary(self):
        clues = ["Low key" if self.night else "Daylight" if self.median > .2 else "Mixed light",
                 f"{self.span:.1f} stops", f"{self.ev:+.1f} EV metering"]
        if self.skin >= .06:
            clues.append("skin-like hues")
        if self.center >= .4:
            clues.append("center detail")
        if self.sharp > .4:
            clues.append("strong edges")
        if self.hdr:
            clues.append("HDR cues")
        if self.phone:
            clues.append("phone capture")
        if self.processed:
            clues.append("processed")
        return "  ·  ".join(clues)


def _metadata(path):
    """Read camera and processing clues. Never require metadata to develop."""
    if path is None:
        return False, False, False
    path = Path(path)
    camera, software, hdr = "", "", False
    try:
        if path.suffix.lower() in imaging.HEIF:
            from PIL import Image
            import pillow_heif
            info = pillow_heif.open_heif(path).info
            exif = Image.Exif()
            exif.load(info.get("exif") or b"")
            camera = f"{exif.get(271, '')} {exif.get(272, '')}"
            software = str(exif.get(305, ""))
            hdr = (info.get("nclx_profile") or {}).get("transfer_characteristics") in (16, 18)
            hdr |= "gainmap" in str(info.get("aux", "")).lower()
        else:
            import OpenImageIO as oiio
            reader = oiio.ImageInput.open(str(path))
            if reader:
                try:
                    meta = reader.spec()
                    camera = " ".join(meta.get_string_attribute(k) for k in ("Make", "Model"))
                    software = meta.get_string_attribute("Software")
                    hdr = any("hdr" in a.name.lower() or "gainmap" in a.name.lower()
                              for a in meta.extra_attribs)
                finally:
                    reader.close()
    except (OSError, RuntimeError, SyntaxError, ValueError, EOFError):
        pass
    phone = any(k in camera.casefold() for k in (
        "iphone", "pixel ", "galaxy", "sm-", "oneplus", "xiaomi", "oppo", "huawei", "vivo",
    ))
    return phone, bool(software and path.suffix.lower() not in imaging.RAW), hdr or "hdr" in software.lower()


def _small(image, size):
    h, w = image.shape[:2]
    if max(h, w) <= size:
        return np.ascontiguousarray(image, dtype=np.float32)
    scale = size / max(h, w)
    return cv2.resize(image, (max(1, round(w*scale)), max(1, round(h*scale))), interpolation=cv2.INTER_AREA)


def analyze(image, source=None) -> Scene:
    rgb = _small(image, 480)
    y = rgb @ LUMA
    lo, mid, hi = np.quantile(y, [.01, .5, .995])
    span = math.log2(max(hi, .0001) / max(lo, .0001))
    phone, software, hdr = _metadata(source)
    hdr |= hi > 1.04
    coded = imaging.display(rgb)
    yy, cr, cb = cv2.split(cv2.cvtColor(coded, cv2.COLOR_RGB2YCrCb))
    r, g, b = cv2.split(coded.astype(np.float32))
    # A color-region estimate, never facial recognition or demographic inference.
    mask = ((cr > 135) & (cr < 175) & (cb > 78) & (cb < 126)
            & (r > g) & (r > b) & (yy > 30) & (yy < 242))
    warmth = float(np.median((r-b) / (r+b+40)))
    lum = yy.astype(np.float32)
    blur = cv2.GaussianBlur(lum, (5, 5), 1.1)
    detail = cv2.magnitude(cv2.Sobel(blur, cv2.CV_32F, 1, 0), cv2.Sobel(blur, cv2.CV_32F, 0, 1))
    h, w = lum.shape
    central = detail[h//4:h-h//4, w//4:w-w//4]
    center = float(central.sum() / max(1., detail.sum()))
    # High-frequency energy relative to broader edges distinguishes smooth frames.
    sharp = float(np.clip(4 * np.mean(np.abs(lum-blur)) / (1+detail.mean()), 0, 1))
    processed = software or (phone and (sharp > .27 or hdr or span < 7))
    # A frame-wide tungsten cast can fill the entire hue range used by the
    # mask. Require spatial concentration before prioritizing a portrait.
    inside = mask[h//5:h-h//5, w//5:w-w//5].mean()
    skin = float(mask.mean()) if inside > 1.18 * mask.mean() or h > w else 0.
    night = mid < .065 or (mid < .13 and lo < .008 and hi > .7)
    return Scene(float(mid), span, float((y >= .99).mean()), engine.meter(image), warmth,
                 skin, bool(night), bool(hdr), center, sharp, phone, processed, _lamplight(image))


def suggest(image, settings, source=None, *, scene=None) -> list[Choice]:
    """Five deterministic, independently editable starting points."""
    if settings.invert:
        # Inversion bypasses film capture. Offer five scanner treatments of
        # the positive, with no fictitious stock or grain differences.
        from .darkroom import invert
        neutral = replace(settings, contrast=1., exposure=0., wb=0., balance=0., print_mode="Standard")
        scene = replace(analyze(invert(image, neutral), source), lamplight=None)
        choices = suggest(image, replace(neutral, invert=False), scene=scene)
        order = ("Drum", "Noritsu", "Frontier", "V850", "Coolscan")
        return [Choice(f"{scanner} scan", "Negative inversion with a scanner and print treatment.",
                       replace(neutral, scanner=scanner, contrast=c.settings.contrast,
                               exposure=c.settings.exposure, wb=c.settings.wb,
                               balance=c.settings.balance, diffusion=c.settings.diffusion))
                for scanner, c in zip(order, choices)]
    scene = scene or analyze(image, source)
    wide = scene.span > 8 or scene.hdr
    portrait = scene.skin >= .06
    high = scene.clipped > .01
    fine = scene.processed or scene.sharp > .4
    # Avoid reapplying the meter correction. These are small creative offsets.
    ev = -.27 if high else -.12 if wide else .14 if scene.median < .11 else 0.
    contrast = .91 if wide else 1.10 if scene.span < 4 else 1.
    wb = round(float(np.clip(-scene.warmth * .66, -.24, .24)), 2)
    base = replace(settings, exposure=ev, contrast=contrast, push=0., wb=wb, balance=0.,
                   protect_skin=.52 if portrait else 0., highlights=.48 if wide else 0.,
                   diffusion=.14 if fine else .03, grain=.62 if fine else .96,
                   halation=.62 if high else .88, scanner="Neutral", paper=False,
                   print_mode="Standard")

    def stock(word, fallback):
        return next((i for i, name in enumerate(STOCKS) if word in name.casefold()), fallback)

    directions = {
        "light": ("Available light", "Keep the shadows deep and let small lights bloom.",
                  dict(stock=0, halation=1.36, exposure=ev-.12, diffusion=.18)),
        "skin": ("Soft portrait", "Keep warm midtones gentle with a softer print.",
                 dict(stock=4, paper=True, contrast=contrast-.08, grain=.63,
                      exposure=ev+.13, scanner="Noritsu", balance=.06)),
        "open": ("Open shadows", "Hold the bright end and recover separation in dark areas.",
                 dict(stock=2, push=-.42, contrast=.90, halation=.58, scanner="Drum")),
        "day": ("Daylight detail", "Keep fine edges crisp with a slow daylight emulsion.",
                dict(stock=3, grain=.42, halation=.42, diffusion=.05 if fine else 0., scanner="Coolscan")),
        "soft": ("Quiet color", "Subdue hard digital edges and keep grain restrained.",
                 dict(stock=stock("portra 160", 4), grain=.39, diffusion=.32, contrast=.91, paper=True)),
        "bold": ("Deep color", "Increase tonal separation and add cooler color to the shadows.",
                 dict(stock=1, contrast=contrast+.08, push=.35, scanner="Frontier", balance=-.09)),
        "mono": ("Silver print", "Emphasize the frame’s shapes and local contrast.",
                 dict(stock=5, contrast=contrast+.06, paper=True, push=.32 if scene.center > .4 else 0.)),
    }
    priority = []
    if scene.lamplight or scene.night:
        priority.append("light")
    if portrait:
        priority.append("skin")
    if wide:
        priority.append("open")
    if fine or scene.phone:
        priority.append("soft")
    if scene.center > .4:
        priority.append("mono")
    priority += ["day", "bold", "mono", "skin", "light", "open", "soft"]
    result = []
    for key in dict.fromkeys(priority):
        if key == "light" and scene.lamplight:
            result.append(Choice("Lamplight", "Warm light and deep shadows on soft 16 mm film.",
                                 scene.lamplight.development(settings)))
            continue
        title, reason, changes = directions[key]
        result.append(Choice(title, reason, replace(base, **changes)))
        if len(result) == 5:
            break
    return result


def lab(image):
    return cv2.cvtColor(np.clip(image, 0, 1).astype(np.float32, copy=False), cv2.COLOR_LRGB2Lab)


def _descriptor(image):
    """Projected Lab quantiles, tonal color casts, local texture and highlight spill."""
    values = lab(image)
    small = cv2.resize(values, (40, 32), interpolation=cv2.INTER_AREA)
    colors = small.reshape(-1, 3)
    l, a, b = colors.T
    projections = np.stack((l, a, b, (a+b)*.707, (a-b)*.707, (l+a)*.707, (l+b)*.707))
    quantiles = np.quantile(projections, [.02, .1, .25, .5, .75, .9, .98], axis=1)
    casts = np.stack([chunk.mean(axis=0) for chunk in np.array_split(colors[np.argsort(l)], 4)])
    light = values[..., 0]
    smooth = cv2.GaussianBlur(light, (5, 5), 1.)
    edges = cv2.magnitude(cv2.Sobel(smooth, cv2.CV_32F, 1, 0), cv2.Sobel(smooth, cv2.CV_32F, 0, 1))
    quiet = edges < max(1., float(edges.mean()) * .4)
    residual = np.abs(smooth-light)
    noise = np.median(residual[quiet]) if np.any(quiet) else residual.mean()
    # Measure red spill in narrow annuli outside luminous sources.
    bright = np.uint8(light > 84)
    rim = (cv2.dilate(bright, np.ones((7, 7), np.uint8)) > 0) & (bright == 0)
    red = values[..., 1]
    halo = (red[rim].mean()-red.mean()) if rim.sum() > 10 else 0.
    texture = np.float32((noise*5, residual.mean()*1.1, edges.mean()*.09, halo*.17))
    return quantiles, casts, texture, small


def _score(left, right, aligned, detail):
    q, colors, texture, spatial = (np.abs(a-b) for a, b in zip(left, right))
    a, b = (np.mean(np.linalg.norm(item[-1][..., 1:], axis=-1)) for item in (left, right))
    saturation = abs(a-b)*.32 + (4. if a < 2. and b > 5. else 0.)
    # A tinted monochrome image can match mean chroma but lose hue diversity.
    spread = np.mean(abs(left[-1][..., 1:].std(axis=(0, 1)) - right[-1][..., 1:].std(axis=(0, 1))))
    return float(q.mean() + .5*colors.mean() + (1.1 if detail else .14)*texture.mean()
                 + saturation + .63*spread + (.45 * spatial.mean() if aligned else 0.))


def _similar(a, b):
    x, y = a[-1][..., 0], b[-1][..., 0]
    x, y = x - x.mean(), y - y.mean()
    return float((x*y).mean() / max(.01, x.std()*y.std())) > .75


def _response(picture, reference):
    """Approximate matched tonal casts using one bounded, portable residual."""
    current = lab(_small(picture, 120)).reshape(-1, 3)
    target = lab(_small(reference, 120)).reshape(-1, 3)
    if min(len(current), len(target)) < 32:
        return ()
    src = current[np.argsort(current[:, 0])]
    dst = target[np.argsort(target[:, 0])]
    bins = 16
    source_bins = np.array([np.mean(x, axis=0) for x in np.array_split(src, bins)])
    target_bins = np.array([np.mean(x, axis=0) for x in np.array_split(dst, bins)])
    change = np.clip(target_bins-source_bins, [-6., -9., -9.], [6., 9., 9.])
    desired = src.copy()
    for j in range(3):
        desired[:, j] += np.interp(src[:, 0], source_bins[:, 0], change[:, j])*.76
    # Also approximate the target's chroma spread without changing hue signs
    # aggressively on near-monochrome frames.
    def transform(samples, exponent):
        values, axes = np.linalg.eigh(np.cov(samples[:, 1:].T) + np.eye(2)*12)
        return (axes * values**exponent) @ axes.T

    mapping = transform(dst, .5) @ transform(src, -.5)
    centered = src[:, 1:] - src[:, 1:].mean(axis=0)
    desired[:, 1:] += np.clip(centered @ (mapping-np.eye(2)).T, -8, 8)*.62
    x, y = (cv2.cvtColor(c[:, None], cv2.COLOR_Lab2LRGB).reshape(-1, 3) for c in (src, desired))
    matrix = basis(x).astype(np.float64)
    rhs = matrix.T / len(x)
    fit = np.linalg.solve(rhs @ matrix + .0009*np.eye(10), rhs @ (y-x))
    return tuple(float(c) for c in fit.ravel())


def match(image, target, settings, progress=None, *, locked=()) -> list[Choice]:
    """Bounded, multi-resolution search. Locks preserve exact incoming values."""
    locked = set(locked)
    if locked.difference(LOCKS):
        raise ValueError("Unknown parameter lock")
    if settings.invert:
        locked.update({"stock", "push", "grain", "halation"})
    if set(LOCKS).difference(locked) <= {"calibration"}:
        raise ValueError("Unlock an active stock, paper, scanner or slider to generate three distinct recipes.")
    for group, fields in GROUPS.items():
        if group in locked:
            locked.update(fields)
    meter = engine.meter(image)
    keep = {k: getattr(settings, k) for k in locked}
    source = _small(image, 120)
    source_id = engine.cache_id()
    ref = _descriptor(_small(target, 120))
    aligned = _similar(_descriptor(engine.crop(source, settings)), ref)
    choices = {}

    def update(frac):
        if progress:
            progress(frac)

    def evaluate(s, detail=False):
        key = s
        if key not in choices:
            result = engine.render(source, s, meter_ev=meter, max_size=max(source.shape[:2]),
                                   source_id=source_id)
            cost = _score(_descriptor(result), ref, aligned, detail)
            choices[key] = cost, s
        return choices[key]

    def best(items, count, different=False):
        ranked, seen = [], set()
        for score, candidate in sorted(items, key=lambda pair: pair[0]):
            key = candidate.stock if different else candidate
            if key not in seen:
                ranked.append((score, candidate))
                seen.add(key)
            if len(ranked) == count:
                break
        return ranked

    update(0.)
    base = replace(settings, exposure=0., wb=0., push=0., balance=0., contrast=1.,
                   scanner="Neutral", grain=1., halation=1., diffusion=0., calibration=(),
                   print_mode="Standard", grade=2., print_ev=0., bleach=0., cross_process=0.)
    base = replace(base, **keep)
    stocks = [settings.stock] if "stock" in locked else range(len(STOCKS))
    papers = [settings.paper] if "paper" in locked else [False, True]
    evaluate(settings)
    for j, stock in enumerate(stocks):
        for paper in papers:
            evaluate(replace(base, stock=stock, paper=paper))
        update(.3 * (j+1) / len(stocks))
    finalists = best(choices.values(), 6, "stock" not in locked)
    if "scanner" not in locked or "paper" not in locked:
        from .darkroom import PRINTS
        for j, (_, s) in enumerate(finalists):
            if "paper" not in locked:
                for mode in PRINTS[1:]:
                    evaluate(replace(s, print_mode=mode, paper=mode != "Slide projection"))
            if "scanner" not in locked:
                preferred = min((c for c in choices.values() if c[1].stock == s.stock),
                                key=lambda c: c[0])[1]
                for scanner in SCANNERS:
                    evaluate(replace(preferred, scanner=scanner))
            update(.30 + .12 * (j+1)/len(finalists))

    # If the discrete controls are locked, seed additional starting points
    # on an unlocked continuous control instead of returning duplicate recipes.
    if len(choices) < 3:
        field = next(k for k in LIMITS if k not in locked)
        lo, hi, _ = LIMITS[field]
        for value in np.linspace(lo, hi, 5):
            evaluate(replace(base, **{field: float(value)}))
    seeds = best(choices.values(), 4, "stock" not in locked)
    if len(seeds) < 3:
        seeds = best(choices.values(), 4)

    def refine(start, fields, steps, detail=False):
        winner = evaluate(start, detail)
        for scale in steps:
            for field in fields:
                if field in locked:
                    continue
                lo, hi, step = LIMITS[field]
                anchor = winner[1]
                for sign in (-1, 1):
                    value = round(max(lo, min(hi, getattr(anchor, field)+sign*step*scale)), 2)
                    trial = evaluate(replace(anchor, **{field: value}), detail)
                    if trial[0] < winner[0]:
                        winner = trial
        return winner

    for j, (_, s) in enumerate(seeds):
        refine(s, ("exposure", "contrast", "wb", "balance", "push", "grade",
                   "print_ev", "bleach", "cross_process"), (1.5, .65, .25))
        update(.42 + .28*(j+1)/len(seeds))
    starts = best(choices.values(), 3, "stock" not in locked)
    if len(starts) < 3:
        starts = best(choices.values(), 3)

    source = _small(image, 460 if engine.device() == "cuda" else 288)
    source_id = engine.cache_id()
    ref = _descriptor(_small(target, max(source.shape[:2])))
    choices.clear()
    for j, (_, s) in enumerate(starts):
        _, tuned = refine(s, ("grain", "diffusion", "halation", "exposure", "contrast"), (1., .35), True)
        if "calibration" not in locked:
            plain = replace(tuned, calibration=())
            preview = engine.render(source, plain, meter_ev=meter, max_size=max(source.shape[:2]))
            evaluate(replace(plain, calibration=_response(preview, target)), True)
            if aligned:
                # A same-image reference contains pixel correspondences unavailable
                # from a palette. Re-score the residual on the complete proof.
                from .advisor_profile import _fit
                x = _small(preview, 128)
                y = cv2.resize(target, (x.shape[1], x.shape[0]), interpolation=cv2.INTER_AREA)
                left, right = (im @ LUMA for im in (x, y))
                if (left.size >= 12 and min(left.std(), right.std()) > .015
                        and np.corrcoef(left.ravel(), right.ravel())[0, 1] > .9):
                    residual = _fit([(x.reshape(-1, 3), y.reshape(-1, 3), None)])
                    evaluate(replace(plain, calibration=residual), True)
        update(.70 + .30*(j+1)/len(starts))
    top = best(choices.values(), 3, "stock" not in locked)
    if len(top) < 3:
        top = best(choices.values(), 3)
    matches = []
    for i, (error, s) in enumerate(top):
        # An evidence indicator, not a calibrated probability of stock identity.
        evidence = min(1., np.std(ref[-1][..., 0])/14. + .28)
        confidence = float(np.clip(math.exp(-error/11.) * (.97 if aligned else .76) * evidence, .01, .97))
        matches.append(Choice(["Closest match", "Alternative 1", "Alternative 2"][i],
                              "Similar framing" if aligned else "Palette and texture only",
                              s, error, confidence))
    return matches


def basis(samples):
    """Root polynomial color terms plus a one-dimensional toe and shoulder."""
    rgb = np.clip(samples, 0, 1)
    r, g, b = np.moveaxis(rgb, -1, 0)
    y = rgb @ LUMA
    return np.stack([np.ones_like(y), r, g, b, np.sqrt(r*g), np.sqrt(g*b), np.sqrt(b*r),
                     np.sqrt(y), y*y, y*y*y], axis=-1)


def apply_calibration(image, settings):
    """Apply the fitted residual to a linear positive. Bounded scratch memory."""
    if not settings.calibration:
        return image
    coeff = np.asarray(settings.calibration, dtype=np.float32)
    if coeff.shape != (30,) or not np.isfinite(coeff).all() or np.max(np.abs(coeff)) > 16:
        raise ValueError("Invalid personal film profile")
    result = np.empty_like(image, dtype=np.float32)
    for start in range(0, len(image), 96):
        block = image[start:start+96]
        delta = basis(block).reshape(-1, 10) @ coeff.reshape(10, 3)
        result[start:start+96] = block + np.clip(delta.reshape(block.shape), -.4, .4)
    return result
