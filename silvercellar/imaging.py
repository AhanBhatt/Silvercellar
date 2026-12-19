"""Offline camera and raster I/O. The engine boundary is unbounded linear RGB.

Working values use D65 and the sRGB basis. Negative components carry colors
outside the sRGB triangle. Values over 1 carry highlight headroom. Only the
display and integer exports impose gamut and code-value limits.
"""
from __future__ import annotations

import shutil
from functools import lru_cache
from pathlib import Path

import imagecodecs as codecs
import numpy as np
import OpenImageIO as oiio
from PIL import Image, ImageCms


RAW = {
    ".3fr", ".arw", ".cr2", ".cr3", ".crw", ".dcr", ".dng", ".erf", ".fff",
    ".iiq", ".kdc", ".mef", ".mos", ".mrw", ".nef", ".nrw", ".orf", ".pef",
    ".raf", ".raw", ".rw2", ".rwl", ".sr2", ".srf", ".srw", ".x3f",
}
HEIF = {".heic", ".heif", ".hif"}
EXTENSIONS = RAW | HEIF | {".jpeg", ".jpg", ".jpe", ".jfif", ".png", ".tif", ".tiff", ".exr", ".hdr"}

SRGB = codecs.cms_profile("srgb")
LINEAR = codecs.cms_profile("linearrgb")
D65 = (0.3127, 0.3290)
PRIMARIES = {
    1: (0.640, 0.330, 0.300, 0.600, 0.150, 0.060),  # Rec. 709
    9: (0.708, 0.292, 0.170, 0.797, 0.131, 0.046),  # Rec. 2020
    12: (0.680, 0.320, 0.265, 0.690, 0.150, 0.060),  # P3-D65
}
# solve(NPM_709, NPM_2020) using Colour's normalised_primary_matrix and D65.
REC2020_TO_SRGB = np.array([
    [1.66049100, -0.58764114, -0.07284986],
    [-0.12455047, 1.13289990, -0.00834942],
    [-0.01815076, -0.10057890, 1.11872966],
], np.float32)


class DecodeError(ValueError):
    """Image could not be read as a full photograph."""


def _cms(pixels, source, target=LINEAR, dtype=np.float32):
    return codecs.cms_transform(
        pixels, source, target, intent=codecs.CMS.INTENT.RELATIVE_COLORIMETRIC,
        planar=False, outplanar=False, outdtype=dtype,
    )


@lru_cache(maxsize=2)
def _srgb_table(dtype):
    # Equivalent to applying the bundled Little CMS profile to each pixel.
    # This cache only applies to known sRGB data, never arbitrary ICC curves.
    maximum = np.iinfo(dtype).max
    ramp = np.arange(maximum + 1, dtype=dtype)[None, :, None]
    values = _cms(np.repeat(ramp, 3, axis=-1), SRGB)[0, :, 0]
    if not np.isfinite(values).all():
        raise DecodeError("Invalid sRGB transfer curve")
    return values


@lru_cache(maxsize=1)
def _display_table():
    ramp = np.linspace(0, 1, 65536, dtype=np.float32)
    return _integer(ramp, np.uint8)


def _integer(values, dtype):
    """IEC 61966-2-1 output curve. Transform only one output strip at a time."""
    values = np.clip(values, 0, 1)
    gamma = np.where(values <= 0.0031308, values * 12.92, 1.055 * values ** (1 / 2.4) - 0.055)
    return np.rint(gamma * np.iinfo(dtype).max).astype(dtype)


@lru_cache(maxsize=1)
def _thresholds():
    # Locate transitions in _integer at float32 resolution. The IEC curve
    # is monotone. Keep its exact NumPy rounding at the boundary.
    lo = np.zeros(255, np.float32)
    hi = np.ones_like(lo)
    for _ in range(40):
        mid = (lo + hi) / 2
        above = _integer(mid, np.uint8) > np.arange(255)
        hi[above] = mid[above]
        lo[~above] = mid[~above]
    return np.r_[np.float32(-1), hi, np.float32(2)].astype(np.float32)


