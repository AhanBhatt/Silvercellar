"""Profile calibration from registered RAW / print or scan pairs."""
from __future__ import annotations

from dataclasses import dataclass, replace
import hashlib

import cv2
import numpy as np

from . import engine, imaging
from .advisor import _small, apply_calibration, basis, lab, match
from .model import Settings


@dataclass(frozen=True)
class Pair:
    source: object
    scan: object
    ev: float = 0.
    chart: bool = False
    holdout: bool = False


@dataclass(frozen=True)
class Registration:
    scan: np.ndarray
    valid: np.ndarray
    correlation: float
    inliers: int
    overlap: float


@dataclass(frozen=True)
class ProfileFit:
    settings: Settings
    fit_error: float
    before: float
    validation: float
    p95: float
    interval: tuple[float, float]
    independent: bool
    summary: str
    report: str


def _read(value):
    image = _small(value, 840) if isinstance(value, np.ndarray) else imaging.read(value, max_side=840)
    if min(image.shape[:2]) < 24:
        raise ValueError("Calibration needs a photograph at least 24 pixels on each side.")
    return image


def _mono(image):
    return cv2.cvtColor(imaging.display(image), cv2.COLOR_RGB2GRAY)


def _correlation(x, y):
    x, y = x.astype(np.float32), y.astype(np.float32)
    x -= x.mean()
    y -= y.mean()
    return float((x*y).mean()/max(.001, x.std()*y.std()))


def register(source, scan):
    """Estimate scan-to-source geometry, rejecting insufficient visual overlap."""
    h, w = source.shape[:2]
    source_gray = _mono(source)
    aligned = cv2.resize(scan, (w, h), interpolation=cv2.INTER_AREA)
    target_gray = _mono(aligned)
    direct = _correlation(source_gray, target_gray)
    best = Registration(aligned, np.ones((h, w), bool), direct, 0, 1.)
    if direct < .985:
        detector = cv2.ORB_create(nfeatures=2600, edgeThreshold=12, fastThreshold=9)
        k1, d1 = detector.detectAndCompute(cv2.equalizeHist(target_gray), None)
        k2, d2 = detector.detectAndCompute(cv2.equalizeHist(source_gray), None)
        if d1 is not None and d2 is not None and min(len(d1), len(d2)) >= 10:
            matches = cv2.BFMatcher(cv2.NORM_HAMMING).knnMatch(d1, d2, k=2)
            good = [a for a, b in matches if a.distance < .79*b.distance]
            if len(good) >= 10:
                left = np.float32([k1[m.queryIdx].pt for m in good])
                right = np.float32([k2[m.trainIdx].pt for m in good])
                # Handheld pairs often have parallax. A similarity transform
                # can be a better global fit than a single perspective plane.
                affine, consensus = cv2.estimateAffinePartial2D(left, right, ransacReprojThreshold=5.)
                options = [cv2.findHomography(left, right, cv2.RANSAC, 3.)]
                if affine is not None:
                    options.append((np.vstack((affine, [0, 0, 1])), consensus))
                for matrix, mask in options:
                    common = .20 if matrix is not None and np.allclose(matrix[2], [0, 0, 1]) else .33
                    if matrix is None or mask.sum() < max(8, common*len(good)):
                        continue
                    aug = cv2.warpPerspective(aligned, matrix, (w, h))
                    valid = cv2.warpPerspective(np.ones((h, w), np.uint8), matrix, (w, h))
                    valid = cv2.erode(valid, np.ones((7, 7), np.uint8)).astype(bool)
                    if valid.mean() >= .40:
                        corr = _correlation(source_gray[valid], _mono(aug)[valid])
                        if corr > best.correlation:
                            best = Registration(aug, valid, corr, int(mask.sum()), float(valid.mean()))
    if best.correlation < (.50 if best.inliers else .76):
        raise ValueError("Registration failed. Use the same scene with more overlap and less motion.")
    return best


def _patches(image, matrix):
    """Robust center samples on a rectified 6 by 4 card."""
    card = cv2.warpPerspective(image, matrix, (300, 200))
    cells = card.reshape(4, 50, 6, 50, 3).transpose(0, 2, 1, 3, 4)
    middle = cells[:, :, 16:34, 16:34, :].reshape(24, -1, 3)
    return np.median(middle, axis=1), float(middle.std(axis=1).mean())


