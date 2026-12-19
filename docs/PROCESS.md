# Studio optics, processing and print models

Silvercellar starts from extended linear sRGB. [The renderer](../silvercellar/engine.py) meters the input, fits it to the film gate and runs the following stages in order.

1. Repair small defects, adjust input highlights, apply exposure masks, simulate the lens, add any second exposure and diffuse the incident light.
2. Expose and develop the emulsion, then scan or print it. **Invert source negative** replaces this stage with a transmission estimate from the existing scan.
3. Protect skin colors, apply print masks, adjust the print, simulate a scanner, apply any [fitted color response](advisor.md) and expand output highlights.

The [core model](ENGINE.md) and [stock catalog](STOCKS.md) describe the calibrated film data. The controls below add physical approximations and creative effects. A stock’s density or MTF check does not validate a lens, bath, scanner or paper preset.

## Optics and exposure

[Optics](../silvercellar/optics.py) uses the [thin-lens construction](https://visionbook.mit.edu/lenses.html). At focal length *f*, focus distance *S*, object distance *Z* and f-number *N*, the geometric blur diameter at the film is `f² × |1 − S/Z| / [N × (S − f)]` in consistent length units. The renderer scales the radius by Defocus, converts it to pixels using the film-plane pitch and caps it at 15% of the shorter image dimension. Swirl or anamorphic squeeze alone enables a default defocus amount of 0.55.

A supplied map encodes relative proximity *p* in decoded linear RGB, averaged across channels. The distance is `S / max(0.05, 2p)`. White is near, linear 0.5 lies in focus and black lies at 20 times the focus distance. Without a map, subject saliency places the foreground subject near focus and a vertical gradient approximates the ground. Neither path reconstructs hidden detail.

The pupil uses 48 deterministic disk samples plus the center. Blade count shapes the opening, off-axis compression produces tangential blur, and inverse-depth weighting limits foreground bleed. The named lens presets estimate swirl, lateral color, field softness, vignetting, flare and ghosts. Distortion is a separate radial adjustment. The model uses Gaussian blur and tinted copies of bright regions. It has no measured prescription for an individual lens. Aperture changes blur and falloff while exposure stays separately adjustable.

[Darkroom preparation](../silvercellar/darkroom.py) applies input HDR gain before compressing individual channels above 0.18. It adds the resized second frame at `2^EV` gain and uniform pre-flash up to 0.018 linear units. Leaks, pressure marks, scratches and paper texture are seeded procedural patterns. [Diffusion](../silvercellar/scan.py) redirects up to 43% of the input into a 70/30 mixture of Gaussian spreads with σ of 30 and 115 µm. This filter precedes the film’s own scatter and backing reflection.

## Long exposures and processing

[ILFORD’s December 2023 technical sheet](https://www.ilfordphoto.com/wp/wp-content/uploads/2024/05/Reciprocity-Failure-Compensation-v2.pdf) gives corrected seconds as metered seconds raised to *P*. Silvercellar treats **Exposure · s** as the actual duration *t*. For *t* over one second it models the loss at fixed total incident exposure by subtracting `(1 − 1/P) × log₂(t)` stops. Shorter durations receive no correction. Changing this field alone does not add shutter exposure.

| Film | Exponent P | Basis |
|---|---:|---|
| Silver 400 (HP5 Plus) | 1.31 | ILFORD |
| FP4 Plus and Delta 100 | 1.26 | ILFORD |
| Pan F Plus | 1.33 | ILFORD |
| Delta 400 | 1.41 | ILFORD |
| Other catalog stocks | 1.20 | Generic estimate |

The code also reserves ILFORD’s 1.33 for Delta 3200, which has no current catalog entry. A single exponent cannot predict color-layer imbalance or changes of contrast at long exposures.

The remaining chemical controls are estimates at fixed development time. In [darkroom.py](../silvercellar/darkroom.py), each 10 °C rise doubles the assumed rate. Effective age is `years × 2^((storage °C − 20)/10)`. Each effective year costs 0.028 stop and adds 0.004 to the fog parameter, capped at four stops and 0.45 respectively. Fog raises grain amplitude and affects the low-density regions most. Developer activity is `(1 − 0.8 × exhaustion) × 2^(bath Δ°C/10)`. It shifts push/pull by `1.5 × log₂(activity)`, with the combined setting limited to ±3.

The [native renderer](../silvercellar/physical/renderer.cu) approximates cross-processing with different layer slopes and offsets. Bleach bypass adds a shared density component and reduces dye separation. Both skip monochrome stocks. These controls have no individual chemical assay or process-time calibration.

## Printing and scanning

For color negatives, **Photographic paper** selects Kodak Portra Endura and **Cinema print** selects Kodak 2383. **Standard** follows the main paper switch and the stock’s default print material. **Contact print** uses that material with reduced projected blur and unit texture magnification. **Slide projection** uses the direct positive with a small veiling-light term. Silver, reversal and inverted scans use estimated viewing adjustments for the two named print modes.

[The alternate print builder](../scripts/print_stocks.py) projects negative transmission through a TH-KG3 illuminant and print-layer sensitivities. [The printer function](../scripts/bake_stocks.py) interpolates print density curves and integrates transmission under D65, balancing the modeled gray patch toward 0.18. Each 53³ table stores half-precision RGB. [The data notice](../silvercellar/data/enlarger/NOTICE.txt) credits Andrea Volpato’s spektrafilm and Jan Lohse’s Spectral Film LUT. Derived tables carry CC BY-SA 4.0. The enlarger model scales a roughly 4 µm blur with aperture and magnification. Grade changes the tone exponent around 0.18. Print EV scales the resulting positive.

For **Invert source negative**, the 99.7th and 0.3rd channel percentiles estimate clear base and dense film. The code computes `log₁₀(base / sample)` and maps each channel’s estimated density span across 6.3 stops at unit contrast. Borders, clipping and dominant colors can bias these estimates. Dust repair uses local median residuals and [OpenCV inpainting](https://docs.opencv.org/4.x/df/d3d/tutorial_py_inpainting.html), which can also remove real fine detail.

The six [scanner presets](../silvercellar/scan.py) combine estimated optical spread, unsharp masking, channel gains, saturation, a contrast curve and a black offset. **Neutral** skips these adjustments. Noritsu and Frontier take the HS-1800 and SP-3000 as stylistic references. Coolscan and V850 refer to Nikon and Epson respectively. The presets have no device-specific ICC measurements. Output HDR gain smoothly scales all channels together between luminance 0.18 and 1.0. It cannot recover clipped detail.

## Masks and inspection

[Local masks](../silvercellar/masks.py) weight exposure in stops and saturation around linear luminance. Brush, gradient and radial coordinates are image-relative. Luminosity selects a band in square-root luminance. Subject uses the compact [U²-Net saliency model](https://github.com/xuebinqin/U-2-Net) at 320 × 320 with [bundled ONNX weights](../silvercellar/data/licenses/ThirdParty.txt). Sky uses color and edge tests on regions connected to the top of the frame. Skin uses a soft YCrCb color range. These selections can include similar colors elsewhere. Check the overlay before applying them.

Skin protection attenuates local edits and mixes source chromaticity into color positives at approximately the developed luminance. The histogram and RGB parade summarize display codes before monitor conversion. Clipping warnings inspect linear samples, marking channels at or below zero and at or above one. With soft proof enabled this check follows the 8-bit ICC preview transform. Disable proofing to inspect the unproofed range.