def _fast8(pixels, exact=True, out=None):
    import ctypes
    from . import engine
    src = np.ascontiguousarray(pixels, np.float32)
    if src.size >= 2**31:
        return _integer(src, np.uint8)
    if out is None:
        out = np.empty(src.shape, np.uint8)
    elif (out.shape != src.shape or out.dtype != np.uint8 or
          not out.flags.c_contiguous or not out.flags.writeable):
        raise ValueError("Invalid display buffer")
    lut = _display_table()
    boundaries = _thresholds() if exact else None
    encode = engine._load('cpu').encode8
    encode.restype = None
    encode.argtypes = [ctypes.c_int] + 4*[ctypes.c_void_p]
    encode(src.size, src.ctypes.data, out.ctypes.data, lut.ctypes.data,
           boundaries.ctypes.data if exact else None)
    return out


def monitor_profile():
    """Read once for both sides of a comparison, so their transforms match."""
    try:
        profile = ImageCms.get_display_profile()
        if profile is not None and ImageCms.getProfileName(profile).strip() not in {
            "IEC 61966-2.1 Default RGB colour space - sRGB", "sRGB built-in",
        }:
            return profile.tobytes()
    except (OSError, ValueError, codecs.CmsError, ImageCms.PyCMSError):
        pass
    return None


def display(image: np.ndarray, monitor: bool | bytes = False) -> np.ndarray:
    """Produce an 8-bit sRGB preview or device RGB for the Windows desktop."""
    pixels = np.asarray(image, dtype=np.float32)
    if monitor:
        try:
            profile = monitor if isinstance(monitor, bytes) else monitor_profile()
            if profile:
                return _cms(pixels, LINEAR, profile, np.uint8)
        except (OSError, ValueError, codecs.CmsError, ImageCms.PyCMSError):
            # Invalid or unsupported display profiles fall back to standard sRGB.
            pass
    if pixels.size >= 100000:
        return _fast8(pixels, exact=False)
    indices = np.clip(pixels, 0, 1)
    indices *= 65535
    np.rint(indices, out=indices)
    return _display_table()[indices.astype(np.uint16)]


def _camera(path: Path):
    import rawpy

    with rawpy.imread(str(path)) as raw:
        # LibRaw subtracts pattern black levels, scales by sensor white,
        # demosaics where necessary and applies as-shot WB + camera matrix.
        # Ignore normalizes WB by the largest coefficient to avoid early
        # white clipping. Restore the neutral scale in float after conversion.
        wb = [x for x in raw.camera_whitebalance[:3] if x > 0]
        scale = max(wb) / min(wb) if wb else 1.0
        rgb = raw.postprocess(
            output_color=rawpy.ColorSpace.Rec2020, output_bps=16,
            use_camera_wb=True, use_auto_wb=False, no_auto_bright=True,
            adjust_maximum_thr=0.0, gamma=(1.0, 1.0),
            highlight_mode=rawpy.HighlightMode.Ignore,
        )
    matrix = REC2020_TO_SRGB.T * np.float32(scale / 65535.0)
    return (rgb.reshape(-1, 3) @ matrix).reshape(rgb.shape)


def _orient(rgb, tag):
    # TIFF / EXIF 5..8 transpose first, then mirror on output axes.
    if tag in (5, 6, 7, 8):
        rgb = rgb.swapaxes(0, 1)
    if tag in (2, 3, 6, 7):
        rgb = rgb[:, ::-1]
    if tag in (3, 4, 7, 8):
        rgb = rgb[::-1, :]
    return np.ascontiguousarray(rgb)


def _float(a):
    if np.issubdtype(a.dtype, np.floating):
        return a.astype(np.float32, copy=False)
    return np.multiply(a, 1.0 / np.iinfo(a.dtype).max, dtype=np.float32)


def _linearize(samples, profile, associated=False):
    """Flatten transparency onto black in linear light."""
    if samples.ndim == 2:
        samples = samples[..., None]
    channels = samples.shape[-1]
    if channels not in (1, 2, 3, 4):
        raise DecodeError(f"Unsupported number of channels ({channels})")
    alpha = None
    if channels in (2, 4):
        alpha = _float(samples[..., -1:])
        samples = samples[..., :-1]
        if associated:
            samples = np.divide(
                _float(samples), alpha, out=np.zeros(samples.shape, np.float32), where=alpha > 0,
            )
    if samples.shape[-1] == 1:
        if profile[16:20] == b"GRAY":
            samples = samples[..., 0]
        else:
            samples = np.repeat(samples, 3, axis=-1)
    if profile == LINEAR:
        result = _float(samples)
    elif profile == SRGB and samples.dtype.kind == "u":
        if samples.dtype == np.uint8 and samples.size > 65536:
            import cv2
            result = cv2.LUT(samples, _srgb_table(samples.dtype))
        else:
            result = _srgb_table(samples.dtype)[samples]
    else:
        result = _cms(samples, profile)
    if alpha is not None:
        result = result * alpha
    return result


