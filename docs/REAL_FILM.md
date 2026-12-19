# Does a reference match carry over to a different photograph?

We tested Silvercellar’s browser matcher on three scenes photographed digitally and on one roll of Kodak Gold 200. A recipe learned from one scene lowered mean color error on both other scenes under the primary scan inversion. **The full match beat the exposure-only adjustment in three of six transfers.** The difference between the means was just 0.08 ΔE₀₀. A change in how the negatives were inverted reversed two comparisons.

These three scenes support a practical test. Try a matched recipe beside the stock with just its exposure adjustment, especially when the light or subject changes. They leave open how well the fitted color response travels between scenes.

## Results

Smaller mean CIEDE2000 (ΔE₀₀) values indicate closer agreement with the chosen positive rendering of the real scan. Each row gives the same destination photograph, grain seed, metering and registered comparison area to every method. The reference scene never serves as its own test.

| Learn from | Apply to | Default Gold | Exposure only | Recipe without residual fit | Full recipe | Full recipe 95th percentile |
|---|---|---:|---:|---:|---:|---:|
| Sunflowers | Barn | 12.67 | 11.39 | 11.62 | 11.62 | 36.86 |
| Gladiolus | Barn | 12.67 | 11.55 | 12.42 | 11.49 | 39.15 |
| Barn | Sunflowers | 12.30 | 10.68 | 10.19 | 9.82 | 28.60 |
| Gladiolus | Sunflowers | 12.30 | 10.68 | 11.57 | 11.36 | 30.59 |
| Barn | Gladiolus | 16.21 | 13.81 | 13.69 | 12.58 | 41.00 |
| Sunflowers | Gladiolus | 16.21 | 14.27 | 15.04 | 15.04 | 42.52 |
| **Mean across transfers** | | **13.73** | **12.06** | **12.42** | **11.98** | |

The three fitted recipes all reduced exposure, by 0.39 to 0.65 EV. The barn and gladiolus recipes retained fitted color residuals. The sunflower recipe used conventional controls. The exposure-only check retains the exact offset of the selected recipe. Removing the residual keeps its other adjustments. Neither control reruns the optimizer.

The full recipe’s mean error on the **training** scenes was 10.95. On the six transfers, its change from stock ranged from −3.63 to −0.94. Averaging over complete, non-overlapping 24 × 24 pixel blocks in linear light before scoring gave 11.93 for stock, 10.28 for exposure alone and 10.26 for the full match. This check reduces sensitivity to grain and small registration errors. Large residuals remain, particularly around depth changes and displaced petals.

### Earlier run

