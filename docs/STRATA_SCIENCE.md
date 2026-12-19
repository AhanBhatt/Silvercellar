# Strata · From emulsion to export

What would change in the photograph if one grain were absent? Strata can answer that question for a **simulated site**. A site has a persistent address, a development event and a contribution to optical density. Its shape and depth are estimates. Neither an RGB photograph nor a datasheet identifies the microscopic arrangement of a particular roll.

[Measurement record](../validation/strata.json) · [Experiment](../validation/strata.py) · [Numerical tests](../tests/test_strata_validation.py) · [Stock provenance](STOCKS.md)

## Does the microscope explain the photograph?

The strongest check goes through the actual export queue. It writes full-resolution, linear 32-bit float TIFFs, then reads back the saved pixels independently with tifffile. The images cover a generated exposure wedge with a hard edge, [Hansaplatz](../silvercellar/data/demos/Hansaplatz.jpg) and [Urban Street 02](../silvercellar/data/demos/Urban%20Street%2002.jpg). The recipes use 5219 on 8 mm, HP5 Plus on 16 mm and Portra 400 with photographic paper on 35 mm.

| Check | Samples | Largest absolute discrepancy |
|---|---:|---:|
| Native-pitch microscope windows vs TIFF | Nine 64 × 64 crops, 36,864 pixels | 0 linear RGB |
| Single-aperture inspection vs TIFF | Nine pixels at the corners and center | 0 linear RGB |
| Independent reconstruction from site records vs TIFF | Nine 8 × 8 crops, 576 pixels | < 3.23 × 10⁻⁷ linear RGB |
| Quadrature through individual 3D profiles vs analytic column density | 5,760 rays | < 1.30 × 10⁻⁶ D |
| Reconstructed aperture density vs native film | 52 windows at 16 × 12 samples | < 1.49 × 10⁻⁷ D |
| Reconstructed relative transmission vs native isolated layers | Those same windows | < 1.62 × 10⁻⁷ |

The TIFF crops touch the upper-left and lower-right boundaries and straddle the center. To reconstruct them, the experiment reads the **pre-grain** response and profile tables, obtains all contributing sites including overhanging ones, integrates their signed contributions in float64 and evaluates the appropriate scan curve or trilinear lookup. This calculation bypasses the native grain summation and final color transform. It still shares the film exposure model, tables and site generator. Mean absolute RGB error was **2.76 × 10⁻⁸**. Omitting the site contributions raised it to **0.00861**.

A separate regression removes exactly one developed site. The difference in its source pixel must agree with the inspector's channel densities and transmission factors. These describe the change in the negative. The appearance after printing, scanning, masks and display transforms can change nonlinearly. The three TIFF cases exercise the neutral scanner and default postprocessing. They do not cover every edit combination.

## What a site represents

