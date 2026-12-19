# How much does the scanner aperture matter?

A scanner collects light across a finite area. If two equally sized areas have different densities, their mean density overstates how dark the combined area appears to the sensor. This study follows that difference from a simulated silver or dye layer to a 48 µm granularity measurement.

**The largest flat-field difference came from HP5 Plus.** At a 6 µm pitch its mean absolute error against a finely sampled transmission reference fell from 0.00442 D to 0.00053 D with 4 × 4 integration. On the two slides, the simulated visual granularity still falls below the published value. Aperture sampling alone cannot explain the shortfall.

The [experiment](../validation/aperture_study.py) uses the native Strata field and unchanged film profiles. Its optional integration function lives in the validation suite. Application output and saved recipes are unchanged. The [numerical record](../validation/aperture_study.json) includes every tested exposure, pitch, sample count, error distribution summary, bootstrap interval and source fingerprint.

## Two ways to combine samples

Let each equal-area subaperture return density *Dᵢ*. The two operators are

$$
D_{\mathrm{avg}}=\frac{1}{N}\sum_i D_i,\qquad
D_{\mathrm{light}}=-\log_{10}\left(\frac{1}{N}\sum_i 10^{-D_i}\right).
$$

Since transmission is convex in density, the first result is at least as large as the second. The script checks this inequality on every flat-field aperture. It also tests uniform, split and negative relative densities, a common offset and a one-sample aperture. A single density sample contains too little information to recover this difference. The experimental correction queries the same grain field at finer resolution, integrates light and returns one equivalent density per output sample. A 2 × 2 pass requests four times the samples and a 4 × 4 pass requests sixteen times as many.

### Flat fields

