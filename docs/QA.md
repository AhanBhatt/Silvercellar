# Silvercellar 2.0.0 verification

## Distribution

The two Windows binaries are unsigned. No publisher certificate was available in the Windows personal certificate stores. Check the hash against the private release record before installation. No change to Windows trust settings is required by the application.

| File | SHA-256 |
| --- | --- |
| Silvercellar-2.0.0-Setup-x64.exe | `dfb472f3161b5147f74cfbb34220d0338cdfeccca6538633f61f28673a253518` |
| Silvercellar-2.0.0-Portable-x64.zip | `e8d519f7321ae329b44967bbd3ddb89b448115368b5129d240780f4f3a136256` |
| Silvercellar-2.0.0-ThirdPartySources.zip | `d4fd3db31d5c59d78f386998c930480bae8582b7baff62838689870ebf5ae3fb` |

The [release](https://github.com/AhanBhatt/Silvercellar/releases/tag/v2.0.0) supplies a checksum manifest for all seven payloads. The [publication record](release-assets.json) includes the checksum of that manifest. All eight GitHub digests matched after publication. The tag points to 2344622. Run the verification tool at that commit. The [verification tool](../scripts/verify_release.py) checks ZIPs, matches source and gallery inventories to Git, compares separate integration files to the portable copy, and optionally compares every remote digest. [Build instructions](BUILD.md) describe the commands.

## Windows tests

| Exercise | Observations |
| --- | --- |
| Complete development environment | 195 passed, including numerical, UI, video, reference calibration, catalog integrity, update handoff, editor and backend checks. The final build ran the suite before freezing. |
| Minimal environment | A separate archive at 1861b27, with the runtime and test locks, CPU renderer and no camera downloads, passed 171 tests and skipped 23. Colour warned that optional SciPy and Matplotlib functions were absent. The Qt smoke test passed. After applying the final shot detection change, all 19 CPU video and Motion tests passed in the same clean environment. |
| Frozen desktop | Native Windows Qt with the system-only PATH. Built-in RAW, HEIF, OpenEXR, JPEG, PNG and TIFF components loaded. The application ran its [end-to-end smoke test](../silvercellar/smoke.py). |
| Installed application | Installed the final x64 installer to a new directory under Windows 11. Ran [the installed copy with CUDA](windows-smoke.json), verified the saved edits after reopen and uninstalled. The application directory was removed. |
| Portable archive | Validated ZIP CRCs and extracted all 535 entries. [The extracted executable](portable-smoke.json) passed with AMD OpenCL selected and no development environment on PATH. |
| OpenFX | The native suite harness loaded the packaged bundle and exercised the frozen worker. It passed 53 stocks, 12 controls, premultiplied RGBA, negative row stride, out-of-order requests at frames 3, 17 and 3, and bypass. |
| Editor exchange | The native launcher delivered two Unicode TIFF paths to a stub host in order. [TIFF and host contract tests](EDITORS.md#test-coverage) exercise real edited output, sidecars, multiple generations and cancellation. |
| Update source | The release client queried the live private API, excluded the v2 draft and staged the v1 installer. Downloaded bytes matched the original. [Automatic handoff checks](UPDATES.md#verification-scope) use test doubles. |

The smoke test creates a temporary catalog, imports a copy of a sample and changes exposure. It makes a virtual copy, switches stock, checks undo and redo, renders contact sheets and exposure strips, opens the microscope, queues files and compares the unchanged source bytes. It checks that reopening restores exposure and grain seed. Additional checks cover a subject mask, five suggestions, an extended recipe, a floating-point OpenEXR, a 17³ LUT and three decoded frames from an actual H.264 export.

## Clean offline Windows installation

**Passed.** A fresh 60 GB virtual disk in VMware Workstation ran [Windows Server 2025 Standard Evaluation with Desktop Experience](https://www.microsoft.com/en-us/evalcenter/download-windows-server-2025), build 26100, with six virtual CPUs and 8 GiB RAM. This clean guest tested CPU operation. The separate Windows 11 tests above covered physical graphics hardware.

Windows Setup and the testing media were mounted as virtual DVDs. The guest had no network adapter and no GPU passthrough. The harness checked for an existing installation, Python launchers, Python registry entries and an active network. It computed the installer hash inside the guest before running setup. The hash matched the exact installer listed above.

1. Install 2.0.0 and run the packaged self-test. Decode five RAW files, including ProRAW, and a HEIC file in addition to the regular smoke inputs.
2. Check the original 1.0.0 installer against its pinned digest and install over 2.0.0. Check the executable version and run the 1.0.0 self-test.
3. Install 2.0.0 again, check the executable version and repeat the v2 smoke test. Uninstall and check removal of the program folder.

All seven processes exited with code 0. The [guest serial log](offline-install.txt) reports the v2 installer hash and exit codes. The [first installed smoke report](offline-smoke.json) retains the original Unicode camera dimensions. The serial port replaced non-ASCII punctuation with question marks. The guest invoked the installers directly. Catalog migration and update downloading were tested separately.

## Migrating from version 1

A copy of the v1.0.0 package smoke catalog supplied four frame records, five queued job records, one preference and no named recipes. The [migration test](../validation/migration.py) compared every initial database row, edited a copy with a v2-only stock, undid the change and checked SQLite integrity. The legacy SHA-256 remained unchanged. Developing the original saved Night 640T job at +1 EV on CUDA reproduced all **6,480,000 linear RGB components** of the v1 32-bit TIFF exactly. This is a regression check on one versioned job. [Record with the recipe and digests](../validation/migration.json)

To repeat, run the original portable 1.0.0 program with `--self-test` and a fresh absolute output folder. After it exits, run `.venv/Scripts/python.exe -m validation.migration <folder>` from the v2 checkout. Use a dedicated test folder. Each invocation of the desktop self-test uses a fresh frame seed.

## Video and photography

- [Motion](MOTION.md) includes short 1080p and 4K clips with known cut and sound timing. Tests cover random seeks, repeatability, variable timestamps, checkpoint recovery and HDR metadata. A [second exercise](gallery.md#experiments-and-recordings) used three photograph pans. The initial detector missed the cut at frame 48. The revised detector checks scene structure as well as code values. It found both cuts at 48 and 96, with all 144 timestamps retained. The correction has regression tests for an exposure change and a pan. Hard-cut detection can still fail on unfamiliar footage.
- [Numerical validation](measurements.md) covers published neutral density, MTF, 48 µm granularity, point sources and backend agreement. [Independent real scan comparisons](comparison.md) show much larger errors than implementation comparisons. A spectral model cannot recover clipped data or a unique spectrum from RGB. Neither the look of every emulsion nor device-specific scanner or lens accuracy has been independently established.
- [Performance tests](performance.md) distinguish worker latency from widget paint and full export. [OpenCL checks](OPENCL.md) exercise both AMD and NVIDIA. Intel hardware was unavailable.
- [Roll analysis](../validation/roll.json) used 512 distinct 448 × 299 JPEG variations. The UI recorder verified [60 simultaneous proofs](gallery/roll.png). This does not measure importing 512 full-size RAW files.
- The [blind viewer](comparison.md#reproduction) has a scoring and randomization test. No human preference ratings were collected. Direct competitor timings cover [Negs](NEGS.md), spektrafilm and a G’MIC control. There are no Dehancer or FilmMatch timings.

## Visual checks

Reviewed the actual [desktop](gallery/develop.png), [microscope](gallery/microscope.png), [reference proofs](gallery/reference.png), [motion timeline](gallery/motion.png), [roll](gallery/roll.png), [sky selection](gallery/sky.png), four photograph pairs and the grain, lens and halation details. The sky selector can leave gaps in bright cloud bands. Confirm selection overlays before applying a local adjustment.

GitHub returned rendered HTML for the repository README. Local headless Edge checks used that HTML, the tracked images and the light and dark styles from github-markdown-css 5.9.0. All 13 figures decoded with sections expanded. Both styles fit 1140 px and 420 px browser widths. The offline gallery loaded four equal-dimension pairs. Its keyboard divider and 375 px layout passed. The offline film browser decoded all 53 proofs and returned the expected evidence counts. Search, cross-filter comparison, keyboard dismissal, changing a comparison film and the empty state passed. This checks Markdown rendering and approximates the site's themes. A signed-in visual session on the live website was unavailable.

## External limits

The named commercial hosts Resolve, Lightroom Classic, Photoshop and Capture One were unavailable. Native, file and host API tests cannot certify those applications. An Intel adapter, a publisher certificate and a human blind panel were unavailable. GitHub Actions declined to launch due to account billing or spending limits. Local Windows tests and the isolated guest are separate from hosted CI. [Windows workflow](../.github/workflows/windows.yml) · [Optional offline container](../.github/workflows/clean.yml)
