# Photographs and color

## Test photographs

The two offline demos are **rectilinear crops**, projected with a shifted
pinhole camera from 8K equirectangular OpenEXR panoramas. The developer tool
samples linear radiance, applies an SDR shoulder and writes an ICC-tagged
JPEG. The original panoramas and camera files stay in `.cache/io`.

* [Hansaplatz](https://polyhaven.com/a/hansaplatz) by Greg Zaal, CC0 1.0.
* [Urban Street 02](https://polyhaven.com/a/urban_street_02) by Andreas Mischok, CC0 1.0.

Run these commands from the repository root in a provisioned environment.
The first command requires internet access for missing assets. The
application and tests do not make these requests.

```powershell
.venv\Scripts\python.exe scripts\fetch_photos.py --raw --demos
.venv\Scripts\python.exe -m pytest tests\test_imaging.py -q
```

The [manifest](../scripts/photos.json) fixes URLs, versions, licenses,
projection settings and SHA-256 hashes. For a new RAW download the script
also checks the current [raw.pixls.us catalogue](https://raw.pixls.us/json/getrepository.php)
for an individual CC0 declaration and matching hash. No catalogue samples
are bundled. Tests that depend on absent files report skips.

## Input

* [rawpy](https://letmaik.github.io/rawpy/api/rawpy.Params.html) uses LibRaw's
  black and white levels, demosaicing when needed, camera matrix and as-shot
  white balance. We disable automatic brightness and automatic white-level
  estimation, use linear 16-bit Rec. 2020 intermediate values and restore
  white balance normalization in float. Sensor saturation and internal
  integer clipping are irreversible. Support depends on the installed
  LibRaw camera and compression support.
* [OpenImageIO](https://openimageio.readthedocs.io/en/latest/stdmetadata.html)
  reads raster dimensions, profiles and orientation. For three-component 8-bit JPEG, imagecodecs decodes the RGB samples. Other JPEG, PNG and TIFF rasters use OpenImageIO. An ICC profile
  takes precedence over the default sRGB assumption for integer rasters.
  Untagged floating TIFF is treated as linear. PNG also reads cICP, sRGB,
  gAMA and cHRM. Transparency is flattened over black in linear light.
  The first full display image is used, with reduced TIFF pages rejected.
  Edit RGB photographs rather than CMYK separations or layered documents.
* [pillow-heif](https://pillow-heif.readthedocs.io/en/latest/heif-file.html)
  decodes the primary image, including container orientation. 10- and
  12-bit samples are retained in a 16-bit container. ICC or [H.273](https://www.itu.int/rec/T-REC-H.273/en)
  NCLX fields describe the color. Supported primaries include Rec. 709,
  P3-D65 and Rec. 2020. Unspecified primaries and transfer default to sRGB.
  For PQ we use 203 cd/m² diffuse white. HLG uses scene-linear decoding
  scaled to 75% reference signal. Auxiliary gain maps, masks and depth
  planes are ignored.
* OpenEXR and Radiance HDR input require RGB channels. The reader uses floating-point samples and converts explicit chromaticities to the working primaries when present. Use a linear Rec. 709 basis for untagged HDR images.
* Little CMS through imagecodecs handles ICC conversion using relative
  colorimetric intent. The engine receives float32 in a linear D65 sRGB
  basis with an extended range. Negative coordinates encode wider colors
  and values above one encode highlights. The Rec. 2020 matrix is derived
  from Colour's normalized primary matrices for the two sets of primaries.
  The preview uses the Windows desktop ICC profile when available and sRGB
  otherwise. A secondary display with a different profile may differ.
  Lost highlights or actual scene spectra cannot be recovered from a
  processed photo.

## Export

JPEG uses 8-bit sRGB at quality 97 with 4:4:4 chroma. PNG and integer TIFF
use 16-bit sRGB. Float TIFF uses 32-bit linear RGB with D65 and Rec. 709
primaries, preserving signed values and headroom supplied by the renderer.
Each of those formats embeds the corresponding ICC profile. OpenEXR writes three 32-bit float channels with D65 Rec. 709 chromaticities and ZIP compression. All edited exports start
with fresh metadata. Disabling GPS removal permits copying latitude and
longitude where the source decoder exposes them. Maker notes, XMP and
other EXIF fields are omitted. **Original** makes a byte-identical copy,
including GPS and all metadata. It bypasses the renderer.

## Original image I/O verification

All 28 image I/O tests passed with the five CC0 samples present. Tested
versions include rawpy 0.26.1, LibRaw 0.22.0, OpenImageIO 3.1.20.0,
pillow-heif 1.8.1 and Little CMS 2.20.0.

| raw.pixls.us ID | Camera | Oriented width × height |
| --- | --- | --- |
| 804 | Nikon D40X, NEF | 3900 × 2613 |
| 2088 | Sony DSLR-A500, ARW | 4256 × 2858 |
| 2599 | XIAOYI YI 4K, DNG | 3840 × 2160 |
| 4696 | Canon EOS R5, CR3 | 5087 × 3391 |
| 4264 | Apple iPhone 12 Pro, ProRAW DNG | 3024 × 4032 |

For #4264, independent tifffile decoding of the 12-bit LinearRaw SubIFD
followed by the DNG LinearizationTable exactly matched every visible
rawpy RGB sample. The file also contains a same-size 8-bit reduced JPEG.
The test distinguishes the two before development. This verifies a real
iPhone 12 Pro DNG. Other models and newer compression modes are unverified.
Apple's local tone mapping and proprietary rendering are outside this path.

Mean and maximum absolute errors below are in linear RGB per component,
before film simulation. The first four rows round-trip a 257 × 151 sweep
of (x, 1−x, x²) over [0,1]. Float TIFF stretches that input to [−0.15,4.85].
The last two rows independently encode a 257 × 64 8-bit pair, then compare
against the analytic sRGB inverse transfer function. Even lossless HEIC
coding can introduce rounding during RGB to YCbCr conversion.

| Check | Mean absolute error | Maximum absolute error |
| --- | ---: | ---: |
| JPEG export | 0.002706 | 0.018627 |
| PNG export | 0.00000547 | 0.00001711 |
| TIFF 16-bit export | 0.00000547 | 0.00001711 |
| Linear TIFF 32-bit export | 0 | 0 |
| sRGB PNG input | 0.00000248 | 0.00000422 |
| HEIC input, 4:4:4 | 0.001057 | 0.008898 |

Additional tests cover wide-gamut ICC values, 10-bit HEIC, orientation,
GPS, corrupt files, preview resizing and byte-identical source copies.
