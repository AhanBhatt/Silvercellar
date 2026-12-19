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
| Portra 160 | 0.00452 / 0.00168 / -0.00014 |
| Portra 800 | 0.00416 / 0.00255 / -0.00006 |
| Gold 200 | 0.00618 / 0.00247 / -0.00011 |
| Ektar 100 | 0.00590 / 0.00234 / -0.00019 |
| UltraMax 400 | 0.00985 / 0.00361 / -0.00032 |
| VISION3 200T | 0.01897 / 0.00662 / -0.00072 |
| VISION3 250D | 0.01584 / 0.00577 / -0.00050 |
| Verita 200D | 0.00640 / 0.00131 / -0.00005 |
| C200 | 0.01582 / 0.00585 / -0.00081 |
| Pro 400H | 0.00258 / 0.00028 / -0.00002 |
| Superia X-TRA 400 | 0.01187 / 0.00386 / -0.00029 |
| Provia 100F | -0.04055 / -0.01507 / 0.00130 |
| Velvia 100 | -0.03249 / -0.01657 / 0.00041 |
| Ektachrome E100 | -0.06172 / -0.02027 / 0.00261 |
| Kodachrome 64 | -0.04120 / -0.01276 / 0.00155 |
| Tri-X 400 | 0.01471 / 0.01471 / 0.01471 |
| Double-X 5222 | 0.01897 / 0.01897 / 0.01897 |
| Vista 100 | 0.01256 / 0.00508 / -0.00071 |
| Eterna 500 | 0.00525 / 0.00251 / -0.00014 |
| Eterna Vivid 500 | 0.00565 / 0.00271 / -0.00009 |
| Natura 1600 | 0.00386 / 0.00170 / -0.00002 |
| Pro 160C | 0.00776 / 0.00417 / -0.00037 |
| Pro 160S | 0.01005 / 0.00426 / -0.00030 |
| Superia Reala 100 | 0.01062 / 0.00501 / -0.00056 |
| Eastman 5247 | 0.00839 / 0.00681 / -0.00177 |
| Eastman 5247 II | 0.02275 / 0.00769 / -0.00098 |
| Eastman 5248 | 0.01331 / 0.00427 / -0.00062 |
| Eastman 5250 | 0.01348 / 0.00536 / -0.00050 |
| Vision 320T | 0.01680 / 0.00618 / -0.00071 |
| Eastman 5293 | 0.02415 / 0.00826 / -0.00121 |
| EXR 100T 5248 | 0.02529 / 0.00899 / -0.00146 |
| Aerocolor IV 2460 | 0.01578 / 0.00636 / -0.00114 |
| Vericolor III | 0.00477 / 0.00213 / -0.00011 |
| FP-100C | -0.00053 / -0.00016 / -0.00001 |
| Instax Color | -0.00367 / -0.00139 / -0.00000 |
| Velvia 50 | -0.02107 / -0.01589 / 0.00070 |
| Aerochrome III | -0.00675 / -0.00720 / 0.00020 |
| Ektachrome 100D | -0.02250 / -0.01199 / 0.00081 |
| Spectra 640 | -0.00108 / -0.00066 / 0.00000 |
| FP4 Plus | 0.00000 / 0.00000 / 0.00000 |
| 800T | 0.14926 / 0.05225 / -0.03533 |
| 50D | 0.14262 / 0.03892 / -0.03945 |
| 400D | 0.10323 / 0.04126 / -0.00231 |
| LomoChrome Purple | 0.02871 / 0.01088 / -0.00155 |
| Delta 100 | 0.00230 / 0.00230 / 0.00230 |
| Delta 400 | 0.00870 / 0.00870 / 0.00870 |
| Pan F Plus | 0.00000 / 0.00000 / 0.00000 |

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
| Portra 160 / scan | 512 | 0.000009 | 0.000067 | Met |
| Portra 160 / paper | 431 | 0.000007 | 0.000018 | Met |
| Portra 800 / scan | 512 | 0.000011 | 0.000036 | Met |
| Portra 800 / paper | 439 | 0.000006 | 0.000019 | Met |
| Gold 200 / scan | 512 | 0.000010 | 0.000043 | Met |
| Gold 200 / paper | 451 | 0.000006 | 0.000010 | Met |
| Ektar 100 / scan | 512 | 0.000012 | 0.000036 | Met |
| Ektar 100 / paper | 413 | 0.000007 | 0.000018 | Met |
| UltraMax 400 / scan | 512 | 0.000007 | 0.000029 | Met |
| UltraMax 400 / paper | 450 | 0.000007 | 0.000016 | Met |
| VISION3 200T / scan | 512 | 0.000012 | 0.000059 | Met |
| VISION3 200T / paper | 336 | 0.000007 | 0.000016 | Met |
| VISION3 250D / scan | 512 | 0.000011 | 0.000030 | Met |
| VISION3 250D / paper | 369 | 0.000006 | 0.000014 | Met |
| Verita 200D / scan | 512 | 0.000008 | 0.000035 | Met |
| Verita 200D / paper | 354 | 0.000006 | 0.000024 | Met |
| C200 / scan | 512 | 0.000009 | 0.000038 | Met |
| C200 / paper | 409 | 0.000006 | 0.000021 | Met |
| Pro 400H / scan | 512 | 0.000008 | 0.000027 | Met |
| Pro 400H / paper | 410 | 0.000006 | 0.000015 | Met |
| Superia X-TRA 400 / scan | 512 | 0.000007 | 0.000028 | Met |
| Superia X-TRA 400 / paper | 402 | 0.000006 | 0.000016 | Met |
| Provia 100F / scan | 512 | 0.000006 | 0.000031 | Met |
| Provia 100F / paper | 512 | 0.000005 | 0.000017 | Met |
| Velvia 100 / scan | 512 | 0.000007 | 0.000042 | Met |
| Velvia 100 / paper | 512 | 0.000005 | 0.000009 | Met |
| Ektachrome E100 / scan | 512 | 0.000006 | 0.000058 | Met |
| Ektachrome E100 / paper | 512 | 0.000005 | 0.000016 | Met |
| Kodachrome 64 / scan | 512 | 0.000007 | 0.000031 | Met |
| Kodachrome 64 / paper | 512 | 0.000004 | 0.000017 | Met |
| Tri-X 400 / scan | 512 | 0.000002 | 0.000017 | Met |
| Tri-X 400 / paper | 512 | 0.000001 | 0.000015 | Met |
| Double-X 5222 / scan | 512 | 0.000000 | 0.000016 | Met |
| Double-X 5222 / paper | 512 | 0.000002 | 0.000013 | Met |
| Vista 100 / scan | 512 | 0.000011 | 0.000033 | Met |
| Vista 100 / paper | 390 | 0.000007 | 0.000020 | Met |
| Eterna 500 / scan | 512 | 0.000006 | 0.000034 | Met |
| Eterna 500 / paper | 321 | 0.000007 | 0.000025 | Met |
| Eterna Vivid 500 / scan | 512 | 0.000009 | 0.000037 | Met |
| Eterna Vivid 500 / paper | 279 | 0.000009 | 0.000036 | Met |
| Natura 1600 / scan | 512 | 0.000008 | 0.000045 | Met |
| Natura 1600 / paper | 418 | 0.000006 | 0.000013 | Met |
| Pro 160C / scan | 512 | 0.000011 | 0.000042 | Met |
| Pro 160C / paper | 405 | 0.000007 | 0.000014 | Met |
| Pro 160S / scan | 512 | 0.000011 | 0.000050 | Met |
| Pro 160S / paper | 432 | 0.000006 | 0.000015 | Met |
| Superia Reala 100 / scan | 512 | 0.000010 | 0.000029 | Met |
| Superia Reala 100 / paper | 407 | 0.000007 | 0.000021 | Met |
| Eastman 5247 / scan | 512 | 0.000006 | 0.000045 | Met |
| Eastman 5247 / paper | 180 | 0.000007 | 0.000014 | Met |
| Eastman 5247 II / scan | 512 | 0.000012 | 0.000041 | Met |
| Eastman 5247 II / paper | 330 | 0.000008 | 0.000019 | Met |
| Eastman 5248 / scan | 512 | 0.000006 | 0.000040 | Met |
| Eastman 5248 / paper | 224 | 0.000006 | 0.000019 | Met |
| Eastman 5250 / scan | 512 | 0.000010 | 0.000041 | Met |
| Eastman 5250 / paper | 254 | 0.000009 | 0.000017 | Met |
| Vision 320T / scan | 512 | 0.000010 | 0.000044 | Met |
| Vision 320T / paper | 396 | 0.000008 | 0.000017 | Met |
| Eastman 5293 / scan | 512 | 0.000008 | 0.000032 | Met |
| Eastman 5293 / paper | 322 | 0.000006 | 0.000023 | Met |
| EXR 100T 5248 / scan | 512 | 0.000010 | 0.000028 | Met |
| EXR 100T 5248 / paper | 301 | 0.000007 | 0.000019 | Met |
| Aerocolor IV 2460 / scan | 512 | 0.000010 | 0.000053 | Met |
| Aerocolor IV 2460 / paper | 381 | 0.000006 | 0.000022 | Met |
| Vericolor III / scan | 512 | 0.000009 | 0.000038 | Met |
| Vericolor III / paper | 410 | 0.000005 | 0.000016 | Met |
| FP-100C / scan | 512 | 0.000007 | 0.000028 | Met |
| FP-100C / paper | 512 | 0.000004 | 0.000022 | Met |
| Instax Color / scan | 512 | 0.000003 | 0.000019 | Met |
| Instax Color / paper | 512 | 0.000003 | 0.000008 | Met |
| Velvia 50 / scan | 510 | 0.000010 | 0.000076 | Met |
| Velvia 50 / paper | 512 | 0.000005 | 0.000016 | Met |
| Aerochrome III / scan | 512 | 0.000003 | 0.000031 | Met |
| Aerochrome III / paper | 512 | 0.000004 | 0.000023 | Met |
| Ektachrome 100D / scan | 511 | 0.000008 | 0.000024 | Met |
| Ektachrome 100D / paper | 512 | 0.000005 | 0.000017 | Met |
| Spectra 640 / scan | 512 | 0.000005 | 0.000040 | Met |
| Spectra 640 / paper | 512 | 0.000004 | 0.000015 | Met |
| FP4 Plus / scan | 512 | 0.000002 | 0.000019 | Met |
| FP4 Plus / paper | 512 | 0.000003 | 0.000013 | Met |
| 800T / scan | 512 | 0.000010 | 0.000058 | Met |
| 800T / paper | 512 | 0.000008 | 0.000032 | Met |
| 50D / scan | 487 | 0.000011 | 0.000056 | Met |
| 50D / paper | 512 | 0.000008 | 0.000020 | Met |
| 400D / scan | 512 | 0.000008 | 0.000040 | Met |
| 400D / paper | 323 | 0.000008 | 0.000019 | Met |
| LomoChrome Purple / scan | 512 | 0.000011 | 0.000059 | Met |
| LomoChrome Purple / paper | 451 | 0.000007 | 0.000025 | Met |
| Delta 100 / scan | 512 | 0.000002 | 0.000020 | Met |
| Delta 100 / paper | 512 | 0.000004 | 0.000013 | Met |
| Delta 400 / scan | 512 | 0.000000 | 0.000017 | Met |
| Delta 400 / paper | 512 | 0.000002 | 0.000017 | Met |
| Pan F Plus / scan | 512 | 0.000002 | 0.000018 | Met |
| Pan F Plus / paper | 512 | 0.000003 | 0.000010 | Met |

