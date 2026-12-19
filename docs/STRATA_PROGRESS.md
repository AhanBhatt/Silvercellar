# Strata development checkpoint

Work paused on `codex/strata-checkpoint`. The published release remains v2.0.0. The camera and tile-cache milestone is on main at `641948f`.

## Saved work

- Native CPU, CUDA and generated OpenCL renderer changes, emulsion field, source-window cache and grain inspection.
- In-app M shortcut, Photo, Grains, Cross-section and Light transport views, camera, navigator, layer controls and synchronized comparison. OpenGL instancing and software fallback.
- Initial validation script and updated Qt and packaging smoke paths.

## Evidence at pause

Three camera and cache tests passed. Nine focused Qt tests passed. The native regression run passed 39 tests before the final source-cache and RGB contribution edits. A native GPU smoke test rendered an actual image field. Software rendering was smoke tested with synthetic records. These checks cover only part of the requested release validation.

## Resume here

1. Rebuild the native libraries and rerun the suite. Add dedicated emulsion tests, GL and CPU pixel and picking tests, plus end-to-end interaction, comparison and reopening tests.
2. Rerun `validation/strata.py` after reviewing the latest coordinate projection and local-window changes. Earlier numerical output predates those edits and is unsuitable as release evidence. Verify aperture integration against exported images and report uncertainty and model assumptions.
3. Inspect real Windows captures at varied scales and film formats. Check depth, clipping, light transport, occlusion and CPU responsiveness. Measure frame latency, GPU memory and fallback behavior.
4. Finish scientific and user documentation, actual screenshots, recordings, diagrams, README and benchmark reports. Build and test the installer and portable ZIP, verify checksums and publish only after release validation.

