## Strata · From grain to pixel

Press **M**, pick a grain and choose **1:1** above the navigator. The ring marks the grain on the photograph. Click **Compare** and select a pixel to read its developed linear RGB in both films. Choose **1:1** again to return to the previous scale.

[Windows walkthrough](https://github.com/AhanBhatt/Silvercellar/blob/v2.1.1/docs/gallery/strata.mp4) · [Inspector guide](https://github.com/AhanBhatt/Silvercellar/blob/v2.1.1/docs/STRATA.md) · [Scientific checks](https://github.com/AhanBhatt/Silvercellar/blob/v2.1.1/docs/STRATA_SCIENCE.md) · [Windows tests and timings](https://github.com/AhanBhatt/Silvercellar/blob/v2.1.1/docs/STRATA_QA.md)

### Windows x64

- Run **Silvercellar-2.1.1-Setup-x64.exe** for a per-user installation, or extract the entire **Silvercellar-2.1.1-Portable-x64.zip** and open **Silvercellar.exe**. Both editions are unsigned. Verify the SHA-256 digest against the release record before running.
- Existing recipes and catalogs remain readable. Silvercellar retains the previous camera position and stores up to 32 recently inspected frames. The opt-in updater recognizes the 2.1.0 installer for rollback.
- Both editions include editor integrations and the OpenFX bundle. The gallery, integrations, source, third-party companion sources and validation report are also available separately.

### Inside the update

- Strata keeps the selected site's address through exposure and development edits. You can follow its contribution from a 3D section to the export grid at fractional Windows display scales.
- Scanning and printing now use the surrounding pixels needed to develop a crop. Seven float TIFF exports and 49 windows agreed to within 1.20 × 10⁻⁷ linear RGB in this test. More precise site placement can change the last digits of a reading near a pixel boundary.
- Rendering and picking use the same boundaries at grazing angles. Software rendering discards obsolete frames after a cut or material change. The 3D view skips rescaling the hidden photograph.
- The build suite passed 305 tests. Three OpenCL cases skipped under CUDA passed in a separate run. Verification includes installation and removal, the extracted ZIP, the packaged OpenFX filter in a test host and 2,550 timed camera updates across three viewport configurations.

### Limits

A site represents a simulated grain or cluster. Depth, morphology and scattering remain estimates. The new slide tests report granularity proxies of 6.66 for Velvia 100 and 6.92 for Ektachrome E100 against published values of 8. The measurement conditions differ. These results do not establish a match to real film.

The 4K framebuffer extended beyond the physical screen. It averaged close to 60 FPS, with 283 of 600 updates taking longer than 16.67 ms. The orbit trial used a subsampled set of grains. Native AMD and Intel hardware, a physical 4K monitor and commercial editor hosts remain unverified for this build.
