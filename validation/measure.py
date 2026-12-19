"""Render the synthetic targets and write the full per-sample measurement record."""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import sys

import numpy as np

from silvercellar.model import Settings, STOCKS
from . import targets

BASE = Path(__file__).resolve().parent
NAMES = {2: "5219", 3: "5203", 4: "portra", 5: "hp5"}


def read_check(stock, suffix=""):
    name = NAMES[stock] + suffix
    return np.loadtxt(BASE / f"checks/{name}.csv", skiprows=1, delimiter=",")


def density(image, stock, pitch, *, grain=0.0, halation=1.0, seed=1):
    from silvercellar.engine import render

    edits = Settings(stock=stock, grain=grain, halation=halation, seed=seed)
    measured = render(
        image, edits, meter_ev=0.0, negative="status", backend="cpu", pixel_um=pitch
    )
    if measured.shape != image.shape or not np.isfinite(measured).all():
        raise ValueError(f"Invalid density returned for {STOCKS[stock]}")
    return measured


def compared(x, result, ref):
    error = np.array(result, dtype=float) - ref
    return dict(
        x=x,
        target=ref,
        measured=result,
        residual=error,
        mae=np.abs(error).mean(axis=0),
        max_abs=np.abs(error).max(axis=0),
    )


def sensitometry(stock):
    check = read_check(stock)
    x = check[:, 0]
    # Isolate exposures spatially. No bright neighbour can scatter onto a darker one.
    outputs = [
        density(targets.solid(level, 3), stock, 50)[1, 1]
        for level in targets.wedge(x)[0, :, 0]
    ]
    return compared(x, outputs, check[:, 1:])


def mtf(stock):
    check = read_check(stock, "_mtf")

    def amplitude(f):
        return targets.modulation(density(targets.sine(f), stock, 2), f)

    reference = amplitude(1)
    outputs = [amplitude(f) / reference for f in check[:, 0]]
    return compared(check[:, 0], outputs, check[:, 1:])


def rms(stock):
    check = read_check(stock, "_rms")
    stops = [-2, 0, 2]
    means, outputs, expected = [], [], []
    for seed, ev in enumerate(stops, 100):
        field = targets.solid(0.18 * 2**ev, 768)
        developed = density(field, stock, 1.5, grain=1.0, seed=seed)
        d = targets.aperture_densities(developed)
        mean = d.mean(axis=0)
        means.append(mean)
        outputs.append(1000 * d.std(axis=0, ddof=1))
        # Compare at each channel's actual mean D. The two graphs in the
        # technical sheets use different exposure axes and measuring equipment.
        if not np.all(
            (mean >= check.min(axis=0)[:3]) & (mean <= check.max(axis=0)[:3])
        ):
            raise ValueError("Aperture mean density outside the held-out graph range")
        expected.append(
            [1000 * np.interp(mean[i], check[:, i], check[:, i + 3]) for i in range(3)]
        )
    r = compared(stops, outputs, expected)
    r["aperture_mean_D"] = means
    return r


def halo(stock):
    image, ring = targets.point_light()
    with_halo = density(image, stock, 2)
    no_halo = density(image, stock, 2, halation=0.0)
    return (with_halo - no_halo)[ring].mean(axis=0, dtype=np.float64)


def delta_e(cpu, gpu):
    import colour

    def lab(srgb):
        return colour.XYZ_to_Lab(colour.sRGB_to_XYZ(srgb, apply_cctf_decoding=False))

    return colour.delta_E(lab(cpu), lab(gpu), method="CIE 2000")


def parity(stock, paper):
    from silvercellar.engine import render

    settings = Settings(stock=stock, grain=0.0, paper=paper)
    patches = targets.patches()

    def centers(backend):
        rgb = render(patches, settings, backend=backend, meter_ev=0.0, pixel_um=6.0)
        centers = rgb[12::24, 12::24].reshape(512, 3).astype(np.float64)
        if not np.isfinite(centers).all():
            raise ValueError("Non-finite patch values")
        return centers

    ref, out = centers("cpu"), centers("cuda")
    # Restrict the colour comparison to the CPU reference's display gamut.
    # Clipping the accelerated render before differencing could conceal errors.
    keep = np.all((ref >= 0.0) & (ref <= 1.0), axis=-1)
    if not np.any(keep):
        raise ValueError("Empty patch gamut")
    values = delta_e(ref[keep], out[keep])
    return {
        "count": int(keep.sum()),
        "p95": np.percentile(values, 95),
        "max": np.max(values),
        "mean": values.mean(),
    }


def fingerprint():
    source = BASE.parent / "silvercellar"
    hashes = {}
    for path in sorted(
        [
            source / "engine.py",
            source / "model.py",
            *[source / name for name in ("stocks.py","scan.py","darkroom.py","optics.py","masks.py",
                                         "opencl.py","opencl_kernels.py")],
            BASE.parent / "scripts/bake_engine.py",
            BASE / "datasheets.json",
            BASE / "digitize.py",
            *source.glob("physical/**/*.py"),
            *source.glob("physical/**/*.cu"),
            *source.glob("data/curves/*.csv"),
            *source.glob("data/profiles/*.npz"),
            *source.glob("data/enlarger/*.npz"),
            *BASE.glob("checks/*.csv"),
            BASE / "measure.py",
            BASE / "targets.py",
        ]
    ):
        payload = path.read_bytes()
        if path.suffix in {".py", ".cu", ".csv", ".json"}:
            payload = payload.replace(b"\r\n", b"\n")
        hashes[path.relative_to(BASE.parent).as_posix()] = hashlib.sha256(
            payload
        ).hexdigest()
    return hashes


def run(skip_cuda=False):
    from silvercellar.engine import device

    result = {
        "python": sys.version.split()[0],
        "numpy": np.__version__,
        "files": fingerprint(),
        "density": {},
        "rms": {},
        "mtf": {},
        "halo": {},
        "cuda": {},
    }
    for stock, name in NAMES.items():
        print("Density", name, flush=True)
        result["density"][name] = sensitometry(stock)
        if stock in (2, 3, 4):
            print("MTF", name, flush=True)
            result["mtf"][name] = mtf(stock)
        if stock in (2, 3):
            print("RMS", name, flush=True)
            result["rms"][name] = rms(stock)
    for stock, label in enumerate(STOCKS):
        print("Point source", label, flush=True)
        result["halo"][label] = halo(stock)
    if not skip_cuda and device() == "cuda":
        for stock, label in enumerate(STOCKS):
            for paper, mode in [(False, "scan"), (True, "paper")]:
                print("CUDA", label, mode, flush=True)
                result["cuda"][f"{label} / {mode}"] = parity(stock, paper)
    if result["files"] != fingerprint():
        raise RuntimeError(
            "Source changed during measurement. Re-run against a consistent build."
        )
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--skip-cuda", action="store_true")
    parser.add_argument("--out", type=Path, default=BASE / "results.json")
    args = parser.parse_args()
    result = run(skip_cuda=args.skip_cuda)
    args.out.write_text(
        json.dumps(
            result,
            indent=2,
            ensure_ascii=False,
            allow_nan=False,
            default=lambda a: np.asarray(a).round(9).tolist(),
        )
        + "\n",
        encoding="utf-8",
    )
    print("Wrote", args.out)


if __name__ == "__main__":
    main()
