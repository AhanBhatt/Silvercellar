"""Independent image-codec checks. No network access during the tests."""
from pathlib import Path
import struct

import imagecodecs
import numpy as np
import OpenImageIO as oiio
from PIL import Image
from PIL.PngImagePlugin import PngInfo
import pillow_heif
import pytest
import tifffile

from silvercellar import imaging as io

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".cache" / "io"


def wedge(height=151):
    x = np.linspace(0, 1, 257, dtype=np.float32)
    return np.tile(np.stack((x, 1 - x, x**2), axis=1), (height, 1, 1))


def inverse_srgb(samples):
    return np.where(samples <= 0.04045, samples / 12.92, ((samples + 0.055) / 1.055)**2.4)


@pytest.mark.parametrize("kind,ext,bits,limit", [
    ("jpeg", "jpg", 8, 0.035), ("png", "png", 16, 4e-5),
    ("tiff16", "tif", 16, 4e-5), ("tiff32", "tiff", 32, 0),
])
def test_bits_icc_and_roundtrip(tmp_path, kind, ext, bits, limit):
    path = tmp_path / ("üñïcødé." + ext)
    data = wedge()
    if bits == 32:
        data = data * 5 - 0.15
    io.write(path, data, kind)
    inp = oiio.ImageInput.open(str(path))
    try:
        spec = inp.spec()
        assert spec.format.size() * 8 == bits
        assert bytes(spec.getattribute("ICCProfile")) == (io.LINEAR if bits == 32 else io.SRGB)
        assert spec.get_int_attribute("Orientation", 1) == 1
    finally:
        inp.close()
    if bits == 32:
        raw = tifffile.imread(path)
        assert raw.dtype == np.float32
        np.testing.assert_array_equal(raw, data)
    if kind == "png":
        with Image.open(path) as png:
            assert "icc_profile" in png.info and "srgb" not in png.info
    readback = io.read(path)
    assert readback.shape == data.shape
    assert readback.dtype == np.float32
    np.testing.assert_allclose(readback, data, rtol=0, atol=limit)


def test_srgb_linear_and_heic_pair(tmp_path):
    # Deliberately include out-of-order channels to expose BGR mix-ups.
    coded = np.rint(wedge(64) * 255).astype(np.uint8)
    expected = inverse_srgb(coded / 255)
    linear, png, heic = [tmp_path / name for name in ("linear.tiff", "sRGB.png", "sRGB.heic")]
    tifffile.imwrite(linear, expected.astype(np.float32), photometric="rgb")
    image = Image.fromarray(coded)
    image.save(png)
    pillow_heif.from_pillow(image).save(heic, quality=-1, chroma="444")
    np.testing.assert_allclose(io.read(linear), expected, atol=1e-7)
    np.testing.assert_allclose(io.read(png), expected, atol=2e-5)
    np.testing.assert_allclose(io.read(heic), expected, atol=0.012)
    np.testing.assert_array_equal(io.display(io.read(png)), coded)


def test_heic_ten_bit_p3(tmp_path):
    path = tmp_path / "p3.heic"
    ramp = np.tile(np.linspace(0, 65535, 1024, dtype=np.uint16)[None, :, None], (16, 1, 3))
    ramp[:, :10] = [65535, 0, 0]
    heif = pillow_heif.from_bytes("RGB;16", (1024, 16), ramp.tobytes())
    heif.save(path, quality=-1, chroma="444", color_primaries=12, transfer_characteristic=13)
    result = io.read(path)
    # An 8-bit decode would have at most 256 distinct codes on this ramp.
    assert np.unique(result[0, 100:, 0]).size > 500
    assert result[0, 0, 0] > 1.2 and result[0, 0, 1] < -0.03


def test_coded_hdr_headroom_and_d65():
    samples = np.array([[[0, 0, 0], [1, 1, 1]]], np.float32)
    pq = io._coded(samples.copy(), 9, 16)
    hlg = io._coded(samples.copy(), 9, 18)
    np.testing.assert_allclose(pq[0, 1], 10000 / 203, rtol=1e-4)
    np.testing.assert_allclose(hlg[0, 1], 12 / 3.17955, rtol=1e-4)
    with pytest.raises(io.DecodeError):
        io._coded(samples, 3, 13)


def test_icc_display_p3_is_not_clipped_or_gamma_applied_twice(tmp_path):
    path = tmp_path / "p3.png"
    pixels = np.array([[[255, 0, 0], [128, 128, 128]]], np.uint8)
    Image.fromarray(pixels).save(path, icc_profile=imagecodecs.cms_profile("displayp3"))
    rgb = io.read(path)
    np.testing.assert_allclose(rgb[0, 0], [1.22494, -0.04206, -0.01964], atol=1e-4)
    np.testing.assert_allclose(rgb[0, 1], 0.21586, atol=2e-5)


