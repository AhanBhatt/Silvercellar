# Silvercellar 2.1.1  /  Strata release checks

[Interactive guide](STRATA.md) · [Numerical validation](STRATA_SCIENCE.md) · [Recorded frame times](../validation/strata-navigation.json) · [Build and test](BUILD.md)

## Windows distribution

The Windows 11 x64 build compiled the CPU and CUDA engines, built the editor and OpenFX integrations and froze the application with PyInstaller. Inno Setup built the per-user installer. Both distributions are unsigned. Compare these SHA-256 values and the release manifest against a trusted copy before running the binaries.

| Asset | SHA-256 |
| --- | --- |
| Silvercellar-2.1.1-Setup-x64.exe | `41cbfa4263e2f8f03e74e7f14512d8a87cc95636bb0a2cdc2e7539109293c56a` |
| Silvercellar-2.1.1-Portable-x64.zip | `f919e643b1ae758b1e4efdb1c2175915e4f298d6128954bfe8a4f8a63c684e4f` |
| Silvercellar-2.1.1-ThirdPartySources.zip | `52521940bb233e8a4f4b4430d6148a2920d3e19d93539ffd7c7e731878e97d3e` |

- **[Installed copy](strata-installed.json)**. The installer harness required no prior installation. It installed into a fresh directory, launched the actual executable with a restricted PATH, exercised CUDA and desktop OpenGL, then ran the uninstaller and verified directory removal. This first test ran on the development laptop.
- **[Isolated installation](strata-offline.json)**. The [Windows Server 2022 run](https://github.com/AhanBhatt/Silvercellar/actions/runs/50516648656) downloaded the installer from the public prerelease and verified the digest above. A fresh container without a network interface or developer Python installed the program, ran the CPU renderer and software microscope offscreen, exported all five formats, reopened the catalog, uninstalled the program and verified directory removal. The linked record preserves the container digest, returned JSON fields and individual evidence file hashes. This check supplements the interactive desktop tests on Windows 11.
- **[Portable copy](strata-portable.json)**. Extracted the released ZIP into a new directory, restricted PATH and ran its executable with OpenCL development and the software microscope. OpenCL ran on the available hardware. Independent AMD and Intel hardware checks remain open.
- All three runs loaded 18,432 sites on the initial test view, resolved all four modes plus a two-stock comparison and a linked 1:1 pixel reading, exported five file types and reopened the catalog. They also exercised HDR image I/O, subject masking, recommendations, recipe exchange, a LUT and a three-frame video. The external OpenFX test host loaded the packaged filter and passed its stock, control, pixel layout, seek and bypass checks. No new commercial editor host certification is implied.
- The release build reported **305 passed, 3 skipped**. The skipped cases required OpenCL as the active engine. The separate OpenCL run with software graphics passed 69 tests and skipped the three CUDA variants. OpenGL regressions also ran at 150% Qt scaling. Tests check clipped rays, deterministic revisits, software cancellation, picking, pan, orbit, navigator targeting, camera persistence, scan inversion and independent B edits. The first software test captured the window too early. The updated test waits for the current pose and also checks spatial variation in a central 128 × 128 patch of each visible pane. The Windows recordings and final screenshots were inspected across modes. The screenshots are illustrative and do not define universal pixel-exact baselines across drivers.

A separate CPU-only run with offscreen Qt passed 271 tests and skipped 37 device-dependent cases. On two hosted CPU runs, the additional desktop self-test reached a 90-second deadline shared by five serial exports. All 14 desktop regression tests had passed before this deadline. The released installer passed the same five-export check inside the isolated guest. [The follow-up test change](https://github.com/AhanBhatt/Silvercellar/commit/e26ed73) applies the deadline separately to each file and records the wait times. It changes only the self-test on the main branch. The tagged executable and release archives retain the original self-test.

## Navigation benchmark

![Measured time per Qt viewport swap](gallery/strata-timing.png)

Windows 11 build 26300, RTX 5070 Laptop GPU with 8 GB VRAM, driver 621.47, 32 GB system RAM and Qt 6.12.1. The visible 1440 × 924 main window had a 1142 × 646 viewport at 100% scaling. One trial splits this area into two panes. Hansaplatz, 1800 × 1200, Portrait 400, 35 mm, seed 417, 0.085 µm per logical pixel. Each trial uses 12 warm-up frames and 300 timed updates at stride one.

| Interaction | Average FPS | Median ms | p95 ms | Worst ms | Over 16.67 ms | Final stride |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Orbit | 59.96 | 16.49 | 19.10 | 20.51 | 147 | 1 |
| Pan | 60.00 | 16.47 | 19.04 | 21.02 | 146 | 1 |
| Section | 59.99 | 16.54 | 19.09 | 20.86 | 143 | 1 |
| Light transport | 60.01 | 16.54 | 18.92 | 23.11 | 145 | 1 |
| Two stocks | 59.98 | 16.77 | 19.13 | 21.48 | 153 | 1 |

The trial changes the workspace camera, requests a paint and waits for a Qt frame swap after that paint. Timing excludes display scanout and input-device latency. In a two-pane trial the clock follows the primary widget in the composited window. The driver and compositor can limit swaps. **734 of 1,500** updates took longer than 1/60 second. Averages near 60 FPS do not guarantee a deadline.

The first batch appeared 359.92 ms after entering Strata from a developed photograph. The process peaked at 536.57 MiB resident. Total adapter memory rose from 1,399.88 MiB to a sampled peak of 1,746.84 MiB, including other applications. The two tile caches held 6,635,520 bytes together at the end of the comparison.

### 3840 × 2160 framebuffer

The [4K run](../validation/strata-4k.json) requested a 3840 × 2160 physical viewport and checked its size with an OpenGL readback before timing. The window extended beyond a 1920 × 1080 desktop. This tests the application and its framebuffer. A physical 4K display could have different presentation costs. Each row covers 120 updates after warm-up. The opening time in this log precedes the resize.

| Interaction | Average FPS | Median ms | p95 ms | Worst ms | Over 16.67 ms | Final stride |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Orbit | 59.99 | 16.30 | 18.59 | 24.57 | 58 | 2 |
| Pan | 59.99 | 16.36 | 18.57 | 25.20 | 56 | 1 |
| Section | 59.98 | 16.27 | 18.70 | 25.71 | 58 | 1 |
| Light transport | 60.03 | 16.41 | 18.66 | 25.29 | 56 | 1 |
| Two stocks | 60.00 | 15.74 | 19.22 | 24.58 | 55 | 1 |

The renderer skips resampling the photograph while the opaque volume covers it. The 4K run recorded **283 of 600** updates over budget. Process memory peaked at 764.11 MiB. The adapter-wide peak was 2,189.39 MiB. Orbit ended on a coarser set of sites. Stride two samples every second grid position in each axis, which omits sites. The other trials finished at stride one, including Light transport. Stride and site counts record the last batch only.

### 150% scaling

The [fractional-scale run](../validation/strata-hidpi.json) used Qt scaling 1.5, with 985 × 429 logical pixels mapping to 1478 × 644 physical pixels. Each row covers 90 updates after warm-up. There were **222 of 450** updates over the 1/60 second budget. The process peaked at 584.73 MiB resident.

| Interaction | Average FPS | Median ms | p95 ms | Worst ms | Over 16.67 ms | Final stride |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Orbit | 59.99 | 16.39 | 19.56 | 20.70 | 44 | 1 |
| Pan | 59.98 | 16.90 | 19.23 | 21.33 | 48 | 1 |
| Section | 60.08 | 16.73 | 19.52 | 21.34 | 46 | 1 |
| Light transport | 60.01 | 16.37 | 19.19 | 20.10 | 44 | 1 |
| Two stocks | 60.00 | 16.29 | 19.38 | 20.74 | 40 | 1 |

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
