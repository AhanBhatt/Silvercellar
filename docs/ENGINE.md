# Silvercellar rendering model

This chapter describes the original four calibration profiles and their two creative variants. See the [stock library](STOCKS.md) for additional profiles, the [process guide](PROCESS.md) for extended optics and chemistry, and [OpenCL](OPENCL.md) for other GPU backends.

Silvercellar develops existing photographs. Its negative has a measured density target. Its scan is a viewing interpretation. The [validation report](measurements.md) gives the numerical results and points out where manufacturer data is incomplete.

![Light, transmission, red dye clouds and the 2383 print](gallery/process.png)

## From photograph to film

The engine receives extended linear sRGB at 32 bits per channel. Negative components can encode colors outside the nominal sRGB primaries. Values over one retain scene highlights. The chromaticity lookup accepts normalized red and green fractions from −⅓ to 4/3 and clamps at its outermost samples. The camera model infers spectra, since many distinct spectra produce the same RGB triplet. Prior clipping, JPEG tone mapping, white balance, sharpening and noise reduction cannot be undone.

One meter reading uses median and 99.2nd-percentile linear luminance on a subsample. It weights grey at 30% and highlights at 70% in stops. For a dark median it caps automatic lift at 0.52 stop. Blank frames use zero compensation. The same reading applies to every contact-sheet look, strip exposure and tile. White balance scales red by 2^(0.60 × setting) and blue by its reciprocal before spectral projection. Exposure multiplies layer energy by 2^EV. Both creative variants multiply it by a further 500/640, or −0.3561 stop.

