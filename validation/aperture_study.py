"""Measure the aperture operator without changing the application or film profiles.

Run from the repository root with python -m validation.aperture_study.
"""

from __future__ import annotations

import argparse
from collections import defaultdict
import hashlib
import json
from pathlib import Path
import sys

import numpy as np

from silvercellar import emulsion, engine
from silvercellar.model import Settings, STOCKS
from . import measure, strata, targets

STOCKS_BY_KEY = {item.key: i for i, item in enumerate(engine.CATALOG)}
FILMS = ("portra", "gold", "5219", "hp5", "velvia100", "e100")
SIDE = 192
REFERENCE = .375
SPLITS = {
    "exploration": dict(ev=(-2, 0, 2), pitch_um=(3, 12), seeds=(831, 832)),
    "holdout": dict(ev=(-3, -1, 1, 3), pitch_um=(6,), seeds=(833, 834, 835, 836)),
}
PLATE_SEEDS = tuple(range(871, 879))


def block_mean(a, n):
    h, w = a.shape
    if h % n or w % n:
        raise ValueError("Subsamples must exactly tile the aperture")
    return a.reshape(h // n, n, w // n, n).mean(axis=(1, 3), dtype=np.float64)


def density(t):
    if not np.isfinite(t).all() or t.min() <= 0:
        raise ValueError("The aperture requires finite positive transmission")
    return -np.log10(t)


def integrate(d, n):
    """Equivalent density of adjacent n × n samples of one optical signal."""
    return density(block_mean(np.power(10., -np.asarray(d, dtype=np.float64)), n))


def read(field, region, signal):
    if signal == "layer":
        # Relative density above base. Green-sensitive record or monochrome silver.
        d = field.region(region, _probe=3)[..., int(field.layers > 1)]
    elif signal == "D65_Y":
        d = density(field.region(region, negative=True) @ [.2126, .7152, .0722])
    elif signal == "G":
        d = field.region(region, negative="status")[..., 1]
    else:
        raise ValueError(f"Unknown signal {signal}")
    return np.asarray(d, dtype=np.float64)


def aperture(field, region, *, signal="D65_Y", subdivisions=2):
    """Opt-in square-aperture correction. Returns one equivalent density per pixel.

    Accepts the same normalized center, output width, height and pitch in µm
    as Field.region. Use small windows. Cost grows as subdivisions squared.
    """
    if type(subdivisions) is not int or subdivisions < 1:
        raise ValueError("Subdivisions must be a positive integer")
    x, y, w, h, pitch = region
    finer = (x, y, w * subdivisions, h * subdivisions, pitch / subdivisions)
    return integrate(read(field, finer, signal), subdivisions)


def check_math():
    tile = np.array([[.2, .2], [1.6, 1.6]])
    exact = -np.log10((10**-.2 + 10**-1.6) / 2)
    np.testing.assert_allclose(integrate(tile, 2), [[exact]], atol=1e-14, rtol=0)
    np.testing.assert_allclose(integrate(tile, 1), tile, atol=1e-14, rtol=0)
    np.testing.assert_allclose(integrate(np.full((6, 3), -.2), 3), -.2, atol=1e-14, rtol=0)
    np.testing.assert_allclose(integrate(tile + .4, 2), [[exact + .4]], atol=1e-14, rtol=0)
    if exact >= tile.mean():
        raise ArithmeticError("Expected strictly positive Jensen gap")


def stats(errors):
    samples = np.concatenate([a.ravel() for a in errors])
    return dict(count=samples.size, bias_D=samples.mean(), mae_D=np.abs(samples).mean(),
                rmse_D=np.sqrt(np.mean(samples**2)), p95_abs_D=np.quantile(abs(samples), .95),
                max_abs_D=np.abs(samples).max())


def make_field(stock, ev, seed, backend):
    return emulsion.Field(targets.solid(.18 * 2**ev, 96), Settings(stock=stock, seed=seed),
                          meter_ev=0., backend=backend)


def region(pitch, side=SIDE):
    n = round(side / pitch)
    if n * pitch != side:
        raise ValueError("Pitch must cover the field exactly")
    return (.5, .5, n, n, pitch)


def squares(stock, backend, split):
    """Compare native and subaperture averages on the very same physical sites."""
    config = SPLITS[split]
    errors = defaultdict(list)
    by_condition = []
    convergence = []
    for ev in config["ev"]:
        for pitch in config["pitch_um"]:
            group = defaultdict(list)
            factor = round(pitch / REFERENCE)
            for seed in config["seeds"]:
                field = make_field(stock, ev, seed, backend)
                fine = read(field, region(REFERENCE), "layer")
                target = integrate(fine, factor)
                average = block_mean(fine, factor)
                if (average - target).min() < -1e-12:
                    raise ArithmeticError("Mean transmission violated Jensen's inequality")
                native = read(field, region(pitch), "layer")
                trials = {"native": native, "mean_density": average}
                for count in (2, 4):
                    trials[f"light_{count}x{count}"] = aperture(
                        field, region(pitch), signal="layer", subdivisions=count)
                for name, values in trials.items():
                    residual = values - target
                    group[name].append(residual)
                    errors[name].append(residual)
                group["native_minus_mean"].append(native - average)
                errors["native_minus_mean"].append(native - average)
                if split == "holdout" and seed == config["seeds"][0]:
                    # Estimate the residual sampling error of the primary reference.
                    finer = read(field, region(REFERENCE / 2), "layer")
                    convergence.append(target - integrate(finer, 2 * factor))
            by_condition.append(dict(ev=ev, pitch_um=pitch,
                                     mae_D={name: stats(v)["mae_D"] for name, v in group.items()}))
    result = dict(pooled={k: stats(v) for k, v in errors.items()}, by_condition=by_condition)
    if convergence:
        result["reference_minus_half_pitch"] = stats(convergence)
    return result


def structured(stock, backend):
    """Stress the D65 signal with an exposure ramp and a slanted, high contrast edge."""
    y, x = np.mgrid[-63.5:64, -63.5:64]
    ev = 3 * np.clip(x / 48, -1., 1.)
    step = np.where(x + .5*y < 0, -3., 3.)
    # Distance to the edge in µm, sampled at the 6 µm output pixel centers.
    v, u = (np.mgrid[:32, :32] - 15.5) * 6
    band = np.abs(u + .5*v) / np.hypot(1., .5) <= 6.
    out = {}
    for name, target in (("gradient", ev), ("edge", step)):
        image = np.repeat((.18 * 2**target)[..., None], 3, axis=-1).astype(np.float32)
        field = emulsion.Field(image, Settings(stock=stock, seed=853), backend=backend,
                               meter_ev=0., pixel_um=2.)
        mask = band if name == "edge" else np.ones_like(band)
        fine = read(field, region(REFERENCE), "D65_Y")
        ref = integrate(fine, 16)
        native = read(field, region(6), "D65_Y")
        results = {"native": native, "mean_density": block_mean(fine, 16)}
        for n in (2, 4):
            results[f"light_{n}x{n}"] = aperture(field, region(6), subdivisions=n)
        out[name] = {key: stats([(d - ref)[mask]]) for key, d in results.items()}
    return out


def disc_density_average(d, pitch):
    """Compare to the existing disc operator with identical 256 × 256 coverage."""
    side = round(48 / pitch)
    if side * pitch != 48 or 256 % side:
        raise ValueError("Pitch must divide the coverage grid")
    xy = np.arange(256) - 127.5
    mask = xy[:, None]**2 + xy[None, :]**2 <= 128**2
    weights = block_mean(mask, 256 // side)
    blocks = d.reshape(d.shape[0] // side, side, d.shape[1] // side, side)
    return np.einsum("iajb,ab->ij", blocks, weights / weights.sum()).ravel()


def plates(stock, ev, signal, backend):
    """Independent plate seeds. Disc readings are paired across the four operators."""
    readings = defaultdict(list)
    for seed in PLATE_SEEDS:
        field = make_field(stock, ev, seed, backend)
        d = read(field, region(.75, 384), signal)
        readings["density"].append(disc_density_average(d, .75))
        readings["light"].append(strata.disc_density(10.**-d, .75))
        # Integrate 2x2 native subapertures at 1.5 µm to form 3 µm samples.
        corrected = aperture(field, region(3, 384), signal=signal, subdivisions=2)
        readings["light_3um_corrected"].append(strata.disc_density(10.**-corrected, 3))
        native = read(field, region(3, 384), signal)
        readings["light_3um_native"].append(strata.disc_density(10.**-native, 3))
    results = {}
    for method, discs in readings.items():
        info = strata.sampling_summary(np.stack(discs))
        info["paired_mae_to_light_D"] = stats(np.asarray(discs)-np.asarray(readings["light"]))["mae_D"]
        if signal == "G":
            table = measure.read_check(stock, "_rms")
            if not table[:, 1].min() <= info["mean_D"] <= table[:, 1].max():
                raise ValueError("5219 density outside the measured chart")
            target = 1000 * np.interp(info["mean_D"], table[:, 1], table[:, 4])
        else:
            target = 8.
        info.update(published_rms=target, relative_error=info["rms"] / target - 1.)
        results[method] = info
    return dict(ev=ev, signal=signal, methods=results)


def verify(result, baseline):
    """Regression guard for cross-backend aggregate errors, including instrument output."""
    for key in FILMS:
        actual, expected = (r["films"][key] for r in (result, baseline))
        for split in SPLITS:
            a, b = (r["squares"][split]["pooled"] for r in (actual, expected))
            for name in b:
                np.testing.assert_allclose(a[name]["mae_D"], b[name]["mae_D"], atol=2e-6,
                                           err_msg=f"{key} {split} {name}")
        for scene in ("gradient", "edge"):
            a, b = (r["structured"][scene] for r in (actual, expected))
            for name in b:
                np.testing.assert_allclose(a[name]["mae_D"], b[name]["mae_D"], atol=2e-5,
                                           err_msg=f"{key} {scene} {name}")
        for a, b in zip(actual.get("discs", []), expected.get("discs", []), strict=True):
            for name, method in b["methods"].items():
                np.testing.assert_allclose(a["methods"][name]["rms"], method["rms"], atol=.01,
                                           err_msg=f"{key} {name} RMS")


def run(backend):
    check_math()
    films = {}
    for key in FILMS:
        i = STOCKS_BY_KEY[key]
        print(STOCKS[i], flush=True)
        film = dict(name=STOCKS[i], record="silver" if engine.CATALOG[i].mono else "green",
                    squares={s: squares(i, backend, s) for s in SPLITS},
                    structured=structured(i, backend))
        if key in ("velvia100", "e100"):
            ev, _ = strata.exposure_for_density(i, "D65_Y")
            film.update(reference="held-out scalar", discs=[plates(i, ev, "D65_Y", backend)])
        elif key == "5219":
            film.update(reference="interpolation on a calibration chart",
                        discs=[plates(i, ev, "G", backend) for ev in (-2, 0, 2)])
        else:
            film.update(reference="no matching granularity check in this study")
        films[key] = film
    return dict(backend=backend, python=sys.version.split()[0], numpy=np.__version__,
                engine_fingerprint=strata.fingerprint(),
                sha256=hashlib.sha256(Path(__file__).read_bytes().replace(b"\r\n", b"\n")).hexdigest(),
                square=dict(side_um=SIDE, reference_pitch_um=REFERENCE, splits=SPLITS,
                            convergence_pitch_um=REFERENCE / 2, convergence_seed=SPLITS["holdout"]["seeds"][0]),
                structured=dict(seed=853, pitch_um=6, source_pitch_um=2, edge_band_um=6),
                disc=dict(side_um=384, diameter_um=48, pitch_um=.75, seeds=PLATE_SEEDS),
                films=films)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--backend", choices=("cpu", "opencl", "cuda"), default="cpu")
    parser.add_argument("--out", type=Path, default=Path(__file__).with_suffix(".json"))
    parser.add_argument("--verify", action="store_true", help="Compare with --out without replacing it")
    args = parser.parse_args()
    report = run(args.backend)
    if args.verify:
        verify(report, json.loads(args.out.read_text(encoding="utf-8")))
        print(f"{args.backend} matches {args.out} within tolerance")
    else:
        args.out.write_text(json.dumps(report, indent=2, allow_nan=False, default=lambda x: x.tolist())
                            + "\n", encoding="utf-8")
        print(f"Wrote {args.out}")
