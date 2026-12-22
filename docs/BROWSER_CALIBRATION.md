# Calibrate a personal film profile

[Browser guide](BROWSER.md) · [Calibration code](../web/ui/calibrate.js) · [Browser tests](../web/tests/calibrate.cjs)

Photograph **at least two different scenes** digitally and on film. Keep the film, development and scanning process consistent. Reserve one independent scene for validation. Use **Add fitting pair** for each additional training scene, with its own digital photograph, positive scan and exposure offset. Silvercellar fits a shared correction before testing on the reserved scene. The profile describes your workflow. It cannot recover the emulsion’s spectral sensitivity.

## Fit a profile

1. Open the first digital photograph in the [browser darkroom](https://ahanbhatt.github.io/Silvercellar/) with negative inversion off. Select the base film, format and print or scanner settings.
2. Choose **… → Calibrate a profile** and add the **Matching positive scan**. Trim borders, match the crop and orientation, and include textured shadows and highlights.
3. Add the **Second digital photograph** and **Second positive scan** of the other scene. A second scan or exposure of the first scene cannot establish independent validation.
4. Under **Exposure brackets and color chart**, an optional **Additional bracket scan** reuses the first digital photograph. Enter each film exposure’s difference from its digital source from −8 to +8 EV in 0.05 steps. Enter +1 for one stop more exposure. Each fitting exposure gets equal weight.
5. For **Fit a tightly cropped 6 × 4 chart**, crop both fitting images to the 24 patches. Put the neutral row at the bottom, light to dark. Silvercellar checks the layout and samples patch centers. Validate on a different natural scene.
6. Select **Fit and validate**. Compare **Before**, **Fitted** and **Scan**. Inspect **Alignment and method**. **Save report** downloads the sample counts, geometry, exposure offsets and errors as JSON.

**Apply profile** and **Save profile** appear only when the second scene’s mean ΔE76 decreases. The portable `.silver` file carries the recipe and correction. Use **Load recipe** on another frame or **Remove fitted color response** to clear the correction. The receiving frame keeps its grain seed.

## How to read the result

- **Image preparation** uses local sRGB inputs, including [decoded RAW files](../web/raw/README.md), and linear floating-point renders. Previews must be at least 80 pixels on the short edge and are capped at 512 on the long edge. The test excludes local edits, grain, HDR headroom and prior corrections. The recipe retains grain and headroom settings.
- **Registration** uses a 72 × 72 grid. The search allows up to 7 grid cells of shift per axis, ±8.5% scale and approximately ±3° rotation. Natural pairs must exceed 0.72 luminance correlation, 0.32 gradient correlation and 72% grid overlap. The fit uses the 72% of matched locations with the weakest edges. Perspective, movement and parallax can still bias results. Duplicate checks cannot prove capture independence.
- **Fitting** follows the [Windows model](../silvercellar/advisor_profile.py). Four robust ridge-regression passes estimate ten terms per RGB channel. The renderer limits the additive correction to ±0.4 in linear RGB. Coefficients freeze before Silvercellar decodes the second pair.
- **Validation** compares both renders to the same scan samples in CIELAB under D65. Lower ΔE76 and CIEDE2000 indicate closer color. The 95th percentile describes the upper tail of the fitted errors. The 95% interval covers the mean reduction in ΔE76 across spatial blocks, using 500 paired bootstrap draws from an 8 × 8 grid. Blocks have equal weight, so this reduction can differ from the change in the overall sample mean. An interval containing zero warrants caution. It only describes variation within this scene.

## Reproduce the synthetic check

The [test](../web/tests/calibrate.cjs) adds `(0.18R + 0.004, −0.11G + 0.002, 0.12B + 0.004)` to Portrait 400 renders, using linear RGB inputs clipped to [0, 1] for the correction. It fits on [Hansaplatz](gallery.md) and checks 3,329 samples across 64 blocks on Urban Street. Both runs used Edge on Windows.

| Browser computation | Mean ΔE76 before → after | Mean CIEDE2000 before → after | 95% interval for block reduction in ΔE76 |
| --- | --- | --- | --- |
| WebGPU | 11.042 → 0.225 | 10.282 → 0.163 | 9.82–11.14 |
| WebAssembly, phone layout | 11.042 → 0.225 | 10.282 → 0.162 | 9.82–11.13 |

These synthetic targets check implementation consistency. Real-film accuracy and physical phone performance remain unverified.

Follow the [local server setup](BROWSER.md#reproduce) and install Playwright Core. In a second PowerShell terminal at the repository root, run the following. The optional first two commands add the 34 [Sharma, Wu and Dalal test pairs](https://hajim.rochester.edu/ece/sites/gsharma/ciede2000/) for the [CIEDE2000 formula](https://doi.org/10.1002/col.20070). All 34 agreed to within 0.00005.

~~~powershell
Invoke-WebRequest 'https://hajim.rochester.edu/ece/sites/gsharma/ciede2000/dataNprograms/ciede2000testdata.txt' -OutFile .cache/ciede2000.txt
$env:CIEDE2000_PAIRS = (Resolve-Path .cache/ciede2000.txt).Path
$env:NODE_PATH = (Resolve-Path .cache/web-qa/node_modules).Path
node web/tests/calibrate.cjs
node web/tests/calibrate.cjs --cpu
~~~

Look under `.cache/browser-calibration/desktop` and `.cache/browser-calibration/phone` for reports, screenshots and profiles.
