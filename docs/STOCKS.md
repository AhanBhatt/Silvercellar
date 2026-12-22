# How Silvercellar models the film library

The 56 entries have stable numeric IDs. The first six retain their original tables, in the same order. The [catalog](../silvercellar/stocks.py) records the evidence label, ISO or working exposure index, process, discontinuation flag, numeric table, and provenance for every entry.

| Evidence in the browser | Count | What it means |
|---|---:|---|
| Fitted | 42 | Each has its own numerical exposure–density characterization and spectral response. This includes two fits to previously modeled profiles. |
| Estimated | 7 | Four have uncertain historical data. Three use a related cinema stock as an approximation. |
| Artistic | 7 | Four original 640T variants, one false-color adaptation, one infrared interpretation and Disposable. |

Open [the local film gallery](gallery/library.html) from the source or extracted Gallery ZIP to filter the proof photographs by maker, category and evidence. Select two frames for an A/B comparison. [Reproduction and viewing notes](gallery.md#compare-films)

## Recommended films

The library opens with **Original**, a view of your source photo that preserves your edits. The first recommended film, **[Aura 640T](#arc-and-aura-640t)**, is the default for new photographs. **[Chrome 640T](gallery/proofs/02-chrome.jpg)** (ID 1) is the default for the bundled Hansaplatz scene. Its cool shadows and steeper scan curve bring out reflections on glass and wet pavement. Try [Arc](#arc-and-aura-640t) around neon lights and [Disposable](#disposable) for a flash snapshot.

All 56 film IDs stay the same. Portrait 400 remains available at ID 4. Aura retains ID 54 and the internal key `ember` so recipes and catalogs saved under its earlier names, Equinox and Ember, open with the same film. The browser and Windows source share the same [guides](../silvercellar/film_guide.py).

## Motion camera rolls

Motion recommends ten [stock and camera format combinations](../silvercellar/motion_films.py). New clips start on **16mm · Eastman 7247**. This uses the EI 100 tungsten [5247 II / 7247 curve set](https://github.com/JanLohse/spectral_film_lut/blob/dd6b3ff2131c3c52ffabcc72196d71d73e717a2c/src/spectral_film_lut/data/negative_film/kodak_5247_II.py). [Kodak’s chronology](https://www.kodak.com/en/motion/page/chronology-of-film/) records 7247’s replacement in 1983. The library also has a much earlier EI 16 stock called 5247, with different data.

| Camera gate | Aperture in mm | Rolls | Fitted response IDs |
|---|---|---|---|
| Regular 16 mm | 10.26 × 7.49 | Eastman 7247 | `5247ii` |
| [Super 8](https://www.kodak.com/en/motion/page/super-8-films/) | 5.79 × 4.01 | Ektachrome 100D 7294, VISION3 50D 7203, 200T 7213, 500T 7219 | `100d`, `5203`, `5213`, `5219` |
| Super 16 | 12.42 × 7.44 | [VISION3 250D 7207](https://www.kodak.com/content/products-brochures/motion-picture/KODAK-VISION3-250D-5207-7207-technical-information.pdf), [Double-X 7222](https://www.kodak.com/en/motion/product/camera-films/eastman-double-x-black-white-5222-7222/) | `5207`, `5222` |
| 35 mm cinema, full four-perforation aperture | 24.90 × 18.70 | Eastman 5247 II, VISION3 50D 5203, 500T 5219 | `5247ii`, `5203`, `5219` |

The apertures come from [Kodak’s format chart, page 2](https://www.kodak.com/content/products-brochures/Film/Film-Format-Choices-Infographic.pdf#page=2) and [Canon’s 16 mm camera specification](https://global.canon/en/c-museum/product/cine265.html). Silvercellar shares the catalog’s existing response fit across gauges of the same emulsion. The ten combinations represent seven fitted profiles. There are no separate sensitometric measurements for each gauge.

Motion fits the entire source frame inside the aperture and calculates micrometers per pixel from the limiting dimension. A smaller aperture makes grain and halation cover a larger fraction of the image. Compare VISION3 500T on Super 8 and 35 mm at the same playhead position to see this while keeping the framing, exposure and grain seed fixed. [Try the Super 8 tutorial](TUTORIALS.md#develop-a-super-8-home-movie).

## Disposable

Try [daylight on water](gallery/proofs/56-disposable.jpg) or [lights on a city street](gallery/disposable-print.jpg). For close portraits in a dark room, flash during capture gives the face a bright edge against the background. A scan cannot relight an unlit subject or recover clipped detail.

This is a creative snapshot-camera interpretation using the existing Portra 800 response tables. The following values are artistic choices. They have no independent manufacturer calibration.

* The input gains 0.38 EV. A radial factor `1 / (1 + 0.44 r²)²` approximates lens falloff, where `r` is distance from the optical axis divided by the half-diagonal of the film frame. The center stays fixed through export tiling and zoom.
* A 17 µm blur combines in quadrature with the coating scatter. The halation gain is 1.6 times the base model. The dye field has 4.35 µm site spacing and 2.85 times the stock model's grain amplitude.
* The positive scan adds a soft olive floor and a cooler midrange. Red-dominant colors retain more saturation. The same curve handles daylight and low light.

<a id="arc-and-ember-640t"></a>
<a id="arc-and-equinox-640t"></a>

## Arc and Aura 640T

Both start with the 5219 tungsten negative tables. EI 640 is a creative working index. **Arc** (ID 53) gives intense lights a wide blue fringe, carries cyan into the midtones and lets the brightest cores approach white. **Aura** (ID 54) softens hard edges, spreads more red light into the surrounding shadows and rolls copper tones toward ivory. [Compare the prints](../README.md#two-films-after-dark).

The [renderer](../silvercellar/physical/renderer.cu) adds diffusion in quadrature with the stock's scatter widths. A narrow return acts on the layer exposures. A second, broader return acts only on exposure above 1.85 in internal linear units. Both precede the density curves. **Halation** controls both returns. The density fluctuations taper smoothly near the base over 0.19 density units in both the image and Strata.

| Artistic setting | Arc | Aura |
| --- | ---: | ---: |
| Site spacing (µm) | 4.65 | 4.05 |
| Additional diffusion σ (µm) | 16 | 34 |
| Narrow return σ (µm) | 92 | 83 |
| Bright return σ by R / G / B record (µm) | 195 / 395 / 520 | 295 / 180 / 125 |

Aura uses two readings of the full photograph to balance the positive scan. Both are artistic choices.

- **Mixed light.** In linear RGB we average `clamp((B − max(R, G) − 0.006) / (Y + 0.032), 0, 1)`, where Y is luminance. A smooth transition from 0.004 to 0.018 blends the copper night print into a scan that keeps the blue record visible in shadows and emphasizes the warmer return around bright lights. This gives a blue screen more influence than a few isolated blue pixels. A blue object can also influence the reading.
- **Broad illumination.** We divide linear luminance by 0.45, clamp each sample to the unit interval and average. A smooth transition from 0.29 to 0.605 blends the result into a cooler, lower-contrast daylight scan and reduces visible grain amplitude by up to 22%.

Every preview, tile and microscope window shares the full-frame readings. The negative, density, site identities and isolated layers keep their original values. Older Aura recipes can print differently in mixed light. The [synthetic lighting test](../web/tests/aura-mixed.cjs) checks screen color, a lamp, highlight spill and continuity at a four-tile corner. It checks the original 4:3 framing and a separately cropped 3:2 input.

The lamps, monitor and brighter interior used as visual references were photographed separately from the camera originals. They informed the look and cannot serve as independent validation. [PetaPixel's account of AaronFilm](https://petapixel.com/2026/12/15/this-film-loving-iphone-camera-app-simulates-14-7-billion-silver-halide-crystals/) describes Liminal's tungsten response and strong halation, and Impossible's hypothetical reversal of film properties. The [app listing](https://apps.apple.com/us/app/aaronfilm/id6834455803) describes RAW capture. We found no published response curves for these two looks. An already processed photograph can have a different white balance, tone curve and highlight detail. The comparisons guide artistic choices and cannot establish physical accuracy or an exact match.

## Where the numbers come from

- For the first six see [the renderer documentation](ENGINE.md) and [the original data notice](../silvercellar/data/profiles/CHANGELOG.txt). The Night and Chrome variants use 5219 stock.
- For 36 additional entries, Jan Lohse's [Spectral Film LUT data](https://github.com/JanLohse/spectral_film_lut/tree/dd6b3ff2131c3c52ffabcc72196d71d73e717a2c/src/spectral_film_lut/data) provide digitized film tables. See the source symbol for each in the [per-film report](../validation/stock_errors.csv). These include positive and negative Fuji stocks, Vista 100, Kodachrome, modern and historical motion-picture negatives and the six-minute curves for Tri-X and Double-X. These are secondary transcriptions. The early 5247, 5248 and 5250 data are uncertain. We also mark 5293 as estimated because its source speed and naming disagree. We use EI 200 for that stock and EI 800 for Instax.
- For Velvia 100 and Ektachrome E100 the H&D reference is a Status A projection through the [spektrafilm profiles](https://github.com/andreavolpato/spektrafilm/tree/3bb2c2d2801ff68b92019cf1dbcbb133d60832bc). We also use spektrafilm dye spectra for 13 matching stocks, explicitly mapped in [the builder](../scripts/bake_stocks.py). E100 and motion-picture Ektachrome 100D have separate data sources. Their inclusion does not establish that the coatings differ.
- Ilford [FP4 Plus](https://ilford.co.jp/photo/wp-content/uploads/2023/02/TDS_FP4PLUS.pdf), [Delta 100](https://ilford.co.jp/photo/wp-content/uploads/2023/02/TDS_DELTA100.pdf), [Delta 400](https://ilford.co.jp/photo/wp-content/uploads/2023/02/TDS_DELTA400.pdf) and [Pan F Plus](https://ilford.co.jp/photo/wp-content/uploads/2023/02/TDS_PANF_PLUS.pdf) use manufacturer technical sheets. The script traces the spectrogram on page 1 and the respective characteristic curves on pages 5, 4, 6 and 4. It measures line centers in the embedded bitmaps while excluding printed grid lines. The horizontal axes show relative exposure. We place nominal gray at 2.0, 2.5, 2.0 and 2.5 respectively. We approximate the normalized spectrogram ordinates as relative layer weights. The light source for these graphs was 2850 K.
- The [Polaroid Spectra data sheet](https://juneleung.github.io/filmdoc/polaroid/splatfds.pdf) provides vector outlines of normal-development reflection density, modulation transfer and spectral sensitivity on pages 2–4. We place nominal gray at −1.75 on the relative log exposure axis and assume Status A products and broad dye bands. The sheet does not establish those last three choices.
- The downloadable inputs have [pinned hashes](../scripts/stock_sources.json). See [the adaptation and license notice](../silvercellar/data/profiles/STOCKS_CHANGELOG.txt). The manufacturer PDFs stay in the authoring cache.

## From light to a scan

The builder reconstructs spectral exposure from linear RGB using the Mallett 2019 basis at 5 nm intervals from 380 through 780 nm, normalized on 18% gray under D55 or 3200 K. It converts log-lux-second axes using a gray reference of 12.5 divided by ISO. Fuji instant paper uses 6.25 divided by ISO to center its short reflective scale. Log base two axes are already relative. These are exposure conventions. A photograph with an unknown tone curve cannot determine the original scene illuminance.

Shape-preserving cubic interpolation fits each characteristic curve, clamping outside the published domain. For color, the script constructs effective dye axes from separated spectra when available. For stocks with a gray spectrum and a base spectrum it estimates the partition at 495 and 590 nm with overlapping bands. It iteratively corrects the base and dye quantities to reproduce the fitted densitometer curves through the spectral filters. We use Status M for negatives, Status A for positives and optical density for silver. The renderer evaluates pre-inhibition and final curves, allowing diffusion around edges while preserving neutral patches. Inhibitor strengths are estimates. Positive density decreases with exposure, and the scanner reads it directly.

The lightbox integrates D65 transmission against the standard observer. For negatives, neutral scanning normalizes the layer slopes and retains part of each film's overall contrast. On paper, the negative modulates an enlarger lamp and exposes either Kodak 2383 or Portra Endura print layers, balanced at gray. Positive film uses a gray-balanced projection blended with a channel separation estimate. Positive paper mode approximates reflection contrast, without claiming to reproduce a specific paper.

A two-Gaussian optical fit uses available MTF points. Some upstream entries share spatial data. A missing response uses an estimated core and tail. Grain variance follows published or upstream RMS curves where available, normalized to the source's scalar anchor if supplied. Some RMS traces are borrowed between stocks. Ilford, Spectra, Instax and the two spektrafilm-only fits use estimates. Spacing, coupler spread, cross-channel covariance, nonstandard processing and halo coefficients are approximate. The new stock validation below assesses the neutral response only. It cannot establish the optical model, hue accuracy, grain, the look of a particular scanner, or a match to a current batch.

## Creative and estimated adaptations

- Based on the [CineStill overview](https://cinestillfilm.com/blogs/news/cinestill-film-stock-primer) and [800T usage notes](https://cinestillfilm.com/blogs/news/cinestill-800t-in-your-toolbox), the 800T, 50D and 400D approximations start with 5219, 5203 and 5207. Each uses a separate characteristic slope, granularity, diffusion, exposure index and halation response. These are modeling choices. They imply no equivalence between manufacturers' coatings or C-41 and ECN-2.
- LomoChrome Purple remixes C200 exposure layers before development to interpret the [green-to-violet behavior](https://www.analog.cafe/r/lomography-lomochrome-purple-xr-film-review-hw0y). Its spectral response and C200 donor are artistic assumptions.
- Aerochrome III uses its own measured-response transcription with a yellow taking filter. The infrared channel is synthesized from visible green excess and brightness. Two surfaces with identical visible colors can have different infrared reflectance. We use the artistic label even though its H&D curve has numerical checks.

## Reproducing and interpreting the checks

In the [calibration environment](ENGINE.md), run the following from the project root. The builder also uses PyMuPDF. Only the first command needs authoring inputs and network access for missing cached sources. The app reads bundled tables offline.

```powershell
.venv/Scripts/python scripts/bake_stocks.py
.venv/Scripts/python scripts/validate_stocks.py
.venv/Scripts/python -m pytest -q tests/test_stocks.py
```

For each of 43 additional distinct source profiles the builder withholds every fifth interior density point, starting at the third sample, before fitting. The [checking script](../scripts/validate_stocks.py) sends gray patches at those exposures through the shipping CPU renderer with grain and halo disabled, then compares pre-scan density against the [withheld samples](../validation/stock_checks.csv). None of the four donor adaptations enter this check.

The 898 comparisons yield a mean absolute error of **0.00144 D**. Removing the 306 densely sampled spektrafilm reference points leaves 592 comparisons with mean **0.00212 D**, 95th percentile **0.00779 D**, and maximum **0.03237 D**. See the [individual results](../validation/stock_errors.csv) for sample counts and errors. These measure interpolation and implementation agreement with the input series. They share a chart or source model with the fit, so precision can exceed the accuracy of the underlying data. They provide no independent field or laboratory confirmation.