def _coded(samples, primaries, transfer):
    """Decode common H.273 transfer characteristics and primaries."""
    primaries = 1 if primaries == 2 else primaries
    if primaries not in PRIMARIES:
        raise DecodeError(f"Unsupported color primaries ({primaries})")
    if transfer in (16, 18):
        values = _float(samples)
        if values.ndim == 2:
            values = values[..., None]
        rgb = values[..., :3 if values.shape[-1] > 2 else 1]
        if transfer == 16:  # ST 2084, relative to 203 cd/m² diffuse white
            p = rgb ** (32 / 2523)
            rgb[...] = (10000 / 203) * (
                np.maximum(p - 3424 / 4096, 0) / (2413 / 128 - 2392 / 128 * p)
            ) ** (16384 / 2610)
        else:  # BT.2100 HLG scene linear, diffuse white at 75% signal
            rgb[...] = np.where(
                rgb <= 0.5, 4 * rgb**2, np.exp((rgb - 0.55991073) / 0.17883277) + 0.28466892,
            ) / 3.17955
        samples, transfer = values, 8
    if transfer in (1, 6, 14, 15):
        curve = dict(transferfunction="rec709")
    elif transfer in (2, 13):
        curve = dict(transferfunction="srgb")
    elif transfer in (4, 5, 8):
        curve = dict(gamma={4: 2.2, 5: 2.8, 8: 1.0}[transfer])
    else:
        raise DecodeError(f"Unsupported transfer characteristic ({transfer})")
    profile = codecs.cms_profile("rgb", whitepoint=D65, primaries=PRIMARIES[primaries], **curve)
    return _linearize(samples, profile)


def _heif(path: Path):
    import pillow_heif

    # libheif already applies irot/imir to the primary item. EXIF can carry
    # a duplicate rotation, and applying it here would turn the image twice.
    heif = pillow_heif.open_heif(path, convert_hdr_to_8bit=False)
    samples = np.asarray(heif)
    if profile := heif.info.get("icc_profile"):
        return _linearize(samples, profile)
    nclx = heif.info.get("nclx_profile") or {}
    return _coded(samples, nclx.get("color_primaries", 1), nclx.get("transfer_characteristics", 13))


def _png(path, pixels, profile):
    # Pillow supplies the exact gAMA and cHRM values without downsampling
    # the 16-bit OpenImageIO raster to an 8-bit Pillow RGB image.
    with Image.open(path) as im:
        info = im.info
        cicp = next((c[1] for c in im.private_chunks if c[0] == b"cICP"), None)
    if cicp and len(cicp) == 4:
        if cicp[2:] != b"\x00\x01":
            raise DecodeError("Unsupported PNG cICP matrix or range")
        return _coded(pixels, cicp[0], cicp[1])
    if not profile and "srgb" not in info and ("gamma" in info or "chromaticity" in info):
        xy = info.get("chromaticity", D65 + PRIMARIES[1])
        curve = dict(gamma=1.0 / info["gamma"]) if info.get("gamma") else dict(transferfunction="srgb")
        profile = codecs.cms_profile("rgb", whitepoint=xy[:2], primaries=xy[2:], **curve)
    return _linearize(pixels, profile or SRGB)