def detect_chart(image, *, allow_mono=False):
    """Locate a 6×4 chart with the light-to-dark neutral row on the bottom."""
    gray = _mono(image)
    h, w = gray.shape
    boxes = [np.float32([[0, 0], [w-1, 0], [w-1, h-1], [0, h-1]])]
    edges = cv2.Canny(cv2.GaussianBlur(gray, (3, 3), .8), 24, 85)
    contours, _ = cv2.findContours(cv2.dilate(edges, np.ones((3, 3), np.uint8)),
                                   cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
    for c in sorted(contours, key=cv2.contourArea, reverse=True)[:16]:
        if cv2.contourArea(c) < .065*h*w:
            break
        pts = cv2.approxPolyDP(c, .035*cv2.arcLength(c, True), True)
        if len(pts) == 4 and cv2.isContourConvex(pts):
            pts = pts.reshape(4, 2).astype(np.float32)
            delta = pts-pts.mean(axis=0)
            boxes.append(pts[np.argsort(np.arctan2(delta[:, 1], delta[:, 0]))])
    best_score, result = -1., None
    corners = np.float32([[0, 0], [299, 0], [299, 199], [0, 199]])
    for box in boxes:
        for turn in range(4):
            ordered = np.roll(box, turn, axis=0)
            ratio = np.linalg.norm(ordered[1]-ordered[0]) / max(1., np.linalg.norm(ordered[2]-ordered[1]))
            if not 1.02 < ratio < 2.3:
                continue
            matrix = cv2.getPerspectiveTransform(ordered, corners)
            patches, scatter = _patches(image, matrix)
            values = lab(patches.reshape(4, 6, 3))
            gray = values[-1, :, 0]
            chroma = np.linalg.norm(values[..., 1:], axis=-1)
            mono = allow_mono and chroma.mean() < 4. and (np.diff(gray) < -1.).all()
            if ((np.diff(gray) < -1.).sum() < 4 or gray[0]-gray[-1] < 24
                    or not mono and (chroma[:3].mean() < 4 or chroma[-1].mean() > chroma[:3].mean()*.86)):
                continue
            merit = float((gray[0]-gray[-1]) + chroma[:3].mean() - chroma[-1].mean()
                          - 430*scatter)
            if merit > max(12., best_score):
                result, best_score = matrix, merit
    return result


def _observations(source, scan, chart):
    src_card = detect_chart(source)
    ref_card = detect_chart(scan, allow_mono=True) if src_card is not None else None
    if src_card is not None and ref_card is not None:
        target, _ = _patches(scan, ref_card)
        return lambda image: _patches(image, src_card)[0], target, np.arange(24), "24 color patches"
    if chart:
        raise ValueError("Chart not found in both images. Crop around a 6 × 4 card with a neutral last row.")
    aligned = register(source, scan)
    h, w = source.shape[:2]
    y, x = np.mgrid[0:h, 0:w]
    block = (8*y//h)*8 + 8*x//w
    # Discard edges where a sub-pixel registration error would dominate color.
    gray = _mono(source)
    edges = cv2.magnitude(cv2.Sobel(gray, cv2.CV_32F, 1, 0), cv2.Sobel(gray, cv2.CV_32F, 0, 1))
    flat = edges <= np.quantile(edges[aligned.valid], .72)
    valid = aligned.valid & flat
    if valid.sum() < 128:
        raise ValueError("Insufficient stable color samples. Choose a larger, sharper pair.")
    stride = max(1, int(valid.sum()) // 7200)
    ids = np.flatnonzero(valid)[::stride]

    def sample(frame):
        return cv2.GaussianBlur(frame, (7, 7), 1.4).reshape(-1, 3)[ids]

    detail = (f"{aligned.inliers} inliers" if aligned.inliers else "aligned framing")
    details = f"{detail}, {aligned.overlap:.0%} overlap, correlation {aligned.correlation:.2f}"
    return sample, sample(aligned.scan), block.ravel()[ids], details


def _fit(samples):
    """Robust ridge regression of output residuals. Equal total weight per pair."""
    points = np.concatenate([row[0] for row in samples])
    target = np.concatenate([row[1] for row in samples])
    if len(points) < 12 or points.std(axis=0).max() < .015:
        raise ValueError("Insufficient tonal range. Include bright and dark patches.")
    design = basis(points).astype(np.float64)
    residual = np.clip(target-points, -.4, .4).astype(np.float64)
    # Approximate lightness weighting, with a floor to avoid singular weights at
    # black. Normalize within each exposure so large frames do not dominate.
    def exposure_weights(x):
        w = 1./np.maximum(.06, .06 + x.mean(axis=1, dtype=np.float64))**.7
        return w/w.sum()
    weights = np.concatenate([exposure_weights(x) for x, _, _ in samples]) / len(samples)
    robust = np.ones(len(weights))
    ridge = np.diag([.001, .00008, .00008, .00008, .0003, .0003, .0003, .0003, .0002, .0002])
    for _ in range(4):
        weighted = design.T*(weights*robust)
        fit = np.linalg.solve(weighted @ design + ridge, weighted @ residual)
        error = np.linalg.norm(design @ fit - residual, axis=1)
        robust = np.minimum(1., max(.02, 1.5*np.median(error))/np.maximum(.00001, error))
    return tuple(float(c) for c in np.clip(fit.ravel(), -16., 16.))


def _errors(samples, settings):
    result, groups = [], []
    for x, y, blocks in samples:
        corrected = apply_calibration(x[:, None], settings)
        error = np.linalg.norm(lab(corrected)-lab(y[:, None]), axis=-1).ravel()
        result.extend(error)
        groups.extend(float(error[blocks == k].mean()) for k in np.unique(blocks))
    return np.asarray(result), np.asarray(groups)


def calibrate(pairs, settings, progress=None, *, auto_base=True):
    """Reserve holdouts before selecting a film or fitting color coefficients."""
    if not pairs:
        raise ValueError("Add a digital photograph and its matching film scan first.")
    if all(p.holdout for p in pairs):
        raise ValueError("Leave at least one pair available for calibration.")
    holdout = {i for i, pair in enumerate(pairs) if pair.holdout}
    if not holdout and len(pairs) >= 2:
        holdout = {len(pairs)-1}
    order = sorted(range(len(pairs)), key=lambda i: (i in holdout, abs(pairs[i].ev)))
    fit_inputs, all_scans = set(), set()
    independent = bool(holdout)
    notes = []
    # The target is a positive. Keep profiles portable and independent of
    # any masks or auxiliary files belonging to the image open in the editor.
    base = replace(settings, calibration=(), format="35mm", masks=(), double_path="",
                   depth_map="", invert=False, hdr_gain=0.)
    candidates = [base]
    training, checks = [[]], [[]]

    def select():
        if len(candidates) == 1:
            return 0
        # Average errors per training capture, including all bracket offsets.
        # No validation capture participates in the base selection.
        def loss(i):
            return np.mean([_errors([sample], candidates[i])[0].mean() for sample in training[i]])
        return min(range(len(candidates)), key=loss)

    def advance(frac):
        if progress:
            progress(frac)

    advance(0.)
    for step, idx in enumerate(order):
        pair = pairs[idx]
        if idx in holdout and len(candidates) > 1:
            selected = select()
            candidates, training, checks = [candidates[selected]], [training[selected]], [[]]
        if not -8 <= pair.ev <= 8:
            raise ValueError("Bracket offsets must be within eight stops.")
        src, scan = _read(pair.source), _read(pair.scan)
        src_key = hashlib.sha256(np.ascontiguousarray(src)).digest()
        scan_key = hashlib.sha256(np.ascontiguousarray(scan)).digest()
        if scan_key in all_scans:
            raise ValueError("A scan is repeated. Use different captures for calibration and validation.")
        all_scans.add(scan_key)
        if idx in holdout:
            independent &= src_key not in fit_inputs
        else:
            fit_inputs.add(src_key)
        sample, y, groups, info = _observations(src, scan, pair.chart)
        if step == 0 and auto_base:
            result = match(src, scan, base, lambda t: advance(.49*t), locked={"calibration"})
            for option in result:
                chosen = option.settings
                adjustment = float(np.clip(chosen.exposure-pair.ev, -4, 4))
                choice = replace(chosen, exposure=adjustment)
                if choice not in candidates:
                    candidates.append(choice)
                    training.append([])
                    checks.append([])
        offset = .49 if auto_base else 0.
        # The bracket belongs to the pair. Do not let auto metering cancel it.
        ev = engine.meter(src) + pair.ev
        for i, candidate in enumerate(candidates):
            predicted = engine.render(src, replace(candidate, grain=0.), meter_ev=ev, max_size=840)
            x = sample(predicted)
            if not holdout:
                test = groups % 5 == 0
                if test.sum() < 4 or (~test).sum() < 12:
                    raise ValueError("Add an independent scan to validate this profile.")
                training[i].append((x[~test], y[~test], groups[~test]))
                checks[i].append((x[test], y[test], groups[test]))
                label = "spatial split"
            else:
                (checks[i] if idx in holdout else training[i]).append((x, y, groups))
                label = "check" if idx in holdout else "fit"
        notes.append(f"Pair {idx+1}   {label}   {pair.ev:+.2f} EV   ·   {info}")
        advance(offset + (.94-offset)*(step+1)/len(pairs))

    selected = select()
    base, train, check = candidates[selected], training[selected], checks[selected]
    calibrated = replace(base, calibration=_fit(train))
    fit, _ = _errors(train, calibrated)
    before, _ = _errors(check, base)
    after, blocks = _errors(check, calibrated)
    rng = np.random.default_rng(41)
    # Estimate uncertainty over spatial blocks (or individual chart patches).
    means = [rng.choice(blocks, len(blocks), replace=True).mean() for _ in range(400)]
    lo, hi = np.quantile(means, [.025, .975])
    group = "Held-out capture" if independent else "Bracket check" if holdout else "Internal spatial check"
    p95 = float(np.quantile(after, .95))
    summary = f"{group}  ·  mean ΔE76 {before.mean():.2f} → {after.mean():.2f}  ·  95th percentile {p95:.2f}"
    notes += [f"Fit mean ΔE76 {fit.mean():.2f}   ·   {len(fit):,} fit samples, {len(after):,} check samples",
              f"Block mean ΔE76 {blocks.mean():.2f}   ·   95% bootstrap interval {lo:.2f}–{hi:.2f}"]
    if not independent:
        notes.append("No independent source held out. Add a separate scene as a check pair.")
    if after.mean() > before.mean():
        notes.append("Validation got worse. Review the pairs and bracket offsets before saving.")
    advance(1.)
    return ProfileFit(calibrated, float(fit.mean()), float(before.mean()), float(after.mean()), p95,
                      (float(lo), float(hi)), independent, summary, "\n".join(notes))
