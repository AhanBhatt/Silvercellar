"""Build the readable validation report from the raw records. No fixed results."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from .benchmark import fingerprints
from .measure import BASE, fingerprint


def triple(values, digits=3, scale=1):
    return " / ".join(f"{v * scale:.{digits}f}" for v in values)


def table(heading, rows):
    lines = [
        "| " + " | ".join(heading) + " |",
        "| " + " | ".join("---" for _ in heading) + " |",
    ]
    for row in rows:
        lines.append("| " + " | ".join(str(s) for s in row) + " |")
    return "\n".join(lines)


def perf(bench):
    runs = bench["runs"]
    cpu = bench["render_s"]["cpu"]
    cuda = bench["render_s"].get("cuda")
    speed = f"CPU {cpu:.3f} s"
    if cuda:
        speed += f" and CUDA {cuda:.3f} s ({cpu / cuda:.1f}× speedup)"
    info = next(iter(runs.values()))
    gpu = (
        f"{info['gpu']}, driver {info['driver']}"
        if info["gpu"]
        else "NVML readings unavailable"
    )
    rows = []
    for run in runs.values():
        vram = "Unavailable"
        if run["vram_base_mib"] is not None:
            vram = f"{run['vram_base_mib']:.0f} → {run['vram_peak_mib']:.0f}"
        rows.append(
            [
                " × ".join(map(str, run["input_px"])),
                run["device"].upper(),
                f"{run['original_s']:.3f}",
                f"{run['open_s']:.3f}",
                f"{run['edit_s']:.3f}",
                f"{run['export_s']:.3f}",
                f"{run['rss_peak_mib']:.0f}",
                vram,
            ]
        )
    return f"""## Preview and export on Windows

{bench['system']} {bench['release']} · {bench['threads']} logical processors · {bench['ram_mib'] / 1024:.1f} GiB usable RAM · {gpu}.

{table(['Source (px)', 'Backend', 'Original (s)', 'Open (s)', 'Edit (s)', 'JPEG (s)', 'Peak RSS (MiB)', 'Total VRAM, base → peak (MiB)'], rows)}

**Full-resolution development alone at 12 MP** took {speed}. The two backends use the same decoded frame, meter reading and grain seed. A small crop warms up the chosen backend before timing.

One fresh Python worker process per size. The input is an upscaled crop of the bundled Hansaplatz demo saved as a quality 95 JPEG. The first two timings both start at the same open request. “Original” ends when the original display bitmap is ready. “Open” includes decoding, metering, the negative, and the first monitor-managed positive QImage at a {bench['preview_size']} px long edge. “Edit” changes exposure by +1 EV on the same loaded photograph. “JPEG” includes a second full decode, full-resolution development at default Night 640T settings with grain on, encoding, ICC tagging and atomic file publication. The harness checks the exported dimensions and ICC presence.

