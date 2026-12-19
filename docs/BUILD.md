# Building Silvercellar 2.2.0 on Windows

The web distribution uses a separate [WASI and Pages build](BROWSER.md#reproduce). It shares the film model and stock tables. The Windows build does not need the browser toolchain.

The packaged app and its film tables work offline. A new development checkout needs network access for its locked dependencies, build tools and any optional validation data. The release includes the installer, portable app, companion sources and validation material.

## Set up the checkout

Use a short local path, Git, PowerShell 7, Python 3.13 x64 on PATH, the Visual Studio Desktop development with C++ workload and the Windows SDK. Run commands from the repository root. The reference build used Python 3.13.2, MSVC 14.44 and CUDA 13.2. Close running source-mode windows before rebuilding their DLLs.

~~~powershell
./scripts/setup.ps1 -RuntimeOnly
$py = '.\.venv\Scripts\python.exe'
& $py -m silvercellar
./scripts/test.ps1 -Smoke
~~~

- **Application development** uses [tests.lock](../tests.lock), which includes [runtime.lock](../runtime.lock). The latter pins PySide6, OpenImageIO, rawpy, imagecodecs, Pillow, pillow-heif, tifffile, OpenCV headless, PyAV, NumPy and the packaging tools. The editor uses OpenCV DNN with the bundled U²-Net model. The installed application requires no developer Python.
- **Profile regeneration and comparison work** use the full [requirements.lock](../requirements.lock). Run `./scripts/setup.ps1 -Samples` to install the authoring environment and fetch the checksum-verified camera samples. Omit `-Samples` to skip those downloads. Tests that require missing samples report skips.
- **Native libraries** are compiled by [build-engine.ps1](../scripts/build-engine.ps1) into `silvercellar/physical`. MSVC builds `cpu.dll`. With a compatible toolkit and `nvcc.exe` available, the script also builds `cuda.dll` with static CUDA runtime, compute 7.5 PTX and native SM 120 code. Use `-CpuOnly` on setup and packaging to omit CUDA. Building without CUDA still permits OpenCL on supported drivers.
- **Renderer selection** tries CUDA, OpenCL and CPU in that order. Set `$env:SILVERCELLAR_BACKEND = 'cpu'` before launch for a CPU check. Set it to `'auto'` to restore discovery. The [OpenCL backend](OPENCL.md) loads Windows' system loader and compiles the shipped kernels through the driver. It needs an OpenCL 1.2 GPU driver with a compiler. After changing shared pixel stages in `renderer.cu`, run `& $py scripts/bake_opencl.py`, review `silvercellar/opencl_kernels.py` and test the regenerated code.

## Regenerate profiles when source data or the model changes

The checkout includes fitted data for 53 stock choices, including named donor adaptations and creative looks. Building the app uses these files directly. Regeneration uses the full development environment, pinned [spektrafilm](https://github.com/andreavolpato/spektrafilm/tree/3bb2c2d2801ff68b92019cf1dbcbb133d60832bc), [Spectral Film LUT](https://github.com/JanLohse/spectral_film_lut/tree/dd6b3ff2131c3c52ffabcc72196d71d73e717a2c), Colour, SciPy and PyMuPDF.

~~~powershell
$py = '.\.venv\Scripts\python.exe'
& $py -m validation.digitize
& $py scripts/bake_engine.py
& $py scripts/bake_stocks.py
& $py -m scripts.print_stocks
& $py scripts/validate_stocks.py
& $py -m pytest -q tests/test_stocks.py tests/test_engine.py
~~~

The [digitization protocol](../validation/README.md) describes the [manufacturer references](../validation/datasheets.json). The [stock builder](../scripts/bake_stocks.py) verifies [additional data](../scripts/stock_sources.json) in `.cache/stocks`. The [enlarger builder](../scripts/print_stocks.py) then calculates alternate paper projections from those baked negative tables. Review the generated arrays, held-out response errors and [stock report](STOCKS.md) before committing. Include the [original profile notice](../silvercellar/data/profiles/CHANGELOG.txt), [additional stock notice](../silvercellar/data/profiles/STOCKS_CHANGELOG.txt) and [enlarger attribution](../silvercellar/data/enlarger/NOTICE.txt) with their data. The fit checks cannot independently verify every stock, scanner or chemistry setting.

## Verify video and external editors

~~~powershell
$py = '.\.venv\Scripts\python.exe'
./scripts/build-ofx.ps1 -Test
./scripts/build-editor.ps1
./scripts/test-editor.ps1
& $py -m pytest -q tests/test_video.py tests/test_motion_dialog.py tests/test_roundtrip.py
& $py -m validation.video
& $py -m validation.video --encoder nvenc-pq --out validation/motion_nvenc.json
~~~

The final command requires a compatible NVIDIA GPU and driver with 10-bit HEVC NVENC. Software H.264, HEVC and ProRes encoders work separately from film renderer selection. The [Motion checks](MOTION.md) use synthetic 1080p and UHD clips to verify shot boundaries, repeated seeks, audio timing and colour tags. The tests also exercise variable frame timing, keyframes, checkpoint recovery and HDR and log transforms. Preview is silent and uses the SDR desktop display path.

- The [OpenFX build](../scripts/build-ofx.ps1) compiles the Win64 filter against the included OpenFX headers, generates the stock list and adds attribution files. The native harness loads the real plug-in, renders premultiplied frames and exercises repeatable seeking. The worker exchanges frames over local shared memory. Recompile the bundle when stock ordering changes.
- The [external editor build](../scripts/build-editor.ps1) creates `build/editor/Silvercellar Editor.exe`. The native test uses a local stub host to check Unicode argument handling. Qt tests develop real TIFFs, preserve originals and reopen previous settings. Optional Lua 5.1 and JavaScript API simulators require Node and Lupa. See [editor tests](EDITORS.md#test-coverage).
- Test in the commercial hosts separately. Follow [Resolve installation](../ofx/README.md) and [Lightroom Classic, Photoshop and Capture One setup](EDITORS.md). The harness and simulators do not establish host compatibility. The optional OpenFX system installation requires elevation. The application installer itself runs per user.

## Measure and review

Run the following selectively on a quiet machine with the full development environment and suitable hardware. These commands can replace tracked validation records.

~~~powershell
./scripts/test.ps1 -Validate -Benchmarks
& $py -m validation.opencl
& $py -m validation.roll
& $py -m validation.interactive .\silvercellar\data\demos\Hansaplatz.jpg
& $py -m validation.quality --out .cache/local-quality.json
~~~

The [test script](../scripts/test.ps1) runs pytest, manufacturer response measurements, calibrated reference comparisons, profiling and 12, 24 and 48 MP export checks. Its report checks renderer fingerprints. Refresh both measurements and benchmarks after renderer changes. Check [the engine](ENGINE.md), [OpenCL](OPENCL.md) and [the measurement report](measurements.md) for test scope. A CPU run alone cannot establish GPU agreement.

For real capture pairs, competing renderers and blinded viewing, follow the [comparison protocol](comparison.md). The comparison tools and third-party reference photos stay in `.cache`. A test of the blind-viewing software supplies no human preference data. After fetching camera samples, rebuild the gallery and widget demonstrations with `& $py -m scripts.gallery` and `& $py -m scripts.record`. These commands write to `docs/gallery` and use the Windows fonts named by [gallery.py](../scripts/gallery.py).

## Audit build inputs and notices

Create a separate runtime-only packaging environment. The [build script](../scripts/build.ps1) performs the environment setup automatically. To refresh notices before freezing, use these commands.

~~~powershell
$py = '.\.venv\Scripts\python.exe'
$package = '.\.venv-package\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $package)) {
    & $py -m venv .venv-package
}
& $py -m pip --python $package install --disable-pip-version-check -r runtime.lock
& $package scripts/notices.py
& $package scripts/third_party_sources.py
~~~

| Material | Verification |
| --- | --- |
| Camera samples and demos | `& $py scripts/fetch_photos.py --raw --demos` uses [photo hashes and CC0 declarations](../scripts/photos.json). |
| Control icons and installer tooling | `& $py scripts/tools.py artwork inno` uses the [tool hashes](../scripts/tools.json). The optional `gh` target obtains GitHub CLI. |
| Segmentation model | Check `silvercellar/data/u2netp.onnx` against the U2NetP ONNX record in the [source inventory](../scripts/third_party_sources.json) and include [U2Net.txt](../silvercellar/data/licenses/U2Net.txt). |
| Native and Python notices | Rebuild [ThirdParty.txt](../silvercellar/data/licenses/ThirdParty.txt) using the package environment and include `IntelIPP.rtf` unchanged. The OpenFX bundle also includes SDK and application notices. |
| Third-party sources | The [archive builder](../scripts/third_party_sources.py) checks upstream SHA-256 values, the PyAV FFmpeg build recipe and each final ZIP member. Use `--offline` after populating `.cache/io`. |

PyAV supplies the FFmpeg DLLs and codec libraries. The upstream FFmpeg configuration patch changes the runtime licence label. Include the x264 and x265 GPL notices, source, vendor patches and matching release materials documented in [ThirdParty.txt](../silvercellar/data/licenses/ThirdParty.txt). The [packaging recipe](../Silvercellar.spec) excludes OpenCV's unused video I/O FFmpeg DLL. The Python GUI, native code, build scripts and profile generators travel with the application source archive. The companion archive includes upstream source packages and attribution files. Microsoft, NVIDIA and Intel proprietary components retain their own terms. Keep the actual build, dependency locks, notices and companion archive in sync.

## Package and test the Windows binaries

~~~powershell
./scripts/build.ps1
$filter = Resolve-Path '.\dist\Silvercellar\Silvercellar.ofx.bundle\Contents\Win64\Silvercellar.ofx'
& '.\build\test-ofx\Silvercellar.exe' $filter
./scripts/verify-install.ps1
~~~

The build recompiles the native renderer, runs tests, builds the external editor and tests the OpenFX filter. It obtains pinned Inno Setup 6.7.3, restricts PATH while freezing with PyInstaller, assembles `dist/Silvercellar`, builds the [installer](../scripts/Silvercellar.iss), runs the frozen smoke test and creates the portable ZIP. The second command sequence above tests the packaged filter with its adjacent frozen worker. Keep the entire application directory together, including these paths.

- `Silvercellar.exe` and `_internal` with the renderer libraries, PyAV DLLs, Qt plug-ins and `silvercellar/data`
- `integrations` with the native launcher, Lightroom plug-in, Photoshop script and [local instructions](../integrations/README.txt)
- `Silvercellar.ofx.bundle` and `Install-OFX.ps1` beside the application

The [installer harness](../scripts/verify-install.ps1) refuses to replace an existing Silvercellar installation. It installs a disposable copy, checks `smoke.json` and runs that copy's uninstaller. The normal installer defaults to the current user's local Programs folder. For a separate portable check, extract the ZIP into a new directory and run `Silvercellar.exe --self-test <new-output-directory>`. The isolated catalog exercise covers edits, views, exports and reopening. Additional checks include subject masking, an EXR round trip, a recipe, a stock from the extended catalog and a three-frame movie. A `samples` subfolder enables extra camera decoding checks.

The [Windows regression workflow](../.github/workflows/windows.yml) runs CPU build and Qt smoke checks without large camera downloads. The [offline installer workflow](../.github/workflows/clean.yml) takes a release asset ID and SHA-256 and requires Windows containers. Record hosted, local and commercial host results separately.

## Assemble the release

Check the branch, remote and clean working tree at the intended release commit. If a signing identity is available, follow [the signing instructions](UPDATES.md) before final testing and hashing. The ordinary build does not sign the binaries.

Run `./scripts/release-files.ps1` to archive tracked sources and assemble the release report and checksums. Check that the v2 installer, portable ZIP, source ZIP, third-party source ZIP, gallery and integration materials, validation report and `SHA256SUMS.txt` correspond to the tested revision. Keep the integrations folder hierarchy intact and pair the integrations with the matching version of Silvercellar. Verify the listed digests against the release assets. The local release script does not upload or publish anything.

Run `.venv/Scripts/python.exe scripts/verify_release.py` after packaging. This checks local hashes and ZIP CRCs, compares archive inventories against Git and verifies that the standalone integrations match the portable distribution byte for byte. At the release commit, add `--remote draft` to check the draft or `--remote published` immediately after publication to compare all eight GitHub asset digests, verify the latest tag and confirm the original release is still present. The remote options require an authenticated GitHub CLI on PATH or the path in `SILVERCELLAR_GH`. These checks are read-only.
