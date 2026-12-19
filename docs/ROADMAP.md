# Silvercellar implementation record

The [v1.0.0 baseline](https://github.com/AhanBhatt/Silvercellar/releases/tag/v1.0.0) is commit 1e256d1. The development milestones share main and ship as [v2.0.0](CHANGELOG.md). Checked items identify implemented paths and their evidence. External hardware, host applications and scientific validation have independent entries below.

- [x] Audit the renderer, catalog, packaged inputs, comparison tools and hardware. The original 102 tests passed. [Research and design decisions](RESEARCH.md)
- [x] 1.1 · 53 stock choices, profile evidence, CUDA allocation and result reuse, adaptive preview and five scene recommendations. [Stock checks](STOCKS.md) · [Timing](performance.md)
- [x] 1.2 · Editable references, lock groups, match confidence, lighting groups, batch exposure and color, outliers, manual corrections, 20 triptychs, masks and scopes. [Guide](guide.md) · [512-frame check](../validation/roll.json) · [60 proofs](gallery/roll.png)
- [x] 1.3 · TIFF round trips and host scripts, OpenCL, HDR and ICC, distortion correction, recipes, LUT exchange, optional update and rollback support. [Editor tests](EDITORS.md) · [GPU tests](OPENCL.md) · [Update guide](UPDATES.md)
- [x] 1.4 · Depth and pupil, chemical and physical controls, eight gates, inversion, restoration, paper, projection, print masks and six scanner interpretations. [Model and limitations](PROCESS.md) · [Process tests](../tests/test_darkroom.py)
- [x] 1.5 · Registration, chart and bracket fitting, independent profile check, validation and randomized comparison software. [Calibration](advisor.md) · [Diagnostics and benchmarks](comparison.md)
- [x] 2.0 · Motion projects, timeline, sound in exports, resumable segments, NVENC, native OpenFX filter and shared-memory worker. [Video tests](MOTION.md) · [OpenFX harness](../ofx/README.md)
- [x] Documentation, photographic proofs, interactive gallery, demonstrations, diagrams and [reproduction instructions](gallery.md)
- [x] Local distribution build, Windows 11 install and uninstall, portable extraction, packaged smoke tests and a [v1 catalog and image regression](../validation/migration.json). [QA](QA.md)
- [x] Clean offline Windows guest, in-place rollback, upgrade and removal. [Serial log](offline-install.txt) · [Smoke results](offline-smoke.json)
- [x] Published [v2.0.0](https://github.com/AhanBhatt/Silvercellar/releases/tag/v2.0.0) privately at 2344622. All [eight asset digests](release-assets.json) matched the local distribution after publication and the original v1.0.0 release remained available.

## Independent verification still needed

- [ ] Install and exercise in Resolve, Lightroom Classic, Photoshop and Capture One. Host harnesses and integration contracts were tested separately.
- [ ] Test the OpenCL implementation on an Intel GPU. The available GPUs were AMD and NVIDIA.
- [ ] Authenticode signing and timestamp verification need a publisher certificate. Both Windows personal certificate stores lacked a usable identity.
- [ ] Independent laboratory strips, calibrated scanner and lens measurements, controlled matched captures across all 53 entries and blinded ratings by human observers. The published data and three actual Gold 200 scenes constrain only parts of the pipeline.
- [ ] Commercial renderer measurements beyond the accessible tools. [The benchmark](comparison.md) reports actual tests of Negs, spektrafilm and a separate G’MIC color control.