The worker timings exclude interpreter startup, imports, initial GPU device detection, event-queue latency and window painting. The Windows peak working set includes the loaded preview during export. NVIDIA's NVML reports usage across the whole GPU, including the desktop and unrelated applications. A thread polls it at a nominal 10 ms interval and may miss short peaks. These are single observations under the host's current load. RAW decoding, other display sizes, TIFF output, power mode and concurrent work will change the timings."""


def build(result, bench):
    labels = {"5219": "5219", "5203": "5203", "portra": "Portra 400", "hp5": "HP5 Plus"}
    density = []
    for stock, stats in result["density"].items():
        density.append(
            [
                labels[stock],
                len(stats["x"]),
                triple(stats["mae"], 4),
                triple(stats["max_abs"], 4),
                "Met" if max(stats["mae"]) <= 0.05 else "Missed",
            ]
        )

    spatial = []
    for stock in ("5219", "5203", "portra"):
        mtf = result["mtf"][stock]
        grain = result["rms"].get(stock)
        spatial.append(
            [
                labels[stock],
                triple(mtf["mae"], 2, 100),
                triple(mtf["max_abs"], 2, 100),
                triple(grain["mae"], 2) if grain else "Unverified",
            ]
        )

    rms = []
    for stock, stats in result["rms"].items():
        for value, observed, target, mean in zip(
            stats["x"], stats["measured"], stats["target"], stats["aperture_mean_D"]
        ):
            rms.append(
                [
                    labels[stock],
                    f"{value:+.0f}" if value else "0",
                    triple(mean),
                    triple(observed, 2),
                    triple(target, 2),
                ]
            )

    mtf = []
    for stock, stats in result["mtf"].items():
        for freq, observed, target in zip(
            stats["x"], stats["measured"], stats["target"]
        ):
            mtf.append(
                [
                    labels[stock],
                    int(freq),
                    triple(observed, 1, 100),
                    triple(target, 1, 100),
                ]
            )

    parity = []
    for mode, stats in result["cuda"].items():
        parity.append(
            [
                mode,
                stats["count"],
                f"{stats['p95']:.6f}",
                f"{stats['max']:.6f}",
                "Met" if stats["p95"] < 1 else "Missed",
            ]
        )

    halo = [[name, triple(values, 5)] for name, values in result["halo"].items()]
    hdr = "Stock"
    return f"""# Silvercellar | Numerical validation

**Scope.** The neutral-density test covers four physical stock profiles at standard development. The comparisons below use the actual native renderer before inversion. They check the model against held-out readings from published plots. No physical strips were exposed or scanned. Night 640T and Chrome 640T are creative variants without measured stock equivalents.

All triples use R / G / B order. For Silver 400 the three values reproduce one silver-density measurement.

## Negative density

{table([hdr, 'Wedge points', 'Mean absolute error (D)', 'Maximum absolute error (D)', '≤0.05 D mean per channel'], density)}

