# Silvercellar 2.1.0  /  Strata release checks

[Interactive guide](STRATA.md) · [Numerical validation](STRATA_SCIENCE.md) · [Recorded frame times](../validation/strata-navigation.json) · [Build and test](BUILD.md)

## Windows distribution

The Windows 11 x64 build compiled the CPU and CUDA engines, built the editor and OpenFX integrations and froze the application with PyInstaller. Inno Setup built the per-user installer. Both distributions are unsigned. Compare these SHA-256 values and the release manifest against a trusted copy before running the binaries.

| Asset | SHA-256 |
| --- | --- |
| Silvercellar-2.1.0-Setup-x64.exe | `dc7b1cf7ef8eebdc40bc58f13251973f4009a82d5b2962ffe617e30b2a7afe39` |
| Silvercellar-2.1.0-Portable-x64.zip | `64bbd877dd34b44d4b47dc241ee5ce45c7bdc0dd20164c3e4d755716290e2427` |
| Silvercellar-2.1.0-ThirdPartySources.zip | `fbe9cc2d564557fb8418f277d212d3c8ffb834b2e82b883f40f8bb4e50a6368b` |

- **[Installed copy](strata-installed.json)**. The installer harness required no prior installation. It installed into a fresh directory, launched the actual executable with a restricted PATH, exercised CUDA and desktop OpenGL, then ran the uninstaller and verified directory removal. The test ran on the development laptop. The fresh offline guest results in [the earlier report](QA.md) concern 2.0.0 only.
- **[Portable copy](strata-portable.json)**. Extracted the released ZIP into a new directory, restricted PATH and ran its executable with OpenCL development and the software microscope. OpenCL ran on the available hardware. Independent AMD and Intel hardware checks remain open.
- Both runs loaded 18,432 sites on the initial test view, resolved all four modes plus a two-stock comparison, exported five file types and reopened the catalog. They also exercised HDR image I/O, subject masking, recommendations, recipe exchange, a LUT and a three-frame video. The external OpenFX test host loaded the packaged filter and passed its stock, control, pixel layout, seek and bypass checks. No new commercial editor host certification is implied.
- The release build reported **273 passed, 3 skipped**. The skipped cases required OpenCL as the active engine. A separate OpenCL pass exercised those cases. OpenGL regressions also ran at 150% Qt scaling. Tests check clipped rays, deterministic revisits, software cancellation, picking, pan, orbit, navigator targeting, camera persistence, scan inversion and independent B edits. The recorded Windows captures were inspected across modes. The screenshots are illustrative and do not define universal pixel-exact baselines across drivers.

## Navigation benchmark

![Measured time per Qt viewport swap](gallery/strata-timing.png)

Windows 11 build 26300, RTX 5070 Laptop GPU with 8 GB VRAM, driver 621.47, 32 GB system RAM and Qt 6.12.1. The visible 1440 × 924 main window had a 1142 × 646 viewport at 100% scaling. One trial splits this area into two panes. Hansaplatz, 1800 × 1200, Portrait 400, 35 mm, seed 417, 0.085 µm per logical pixel. Each trial uses 12 warm-up frames and 300 timed updates at stride one.

| Interaction | Average FPS | Median ms | p95 ms | Worst ms | Over 16.67 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Orbit | 59.99 | 16.49 | 18.59 | 19.98 | 143 |
| Pan | 60.00 | 16.44 | 18.27 | 19.43 | 143 |
| Section | 59.98 | 16.44 | 18.28 | 19.27 | 145 |
| Light transport | 60.00 | 16.47 | 18.36 | 19.42 | 145 |
| Two stocks | 59.98 | 16.60 | 18.75 | 20.61 | 144 |

The trial changes the workspace camera, requests a paint and waits for a Qt frame swap after that paint. It measures application throughput through presentation to Qt, excluding display scanout and input-device latency. A two-pane trial times the primary widget in the composited window. The driver and compositor can limit swaps. The run averaged close to 60 FPS, with **720 of 1,500** individual updates longer than 1/60 second. Averages do not guarantee a deadline.

Opening the first batch from a developed photo took 365.58 ms in this run. The process peaked at 539.28 MiB resident. Total adapter memory in use rose from an initial 1,259.75 MiB to a sampled peak of 1,726.49 MiB. This adapter-wide measure includes other applications. The two tile caches together held 5,971,968 bytes at the end of the comparison. Neither a cold RAW decode, 4K monitor nor continuous zoom was timed here.

## Reproduction

Use the [pinned development environment](BUILD.md) and a desktop session with a visible window. Keep power mode, scaling, display configuration and other GPU work consistent when comparing runs.

~~~powershell
./scripts/test.ps1 -Smoke
.venv/Scripts/python.exe -m validation.strata_navigation --frames 300 --output navigation-local.json
.venv/Scripts/python.exe -m validation.strata --backend cpu --out science-local.json
$env:SILVERCELLAR_BACKEND = 'opencl'
$env:SILVERCELLAR_STRATA = 'cpu'
.venv/Scripts/python.exe -m pytest -q tests/test_strata_window.py tests/test_emulsion.py tests/test_strata_validation.py
Remove-Item Env:SILVERCELLAR_BACKEND
Remove-Item Env:SILVERCELLAR_STRATA
~~~

The [navigation script](../validation/strata_navigation.py) records raw intervals, input and source hashes, device, settings and memory. Run [the chart generator](../scripts/strata_plates.py) with `.venv/Scripts/python.exe -m scripts.strata_plates` to rebuild the plates from the checked-in observations. The [scientific report](STRATA_SCIENCE.md) explains the other experiments and their limits.
