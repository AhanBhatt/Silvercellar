# How the reference tables were read

`python -m validation.digitize` verifies local datasheet hashes, fetches any missing PDF from [the manifest](datasheets.json), and regenerates both sets of small numeric tables. The PDFs stay in `.cache/datasheets` and are excluded from Git and the application. Use the locked environment. The program has no runtime dependency on the manufacturers' servers. If a document at one of these URLs changes, review the new plot, extraction coordinates and hash before regenerating. A new edition may change the numbers.

[Calibration tables](../silvercellar/data/curves/) contain alternate samples, starting with row zero. [Check tables](checks/) contain the intervening samples. The renderer sees only the calibration rows. The check points measure interpolation against **the same published curves** and are correlated with their neighbours. They do not establish agreement with independent film batches, unreported chemistry, novel light spectra, print papers or scans. No original datasheet graphics or photos are bundled.

## Reading exposure and density

* [Kodak H-1-5219](https://www.kodak.com/content/products-brochures/motion-picture/KODAK-VISION3-5219-7219-technical-information.pdf), March 2026, p. 3. Use the camera stop marks under the sensitometry plot at 3200 K, 1/50 s and ECN-2. Its densitometry line reads “ECN-2”, a process name. The MTF graph on the same page explicitly names Status M. Treat the neutral density comparison to Status M as **provisional**.
* [Kodak H-1-5203](https://www.kodak.com/content/products-brochures/motion-picture/KODAK-VISION3-50D-5203-7203-technical-information.pdf), March 2026, p. 3. Use the camera stop marks at daylight 5500 K, 1/50 s, ECN-2 and Status M. For both VISION3 stocks use integer stop fit points from −8 to +8 EV. The outermost samples are taken about 0.2 stop inside the chart to avoid its border. Half stops are reserved for evaluation.
* [Kodak E-4050](https://kodakprofessional.com/sites/default/files/2025-07/e4050.pdf), January 2025, p. 4. Read the vector paths under daylight, C-41, Status M with log H = −1.44 + EV × log₁₀(2). Calibration starts at −6.5 EV in 1 EV steps and the check set starts at −6 EV.
* [ILFORD HP5 Plus](https://www.ilfordphoto.com/amfile/file/download/file/1903/product/691/), November 2018, [mirror](https://fotospeed.com/amfile/file/download/file/170/product/4391/). Page 5 gives ILFOTEC HC 1+31 for 6½ minutes at 20 °C with intermittent agitation. Assign zero EV to 2.0 on the relative log exposure axis because absolute exposure is unspecified. Subtract that offset and divide by log₁₀(2). The 0.25 log H calibration grid starts at 0.05. A separate check grid is offset by 0.125 log H. Repeat the single silver density in each channel. The page 1 wedge spectrogram used tungsten at 2850 K. The relative ordinate is approximated as linear and peak-normalized, with zero outside 350–660 nm. This provides approximate spectral weighting. The manufacturer supplies no absolute quantum efficiency here.

Densities include base and fog. Image extraction takes a median through the ink around each abscissa after label/grid exclusion. The Portra vector traces are interpolated directly in PDF coordinates. Six decimals keep rounding stable when regenerating the tables. They overstate measurement precision.

## Reading spatial response

The VISION3 data sheets on page 3 plot MTF and diffuse RMS granularity. The MTF abscissa and ordinate are logarithmic. Samples at 3, 5, 10, 20, 30, 50 and 70 cycles/mm are for calibration, with 75 replacing 70 for Portra. Samples at 4, 8, 15, 25, 40 and 60 are reserved for evaluation. RMS density and standard deviation are read vertically in pairs at fixed relative log exposure. The 0 to 5 calibration grid has spacing 0.5. Check samples start at 0.25 with the same spacing. Use the left linear density axis and right logarithmic sigma axis. Kodak reports RMS as 1000 × sigma for a 48 µm aperture. Kodak's RMS and sensitometry plots have different density traces. The RMS targets therefore use each channel's own density on the RMS plot. Hand-resolved pixel coordinates at overlaps and the tick mappings are in [digitize.py](digitize.py).

## Estimated reading uncertainty

These are approximate digitization bounds, excluding unknown variability across real materials or equipment.

| Trace | Approximate uncertainty | Basis |
|---|---|---|
| VISION3 density | ±0.02 D, up to ±0.03 at the ends | ~180–189 px per D, 2–3 px line placement and endpoint inset |
| Portra density | ±0.01 D | half of a 1 pt stroke at ~46 pt per D |
| HP5 density | ±0.03 D | ~90 px per D, 2–3 px after grid removal |
| HP5 sensitivity | ±0.03 relative, ±3 nm near edges | ~114 px per relative unit, 1.15 px per nm |
| MTF | ~3–6% relative, larger at crossings | 2–5 px at ~194–204 px per decade |
| RMS sigma | ~5–10% relative, potentially higher at merging R/G traces | ~140 px per decade, 3–6 px and ambiguous ordering |

Channel assignment in crossed and merged traces is inferred by continuity and the end labels. The bounds above describe reading uncertainty only.
