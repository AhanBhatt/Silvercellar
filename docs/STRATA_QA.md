# Silvercellar 2.2.0  /  Strata release checks

[Interactive guide](STRATA.md) · [Numerical validation](STRATA_SCIENCE.md) · [Recorded frame times](../validation/strata-navigation.json) · [Build and test](BUILD.md)

## Windows distribution

The Windows 11 x64 build compiled the CPU and CUDA engines, built the editor and OpenFX integrations and froze the application with PyInstaller. Inno Setup built the per-user installer. Both distributions are unsigned. Compare these SHA-256 values and the release manifest against a trusted copy before running the binaries.

| Asset | SHA-256 |
| --- | --- |
| Silvercellar-2.2.0-Setup-x64.exe | `0ff90125976556ac1179a866f9bfebc187b2a7b48f76ffd3249145e36bf90b43` |
| Silvercellar-2.2.0-Portable-x64.zip | `7500cca09a1d937976fedc3c8b9508ac6f0afccf60a6487b2d6514174d20b600` |
| Silvercellar-2.2.0-ThirdPartySources.zip | `ff05de2d21002beb23a92d0de7515efab43ce5f8fc7d8d70b8053749beb3efd4` |

- **[Installed copy](strata-installed.json)**. The installer harness required no prior installation. It installed into a fresh directory, launched the actual executable with a restricted PATH, exercised CUDA and desktop OpenGL, then ran the uninstaller and verified directory removal. This first test ran on the development laptop.
- **[Network-disabled installation](strata-offline-220.json)**. The [Windows Server 2022 job](https://github.com/AhanBhatt/Silvercellar/actions/runs/50524103166) fetched the public v2.2.0 installer, checked the SHA-256 above and ran it inside a fresh container with networking disabled and no developer Python. The application exercised a CPU microscope with 18,432 sites, including the 1:1 and paired views. JPEG, TIFF16, TIFF32, PNG and original file jobs completed. The catalog reopened and uninstallation removed the application directory. The archived evidence includes per-file waits and screenshot hashes. This test does not establish physical monitor behavior.
- **[Portable copy](strata-portable.json)**. Extracted the released ZIP into a new directory, restricted PATH and ran its executable with OpenCL development and the software microscope. OpenCL ran on the available hardware. Independent AMD and Intel hardware checks remain open.
- Both local runs loaded 18,432 sites on the initial test view, resolved all four modes plus a two-stock comparison and a linked 1:1 pixel reading, exported five file types and reopened the catalog. They also exercised HDR image I/O, subject masking, recommendations, recipe exchange, a LUT and a three-frame video. The external OpenFX test host loaded the packaged filter and passed its stock, control, pixel layout, seek and bypass checks. No new commercial editor host certification is implied.
- The release build reported **310 passed, 3 skipped**. The skipped cases required OpenCL as the active engine. The separate OpenCL run with software graphics passed 72 tests and skipped the three CUDA variants. OpenGL regressions also ran at 150% Qt scaling. Tests check clipped rays, deterministic revisits, software cancellation, picking, pan, orbit, navigator targeting, camera persistence, scan inversion and independent B edits. New [transition tests](../tests/test_strata_transition.py) follow an off-center position from the print through the emulsion and back. The automatic handoff applies to the developed print. Negative, split, original and inverted scan views keep their existing controls.

All six [hosted Windows regression groups](https://github.com/AhanBhatt/Silvercellar/actions/runs/50523400801) passed on the desktop sources used here. A separate CPU-only run with offscreen Qt passed 276 tests and skipped 38 cases. This run included the new [browser profiles test](../tests/test_web_profiles.py) added after packaging. The desktop self-test now budgets each file export separately. The [browser report](BROWSER.md) covers a separate distribution and its limitations.

## Navigation benchmark

![Measured time per Qt viewport swap](gallery/strata-timing.png)

Windows 11 build 26300, RTX 5070 Laptop GPU with 8 GB VRAM, driver 621.47, 32 GB system RAM and Qt 6.12.1. The visible 1440 × 924 main window had a 1142 × 646 viewport at 100% scaling. One trial splits this area into two panes. Hansaplatz, 1800 × 1200, Portrait 400, 35 mm, seed 417, 0.085 µm per logical pixel. Each trial uses 12 warm-up frames and 300 timed updates at stride one.

| Interaction | Average FPS | Median ms | p95 ms | Worst ms | Over 16.67 ms | Final stride |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Orbit | 59.84 | 16.47 | 17.59 | 29.39 | 67 | 1 |
| Pan | 60.00 | 16.46 | 17.20 | 17.66 | 64 | 1 |
| Section | 59.99 | 16.45 | 17.20 | 17.53 | 69 | 1 |
| Light transport | 60.00 | 16.44 | 17.16 | 17.67 | 64 | 1 |
| Two stocks | 60.00 | 16.45 | 17.13 | 17.62 | 62 | 1 |

The trial changes the workspace camera, requests a paint and waits for a Qt frame swap after that paint. Timing excludes display scanout and input-device latency. In a two-pane trial the clock follows the primary widget in the composited window. The driver and compositor can limit swaps. **326 of 1,500** updates took longer than 1/60 second. Averages near 60 FPS do not guarantee a deadline.

The first batch appeared 513.33 ms after entering Strata from a developed photograph. The process peaked at 537.84 MiB resident. Total adapter memory rose from 1,422.62 MiB to a sampled peak of 1,890.55 MiB, including other applications. The two tile caches held 6,635,520 bytes together at the end of the comparison.

### 3840 × 2160 framebuffer

The [4K run](../validation/strata-4k.json) requested a 3840 × 2160 physical viewport and checked its size with an OpenGL readback before timing. The window extended beyond a 1920 × 1080 desktop. This tests the application and its framebuffer. A physical 4K display could have different presentation costs. Each row covers 120 updates after warm-up. The opening time in this log precedes the resize.

| Interaction | Average FPS | Median ms | p95 ms | Worst ms | Over 16.67 ms | Final stride |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Orbit | 60.03 | 16.53 | 18.46 | 19.18 | 60 | 2 |
| Pan | 60.01 | 16.51 | 18.43 | 23.83 | 58 | 1 |
| Section | 59.99 | 16.36 | 18.62 | 18.84 | 56 | 1 |
| Light transport | 59.97 | 16.53 | 18.65 | 18.84 | 59 | 1 |
| Two stocks | 60.01 | 16.48 | 18.91 | 19.88 | 59 | 1 |

The renderer skips resampling the photograph while the opaque volume covers it. The 4K run recorded **292 of 600** updates over budget. Process memory peaked at 801.02 MiB. The adapter-wide peak was 2,327.82 MiB. Orbit ended on a coarser set of sites. Stride two samples every second grid position in each axis, which omits sites. The other trials finished at stride one, including Light transport. Stride and site counts record the last batch only.

### 150% scaling

The [fractional-scale run](../validation/strata-hidpi.json) used Qt scaling 1.5, with 985 × 429 logical pixels mapping to 1478 × 644 physical pixels. Each row covers 90 updates after warm-up. There were **220 of 450** updates over the 1/60 second budget. The process peaked at 584.94 MiB resident.

| Interaction | Average FPS | Median ms | p95 ms | Worst ms | Over 16.67 ms | Final stride |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Orbit | 59.96 | 16.46 | 19.18 | 20.93 | 45 | 1 |
| Pan | 60.05 | 16.34 | 20.33 | 21.25 | 42 | 1 |
| Section | 59.98 | 16.34 | 19.09 | 20.40 | 44 | 1 |
| Light transport | 60.04 | 16.41 | 18.54 | 18.68 | 43 | 1 |
| Two stocks | 60.05 | 16.97 | 19.15 | 19.69 | 46 | 1 |

All three trials measure a sequence of orbit and pan actions. They exclude RAW decoding, continuous zoom, export and the time to resolve an individual 1:1 crop. The [grid tests](../tests/test_strata_pixels.py) check coordinate rounding at 100%, 125%, 150%, 175% and 200% display scales. The Windows checks compare the resolved image to a full render, then compare a patch of the composited widget to its source pixels.

## Reproduction

Use the [pinned development environment](BUILD.md) and a desktop session with a visible window. Keep power mode, scaling, display configuration and other GPU work consistent when comparing runs.

~~~powershell
./scripts/test.ps1 -Smoke
.venv/Scripts/python.exe -m validation.strata_navigation --frames 300 --output navigation-local.json
.venv/Scripts/python.exe -m validation.strata_navigation --pixels 3840 2160 --frames 120 --output navigation-4k.json
$env:QT_SCALE_FACTOR = '1.5'
.venv/Scripts/python.exe -m validation.strata_navigation --frames 90 --output navigation-hidpi.json
Remove-Item Env:QT_SCALE_FACTOR
.venv/Scripts/python.exe -m validation.strata_windows --backend cuda --out windows-local.json
.venv/Scripts/python.exe -m validation.strata --backend cpu --out science-local.json
$env:SILVERCELLAR_BACKEND = 'opencl'
$env:SILVERCELLAR_STRATA = 'cpu'
.venv/Scripts/python.exe -m pytest -q tests/test_strata_window.py tests/test_strata_pixels.py tests/test_emulsion.py tests/test_strata_validation.py
Remove-Item Env:SILVERCELLAR_BACKEND
Remove-Item Env:SILVERCELLAR_STRATA
~~~

The [navigation script](../validation/strata_navigation.py) records raw intervals, input and source hashes, device, settings and memory. Run [the chart generator](../scripts/strata_plates.py) with `.venv/Scripts/python.exe -m scripts.strata_plates` to rebuild the plates from the checked-in observations. The [scientific report](STRATA_SCIENCE.md) explains the other experiments and their limits.
