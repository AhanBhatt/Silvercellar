# Silvercellar development record

The baseline is [v1.0.0](https://github.com/AhanBhatt/Silvercellar/releases/tag/v1.0.0) at 1e256d1. Development milestones share main. A checked item requires a runnable implementation and recorded tests. External verification has its own rows.

- [x] Audit renderer, catalog, packaged inputs, hardware, releases and comparison tools. All 102 baseline tests passed locally. [Evidence and design decisions](RESEARCH.md)
- [x] 1.1 • Library, stock evidence, resident buffers, adaptive preview, five developments. [53 stocks](../silvercellar/stocks.py) and [scene tests](../tests/test_advisor.py). Separate hardware targets below.
- [x] 1.2 • Three reference recipes with confidence and locks, roll analysis, batch changes, twenty-frame comparison, masks and scopes
- [ ] 1.3 • Host round trips, OpenCL, HDR, proofing, lens corrections, recipe and LUT exchange, updates and rollback
- [x] 1.4 • Optical simulation, development, physical formats, inversion, restoration, paper, projection and scanners
- [ ] 1.5 • Paired calibration, validation, reproducible benchmark, blind tests
- [ ] 2.0 • Video, audio, seeking, keyframes, resume, OFX
- [ ] Distribution • Test frozen releases, portable archive, installer, companion source, checksums, GitHub upload and verification
- [ ] Documentation • Real gallery, films, diagrams, charts, demonstrations and usage guides

## Integration record

- 180 automated tests passed locally, including proofing and extended controls. [Roll stress test](../validation/roll.json) loaded 512 unique 448 × 299 JPEG variations of a real photograph and generated 60 proofs. [Tests of the process model](../tests/test_darkroom.py) establish stability, not measured fidelity of a particular lens or chemistry.

- Native caches and exact sRGB conversions passed 56 targeted tests. The 168-test run in .cache/m2tests.log includes profile evidence, batch edits on 512 versions, 60 render proofs, motion and original regressions. [Negs comparison](NEGS.md)
- Paired calibration uses independent Gold 200 frames. [Workflow](advisor.md)
- [OpenFX](../ofx/README.md) uses a native harness. [Video](MOTION.md) includes measured timestamp and 1080p/4K checks. The named commercial hosts remain separate verification items.

## Independent verification

Keep any unavailable host software, hardware, signing identities, real measurements, quality targets and competitor runs explicitly separate from locally verified results. No code-signing identity was found in either Windows personal store during the initial audit. No installation of Resolve, Lightroom Classic, Photoshop or Capture One was found in the usual program directories.
