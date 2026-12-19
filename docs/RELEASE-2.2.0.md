[Open the browser darkroom](https://ahanbhatt.github.io/Silvercellar/) · [See the recording](https://github.com/AhanBhatt/Silvercellar/blob/v2.2.0/docs/gallery/browser.mp4) · [Windows guide](https://github.com/AhanBhatt/Silvercellar/blob/v2.2.0/docs/STRATA.md) · [Browser guide](https://github.com/AhanBhatt/Silvercellar/blob/v2.2.0/docs/BROWSER.md)

## Follow a photograph into the film

Open a photograph and choose a film. Put the pointer on a window, a face or a patch of sky. Keep scrolling into the developed print. As the print fills the frame, Strata resolves individual sites of the emulsion at that position. Drag to orbit, hold Shift to pan or use the navigator to jump to a different part of the film. Scroll back out to return to the print.

On Windows, **M** still opens a dedicated microscope session. Try the objective aperture, focus and illuminator controls to see how depth affects the view. Existing recipes, catalogs and export behavior are preserved.

## A local darkroom on GitHub Pages

The new browser preview develops still photographs on your device. Use two fingers to zoom on a phone. WebGPU accelerates film processing on compatible browsers, with a WebAssembly CPU path. WebGL 2 draws the microscope.

- Open common image formats and supported camera RAW files. Choose from all 53 stocks, develop a roll, match a reference or try five suggested developments.
- Edit local masks, compare two stocks, record the microscope or play through a series of actual development settings.
- Export a full-resolution photo, share a recipe or save a **.silverframe** with both edits, masks, grain seed, camera and original file. Save before closing the tab.
- Use **… → Offline library** to download the full film library. Browsers can evict cached assets.

## What was checked

The [Windows checks](https://github.com/AhanBhatt/Silvercellar/blob/v2.2.0/docs/STRATA_QA.md) cover the installer, portable build, OpenFX test host, desktop graphics, CPU fallback and navigation. The [browser checks](https://github.com/AhanBhatt/Silvercellar/blob/v2.2.0/docs/BROWSER.md#evidence) compare sampled outputs and 16,146 site identities and states against the native renderer. Small-screen tests used Windows browser engines and emulated touch. The [aperture study](https://github.com/AhanBhatt/Silvercellar/blob/v2.2.0/docs/APERTURE_STUDY.md) reports where the model differs from fine-scale integration and published granularity values.

## Downloads and limitations

Use **Setup-x64.exe** for a per-user Windows installation, or extract the entire **Portable-x64.zip** before launching Silvercellar.exe. Verify the files against **SHA256SUMS.txt**. Both Windows distributions are unsigned. The release also includes integrations, source, third-party sources, the offline gallery and a validation report.

The browser edition uses an 8-bit sRGB input and output path. High-bit-depth workflows, HDR export, ICC proofing, the full lens engine, custom profile calibration, video development and editor integrations remain Windows workflows. Mobile memory and file limits vary. Physical phone and physical 4K monitor performance have not been verified. Modeled grain shapes and depth are estimates. The development sweep illustrates separate settings, with no measured time calibration.
