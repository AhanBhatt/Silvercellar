# Change history

## Browser preview after the 2.2.0 Windows release

**Aura 640T** is the recommended default for new photographs in the browser and Windows source. The bundled Hansaplatz sample opens on **Chrome 640T**. The [film library](BROWSER.md#picking-a-film) opens with an **Original** tile that shows the source while preserving the current recipe. Aura, Chrome, Arc and Disposable follow it. Existing edits keep their film.

Equinox 640T is now **Aura 640T**. The name change preserves compatibility with older recipes, including those saved as Ember. Portrait 400 stays available. Every film has a guide. On phones, hold a film in the list to read it. Automatic Lamplight imports are optional.

[Disposable](STOCKS.md#disposable) adds soft optics, olive shadows and cool daylight. Aura keeps bright rooms closer to neutral while preserving the copper glow around isolated lamps. These updates apply to the browser and Windows source.

A subsequent [Aura scan adjustment](STOCKS.md#arc-and-aura-640t) preserves blue light from screens and LEDs alongside warm highlights. It also affects scenes with large blue areas such as open sky. Saved recipes use the updated scan when rendered again. Existing exported files and the negative stay unchanged.

Changing format or print type in the browser clears the previous export and cancels pending saves. Releasing Space after viewing the original keeps Compare active.

The [zoomed print](BROWSER.md#zooming-into-the-print) now resolves film detail during a pinch and refines it when you pause. Panning requests the next region before you reach the edge. Fit clears the enlarged view, and high-density screens enter Strata sooner.

[Arc and Aura 640T](STOCKS.md#arc-and-aura-640t) join the browser and Windows source as films 54 and 55. Arc scatters blue light around bright edges. Aura gives lamps a red halo and keeps the shadows dark. Both support comparison, editable frames, Strata and reference matching. The first 53 stock IDs are unchanged.

Phone users can [scroll the whole editor and drag a comparison line](BROWSER.md#compare-on-a-phone). B starts on the original. Pick a film for either side and save the comparison with the frame.

New imports under warm, concentrated light can start with [Lamplight](BROWSER.md#warm-light-after-dark), an editable Night 640T print. The reference matcher now checks highlight alignment when framing differs. The [Gold 200 transfer study](REAL_FILM.md) reports the updated results. The Windows source adds Lamplight to development suggestions for suitable scenes.

The [live darkroom](BROWSER.md) adds four lenses with optional depth maps, negative inversion and dust repair, [personal color profiles](BROWSER_CALIBRATION.md) checked on a second scene, and 16-bit PNG, float TIFF and OpenEXR export. Saved frames now reopen on the selected side of a comparison. A and B keep separate slider gestures in the undo history. Large previews reuse the camera frame on suitable GPUs. The original 2.2.0 Windows downloads are unchanged.

## 2.2.0 · Through the emulsion

[Release notes](RELEASE-2.2.0.md) · [Changes since 2.1.1](https://github.com/AhanBhatt/Silvercellar/compare/v2.1.1...v2.2.0)

Scroll from the print into Strata on Windows. The microscope holds the point under your pointer and adds control of the illuminator, objective aperture and focus. The new [browser preview](BROWSER.md) develops stills locally, including supported RAW files. It supports pinch zoom, paired views, saved frames and short recordings. A [six-stock study](APERTURE_STUDY.md) checks how aperture integration affects the modeled density.

## 2.1.1 · From grain to pixel

[Release notes](RELEASE-2.1.1.md) · [Changes since 2.1.0](https://github.com/AhanBhatt/Silvercellar/compare/v2.1.0...v2.1.1)

Strata links selected grains to the export grid with **1:1**, compares the same pixel across two developments and remembers the last 32 frame positions. This update corrects scanner crop boundaries, grain placement at sheet-film scales, fractional display rounding and clipping at grazing angles. The 3D view skips work on the hidden photograph. New measurements cover slide granularity, seven scanner exports and a 4K framebuffer.

## 2.1 · Strata

[Release notes](RELEASE-2.1.0.md) · [Changes from 2.0.0](https://github.com/AhanBhatt/Silvercellar/compare/v2.0.0...v2.1.0)

The new [microscope](STRATA.md) links four views of the same seeded emulsion. Rotate and slice the layers, measure a site, compare developments and return to the photograph. The film renderer samples development at each site’s source position. This can change fine grain around transitions relative to 2.0. The opt-in updater now verifies the public repository by ID and name.

[2.0.0 release](https://github.com/AhanBhatt/Silvercellar/releases/tag/v2.0.0) · [Changes since 1.0.0](https://github.com/AhanBhatt/Silvercellar/compare/v1.0.0...v2.0.0)

Versions 1.1 to 1.5 are development milestones on the main branch. Their changes ship together in 2.0.0.

## 2.0 · Motion

- Develop progressive local video with cut detection, shot metering, keyframes, deterministic per-frame grain and a common renderer for photos and video.
- Export H.264, HEVC or ProRes, with log input, PQ and HLG output, audio handling and resumable checkpoints. NVIDIA encoding is optional.
- Use the Windows OpenFX bundle with the accompanying desktop worker. The [host harness](../ofx/README.md) covers native rendering. Resolve verification remains open.
- [Motion guide](MOTION.md) · [Release verification](QA.md)

## 1.5 · Personal film and validation

- Register pairs, fit a base development and color residual, account for bracketed exposure and evaluate a separate holdout. Save or share the resulting profile.
- Added a real film test set, spectral color chart and spatial diagnostics, matched renderer runs and a randomized blind viewer.
- [Calibration](advisor.md) · [Benchmark and blind comparison](comparison.md)

## 1.4 · Optics, development and printing

- Added eight film gates, four vintage lens interpretations, aperture and depth controls, photographic defects, process variations and double exposures.
- Invert existing negatives, adjust enlargement, choose paper or a projection and compare six scanner interpretations. Color negatives support alternate spectral print projections.
- [Model details and assumptions](PROCESS.md)

## 1.3 · Exchange

- Added TIFF sessions for external editors, sidecars, recipe exchange, LUT export, OpenEXR, ICC soft proofing, OpenCL acceleration and opt-in updates.
- Catalog migration creates a separate version 2 database. Version 1 keeps its previous database. Changes in the two versions stay separate.
- [Editor setup](EDITORS.md) · [Updates and rollback](UPDATES.md)

## 1.2 · Reference and roll

- Compare three editable matches, lock settings and apply a recipe across lighting groups. Inspect up to 20 triptychs together.
- Use local exposure and print adjustments, subject and sky selection, skin protection, a histogram, RGB parade and clipping warnings.
- [Desktop guide](guide.md)

## 1.1 · Library and performance

- Expanded six choices to 53, preserving the original numeric identifiers and adding profile evidence. Added five scene-based recommendations.
- Reused native allocations and intermediate results, reduced slider delay, sped up JPEG input and output and retained CPU fallback.
- [Profile evidence](STOCKS.md) · [Measured performance](performance.md)

## 1.0 · Original darkroom

[The original Windows release](https://github.com/AhanBhatt/Silvercellar/releases/tag/v1.0.0) introduced six developments, print and negative views, the continuous grain microscope, a non-destructive catalog, contact sheet, exposure strips and queued exports.
