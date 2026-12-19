# Silvercellar | Numerical validation

**Scope.** The neutral-density test covers four physical stock profiles at standard development. The comparisons below use the actual native renderer before inversion. They check the model against held-out readings from published plots. No physical strips were exposed or scanned. Night 640T and Chrome 640T are creative variants without measured stock equivalents.

All triples use R / G / B order. For Silver 400 the three values reproduce one silver-density measurement.

## Negative density

| Stock | Wedge points | Mean absolute error (D) | Maximum absolute error (D) | ≤0.05 D mean per channel |
| --- | --- | --- | --- | --- |
| 5219 | 16 | 0.0109 / 0.0194 / 0.0043 | 0.0267 / 0.0461 / 0.0112 | Met |
| 5203 | 16 | 0.0036 / 0.0100 / 0.0034 | 0.0108 / 0.0252 / 0.0084 | Met |
| Portra 400 | 13 | 0.0074 / 0.0156 / 0.0053 | 0.0211 / 0.0393 / 0.0141 | Met |
| HP5 Plus | 16 | 0.0027 / 0.0027 / 0.0027 | 0.0118 / 0.0118 / 0.0118 | Met |

Each test exposure is a separate uniform linear RGB field at 0.18 × 2ᴱⱽ with metering fixed at zero, no push or pull, no grain and standard halation. This isolates each step from flare caused by brighter neighbours. A three-channel densitometer is simulated from [ISO 5-3:1995, Table 4](https://law.resource.org/pub/us/cfr/ibr/001/aimm.it2.18.1996.pdf#page=17) at 5 nm spacing, using the logarithmic spectral products and slopes. For each colour channel, the model takes −log₁₀ of the normalized integral of spectral transmittance. Base density is included once.

* [Kodak 5219](https://www.kodak.com/content/products-brochures/motion-picture/KODAK-VISION3-5219-7219-technical-information.pdf#page=3) represents tungsten at 3200 K, 1/50 s and ECN-2. The Status M interpretation is **provisional** because the sensitometric graph's densitometry field gives the process name. Its MTF graph specifies Status M.
* [Kodak 5203](https://www.kodak.com/content/products-brochures/motion-picture/KODAK-VISION3-50D-5203-7203-technical-information.pdf#page=3) represents daylight at 5500 K, 1/50 s, ECN-2 and Status M. Both cinema charts use their printed camera-stop axes. Half stops are the checks.
* [Portra 400](https://kodakprofessional.com/sites/default/files/2025-07/e4050.pdf#page=4) uses daylight, C-41, Status M and a mid-grey log exposure of −1.44 lux-second on the log₁₀ scale. Whole stops are the checks.
* [HP5 Plus](https://www.ilfordphoto.com/amfile/file/download/file/1903/product/691/#page=5) uses ILFOTEC HC 1+31 for 6½ minutes at 20 °C with intermittent agitation. Relative log exposure 2.0 is the assumed grey anchor. This tests curve shape and leaves absolute speed unverified.

The two VISION3 plots have an estimated reading uncertainty of ±0.02 D, increasing to ±0.03 near the ends. The estimates are ±0.01 D for Portra and ±0.03 D for HP5. Residuals below these values cannot demonstrate corresponding physical precision. Calibration and check points are interleaved on the same plots. They share the source's rounding, batch assumptions and systematic error. A separate laboratory replication would be needed to quantify these effects.

## Spatial response

| Stock | MTF mean absolute error (pp) | MTF maximum error (pp) | RMS mean absolute error (1000 × σD) |
| --- | --- | --- | --- |
| 5219 | 1.49 / 1.17 / 1.32 | 3.55 / 3.18 / 2.44 | 0.22 / 0.29 / 1.01 |
| 5203 | 1.43 / 1.22 / 0.48 | 3.55 / 3.13 / 1.11 | 0.34 / 0.13 / 0.37 |
| Portra 400 | 2.78 / 2.85 / 2.40 | 6.70 / 4.39 / 3.41 | Unverified |

No acceptance threshold was specified for MTF or granularity. The errors above are absolute differences in percentage points of modulation and in Kodak's granularity units respectively.

### Grain through a 48 µm aperture

| Stock | EV | Mean aperture density (D) | Measured 1000 × σD | Target 1000 × σD |
| --- | --- | --- | --- | --- |
| 5219 | -2 | 0.635 / 1.115 / 1.297 | 7.87 / 10.21 / 26.02 | 8.01 / 9.93 / 27.75 |
| 5219 | 0 | 0.919 / 1.436 / 1.637 | 6.40 / 8.18 / 19.59 | 6.36 / 8.02 / 20.14 |
| 5219 | +2 | 1.198 / 1.753 / 1.958 | 6.67 / 7.99 / 20.20 | 6.17 / 7.56 / 19.44 |
| 5203 | -2 | 0.658 / 1.132 / 1.371 | 5.09 / 5.23 / 10.24 | 4.80 / 5.05 / 10.02 |
| 5203 | 0 | 0.947 / 1.464 / 1.688 | 5.08 / 4.54 / 9.19 | 4.75 / 4.55 / 9.31 |
| 5203 | +2 | 1.244 / 1.817 / 2.033 | 4.84 / 4.80 / 9.12 | 4.44 / 4.61 / 8.37 |

At each exposure, a 768 × 768 flat field at 1.5 µm per sample produces 576 disjoint 48 µm diameter circular apertures. The scanner averages transmission within each disc and converts it back to density. Each edge pixel has 8 × 8 fractional coverage sampling. The table uses the sample standard deviation multiplied by 1000, with seeds 100, 101 and 102 in order of increasing exposure. Since the manufacturer's granularity and sensitometry charts use different exposure scales, each target is interpolated from the held-out granularity trace at that channel's measured mean density. Reading uncertainty is about 5–10% relative, higher where traces merge. A single field also has sampling variation. No claims about crystal counts or higher-order grain structure follow from an RMS match.

### Modulation transfer function

| Stock | Cycles/mm | Measured response (%) | Target response (%) |
| --- | --- | --- | --- |
| 5219 | 4 | 101.1 / 101.7 / 100.6 | 104.6 / 103.4 / 101.1 |
| 5219 | 8 | 104.9 / 105.6 / 100.6 | 107.0 / 105.8 / 102.3 |
| 5219 | 15 | 109.1 / 106.6 / 91.8 | 107.0 / 103.4 / 89.3 |
| 5219 | 25 | 96.7 / 88.9 / 66.5 | 96.7 / 89.3 / 67.4 |
| 5219 | 40 | 70.3 / 64.5 / 44.2 | 71.3 / 65.1 / 42.9 |
| 5219 | 60 | 50.4 / 44.1 / 26.6 | 50.2 / 43.4 / 25.5 |
| 5203 | 4 | 99.8 / 100.6 / 99.6 | 99.4 / 99.4 / 99.4 |
| 5203 | 8 | 99.6 / 101.6 / 96.9 | 101.8 / 101.8 / 97.1 |
| 5203 | 15 | 93.5 / 96.3 / 83.6 | 97.1 / 99.4 / 83.2 |
| 5203 | 25 | 68.8 / 74.3 / 60.4 | 68.8 / 74.8 / 61.1 |
| 5203 | 40 | 36.7 / 48.6 / 44.1 | 38.5 / 49.9 / 43.8 |
| 5203 | 60 | 17.5 / 26.3 / 29.7 | 16.8 / 25.4 / 28.6 |
| Portra 400 | 4 | 100.9 / 104.1 / 103.8 | 107.6 / 107.7 / 106.3 |
| Portra 400 | 8 | 104.5 / 113.7 / 111.0 | 106.8 / 113.3 / 109.2 |
| Portra 400 | 15 | 102.5 / 120.0 / 112.7 | 100.0 / 116.3 / 109.6 |
| Portra 400 | 25 | 77.2 / 98.2 / 93.0 | 76.1 / 102.6 / 96.4 |
| Portra 400 | 40 | 48.3 / 72.4 / 75.6 | 49.4 / 74.4 / 74.4 |
| Portra 400 | 60 | 32.2 / 53.3 / 59.7 | 29.2 / 50.3 / 57.3 |

A sinusoid modulates mid-grey exposure by ±0.03 EV at 2 µm spacing. The measurement uses the first Fourier harmonic in the central millimetre of a 2 mm negative, normalized to the 1 cycle/mm result in each channel. All measured frequencies complete an integer number of cycles. Grain is off, scatter and halation remain on. The plots' reading uncertainty is approximately 3–6% relative and can be higher at crossings. The manufacturers' exact target contrasts and test equipment are unspecified.

### Point lights

| Look | Mean density change at 30–60 µm (D) |
| --- | --- |
| Night 640T | 0.24491 / 0.05713 / -0.04434 |
| Chrome 640T | 0.24491 / 0.05713 / -0.04434 |
| Tungsten 500T | 0.01722 / 0.00478 / -0.00440 |
| Daylight 50D | 0.01718 / 0.00399 / -0.00473 |
| Portrait 400 | 0.00743 / 0.00235 / -0.00191 |
| Silver 400 | 0.00887 / 0.00887 / 0.00887 |

A 10 µm square source at linear RGB 18 illuminates a 0.009 background. The table gives standard halation minus disabled halation on the same image, averaged over a ring. Development coupling can reduce density in another layer. This is a diagnostic of the simulation. The reference sheets supply no equivalent halation profile for validation.

## CPU and CUDA colour agreement

| Look and path | Patches | p95 ΔE00 | Maximum ΔE00 | p95 < 1 |
| --- | --- | --- | --- | --- |
| Night 640T / scan | 466 | 0.000009 | 0.000040 | Met |
| Night 640T / paper | 512 | 0.000006 | 0.000019 | Met |
| Chrome 640T / scan | 404 | 0.000011 | 0.000048 | Met |
| Chrome 640T / paper | 512 | 0.000007 | 0.000021 | Met |
| Tungsten 500T / scan | 512 | 0.000012 | 0.000070 | Met |
| Tungsten 500T / paper | 512 | 0.000009 | 0.000016 | Met |
| Daylight 50D / scan | 508 | 0.000011 | 0.000034 | Met |
| Daylight 50D / paper | 512 | 0.000006 | 0.000015 | Met |
| Portrait 400 / scan | 506 | 0.000012 | 0.000054 | Met |
| Portrait 400 / paper | 512 | 0.000008 | 0.000025 | Met |
| Silver 400 / scan | 512 | 0.000003 | 0.000018 | Met |
| Silver 400 / paper | 512 | 0.000003 | 0.000014 | Met |

Each path renders the same 512-patch linear RGB cube with grain disabled, 24 × 24 samples per patch and 6 µm pitch. The comparison uses unclipped patch centres where the CPU reference is in sRGB gamut. Colour converts linear sRGB to CIELAB under D65 for CIEDE2000. Selecting CUDA explicitly prevents a silent CPU fallback. This measures implementation agreement only. Both backends share the fitted profiles and model.

## Preview and export on Windows

Windows 11 · 16 logical processors · 31.1 GiB usable RAM · NVIDIA GeForce RTX 5070 Laptop GPU, driver 621.47.

| Source (px) | Backend | Original (s) | Open (s) | Edit (s) | JPEG (s) | Peak RSS (MiB) | Total VRAM, base → peak (MiB) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 4242 × 2828 | CUDA | 0.369 | 0.476 | 0.082 | 0.998 | 806 | 1831 → 2126 |
| 6000 × 4000 | CUDA | 0.561 | 0.647 | 0.073 | 2.120 | 1220 | 1826 → 2136 |
| 8484 × 5656 | CUDA | 1.049 | 1.133 | 0.068 | 4.294 | 2059 | 1831 → 2146 |

**Full-resolution development alone at 12 MP** took CPU 9.208 s and CUDA 0.205 s (44.9× speedup). The two backends use the same decoded frame, meter reading and grain seed. A small crop warms up the chosen backend before timing.

One fresh Python worker process per size. The input is an upscaled crop of the bundled Hansaplatz demo saved as a quality 95 JPEG. The first two timings both start at the same open request. “Original” ends when the original display bitmap is ready. “Open” includes decoding, metering, the negative, and the first monitor-managed positive QImage at a 1600 px long edge. “Edit” changes exposure by +1 EV on the same loaded photograph. “JPEG” includes a second full decode, full-resolution development at default Night 640T settings with grain on, encoding, ICC tagging and atomic file publication. The harness checks the exported dimensions and ICC presence.

The worker timings exclude interpreter startup, imports, initial GPU device detection, event-queue latency and window painting. The Windows peak working set includes the loaded preview during export. NVIDIA's NVML reports usage across the whole GPU, including the desktop and unrelated applications. A thread polls it at a nominal 10 ms interval and may miss short peaks. These are single observations under the host's current load. RAW decoding, other display sizes, TIFF output, power mode and concurrent work will change the timings.

## Reproduction and limits

From the repository root in the locked Python environment with the native libraries built, run the following.

```powershell
python -m validation.measure
python -m validation.benchmark
python -m validation.report
```

[Full residuals and source hashes](../validation/results.json), [benchmark record](../validation/benchmark.json), [digitization and fit protocol](../validation/README.md) and [source manifest](../validation/datasheets.json) are in the source release. Python 3.13.2 and NumPy 2.5.5 produced this record.

The tests do not independently validate spectral reconstruction from processed RGB, illumination recovery, scanner or paper colour, push/pull chemistry, Portra or HP5 grain, or HP5 spatial response. A processed image cannot recover clipped highlights or a unique original spectrum. This report does not imply parity with a proprietary product.
