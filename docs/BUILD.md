# Building Silvercellar on Windows

The shipped app runs entirely offline. A developer checkout obtains build tools, locked Python packages and optional test media. Use a short local path, Python 3.13 x64 on PATH, Git, PowerShell 7 and the Visual Studio C++ desktop workload with the Windows SDK. A CUDA build also needs MSVC compatible with the installed NVIDIA toolkit. The reference machine used Python 3.13.2, MSVC 14.44 and CUDA 13.2.

## Development

Run from the repository root.

```powershell
./scripts/setup.ps1 -Samples
.venv/Scripts/python.exe -m silvercellar
./scripts/test.ps1 -Smoke
```

The full [lock](../requirements.lock) includes the reference, numerical tooling, PyMuPDF for plot extraction and the upstream GUI dependencies. For application and test work only, use `./scripts/setup.ps1 -RuntimeOnly`. This uses [tests.lock](../tests.lock) and [runtime.lock](../runtime.lock). Omit `-Samples` to run without the large RAW test files. The corresponding tests report skips. CPU-only machines can add `-CpuOnly`. For a forced CPU test, use a fresh tree without a pre-existing `cuda.dll`.

The native build emits `silvercellar/physical/cpu.dll` and optionally `cuda.dll` beside the shared C++/CUDA source. These are ignored build outputs. The application selects a backend at runtime. When launched from source it can trigger the build if the CPU library is absent. Close any running source-mode windows before rebuilding, as Windows locks loaded DLLs.

## Profiles and verification

The release includes fitted tables. Regeneration is only necessary for changes to the reference, data or model. The development lock pins [spektrafilm 3bb2c2d](https://github.com/andreavolpato/spektrafilm/tree/3bb2c2d2801ff68b92019cf1dbcbb133d60832bc). Its current public constructor is `init_params`, wrapped by `create_params` in the builder. Python's `simulate` remains the reference for the calibrated print path.

```powershell
.venv/Scripts/spektrafilm-lut.exe list film
.venv/Scripts/spektrafilm-lut.exe list print
.venv/Scripts/python.exe -m validation.digitize
.venv/Scripts/python.exe scripts/bake_engine.py
./scripts/test.ps1 -Validate -Benchmarks
```

Review any new tables and the profile changelog before committing changes. The [digitization protocol](../validation/README.md) explains holdout selection, source editions and uncertainty. The [test script](../scripts/test.ps1) writes new measurements and benchmarks only when requested. `python -m validation.report` rejects mismatched renderer fingerprints. CPU-only runs cannot establish GPU agreement. Keep the machine idle for benchmarking and record your actual hardware.

## Data, artwork and attribution

| Rebuild command, in the activated development environment | Inventory |
| --- | --- |
| `python scripts/fetch_photos.py --raw --demos` | [Per-file CC0 declarations and panorama projections](../scripts/photos.json) |
| `python -m validation.digitize` | [Manufacturer graphs and Status M reference](../validation/datasheets.json) |
| `python scripts/tools.py artwork inno gh` | [Lucide, Inno Setup and optional GitHub CLI](../scripts/tools.json) |
| `python scripts/notices.py` | [Runtime wheel and upstream notices](../silvercellar/data/licenses/ThirdParty.txt) |
| `python scripts/third_party_sources.py` | [Companion source inventory](../scripts/third_party_sources.json) |

The two demos and a small selection of SVG controls are vendored. Other downloaded files and tests live in `.cache`. The notices script reads installed distributions, so use the locked Windows runtime versions. The source companion supports `--offline` when its inventory is cached. The open-source libraries are distributed with their respective notices. Proprietary Microsoft and NVIDIA runtime sources are outside that archive. Vendor packages can contain further changes to their upstream releases.

## Installer and portable ZIP

```powershell
./scripts/build.ps1
./scripts/verify-install.ps1
```

The [build script](../scripts/build.ps1) compiles the native libraries, tests the code, creates a separate minimal Python environment, checks the pinned Inno package, runs PyInstaller and Inno Setup, smoke-tests the frozen directory and makes the portable ZIP. The optional `-CpuOnly` switch excludes CUDA from packaging. Inno installs into the current user's local Programs directory. A controlled PATH prevents incidental development libraries from being bundled.

The [installer harness](../scripts/verify-install.ps1) performs a short-lived installation with no shortcuts, verifies the app, then runs that copy's uninstaller. It refuses to touch an existing installation. The built-in `Silvercellar.exe --self-test <empty-output-directory>` uses a separate catalog, imports the bundled photo, performs edits, exercises all views, queues all output types and reopens the catalog. A `samples` subfolder in that directory enables additional decoding checks. The output is local JSON, screenshots and test exports. Use a new folder each time.

[Windows regression CI](../.github/workflows/windows.yml) runs the CPU tests and Qt smoke path without downloading camera samples. The optional [offline installer workflow](../.github/workflows/clean.yml) takes the numeric GitHub asset ID and SHA-256 of a private installer. It requires Windows containers on the runner. [QA](QA.md) distinguishes local runs from hosted checks.

## Private release

Keep the remote private and confirm owner, branch and clean working tree. Test the exact installer, then run `./scripts/release-files.ps1` from the intended release commit. This archives the tracked sources and assembles the validation report and checksums. The release directory should contain both binaries, the project source ZIP, companion source ZIP, validation report and SHA256SUMS.txt. Verify digests after upload. Release preparation does not upload files or modify account settings.
