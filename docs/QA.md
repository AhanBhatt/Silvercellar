# Silvercellar 1.0.0 verification

## Package identity

| File | SHA-256 |
| --- | --- |
| Silvercellar-1.0.0-Setup-x64.exe | `d529ae763faf086a6cf1b8fef2a35c1ee0847876eacbc7565516e0a64505f44c` |
| Silvercellar-1.0.0-Portable-x64.zip | `0ba1dea7670af1cd055e4f0f09231fa05bfb6ef2dfd8e06a98f92426e74487a5` |
| Silvercellar-1.0.0-ThirdPartySources.zip | `3e12e1586a445bb2c9031aa6db123c4b09a1e3bc2f81f9a39bb10e4f3e8d8eb2` |

The x64 executable is built from Python 3.13.2 with PyInstaller 6.22.3 and Inno Setup 6.7.3. The frozen build includes the calibrated film tables, Lucide artwork, the two CC0 photo crops, the unchanged profile license and third-party notices. There is no signing certificate in this build. An unsigned Windows application can trigger a reputation warning.

## Automated results on Windows 11

| Run | Observed outcome |
| --- | --- |
| Full locked environment and verified camera files | **102 passed**, including tests that explicitly select the CPU and CUDA implementations |
| Fresh CPU-only runtime environment, no downloaded photos | **83 passed**, 19 skipped. Six require the external camera samples and 13 require CUDA. Colour issued two warnings for optional SciPy and Matplotlib functionality. |
| CPU-only Qt end-to-end exercise | Passed import, edit, comparison, microscope, export and reopen using the offscreen plugin |
| Frozen Windows application | Full-resolution decode of five CC0 camera files and the generated HEIC, then all view and export paths in the smoke test |
| Extracted release ZIP | Archive CRC check passed. Extracted program passed the smoke test with no developer tools on PATH. |
| Windows 11 installer | Installed into a new temporary directory, launched the installed copy, developed and exported the test photograph, restored edits and seed, and uninstalled. The program directory was removed. |
| Independent CPU-only package build | The PowerShell build script produced an installer and portable ZIP in the separate CPU tree. The CPU-only frozen application passed its smoke test. The release includes the CUDA library as well. |

The [desktop smoke harness](../silvercellar/smoke.py) drives actual Qt widgets, the catalog and background workers. It uses an isolated catalog and copies a supplied demo as its input. It changes exposure, makes a virtual copy, switches stocks, undoes and redoes, renders all six looks and five test exposures, opens split, microscope and light table, exports JPEG, PNG, both TIFF variants and the untouched original, and reconstructs the window from the saved catalog. The extended check also decodes ARW, NEF, CR3, DNG, iPhone 12 Pro ProRAW and HEIC. This is a programmatic workflow test. It does not require interacting with an OS file picker.

An early frozen build failed to load a Cython dependency for Little CMS. The corrected [packaging recipe](../Silvercellar.spec) explicitly includes it. The hashes here identify the retested build.

## Fresh offline installation

**Passed** on a disposable VMware Workstation VM with a new 64 GB disk, four vCPUs, 6 GB RAM, no network adapter, no GPU passthrough and no developer Python. The guest ran [Windows Server 2025 Standard Evaluation](https://www.microsoft.com/en-us/evalcenter/download-windows-server-2025) with Desktop Experience, build 26100. A separate Windows 11 run covered the real laptop and GPU. The fresh guest was a server edition of Windows.

The guest checked network availability, Python launchers on PATH, Python registry entries and the absence of a previous installation. A read-only virtual DVD carried the exact installer identified above and six additional sample inputs. The guest hashed the installer before running Inno Setup. It loaded the installed program on CPU using the native Windows Qt platform. All three process exit codes were zero. The program verified that its test original was unchanged and its saved seed and exposure survived reopening. The uninstaller removed the installed directory.

The release contains the [guest test result](offline-smoke.json), [guest serial log](offline-install.txt) and [Windows 11 packaged smoke result](windows-smoke.json). The guest's serial port replaced non-ASCII punctuation with question marks. The JSON retains the original Unicode labels.

### Visual review

Inspected the native Windows widgets at [100%](screens/darkroom.png) and [150%](screens/split-150.png), including [contact sheet](screens/contact.png) and [microscope](screens/scope.png) views. Inspected a one-to-one pixel crop of the developed JPEG around bright signage, architectural texture and a dark sky. Qt's separate offscreen test platform lacked Windows font rendering. Visual review used the native Windows platform.

### Numerical scope

The [full report](measurements.md) measures pre-inversion density, Status M interpretation, MTF in cycles/mm, grain through a 48 µm aperture, point lights, CPU and CUDA agreement and 12/24/48 MP timings. [Reference results](reference.json) cover 2,197 in-gamut patches per measured color stock on the calibrated print path. These comparisons check the specific tested models. They do not establish equivalence to a physical negative in arbitrary lighting.

The [workflow tests](../tests/test_workflow.py) verify metering reuse, the absence of a partial export on interruption and exact agreement of 32-bit float TIFF values with the native output array. They compare a central window to the film sampler at identical pitch. Separate [engine tests](../tests/test_engine.py) exercise subpixel integration, matched tile boundaries and memory backoff.

### Hosted CI

The GitHub Actions runner did not start because the account was blocked for billing or usage limits. The Windows regression commands were run locally in a fresh CPU-only environment. No hosted CI pass is claimed. The private repository contains the [Windows test workflow](../.github/workflows/windows.yml) and the [manual installer workflow](../.github/workflows/clean.yml).