def _raster(path: Path):
    config = oiio.ImageSpec()
    config.attribute("oiio:UnassociatedAlpha", 1)
    inp = oiio.ImageInput.open(str(path), config)
    if not inp:
        raise DecodeError(oiio.geterror() or "File is corrupt or unsupported")
    try:
        spec = inp.spec()
        fmt = inp.format_name()
        if fmt in {"openexr","hdr"}:
            if not set("RGB").issubset(spec.channelnames):
                raise DecodeError("Choose an HDR photograph with RGB channels")
            data=inp.read_image(oiio.FLOAT)
            if data is None: raise DecodeError(inp.geterror())
            result=np.ascontiguousarray(data[..., [spec.channelnames.index(c) for c in "RGB"]])
            chroma=spec.getattribute("chromaticities")
            if chroma is not None and len(chroma)==8:
                def matrix(xy):
                    x,y=np.reshape(xy,(4,2)).T
                    xyz=np.vstack((x/y,np.ones(4),(1-x-y)/y))
                    return xyz[:,:3]*np.linalg.solve(xyz[:,:3],xyz[:,3])
                transform=np.linalg.solve(matrix((*PRIMARIES[1],*D65)),matrix(chroma))
                result=result@np.float32(transform.T)
            return _orient(result,spec.get_int_attribute("Orientation",1)), False
        if fmt not in {"jpeg", "png", "tiff"}:
            raise DecodeError(f"Unexpected image type ({fmt})")
        if spec.get_int_attribute("tiff:subfiletype") & 1:
            raise DecodeError("Reduced-image TIFF page. Open the original camera RAW or full raster")
        if spec.nchannels > 4 or (spec.nchannels in (2, 4) and spec.alpha_channel < 0):
            raise DecodeError("This image has unsupported extra channels")
        native = spec.format.basetype
        dtype = native if native in (oiio.UINT8, oiio.UINT16) else oiio.FLOAT
        if fmt == "jpeg" and dtype == oiio.UINT8 and spec.nchannels == 3:
            data = codecs.jpeg_decode(path.read_bytes(), outcolorspace="RGB")
        else:
            data = inp.read_image(dtype)
        if data is None:
            raise DecodeError(inp.geterror() or "Image has no readable pixels")
        orientation = spec.get_int_attribute("Orientation", 1)
        icc = spec.getattribute("ICCProfile")
        profile = bytes(icc) if icc is not None else None
        if fmt == "png":
            linear = _png(path, data, profile)
        else:
            if not profile:
                space = spec.get_string_attribute("oiio:ColorSpace").lower()
                if "adobe" in space or spec.get_int_attribute("Exif:ColorSpace") == 2:
                    profile = codecs.cms_profile("adobergb")
                elif space.startswith("lin") or (not space and dtype == oiio.FLOAT):
                    profile = LINEAR
                else:
                    profile = SRGB
            linear = _linearize(data, profile, not spec.get_int_attribute("oiio:UnassociatedAlpha"))
        # Every output value for these JPEGs is indexed from the finite,
        # verified table. Avoid allocating a 144 MB boolean mask for 48 MP.
        bounded = fmt == 'jpeg' and profile == SRGB and data.dtype == np.uint8 and spec.nchannels == 3
        return _orient(linear, orientation), bounded
    finally:
        inp.close()


def resize(image, max_side):
    """Linear-light preview with antialiasing, no upsampling."""
    h, w = image.shape[:2]
    if not max_side or max(h, w) <= max_side:
        return image
    factor = max_side / max(h, w)
    import cv2
    return cv2.resize(image, (max(1, round(w*factor)), max(1, round(h*factor))),
                      interpolation=cv2.INTER_AREA)


def read(path: Path, max_side: int | None = None) -> np.ndarray:
    """Decode the photograph, including its orientation, into linear float32."""
    path = Path(path)
    suffix = path.suffix.lower()
    try:
        bounded = False
        if suffix in RAW:
            result = _camera(path)
        elif suffix in HEIF:
            result = _heif(path)
        elif suffix in EXTENSIONS:
            result, bounded = _raster(path)
        else:
            raise DecodeError("Unsupported file format")
        if not bounded and not np.isfinite(result).all():
            raise DecodeError("The image contains invalid floating-point values")
        return resize(result, max_side)
    except MemoryError:
        raise
    except Exception as e:
        raise DecodeError(f"Cannot open {path.name} — {e or type(e).__name__}") from e


