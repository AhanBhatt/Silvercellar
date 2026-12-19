# Comparing renderers and real photographs

The measurements below come from one Windows 11 laptop with an RTX 5070 Laptop GPU, 8 GB of graphics memory, and 16 logical CPU threads. The [timing records](../validation/comparison.json), [Negs run](../validation/negs.json) and [quality measurements](../validation/quality.json) contain the individual observations. Use them to assess this particular image, machine and software combination. Each comparison measures differences between outputs. None of the competing renderers is a physical reference.

## Same photograph, same dimensions

![Portra 400 on Endura GPU and CPU timings, with separate scales](gallery/comparison.png)

All implementations used the same 1,800 × 1,200 Hansaplatz image from [Greg Zaal, Poly Haven](https://polyhaven.com/a/hansaplatz), CC0, converted to 16-bit sRGB PNG. For the three film engines the requested development was Portra 400 on Endura, a 36 mm frame, manual exposure at 0 EV, full image size, grain and halation enabled. The CPU reference used linear sRGB input and output, 53³ enlarger and scanner tables, default sublayer grain and print glare, and no scanner unsharp mask. Silvercellar used its neutral scanner. Negs used the corresponding stock and paper with its default scan settings. Grain models and seeds differ.

| Implementation | Backend | Warm median, ms | Mean ΔE00 from Silvercellar CUDA | p95 ΔE00 | Lightness SSIM |
|---|---|---:|---:|---:|---:|
| Silvercellar | CUDA | 21.3 | — | — | — |
| Silvercellar | CPU | 2,598.6 | — | — | — |
| [spektrafilm 0.3.4](https://github.com/andreavolpato/spektrafilm/tree/3bb2c2d2801ff68b92019cf1dbcbb133d60832bc) | CPU | 7,446.6 | 1.63 | 3.72 | 0.912 |
| [Negs 0.21.0](https://github.com/noahhaasis/negs/releases/tag/v0.21.0) | wgpu GPU | 38 | 2.11 | 3.94 | 0.933 |
| [G’MIC 4.1.1](https://gmic.eu/download.html), color-only control | CPU | 40 | 11.84 | 17.48 | 0.877 |

The G’MIC control uses its [Negative New Kodak Portra 400 Hald CLUT](https://gmic.eu/color_presets/negative_new_sample_9.html) at full strength. It lacks paper, grain, scatter and halation. Its timing covers only the color mapping command and belongs in a separate workload category. The other measurements cover each implementation’s pipeline, excluding file decoding, parameter setup, GUI and encoding. G’MIC and Negs use internal CLI timers with millisecond precision. The Python tools use wall-clock timers. Each discards one cold run. Silvercellar and spektrafilm here use three warm samples, G’MIC and Negs seven. The companion Negs run measured 20.0 ms for Silvercellar CUDA. Power state and background activity affect these short runs.

The quality check decodes the saved proofs in linear sRGB, clips to the display gamut, computes CIEDE2000 in D65 Lab and averages [structural similarity](https://ece.uwaterloo.ca/~z70wang/research/ssim/) over valid 11 × 11 Gaussian windows of normalized L* with σ = 1.5, K₁ = 0.01 and K₂ = 0.03. These statistics include grain mismatch. They do not measure preference.

## What transfers to real film

Three [Gold 200 pairs by DhaliwalX](https://github.com/DhaliwalX/gold200-dataset) are available under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). [Preparation and attribution](advisor.md#external-check) describe the changes to these photographs, including LED flat-field correction, channel inversion, orientation and positive exposure. Registration at an 840-pixel long edge additionally resizes and warps each scan. The comparison uses only the overlap. The two blind proofs share the same dark mask outside that region. Keep these modifications and attribution with any redistributed images under the same license.

| Frame | Overlap | Mean ΔE00 | p95 ΔE00 | Lightness SSIM |
|---|---:|---:|---:|---:|
| 13, barn | 75% | 13.14 | 43.45 | 0.583 |
| 17, sunflowers | 95% | 10.39 | 26.92 | 0.645 |
| 18, gladiolus | 87% | 14.65 | 43.98 | 0.699 |

These observations use the stock Gold 200 simulation with metering and grain, without fitting a personal profile. The differences are substantial. Viewpoint, timing, parallax, the unknown negative exposure and the chosen scan inversion all affect the result. The [personal-profile test](advisor.md#external-check) answers a separate question with training frames, a held-out capture, smooth samples and ΔE76. No controlled film chart, batch statistics or independent human ratings were available for this run.

## Additional physical diagnostics

- **Spectral reconstruction** uses the 24 [N. Ohta ColorChecker reflectance spectra supplied by Colour](https://colour.readthedocs.io/en/latest/generated/colour.SDS_COLOURCHECKERS.html), sampled at 5 nm from 380 to 780 nm. Under D55, one path integrates each reflected spectrum directly against the spektrafilm Portra layer sensitivities. A second path converts the spectra through the CIE 1931 observer and adapted sRGB into Silvercellar’s actual bilinear film-exposure table. Both normalize to a perfect diffuser per channel. Red, green and blue RMS differences are 0.134, 0.049 and 0.160 stop. One patch lies outside the sRGB cube. The shared sensitivity model limits independence. This tests RGB reconstruction against spectra, without claiming recovery of arbitrary spectra from RGB.
- **Color chart** uses those same 24 input triples in the two Portra print engines, with spatial effects suppressed and metering off. Mean ΔE00 is 0.69, p95 is 1.11. The script also generates a six-by-four card at `.cache/ohta-24.tif`. Original spectral tables stay in the locked development dependency.
- **Exposure and roll-off** use a neutral 18% wedge from −6 to +10 EV at half-stop intervals. With scatter isolated by 1 mm sampling and grain and halation off, Portrait 400 scan luminance rises by 0.139 linear units per stop at middle gray and 0.0135 at +6 EV. Two [checksum-pinned CC0 HDR panoramas](../scripts/photos.json) additionally exercise unclipped image data. The 8 × 8 area-reduced arrays preserve linear averages. Hansaplatz and Urban Street 02 both produced finite scans with peaks above 1.0 before display clipping.
- **Grain distribution and spatial frequency** use a 512 × 512 mid-gray field at 2 µm spacing and seed 41. The report includes signed residual quantiles, standard deviation, skewness, excess kurtosis and the radial power spectrum in 16 bands through 250 cycles/mm. Each band holds its fraction of the Hann-windowed, mean-subtracted Fourier power inside the Nyquist circle. Portrait 400 green density SD was 0.0485 D per 2 µm sample. The first four bands held 48.7% of radial power. This per-sample metric differs from a 48 µm aperture reading.
- **Halation** compares a 10 µm square source against its rendering with halation disabled, using annular density differences. Portrait 400 averaged +0.0074 D in red at 30–60 µm. See the [published density, MTF and 48 µm granularity checks](../validation/README.md) for the separate manufacturer comparisons, uncertainty and provenance. Fourier shape and halo profiles here are model diagnostics with no independent ground-truth curves.

## Reproduction

From the repository root use the complete locked development environment, including the pinned spektrafilm revision. The first commands acquire third-party validation tools and photographs. They are separate from the offline application. Cached external films, executable archives and rendered proofs stay under `.cache`.

```powershell
$py = ".venv\Scripts\python.exe"
& $py -m validation.advisor_pairs --fetch --prepare
& $py -m validation.negs --fetch
& $py -m validation.comparison --gmic --fetch
& $py -m validation.quality --full
& $py -m validation.measure
& $py -m pytest -q tests/test_advisor.py tests/test_advisor_ui.py tests/test_comparison.py
```

The quality script obtains the hash-verified EXRs if missing. Omit `--full` and use `--out .cache/local-quality.json` for chart and synthetic diagnostics alone. The acquisition scripts pin SHA-256 digests for the Gold archive, Negs portable package, G’MIC executable archive and preset. The full run requires the Windows x64 command-line builds. Pinning input data and random seeds helps reproduce conditions. Library thread scheduling, floating-point behavior, competing renderers’ random generators and machine load still vary.

## Blind viewing

After generating the proofs, run the next command. The viewer works entirely offline.

```powershell
.venv\Scripts\python -m validation.blind --gold
```

The six preference trials cover all pairs of four renderers for Hansaplatz. The optional `--gold` adds three identification trials asking which side shows a real film scan. Read the question on each trial. Use the wheel to zoom both frames, drag to pan, and click **Fit views** to reset. Select **Choose A**, **Choose B** or **Unsure / tie**. The application reveals renderer identities only after the final answer and saves the seed, file hashes and choices in `.cache/blind/session-<seed>.json`. Closing early discards incomplete responses.

To compare other images, supply at least two equal-sized renderings of the same scene. An observer should begin after the operator has prepared the session so command-line labels and file paths stay hidden.

```powershell
.venv\Scripts\python -m validation.blind --proof PrintA A.tif --proof PrintB B.tif --repeat 2
.venv\Scripts\python -m validation.blind --gold --seed 74219 --out .cache/replay.json
```

Trials and sides are independently randomized. Reuse the same seed, inputs, input order and repetition count to reconstruct a session. Repeated views of one picture are correlated. For an actual study, collect independent observers, varied scenes and fixed display conditions. Keep preference, identification and ties separate. Visible parallax or scan artifacts can reveal the physical capture. The software tests verify scoring and masking mechanics only.
