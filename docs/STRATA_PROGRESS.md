# Strata implementation record

Development resumed from checkpoint [14b4102](https://github.com/AhanBhatt/Silvercellar/commit/14b4102). This file tracks the work through Silvercellar 2.1.1.

| Area | Implementation | Verification |
| --- | --- | --- |
| Film coordinates and camera | [Navigation, tiling, LOD](../silvercellar/strata_space.py) | [Coordinate and eviction tests](../tests/test_strata_space.py) |
| Film and scan | [Projected grain field](EMULSION.md) | [Source-pixel and aperture checks](../tests/test_emulsion.py) |
| Native graphics | [GPU and software views](STRATA_GRAPHICS.md) | [Pixel, clipping and pick tests](../tests/test_strata_gl.py) |
| Windows integration | [Workspace and controls](STRATA.md) | [Interaction and reopening tests](../tests/test_strata_window.py) |
| Scientific checks | [Measurement report](STRATA_SCIENCE.md) | [Experiment](../validation/strata.py) and [regressions](../tests/test_strata_validation.py) |
| Delivery | [Installation evidence and timing](STRATA_QA.md) | [Packaging](BUILD.md) and [release verifier](../scripts/verify_release.py) |

## 2.1.1 verification

- [x] Follow a site into Photo at native display pitch and back. Compare A and B over one aperture. Restore frame positions across a roll. See the [device grid tests](../tests/test_strata_pixels.py).
- [x] Align the print effects, scanner guard area and full-precision site coordinates. Compare [49 windows against seven TIFFs](../validation/strata_windows.json).
- [x] Bound grazing rays and picks to the navigator prism. Reject obsolete software frames. Measure [fractional scaling](../validation/strata-hidpi.json) and an [oversized 4K viewport](../validation/strata-4k.json).
- [x] Track profile provenance and compare the slide simulations against two [held-out granularity targets](STRATA_SCIENCE.md).
- [x] Exercise both Windows distributions, verify the packaged filter and inspect the [recorded results](STRATA_QA.md).
- [x] Verify the published installer offline in a [fresh Windows Server container](strata-offline.json), including software graphics and removal.

## Open evidence gaps

Independent micrographs with known stock, development, thickness and spectral response would improve the morphology and depth priors. The Fujifilm Pro 400H proxy is low relative to the published granularity. Native AMD and Intel device testing, additional operator studies and independent timing on high-DPI and 4K monitors remain open. The reports identify which observations concern this build.