Each path renders the same 512-patch linear RGB cube with grain disabled, 24 × 24 samples per patch and 6 µm pitch. The comparison uses unclipped patch centres where the CPU reference is in sRGB gamut. Colour converts linear sRGB to CIELAB under D65 for CIEDE2000. Selecting CUDA explicitly prevents a silent CPU fallback. This measures implementation agreement only. Both backends share the fitted profiles and model.

## Preview and export on Windows

Windows 11 · 16 logical processors · 31.1 GiB usable RAM · NVIDIA GeForce RTX 5070 Laptop GPU, driver 621.47.

| Source (px) | Backend | Original (s) | Open (s) | Edit (s) | JPEG (s) | Peak RSS (MiB) | Total VRAM, base → peak (MiB) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 4242 × 2828 | CUDA | 0.097 | 0.136 | 0.035 | 0.334 | 837 | 1947 → 2412 |
| 6000 × 4000 | CUDA | 0.150 | 0.189 | 0.033 | 0.576 | 1293 | 1939 → 2414 |
| 8484 × 5656 | CUDA | 0.202 | 0.241 | 0.032 | 1.211 | 2218 | 1938 → 2433 |

**Full-resolution development alone at 12 MP** took CPU 11.194 s and CUDA 0.252 s (44.5× speedup). The two backends use the same decoded frame, meter reading and grain seed. A small crop warms up the chosen backend before timing.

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