[Spectral model and profiles by Andrea Volpato](https://github.com/andreavolpato/spektrafilm/tree/3bb2c2d2801ff68b92019cf1dbcbb133d60832bc) underpin the color stocks. The pinned revision provides the profile constructor as `init_params`. The adapter `create_params` in [bake_engine.py](../scripts/bake_engine.py) digests its settings, disables upstream grain, spatial effects and global corrections, and selects linear sRGB input and output. The 5219 profile uses a 3200 K blackbody. This replaces the upstream generic incandescent lamp while retaining each channel’s neutral exposure at the reference grey. Both daylight profiles use D55.

The builder calls the upstream filming stage on a 201 × 201 chromaticity grid, including the Hanatos spectral projection, CAT16 adaptation, sensitivity windows and layer integration. At runtime the native code scales a bilinear interpolation by the pixel’s total radiance. HP5 uses Mallett 2019 upsampling with the digitized panchromatic spectrogram, one silver layer and a monotone shape-preserving curve through the calibration rows. Relative exposure 2.0 is the grey anchor. Developer conditions follow ILFORD’s page 5 example of ILFOTEC HC 1+31 at 20 °C for 6½ minutes with intermittent agitation.

## Light spread and development

Each color layer receives a normalized mixture of a narrow and broad Gaussian before exposure reaches the nonlinear characteristic curves. The model reduces wavelength dependence to three spectral bands. A separate backing return uses a standard relative strength of 0.015 / 0.005 / 0 with a 50 µm spread for cine film or 65 µm for Portra. The 640T variants increase that to 0.28 / 0.059 / 0.007 and add a warm second reflection from highlights above 1.85 times the nominal middle exposure. The radius of that return varies across the three bands from 103 to 65 µm. HP5 uses a neutral return.

At each location a first estimate of developed density releases inhibitor according to the spektrafilm donor-to-receiver matrix. The spatially diffused inhibition is subtracted in log exposure, then a second set of curves converts this corrected exposure to dye density. The second set accounts for the effect of the inhibitors on uniform fields. The profile builder fits light spread and inhibitor diffusion together to the training MTF samples using the linearized response around grey.

| Stock | Core σ in µm | Broad σ in µm | Broad fraction | Inhibitor σ in µm |
|---|---|---|---|---|
| 5219 | 2.30 / 3.02 / 3.52 | 8.01 / 11.47 / 12.85 | 0.481 / 0.490 / 0.621 | 14.65 |
| 5203 | 3.97 / 3.89 / 3.17 | 9.46 / 12.48 / 13.74 | 0.650 / 0.537 / 0.655 | 13.42 |
| Portra | 2.90 / 2.68 / 2.43 | 10.02 / 11.45 / 13.54 | 0.607 / 0.504 / 0.513 | 16.83 |
| HP5, inferred | 3 | 8 | 0.35 | none |

Push/pull is an approximation outside the standard processing condition. For control value p, the estimated developed density is (D + 0.035p) × (1 + 0.105p) + 0.008 max(p, 0), with a floor of −0.02 in dye density above base. Grain amplitude changes by a factor 1 + 0.15p. This gives separate control of density, slope, chemical fog and granularity without changing camera exposure. The coefficients are creative assumptions. The optional process controls apply separate estimated adjustments. Time, temperature, replenishment and bath chemistry cannot be inferred from an image alone.

## Grain and the microscope

[Newson, Faraj, Galerne and Delon (2017)](https://www.ipol.im/pub/art/2017/192/) motivate a continuous grain field. Silvercellar uses stratified random locations and marked, compact dye clouds in place of opaque disk unions. Each film cell, frame seed and layer selects a repeatable center, radius and development threshold. Layer density controls the probability of developing the cell, clamped to 0.12–0.87. Subtracting the expected event and dividing by its standard deviation keeps the latent residual centered with unit variance. A normalized quadratic kernel spreads the event. The native scanner integrates each axis analytically over its rectangular sample. Under changing exposure the sample center approximates the local density within that aperture.

The nominal 5219, 5203, Portra and HP5 cell pitches are 3.65, 2.45, 3.0 and 2.6 µm. The radius varies from 1.03 to 1.89 cell pitches. These are effective clusters. The model cannot establish the number, morphology or sizes of real crystals. Each dye residual includes 0.96 of its own field and 0.28 of its neighboring layer’s field. The VISION3 calibration interpolates measured density-dependent RMS and propagates the diagonal variance through the local Status M Jacobian. A 45 µm scale factor approximates the square root of the area of the 48 µm test disc with a finite-cloud edge correction. Portra and HP5 use estimated variance curves. The [measurements](measurements.md) include an independent aperture integration over simulated flat fields.

For 35 mm the entire photograph fits inside 36 × 24 mm, rotated for a portrait. A non-3:2 photograph leaves part of the gate unused. For 6×6 the center square fills 56 × 56 mm. Coordinates stay absolute within the exposed image. A microscope window receives the source neighborhood and analytically samples the grain field at the requested spacing. At high magnification the underlying photographic exposure is interpolated between source samples. The grain field remains continuous. For coarse preview pixels spanning at least 12 grain cells, stratified quadrature subsamples the same addresses and normalizes the variance. Full scans and microscope samples integrate all intersecting cells unless the aperture exceeds 1 mm. Preview resampling can change local exposure and fine grain. The [tests](../tests/test_engine.py) verify exact tile and window correspondence at equal pitch and compare an eightfold microscope integration to native density in a flat field.

## Transmission, scanning and paper

The builder fits dye gains and a spectral base correction against only the calibration wedge. Gains and offsets act on the three input dye concentrations before multiplication by the spectral dye basis. The offsets become a correction to the base, which is subsequently added once. Missing spectral endpoints use the nearest available sample. All wavelength integrals run from 380 to 780 nm in 5 nm steps.

| Stock | Gain R / G / B | Offset R / G / B | Neutral enlarger M / Y |
|---|---|---|---|
| 5219 | 0.9199 / 0.9949 / 0.9753 | −0.0027 / −0.0208 / −0.0032 | 40.91 / 51.79 |
| 5203 | 0.9353 / 1.0529 / 0.9792 | 0.0232 / −0.0012 / 0.0325 | 43.59 / 53.24 |
| Portra | 0.9653 / 0.9617 / 1.0239 | 0.0101 / −0.0170 / 0.0490 | 56.35 / 45.22 |

The three 53³ transfer tables integrate spectral transmittance T(λ) = 10^(−D(λ)) over dye concentrations from −0.15 to 2.45. The build uses double precision, stores the tables in half precision and expands them to float32 for trilinear sampling. Extreme concentrations saturate at the table boundaries.

- The negative lightbox uses [D65](https://cie.co.at/datatable/cie-standard-illuminant-d65), the [CIE 1931 2° observer](https://cie.co.at/datatable/cie-1931-colour-matching-functions-2-degree-observer) and Colour’s XYZ-to-sRGB matrix.
- The direct positive integrates the [Status M responses](https://law.resource.org/pub/us/cfr/ibr/001/aimm.it2.18.1996.pdf#page=17) and maps the resulting density around the stock’s grey point with per-channel gamma and a soft highlight shoulder. A scan-stage chroma filter reduces independent dye noise while retaining a common component. The validation mode bypasses this filter and the entire viewing curve.
- The paper route calls the spektrafilm printing and scanning stages during profile construction. The enlarger uses a 3400 K source through KG3 and neutral dichroic filtration. It exposes Kodak 2383 for the two cine negatives or Portra Endura for Portrait. At runtime the mean density receives additional approximated optical softness, with projected σ around 4 µm. HP5 has an estimated monochrome paper contrast multiplier of 1.33. No measured monochrome paper response is implied.
- The 640T variants adjust shadows and highlights. Chrome further cools shadows and steepens the response. Scan contrast pivots at 0.18. Balance applies reciprocal red and blue gains after processing. None of these viewing steps changes the measured negative.

## Computational limits

A common C++ source implements CPU threads and CUDA kernels. The optional CUDA library contains native SM 120 code and virtual compute 7.5 code for compatible drivers. Unsupported devices use the CPU path. No CUDA SDK is needed after packaging. The output plane resides in host memory. Overlapping tiles start at 2048 pixels per side. The engine backs off by bisecting tiles after memory failure, with CPU fallback in automatic mode. This cannot recover a failure to allocate the original input or full output plane. Gaussian kernels cover roughly three standard deviations, capped at 128 source pixels per direction. This truncates wide halos for source sampling near or below 1 µm. Camera correction, grain and scanning run on the chosen device. Decode, downscaling, metering and encoding use the CPU.

## Checks against the numerical reference

The [reference check](../scripts/check_reference.py) runs the calibrated profiles through spektrafilm’s `simulate` API in double precision. The same 2,197 linear sRGB patches per stock go through the CUDA paper path. It uses a 13³ grid with channel levels evenly spaced from 0.025 to 0.98 before raising to 2.2. Both paths use zero metering compensation, standard processing, no grain and no halation. A 1 mm simulation pixel makes the finite blur kernels effectively point samples. Both paths use the identical calibrated spectral profiles and enlarger filters. All reference outputs were in gamut. Colour computes CIEDE2000 from D65 Lab.

| Film and positive stock | Mean ΔE00 | 95th percentile | Maximum |
|---|---|---|---|
| 5219 and 2383 | 0.0634 | 0.1348 | 0.3635 |
| 5203 and 2383 | 0.0635 | 0.1330 | 0.3025 |
| Portra 400 and Portra Endura | 0.0550 | 0.1125 | 0.2726 |

The [recorded scores](reference.json) meet the requested p95 below 1 for this test. They measure numerical agreement of the accelerated approximation to the calibrated reference. Distinct viewing curves, real-world spectral ambiguity, grain morphology and physical print accuracy fall outside this check. The [separate CPU and CUDA comparison](measurements.md) tests the production scan path.

On the RTX 5070 Laptop GPU, the [bottleneck test](../scripts/profile_engine.py) times the bundled 2.16 MP Hansaplatz photograph with Night 640T. Each cell reports median milliseconds for three full renders after a warm-up. It includes tiling and device transfers, excluding load, metering and file writing.

| Backend | Grain off | Grain on |
|---|---|---|
| 16-thread host, up to 14 render threads | 180.92 | 2271.96 |
| CUDA | 8.80 | 20.20 |

The grain stage accounts for most CPU time on this photograph. The [recorded measurements](bottleneck.json) show a 112.5× speedup for a complete grain-enabled render. Timing changes with power limits and other work on the laptop. The larger-image export and memory tests are in the [main report](measurements.md).

## Reproducing the checks

With the locked development environment active, run these from the project root. Regenerating the tables is optional because the repository includes the derived numerical data. Upstream code stays in the development environment. The application reads the baked profiles without starting a Python scientific stack or contacting any server.

```powershell
python scripts/bake_engine.py
./scripts/build-engine.ps1
python -m pytest tests/test_engine.py
python scripts/check_reference.py
python scripts/profile_engine.py
```

Use Visual Studio Build Tools with the C++ desktop workload and Windows SDK. The measured build used MSVC 14.44 and CUDA Toolkit 13.2.1. The build script accepts `-CpuOnly` for machines without a CUDA toolkit. Keep the [profile changelog](../silvercellar/data/profiles/CHANGELOG.txt) and [original license](../silvercellar/data/licenses/SPEKTRAFILM_LICENSE.txt) with any copies of the derived profiles.