Each field spans 192 × 192 µm. The test uses the green-sensitive record on color films and the silver record on HP5 Plus, before the spectral scan. These are **relative densities above a reference base**. A signed fluctuation below zero is valid here. The corresponding relative transmission can exceed one. See the [volume and projection model](STRATA_SCIENCE.md#from-a-volume-to-a-density-reading) for the physical limits of that interpretation.

The input is linear neutral gray at 0.18 × 2<sup>EV</sup> with automatic metering disabled. Every method uses the same center, physical area, exposure, stock and grain seed within each comparison. The exploration set uses −2, 0 and +2 EV at 3 and 12 µm with seeds 831–832. Its pooled statistics weight each aperture equally, so the finer pitch contributes more samples. The holdout changes **exposure, pitch and seed together** to −3, −1, +1 and +3 EV at 6 µm with seeds 833–836. No parameters were fit to either set.

The table reports holdout mean absolute differences in **thousandths of a density unit** (mD) against the simulated 0.375 µm transmission reference. Each row represents 16,384 output apertures. The last column shows how much the reference itself changed at 0.1875 µm on seed 833 across all four holdout exposures.

| Film | Native | Light 2 × 2 | Light 4 × 4 | Reference sensitivity |
|---|---:|---:|---:|---:|
| Kodak Portra 400 | 1.092 | 0.409 | 0.116 | 0.0065 |
| Kodak Gold 200 | 0.631 | 0.234 | 0.066 | 0.0036 |
| Kodak VISION3 500T 5219 | 0.673 | 0.231 | 0.063 | 0.0035 |
| Ilford HP5 Plus | 4.420 | 1.798 | 0.526 | 0.0294 |
| Fujichrome Velvia 100 | 0.596 | 0.247 | 0.073 | 0.0042 |
| Kodak Ektachrome E100 | 0.809 | 0.341 | 0.102 | 0.0061 |

The native projection agrees with the arithmetic mean of fine densities within 1.06 × 10⁻⁷ D across both splits. The reference sensitivity is a discretization check. All grids use the same underlying simulation, so a smaller error here establishes numerical convergence only. Independent microdensitometer scans of these films would be needed to assess absolute accuracy.

### Gradients and edges

A second test measures linear D65 lightbox luminance before display, using weights 0.2126, 0.7152 and 0.0722. Seed 853 is separate from both flat-field sets. The 128 × 128 source has a 2 µm pitch. A horizontal exposure ramp spans −3 to +3 EV. A separate slanted edge steps between the same endpoints. The output spans the central 192 µm at a 6 µm pitch. The error calculation includes all 1,024 ramp samples and the 64 edge samples within 6 µm of the boundary.

Mean absolute differences are in mD against the 0.375 µm D65 transmission reference.

| Film | Ramp native | Ramp 4 × 4 | Edge native | Edge 2 × 2 | Edge 4 × 4 |
|---|---:|---:|---:|---:|---:|
| Portra 400 | 0.825 | 0.082 | 14.874 | 2.388 | 0.571 |
| Gold 200 | 0.406 | 0.039 | 29.014 | 5.539 | 1.266 |
| VISION3 500T | 0.668 | 0.059 | 12.670 | 2.093 | 0.487 |
| HP5 Plus | 4.508 | 0.532 | 27.443 | 6.917 | 1.795 |
| Velvia 100 | 2.343 | 0.237 | 43.177 | 4.825 | 0.902 |
| Ektachrome E100 | 2.435 | 0.265 | 33.690 | 4.944 | 0.971 |

Density, color response and exposure all vary across the edge. Finer sampling changes how the engine resolves the source and the emulsion. Only the comparison between the arithmetic density and light operators **on the same fine grid** isolates the averaging rule. The JSON stores this control under `mean_density`. Results cover one edge orientation and one seed.

## Comparison with published granularity

The measurement uses 48 µm diameter discs with a 256 × 256 coverage grid. Each of eight independently seeded 384 µm square fields yields 64 disjoint discs for a total of 512 readings per condition. For each method, RMS is 1,000 times the sample standard deviation of these readings in D. Both primary methods use the same 0.75 µm samples. The light column includes a 95% interval from 10,000 bootstrap draws of entire fields. It captures finite simulation sampling only.

| Film and condition | Mean density operator RMS | Integrated light RMS | Light interval | Published reference at light mean |
|---|---:|---:|---:|---:|
| 5219 green, −2 EV | 10.28 | 10.10 | 9.51–10.70 | 9.95 |
| 5219 green, 0 EV | 8.20 | 8.14 | 7.71–8.60 | 8.03 |
| 5219 green, +2 EV | 8.01 | 7.99 | 7.53–8.46 | 7.54 |
| Velvia 100, D65 visual proxy | 6.43 | 6.34 | 6.00–6.67 | 8 |
| Ektachrome E100, D65 visual proxy | 6.83 | 6.75 | 6.11–7.36 | 8 |

**5219.** The experiment evaluates the Status M green channel. The [Kodak technical sheet, page 3](https://www.kodak.com/content/products-brochures/motion-picture/KODAK-VISION3-5219-7219-technical-information.pdf#page=3) plots granularity as a function of density. The script interpolates the [digitized green curve](../validation/checks/5219_rms.csv) at each method's measured mean density. The chart informed calibration. Digitization, processing and instrument differences all limit this comparison.

**Reversal films.** [Fujifilm AF3-202E, section 19](https://asset.fujifilm.com/master/emea/files/2020-10/2f3c7f90a0b0c6e605e84f98b7d489c2/films_velvia-100_datasheet_01.pdf#page=8) and [Kodak E-4000, page 3](https://www.kodakprofessional.com/sites/default/files/wysiwyg/pro/resources/e4000_ektachrome_100.pdf#page=3) give a scalar RMS of 8 at gross diffuse visual density 1.0. These two scalar targets were withheld from the film profiles. The exposure solve targets 1.0 D with grain disabled. With grain active, the integrated mean is 0.996 D for each slide. D65 luminance approximates the instrument response. The [earlier sensitivity study](STRATA_SCIENCE.md#sampling-uncertainty-and-sensitivity) used different fields and showed how strongly the result depends on the spectral signal.

The supplemental 3 µm tests in the JSON compare native samples with 2 × 2 subapertures before disc integration. Both integrate light over the disc. The subapertures reduce the paired mean absolute difference to the fine disc readings in all five cases. Their RMS values can still move farther from the published targets. No matching granularity reference is used here for Portra 400, Gold 200 or HP5 Plus.

## Reproduce

Run from the repository root in the Silvercellar Python environment. The checked-in record uses CUDA. Independent runs on the CPU and OpenCL backends passed the numerical checks below. Verification reads the existing JSON and leaves it unchanged.

```powershell
python -m validation.aperture_study --backend cuda --out aperture-local.json
python -m validation.aperture_study --backend cpu --verify
python -m validation.aperture_study --backend opencl --verify
```

The aggregate regression tolerances are 0.000002 D for flat-field MAE, 0.00002 D for structured-scene MAE and 0.01 for granularity RMS. These are numerical checks across backends. They do not express laboratory uncertainty.

For a small experimental measurement on any existing `silvercellar.emulsion.Field`, use the following call. The region uses normalized center coordinates, pixel dimensions and pitch in µm. The result contains D65 equivalent densities. Select `signal="layer"` for relative projected density or `signal="G"` for the green status channel.

```python
from validation.aperture_study import aperture

density = aperture(field, (0.5, 0.5, 64, 64, 6.0), subdivisions=4)
transmission = 10.0 ** -density
```

This research operator allocates a finer window. Keep the requested field small. It supplies a signal for measurement and does not recreate a full spectral image pipeline or predict interactive performance.