The [earlier report](https://github.com/AhanBhatt/Silvercellar/blob/c8485b5/docs/REAL_FILM.md) recorded a mean of 12.20 for the full match and 12.06 for exposure alone on the same transfers. The updated browser matcher checks for displaced highlights and compares color across lightness bands. It puts more weight on dark samples when fitting a residual between unaligned frames. [Earlier numerical results](https://github.com/AhanBhatt/Silvercellar/blob/c8485b5/web/tests/holdout.json) remain available. These repeated tests on three scenes provide limited evidence of a difference between methods.

## How the comparison works

1. The [input preparation](../web/tests/holdout.py) verifies the archive and every extracted RAW against it. It uses [the existing LED scan reader](../validation/advisor_pairs.py) for black subtraction, clear-film falloff, frame-border normalization, optical density, crop and orientation. Each negative sets **its own** channel endpoints at the 2nd and 99.8th density percentiles. A two-decade curve, a luminance adjustment and a soft shoulder yield the positive. No digital photograph informs this inversion. Using the barn endpoints on all three frames would let a held-out barn affect the training reference.
2. Digital originals pass through Silvercellar’s desktop RAW reader. The browser receives unregistered 8-bit sRGB PNGs with an 840-pixel long side. A [local harness](../web/tests/holdout.cjs) adds exports to the loaded module in memory so it can call the [production browser matcher](../web/ui/tools.js) without modifying its calculations. Each fresh browser context sees one digital photograph and its own scan. The matcher used its unaligned comparison on all three pairs.
3. Gold 200, 35 mm, neutral scanner, print, chemical development, grain, halation and diffusion stay fixed. Quick search can adjust exposure, white balance, balance, contrast and the optional color residual. We freeze the first of the three ranked recipes. For each test, [WebGPU](../web/engine/index.js) renders the digital input with its own meter reading and grain seed 4,100 plus the destination frame number. The test context receives the recipes and digital file only.
4. After rendering, [registration](../silvercellar/advisor_profile.py) aligns each positive scan to its digital original. It never aligns to a candidate simulation. Scoring uses only the valid overlap, converting linear sRGB to D65 CIELAB for [CIEDE2000](../validation/measure.py). Each transfer contributes one mean to the summary. A large overlap gives no extra weight to a scene.

| Scene | Frame | Registration inliers | Overlap | Grayscale correlation |
|---|---:|---:|---:|---:|
| Barn | 13 | 847 | 75.2% | 0.79 |
| Sunflowers | 17 | 165 | 95.0% | 0.59 |
| Gladiolus | 18 | 18 | 86.9% | 0.75 |

## Sensitivity to scan inversion

After examining the initial results, we added the exposure-only control and repeated scoring with each **training** scan’s channel endpoints applied to the destination scan. The destination keeps its own luminance adjustment. The recipes and rendered pixels stay fixed. Registration runs again on each new positive, so the overlap can also change.

| Reference → destination | Default Gold | Full recipe |
|---|---:|---:|
| Sunflowers → Barn | 16.84 | 12.84 |
| Gladiolus → Barn | 14.45 | 11.18 |
| Barn → Sunflowers | 11.09 | 13.30 |
| Gladiolus → Sunflowers | 11.21 | 12.19 |
| Barn → Gladiolus | 14.97 | 13.50 |
| Sunflowers → Gladiolus | — | Registration rejected |

Three comparisons improved and two worsened. One failed the registration threshold and is excluded from both means. Among the five accepted comparisons, the stock mean was 13.71 and the full recipe mean was 12.60. Both transfers onto the sunflower scene worsened. The [earlier desktop calibration experiment](advisor.md#external-check) used a different split, inversion and metric.

**Limits.** One photographer, roll, digital camera and scanning setup produced all three scenes. These six directed transfers reuse the same captures. They cannot support a population confidence interval or a claim of accuracy across stocks. The photographs were handheld. Parallax, depth of field, exposure, movement, LED spectra and our choice of inversion can all affect the error. The test addresses rendered scan appearance at a reduced size. It cannot isolate intrinsic film response, scanner accuracy or microscopic grain statistics. The Gold stock was supplied to the matcher, so this test says nothing about stock identification.

## Reproduce

[DhaliwalX’s Gold 200 dataset](https://github.com/DhaliwalX/gold200-dataset) pairs Sony A7C II captures with three LED exposures of each negative. The photographs are licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The process above inverts, resizes, registers and simulates the images locally. Keep the attribution, change description and same license when redistributing derived images. Only code and [numerical results](../web/tests/holdout.json) are included here.

Run in the project environment with the validation dependencies, WASI SDK, Edge with WebGPU, Node and `playwright-core`. The first run downloads approximately 555 MB. The harness uses a local loopback server, and all photographs stay in the ignored `.cache` directory.

```powershell
python scripts/build_web.py
python -m web.tests.holdout --fetch --out .cache/local-holdout.json
python -m web.tests.holdout --verify
```

The JSON records the input and code hashes, film table hash, complete recipes, browser version, every comparison and rejected registrations. Verification repeats the experiment, checks the accepted comparisons and compares mean errors with the stored run to 0.005 ΔE₀₀. This is a numerical regression tolerance. Browser resampling, graphics drivers and changes to feature registration may produce differences on other systems.