def _include_gps(spec, source):
    """Opt-in EXIF position, without carrying private maker notes or previews."""
    if source.suffix.lower() in HEIF:
        import pillow_heif

        exif = Image.Exif()
        exif.load(pillow_heif.open_heif(source).info.get("exif") or b"")
        gps = exif.get_ifd(34853)
        for i, name in ((2, "Latitude"), (4, "Longitude")):
            if i in gps and i - 1 in gps:
                spec.attribute(f"GPS:{name}Ref", gps[i - 1])
                spec.attribute(f"GPS:{name}", oiio.TypeDesc("float[3]"), tuple(map(float, gps[i])))
        return
    inp = oiio.ImageInput.open(str(source))
    if inp:
        try:
            for a in inp.spec().extra_attribs:
                if a.name in ("GPS:Latitude", "GPS:LatitudeRef", "GPS:Longitude", "GPS:LongitudeRef"):
                    spec.attribute(a.name, a.type, a.value)
        finally:
            inp.close()


def write(path: Path, image: np.ndarray | None, kind: str, source: Path | None = None,
          strip_gps: bool = True) -> None:
    """Write to a path reserved by the queue. An original copy always preserves metadata."""
    path = Path(path)
    source = Path(source) if source else None
    if source and path.exists() and path.samefile(source):
        raise ValueError("Cannot overwrite the source photo")
    if kind == "original":
        if not source:
            raise ValueError("Missing original photo")
        shutil.copyfile(source, path)
        return
    if kind=="exr" and image is not None:
        h,w=image.shape[:2]
        spec=oiio.ImageSpec(w,h,3,oiio.FLOAT)
        spec.attribute("chromaticities",oiio.TypeDesc("float[8]"),(*PRIMARIES[1],*D65))
        spec.attribute("compression","zip")
        out=oiio.ImageOutput.create("output.exr")
        if not out or not out.open(str(path),spec): raise OSError("Could not open EXR")
        try:
            if not out.write_image(np.ascontiguousarray(image,'f')): raise OSError(out.geterror())
        finally:
            if not out.close(): raise OSError(out.geterror())
        return
    formats = {"jpeg": ("jpg", oiio.UINT8), "png": ("png", oiio.UINT16),
               "tiff16": ("tif", oiio.UINT16), "tiff32": ("tif", oiio.FLOAT)}
    if kind not in formats or image is None or image.ndim != 3 or image.shape[-1] != 3:
        raise ValueError("Choose a supported image and export format")
    ext, dtype = formats[kind]
    pixels = np.asarray(image, dtype=np.float32)
    h, w = pixels.shape[:2]
    if kind == "jpeg" and strip_gps and h*w <= 80_000_000:
        encoded = codecs.jpeg_encode(_fast8(pixels), level=97, subsampling="444",
                                     iccprofile=SRGB)
        path.write_bytes(encoded)
        return
    spec = oiio.ImageSpec(w, h, 3, dtype)
    spec.attribute("Software", "Silvercellar")
    spec.attribute("Orientation", 1)
    profile = LINEAR if kind == "tiff32" else SRGB
    spec.attribute("ICCProfile", oiio.TypeDesc(f"uint8[{len(profile)}]"), profile)
    if kind == "jpeg":
        spec.attribute("CompressionQuality", 97)
        spec.attribute("jpeg:subsampling", "4:4:4")
    elif kind == "png":
        spec.attribute("png:compressionLevel", 3)
        # iCCP supplies the color space. Suppress OIIO's automatic sRGB chunk.
        spec.attribute("oiio:ColorSpace", "")
    else:
        spec.attribute("compression", "none")
        spec.attribute("Exif:ColorSpace", 65535 if kind == "tiff32" else 1)
    if source and not strip_gps:
        _include_gps(spec, source)
    out = oiio.ImageOutput.create(f"output.{ext}")
    if not out or not out.open(str(path), spec):
        raise OSError(out.geterror() if out else oiio.geterror())
    try:
        rows = max(128, 8_000_000 // w) if kind == "jpeg" else 128
        for y in range(0, h, rows):
            strip = pixels[y:y+rows]
            if dtype != oiio.FLOAT:
                strip = _fast8(strip) if kind == "jpeg" else _integer(strip, np.uint16)
            if not out.write_scanlines(y, y + len(strip), 0, strip):
                raise OSError(out.geterror())
    finally:
        if not out.close():
            raise OSError(out.geterror())