- **Measured or fitted** — Spectral response, sensitometry and some spatial response enter through the [film renderer](ENGINE.md). Color profiles include derivatives of [Andrea Volpato's spektrafilm](https://github.com/andreavolpato/spektrafilm/tree/3bb2c2d2801ff68b92019cf1dbcbb133d60832bc) under [CC BY-SA 4.0](../silvercellar/data/profiles/CHANGELOG.txt). The [catalog](STOCKS.md) separately identifies secondary transcriptions, estimates and creative variants. These evidence labels apply to the film response. All site geometry is estimated.
- **Estimated** — One effective site per spatial cell per layer stands for a grain or cluster. The spacing, depth distribution, core dimensions, disorder, coupling, local probability law and optical footprint are model choices. As in [Newson et al. (2017)](https://www.ipol.im/pub/art/2017/192/), evaluating a continuous field allows changes of scale. This implementation uses stratified sites and additive density kernels. [Tani (1989)](https://physicstoday.aip.org/features/physics-of-the-photographic-latent-image) describes the smaller latent silver clusters involved in image formation. Strata samples development statistically and does not trace silver atoms or individual photons.
- **Illustrative** — Display colors, illumination, layer separation and visibility of unreacted sites help inspect the model. They have no role in the TIFF. The [density volume](../silvercellar/emulsion.py) and the visible core have different extents. A shaded surface illustrates the simulated material state.

### Layer order and scale

The film plane is measured in micrometers from the cropped upper-left corner. Depth increases toward the support. The model uses 0–6 µm for blue-sensitive sites, 6–12 µm for green and 12–18 µm for red. Monochrome uses one 6 µm layer. A published [Konica cross-section, p. 47](https://www.artacarta.com/DownLoads/Texts/Polaroid/Photography%20%26%20Imaging%20Fundamentals.pdf#page=47) gives roughly 20 µm for the entire emulsion on that example. Equal 6 µm layers are a modeling simplification. The model collapses fast and slow coatings, filters and interlayers. [Fujifilm Pro 400H, section 14](https://asset.fujifilm.com/www/ca/files/2025-06/b8bbe7c2d0dab05bc53a4160d0e1d7b7/films_pro-400h_datasheet_01.pdf#page=7) even describes a fourth color-sensitive layer.

[Kodak's ECN-2 process guide, pp. 5–6 of the PDF](https://www.kodak.com/content/products-brochures/Film/Processing-KODAK-Motion-Picture-Films-Module-7.pdf#page=5) describes the complementary dye records and concurrent silver development, followed by bleaching and fixing. Strata displays developed color sites as dye clouds and developed conventional monochrome sites as metallic silver. An inactive silver-halide site marks where an undeveloped precursor was located. It contributes zero developed material and a negative deviation from the statistical mean. Ordinary fixing removes undeveloped halide. Alternative processing controls affect the effective film response and do not reconstruct every intermediate chemical species.

A [published experimental coating, US 5,500,316, emulsion structure table](https://patents.google.com/patent/US5500316A/en) lists tabular diameters of 0.70–4.00 µm and thicknesses of 0.101–0.130 µm. The simulated tabular precursors use a bounded, approximately log-normal major diameter of 0.34–4.00 µm and thickness of 0.100–0.130 µm. These broad assumptions are shared across stocks. For example, the simulated red-sensitive precursor median at middle gray was 1.46 µm for 5219 and 0.98 µm for 5203. The patent gives scale context only. It does not establish those medians or identify either retail stock.

### Determinism, exposure and development

An address consists of the frame seed, layer and two signed cell indices. The per-site hash supplies repeatable subcell offsets, support radius and variates. The two offsets are quantized at 1/256 cell. Keep the address when comparing sites because hashes can collide. Changing film spacing changes the mapping of addresses to physical positions.

The smooth response incorporates the stock's spectral weighting, scattering and processing settings. At a site's source pixel the marginal development probability is `p = clamp(0.14 + 0.37 D, 0.12, 0.87)` with D measured above base. A fixed uniform threshold U gives the event `I = [U < p]`. Depth is drawn conditional on U so the same events survive analytic projection. With normalized depth `v = (z − layer start − 0.6 µm) / 4.8 µm` the conditional probability is

```text
p(v) = p + ρ (1 − 2v) p (1 − p)
ρ = +0.65 for negatives and −0.65 for positive stocks
```

This simple correlation is an assumption. It preserves the mean over depth. At three exposures the same 380 × 380 µm areas yielded the following developed fractions across layers.

| Simulated stock | −3 EV | 0 EV | +3 EV |
|---|---:|---:|---:|
| 5219 | 25.7% | 41.3% | 57.0% |
| 5203 | 25.5% | 41.3% | 58.0% |
| HP5 Plus | 17.9% | 36.2% | 57.8% |
| Provia 100F | 75.5% | 33.5% | 14.7% |

The largest absolute standardized count residual across 90 depth bins was 3.01, using the independent Bernoulli variance. This checks the implemented probability law. Bins and exposures share sites, so formal significance testing would require an explicit dependence model. Quantile triples in the report are the 5th, 50th and 95th percentiles.

## From a volume to a density reading

Let P(t) = max(0, 1 − t²). Each developed site contributes a positive volume density

```text
D per µm = peak × P((x−x₀)/r) × P((y−y₀)/r) × 3 P((z−zᶜ)/h) / (4 h)
```

The [profile function](../silvercellar/emulsion.py) varies center depth zᶜ and half-thickness h with position, angle and roughness. Integrating its last factor over z gives one. This makes a direct normal-incidence projection possible without building a volume for the entire frame. Altering the axial warp alone leaves that projection unchanged. The trial uses 1,024 midpoint samples along each ray, both active and inactive sites in every layer, and offsets out to 1.01 support radii.

The renderer already has a smooth density response. Adding the full positive event again would double-count its mean. The scanner therefore adds **signed deviations**, proportional to `(I − p) / √(p(1 − p))`. The color records mix 0.96 of their own noise with 0.28 of the next record cyclically. Each receiving layer uses its own density-dependent granularity. The independent calculation integrates each clipped quadratic footprint over the square sample with two-point Gauss quadrature per axis. Subcell offsets are recovered from the site address and hash. Using only rounded float32 world coordinates instead increased the worst off-axis error to 0.000732 D on 8 × 10 film.

**Interpret the layer readout as relative transmission.** The isolated record gives T = 10⁻ᴰ for density above a reference base, before the full spectral scan. Near clear film, signed fluctuations can make D negative. In the shadow test a 2 µm 5219 aperture reached T = 1.467 relative to base. That number cannot be read as the fraction of incident photons transmitted. The volumetric profile is nonnegative and the signed residual model has no absolute radiometric calibration. The [optical model](ENGINE.md) uses effective band-dependent spread and spectral tables. Multiple scattering among individually reconstructed crystals remains unmeasured.

### Aperture and power spectrum

Each row below samples the same 512 × 512 µm midtone patch at four pitches. Values are the standard deviation in D of the projected green record, or the silver record for HP5. The last column compares averaging projected density with averaging transmitted light from the 1 µm reference and converting back to density.

| Simulated record | 1 µm | 2 µm | 4 µm | 8 µm | Mean gap at 8 µm |
|---|---:|---:|---:|---:|---:|
| 5219 | 0.0342 | 0.0334 | 0.0308 | 0.0243 | 0.00066 D |
| 5203 | 0.0278 | 0.0264 | 0.0226 | 0.0154 | 0.00061 D |
| HP5 Plus | 0.0878 | 0.0840 | 0.0727 | 0.0511 | 0.00580 D |

On these flat fields the scanner's square aperture agreed with block-averaged **density** within 1.05 × 10⁻⁷ D. A real densitometer averages **transmission**. The difference arises from the nonlinear density conversion and is largest here on HP5. The 48 µm granularity tests below average transmission over discs. The finite 1.5 µm input sampling still approximates subpixel structure.

The [report](../validation/strata.json) includes skewness, excess kurtosis and radial power spectral density in D² per (cycle/mm)². The calculation removes the Hann-weighted mean, windows in two dimensions and normalizes by window energy. The 16 radial bands extend to the axial Nyquist frequency. Corner power is reported separately for the variance check. The radial spectrum describes simulated noise and may hide directional structure. The MTF comparison below measures signal transfer. No independent microscopic noise spectra were available for these exact emulsions and processing conditions.

## Agreement with published charts

These are absolute errors averaged over readings and channels. The [check tables](../validation/checks/) contain intervening points on the same plots used in fitting. They measure interpolation, with no independent film batches. Curves use the CPU engine with grain off. MTF is normalized at 1 cycle/mm and checked at 4, 8, 15, 25, 40 and 60 cycles/mm. For granularity, the experiment integrates 576 disjoint circular 48 µm apertures at each of −2, 0 and +2 EV. It compares 1,000 times the sample standard deviation with the target at each channel's mean density.

| Reference | Density MAE | Largest density error | MTF MAE, percentage points | Granularity mean absolute relative error |
|---|---:|---:|---:|---:|
| [Kodak 5219](https://www.kodak.com/content/products-brochures/motion-picture/KODAK-VISION3-5219-7219-technical-information.pdf#page=3) | 0.0115 D | 0.0461 D | 1.33 | 3.77% |
| [Kodak 5203](https://www.kodak.com/content/products-brochures/motion-picture/KODAK-VISION3-50D-5203-7203-technical-information.pdf#page=3) | 0.0057 D | 0.0252 D | 1.05 | 4.76% |
| [Kodak Portra 400](https://kodakprofessional.com/sites/default/files/2025-07/e4050.pdf#page=4) | 0.0094 D | 0.0393 D | 2.68 | — |
| [Ilford HP5 Plus](https://www.ilfordphoto.com/amfile/file/download/file/1903/product/691/#page=5) | 0.0027 D | 0.0118 D | — | — |

Dashes indicate missing checks. The 5219 density comparison is provisional because the chart identifies a process where a densitometer condition is expected. The HP5 curve uses a relative exposure origin. [Digitization notes](../validation/README.md) estimate reading uncertainties of approximately ±0.01–0.03 D, 3–6% relative for MTF and 5–10% relative for granularity. Some point errors exceed those ranges. Additional uncertainty from scene spectra, manufacturing batches and processing is unquantified.

### A separate Fujifilm check

Both [C200, section 16](https://asset.fujifilm.com/master/emea/files/2020-10/98c3d5087c253f51c132a5d46059f131/films_c200_datasheet_01.pdf#page=5) and [Pro 400H, section 16](https://asset.fujifilm.com/www/ca/files/2025-06/b8bbe7c2d0dab05bc53a4160d0e1d7b7/films_pro-400h_datasheet_01.pdf#page=7) report diffuse RMS granularity **4** at 1.0 D above minimum with a 48 µm aperture. The instrument's spectral response is unspecified. We find the exposure using the simulated Status M green channel and report all three channels over 1,728 discs per stock, pooled across three seeds.

| Film | Red | Green | Blue | Green range across seeds |
|---|---:|---:|---:|---:|
| C200 | 4.10 | 3.89 | 3.96 | 3.81–4.00 |
| Pro 400H | 3.29 | 3.30 | 3.47 | 3.18–3.37 |

Pro 400H runs low on this proxy across all three seeds. Different spectral weighting and the estimated granularity curve are possible contributors. A stock-specific calibration would require matching the actual instrument and processing conditions. Neither profile was tuned against this check.

## Reproduce the experiment

From the repository root, use the pinned Windows environment and rebuilt native renderer. All test inputs and numerical check tables are local. The commands below write to a separate file and leave the checked-in measurements untouched.

```powershell
.venv\Scripts\python.exe -m pytest -q tests/test_strata_validation.py
.venv\Scripts\python.exe -m validation.strata --backend cpu --out strata-local.json
```

Use `--backend cuda` or `--backend opencl` for the microscope experiments on supported devices. The chart checks always use CPU. Export goes through the application's normal backend selection, recorded as `export_preference`. Set `$env:SILVERCELLAR_BACKEND = 'cpu'` before starting Python to force CPU exports as well. The checked-in record uses CPU microscopy and a CUDA export preference. Its `source_fingerprint` covers the [measurement manifest](../validation/measure.py), experiment, emulsion and export source files. The executable binaries are built locally.

The library sweep reopens saved recipes and compares overlapping tiles for one gate per stock. It verified 64,616 stable site addresses across 53 stocks. Separate 5219 projections exercise all eight gates from 8 mm through 8 × 10, including large offsets. Other windows span flat fields, shadows, gradients, highlights and sharp transitions from 0.15 to 10 µm per sample. These finite checks establish consistency for the sampled regions. They cannot establish exact microscopic morphology or equivalence to a particular physical scan.