def test_linear_png_gamma_and_alpha(tmp_path):
    path = tmp_path / "alpha.png"
    data = np.array([[[0, 128, 0, 128], [255, 0, 0, 0]]], np.uint8)
    meta = PngInfo()
    meta.add(b"gAMA", struct.pack(">I", 100000))
    Image.fromarray(data).save(path, pnginfo=meta)
    np.testing.assert_allclose(io.read(path), [[[0, (128 / 255)**2, 0], [0, 0, 0]]], atol=1e-5)


@pytest.mark.parametrize("ext", ["png", "jpg", "tiff", "heic"])
def test_orientation_once_and_preview_size(tmp_path, ext):
    data = np.zeros((96, 144, 3), np.uint8)
    data[:48, :72, 0] = 255
    data[48:, :72, 2] = 255
    path = tmp_path / ("orientation." + ext)
    exif = Image.Exif()
    exif[274] = 6
    image = Image.fromarray(data)
    if ext == "heic":
        pillow_heif.from_pillow(image).save(path, exif=exif.tobytes())
    else:
        image.save(path, exif=exif)
    rgb = io.read(path, max_side=72)
    assert rgb.shape == (72, 48, 3)
    assert rgb[6, 6, 2] > 0.88 and rgb[6, -6, 0] > 0.88


def test_export_gps_and_untouched_original(tmp_path):
    path = tmp_path / "source.jpg"
    exif = Image.Exif()
    exif[34853] = {1: "N", 2: (1.0, 2.0, 3.0), 3: "E", 4: (4.0, 5.0, 6.0)}
    Image.new("RGB", (24, 32), "red").save(path, exif=exif)
    original = path.read_bytes()
    rgb = io.read(path)
    for strip in (False, True):
        for kind, ext in (("jpeg", "jpg"), ("png", "png"), ("tiff16", "tif"), ("tiff32", "tiff")):
            edited = tmp_path / f"copy.{ext}"
            io.write(edited, rgb, kind, path, strip_gps=strip)
            fp = oiio.ImageInput.open(str(edited))
            try:
                latitude = fp.spec().getattribute("GPS:Latitude")
                assert (latitude is None) == strip
                if not strip:
                    assert tuple(latitude) == (1.0, 2.0, 3.0)
            finally:
                fp.close()
    copy = tmp_path / "unaltered.jpg"
    io.write(copy, None, "original", path)
    with pytest.raises(ValueError):
        io.write(path, rgb, "jpeg", path)
    assert original == copy.read_bytes() == path.read_bytes()


@pytest.mark.parametrize("extension", ["jpeg", "png", "heic", "tiff", "dng", "nef", "xyz"])
def test_corrupt_or_unsupported_file(tmp_path, extension):
    path = tmp_path / f"corrupt.{extension}"
    path.write_bytes(b"broken!")
    with pytest.raises(io.DecodeError, match="corrupt"):
        io.read(path)


def test_reject_reduced_tiff(tmp_path):
    path = tmp_path / "thumbnail.tif"
    tifffile.imwrite(path, wedge(), subfiletype=1, photometric="rgb")
    with pytest.raises(io.DecodeError, match="Reduced"):
        io.read(path)


@pytest.mark.parametrize("name,shape", [
    ("804.NEF", (2613, 3900)), ("2088.ARW", (2858, 4256)), ("2599.DNG", (2160, 3840)),
    ("4696.CR3", (3391, 5087)), ("4264.DNG", (4032, 3024)),
])
def test_real_raw(name, shape):
    path = CACHE / name
    if not path.is_file():
        pytest.skip("Fetch CC0 samples with scripts/fetch_photos.py --raw")
    image = io.read(path)
    assert image.shape == (*shape, 3)
    assert np.isfinite(image).all() and image.std() > 0.01


def test_real_proraw_uses_the_linear_raw_ifd():
    import rawpy

    path = CACHE / "4264.DNG"
    if not path.is_file():
        pytest.skip("Fetch CC0 samples with scripts/fetch_photos.py --raw")
    with tifffile.TiffFile(path) as t:
        thumb = t.pages[0]
        assert thumb.tags["Model"].value == "iPhone 12 Pro" and thumb.is_reduced
        full = thumb.pages[0]
        assert full.photometric == 34892 and full.bitspersample == 12
        table = np.array(full.tags["LinearizationTable"].value, dtype=np.uint16)
        expected = table[full.asarray()]
    with rawpy.imread(str(path)) as raw:
        assert raw.raw_type == rawpy.RawType.Stack
        np.testing.assert_array_equal(raw.raw_image_visible[..., :3], expected)
