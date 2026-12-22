# Camera RAW in the browser

Silvercellar demosaics the original camera data locally. The browser runs a single-threaded [LibRaw 0.22.3](https://github.com/LibRaw/LibRaw/tree/cf02d66eb5c19d4e46df7aee0582e47a4918509a) build inside a disposable worker. The worker has no filesystem or network access from WebAssembly. Its JavaScript loads a same-origin decoder, which is cached with the app for offline use. The returned image contains pixels and dimensions only.

## Color and limits

The [decoder](decode.cpp) asks LibRaw for linear 16-bit Rec.2020 output, applies the camera white balance, disables automatic brightness and restores the neutral scale. It follows the matrix and orientation convention in [Silvercellar imaging](../../silvercellar/imaging.py). It streams rows into interleaved, linear 32-bit floating-point RGB using sRGB primaries. Negative components preserve colors outside the sRGB triangle. Values above one preserve highlight detail. Metering, scan inversion, local adjustments, lenses and the WebGPU and WebAssembly film engines read this buffer. A separate 8-bit sRGB copy serves the display and thumbnails. Integer exports have a limited range. Use float TIFF or OpenEXR to retain extended range where the selected process produces it.

Support depends on the camera and compression mode. The [file picker](index.js) lists candidate extensions. This build includes LibRaw's own lossless JPEG decoder and omits optional codecs for lossy DNG, deflated DNG, JPEG XL, VC-5 and Kodak JPEG RAW.

The compressed file limit is 128 MiB. Both sensor and developed dimensions must fit within 16,384 pixels per side and 67,108,864 total pixels. The decoder's linear memory is capped at 1 GiB. Browser, image and GPU allocations are additional. Device memory pressure or canvas limits can prevent decoding or export below those bounds. Worker termination releases each decoder after use. Cancellation and a two-minute timeout bound the normal worker path.

## Other high-precision inputs

The [raster readers](raster.js) use the same floating-point interface. LittleCMS converts embedded RGB profiles with relative colorimetric intent in bounded blocks. These readers accept up to 67,108,864 pixels with at most 65,536 pixels per side, subject to device memory.

- JPEG uses the browser's codec. For RGB images with embedded ICC profiles, Silvercellar rejoins APP2 fragments and decodes the JPEG without the profile before applying the color transform once. EXIF orientation remains intact.
- PNG supports 16-bit samples, Adam7 interlacing, embedded ICC and supported full-range RGB cICP signals. Tagged 8-bit RGB and RGBA inputs also use this path.
- Classic TIFF supports striped, contiguous grayscale or RGB, optional alpha, 8/16-bit integers and 32-bit floats. The reader accepts uncompressed, LZW and Deflate strips with optional integer horizontal prediction.
- [HEIC and HEIF](heif.js) use the primary HEVC image, up to 256 MiB compressed. Libheif resolves orientation and provides high-bit-depth RGB directly. The reader supports embedded RGB profiles and common Rec.709, Rec.2020 and P3-D65 signals including PQ and HLG. Auxiliary gain maps are ignored. HEIF decoders can differ slightly in chroma reconstruction.
- [OpenEXR and Radiance](hdr.js) accept single-part RGB scanlines with uncompressed, RLE, ZIP or ZIPS compression for EXR and Y-major RGBE data for Radiance. EXR channel types include HALF, FLOAT and UINT.

Other browser-readable formats use the browser's sRGB canvas decoder. Available codecs, memory and canvas limits vary by browser.

## Rebuild and relink

The main [site build](../../scripts/build_web.py) invokes [build.py](build.py) with the same WASI SDK 35 as the film engine. It downloads the pinned source archive at build time and checks its SHA-256 before extraction. The deployed site distributes the original archive at `raw/LibRaw-0.22.3.tar.gz`, the wrapper and build script beside it, and the [LibRaw copyright and LGPL 2.1 terms](https://github.com/LibRaw/LibRaw/blob/cf02d66eb5c19d4e46df7aee0582e47a4918509a/COPYRIGHT) in `licences/RAW.txt` with relinking instructions. Set `--source` on the standalone build script to substitute a modified local library tree.

## Validation

The linear test in [raw.cjs](../tests/raw.cjs) compares both the display copy and the scene values against the Windows loader. On the five CC0 camera files below, the maximum absolute linear difference was 4.77 × 10⁻⁷ across 990,735 channel samples, including 233 above display white. [linear-input.cjs](../tests/linear-input.cjs) verifies above-white response, adjustments, lens precision, scan inversion and export round trips on both film engines. [linear-formats.cjs](../tests/linear-formats.cjs) generates temporary tagged JPEG, PNG, HEIF, TIFF, EXR and HDR files and compares the browser reader with the native loader. Pass the local site URL in `SITE` for these last two tests.

The [recorded run](validation.json) used headless Edge on Windows and the [five CC0 originals](../../scripts/photos.json) from raw.pixls.us. Every image was measured at a 257 × 257 grid against the desktop loader's sRGB display output. All dimensions matched. Across 990,735 channel samples, the largest absolute difference was one 8-bit code value. The 99th percentile was zero on each image. The Apple DNG yielded a full-size, upright 3024 × 4032 frame. This compares two LibRaw implementations. It does not establish camera colorimetric accuracy. Timings are single local observations from worker startup to RGBA delivery.

| Camera | File | Pixel dimensions | Peak absolute code difference |
|---|---|---:|---:|
| Nikon D40X | NEF | 3900 × 2613 | 1 |
| Sony DSLR-A500 | ARW | 4256 × 2858 | 0 |
| YI 4K | DNG | 3840 × 2160 | 0 |
| iPhone 12 Pro | DNG | 3024 × 4032 | 0 |
| Canon EOS R5 | CR3 | 5087 × 3391 | 0 |

The editor checks load the shell, disconnect the browser, open the Sony file, set +0.55 EV, zoom into Strata, fit the photograph and verify a full-size 4256 × 2858 PNG download. WebGPU, WebAssembly fallback and a touch-emulated phone layout on WebGPU passed. Phone emulation uses the computer’s GPU. Physical phone testing remains outstanding.

Run from the repository root with the Silvercellar Python environment, WASI SDK, Edge and Node with `playwright-core` available. Set `PYTHON` when the virtual environment lives outside `.venv`. The first test runs its own loopback server. For editor tests, serve `build/site` on `http://127.0.0.1:7142/` or set `RAW_EDITOR_URL` to a local site URL ending in a slash.

```powershell
python scripts/fetch_photos.py --raw
python scripts/build_web.py
node web/tests/raw.cjs
node web/tests/raw.cjs --editor
node web/tests/raw.cjs --editor --cpu
node web/tests/raw.cjs --editor --mobile
node web/tests/linear-input.cjs
node web/tests/linear-formats.cjs
```

Local measurements and screenshots are saved in `.cache/raw-qa/`.