Each test exposure is a separate uniform linear RGB field at 0.18 × 2ᴱⱽ with metering fixed at zero, no push or pull, no grain and standard halation. This isolates each step from flare caused by brighter neighbours. A three-channel densitometer is simulated from [ISO 5-3:1995, Table 4](https://law.resource.org/pub/us/cfr/ibr/001/aimm.it2.18.1996.pdf#page=17) at 5 nm spacing, using the logarithmic spectral products and slopes. For each colour channel, the model takes −log₁₀ of the normalized integral of spectral transmittance. Base density is included once.

* [Kodak 5219](https://www.kodak.com/content/products-brochures/motion-picture/KODAK-VISION3-5219-7219-technical-information.pdf#page=3) represents tungsten at 3200 K, 1/50 s and ECN-2. The Status M interpretation is **provisional** because the sensitometric graph's densitometry field gives the process name. Its MTF graph specifies Status M.
* [Kodak 5203](https://www.kodak.com/content/products-brochures/motion-picture/KODAK-VISION3-50D-5203-7203-technical-information.pdf#page=3) represents daylight at 5500 K, 1/50 s, ECN-2 and Status M. Both cinema charts use their printed camera-stop axes. Half stops are the checks.
* [Portra 400](https://kodakprofessional.com/sites/default/files/2025-07/e4050.pdf#page=4) uses daylight, C-41, Status M and a mid-grey log exposure of −1.44 lux-second on the log₁₀ scale. Whole stops are the checks.
* [HP5 Plus](https://www.ilfordphoto.com/amfile/file/download/file/1903/product/691/#page=5) uses ILFOTEC HC 1+31 for 6½ minutes at 20 °C with intermittent agitation. Relative log exposure 2.0 is the assumed grey anchor. This tests curve shape and leaves absolute speed unverified.

The two VISION3 plots have an estimated reading uncertainty of ±0.02 D, increasing to ±0.03 near the ends. The estimates are ±0.01 D for Portra and ±0.03 D for HP5. Residuals below these values cannot demonstrate corresponding physical precision. Calibration and check points are interleaved on the same plots. They share the source's rounding, batch assumptions and systematic error. A separate laboratory replication would be needed to quantify these effects.

## Spatial response

{table([hdr, 'MTF mean absolute error (pp)', 'MTF maximum error (pp)', 'RMS mean absolute error (1000 × σD)'], spatial)}

No acceptance threshold was specified for MTF or granularity. The errors above are absolute differences in percentage points of modulation and in Kodak's granularity units respectively.

### Grain through a 48 µm aperture

{table([hdr, 'EV', 'Mean aperture density (D)', 'Measured 1000 × σD', 'Target 1000 × σD'],rms)}

At each exposure, a 768 × 768 flat field at 1.5 µm per sample produces 576 disjoint 48 µm diameter circular apertures. The scanner averages transmission within each disc and converts it back to density. Each edge pixel has 8 × 8 fractional coverage sampling. The table uses the sample standard deviation multiplied by 1000, with seeds 100, 101 and 102 in order of increasing exposure. Since the manufacturer's granularity and sensitometry charts use different exposure scales, each target is interpolated from the held-out granularity trace at that channel's measured mean density. Reading uncertainty is about 5–10% relative, higher where traces merge. A single field also has sampling variation. No claims about crystal counts or higher-order grain structure follow from an RMS match.

### Modulation transfer function

{table([hdr, 'Cycles/mm', 'Measured response (%)', 'Target response (%)'],mtf)}

A sinusoid modulates mid-grey exposure by ±0.03 EV at 2 µm spacing. The measurement uses the first Fourier harmonic in the central millimetre of a 2 mm negative, normalized to the 1 cycle/mm result in each channel. All measured frequencies complete an integer number of cycles. Grain is off, scatter and halation remain on. The plots' reading uncertainty is approximately 3–6% relative and can be higher at crossings. The manufacturers' exact target contrasts and test equipment are unspecified.

### Point lights

{table(['Look', 'Mean density change at 30–60 µm (D)'], halo)}

A 10 µm square source at linear RGB 18 illuminates a 0.009 background. The table gives standard halation minus disabled halation on the same image, averaged over a ring. Development coupling can reduce density in another layer. This is a diagnostic of the simulation. The reference sheets supply no equivalent halation profile for validation.

## CPU and CUDA colour agreement

{table(['Look and path', 'Patches', 'p95 ΔE00', 'Maximum ΔE00', 'p95 < 1'],parity) if parity else '**Unverified.** No CUDA comparison ran.'}

Each path renders the same 512-patch linear RGB cube with grain disabled, 24 × 24 samples per patch and 6 µm pitch. The comparison uses unclipped patch centres where the CPU reference is in sRGB gamut. Colour converts linear sRGB to CIELAB under D65 for CIEDE2000. Selecting CUDA explicitly prevents a silent CPU fallback. This measures implementation agreement only. Both backends share the fitted profiles and model.

{perf(bench)}

## Reproduction and limits

From the repository root in the locked Python environment with the native libraries built, run the following.

```powershell
python -m validation.measure
python -m validation.benchmark
python -m validation.report
```

[Full residuals and source hashes](../validation/results.json), [benchmark record](../validation/benchmark.json), [digitization and fit protocol](../validation/README.md) and [source manifest](../validation/datasheets.json) are in the source release. Python {result['python']} and NumPy {result['numpy']} produced this record.

The tests do not independently validate spectral reconstruction from processed RGB, illumination recovery, scanner or paper colour, push/pull chemistry, Portra or HP5 grain, or HP5 spatial response. A processed image cannot recover clipped highlights or a unique original spectrum. This report does not imply parity with a proprietary product.
"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--out", type=Path, default=BASE.parent / "docs/measurements.md"
    )
    args = parser.parse_args()
    result = json.loads((BASE / "results.json").read_text(encoding="utf-8"))
    bench = json.loads((BASE / "benchmark.json").read_text(encoding="utf-8"))
    if result["files"] != fingerprint() or bench["files"] != fingerprints():
        raise RuntimeError("Source and results differ. Re-run affected measurements.")
    args.out.write_text(build(result, bench), encoding="utf-8")
    print("Wrote", args.out)


if __name__ == "__main__":
    main()
