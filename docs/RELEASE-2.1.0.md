## Strata, the grain microscope

Press **M** on any developed photograph. Follow a highlight into the emulsion, rotate the field, cut across the layers and select a grain to see its contribution to the exported pixel. **Compare** links two stock and development choices to one camera.

[Walkthrough](https://github.com/AhanBhatt/Silvercellar/blob/v2.1.0/docs/gallery/strata.mp4) · [Controls](https://github.com/AhanBhatt/Silvercellar/blob/v2.1.0/docs/STRATA.md) · [Science](https://github.com/AhanBhatt/Silvercellar/blob/v2.1.0/docs/STRATA_SCIENCE.md) · [Benchmarks and release tests](https://github.com/AhanBhatt/Silvercellar/blob/v2.1.0/docs/STRATA_QA.md)

### Windows x64

- Choose **Silvercellar-2.1.0-Setup-x64.exe** for a per-user install or extract **Silvercellar-2.1.0-Portable-x64.zip** in full and open **Silvercellar.exe**. Both are unsigned. Check SHA-256 against the release manifest before opening.
- On a 2.0 installation, use the downloaded installer or a verified offline release folder. The original 2.0 updater expects a private repository. The new opt-in updater checks the numeric repository ID and full name. Processing remains offline.
- Both editions include the editor integrations and OpenFX bundle. The gallery, standalone integrations, source with versioned folder, third-party companion sources and validation report are separate downloads.

### What changed

- Photo, Grains, Cross-section and Light transport share a camera target and physical scale. A navigator, ruler, depth controls and layer isolation work across the 53 stock choices and eight film formats.
- The renderer and microscope share deterministic site addresses. Fine detail resolves on demand using bounded tile caches, instanced desktop OpenGL and an asynchronous CPU fallback. A change to how sites sample exposure can alter fine grain near edges compared with 2.0. Existing recipes and frame seeds remain readable.
- The build suite passed 273 tests. The three OpenCL cases skipped under CUDA passed in a separate OpenCL run. Tests covered a clean per-user installation, removal and extracted portable application. Nine native-pitch crops matched exported float TIFF pixels. Independent reconstruction from site data agreed within 3.23 × 10⁻⁷ linear RGB over 576 pixels.

### Limits

Strata shows a simulated grain or cluster at each address. Geometry, depth and optical shading are estimates. Layer thicknesses simplify commercial coatings. Light transport shows developed-site attenuation, while its numerical probe includes the full film response. The full-screen frame deadline varies with hardware and load. A scanned negative has no recoverable site history, so inversion displays the scan without adding synthetic sites. See the measurement report for chart residuals, including the Pro 400H granularity discrepancy.
