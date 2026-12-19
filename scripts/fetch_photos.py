"""Developer tool. Download checksum-pinned CC0 inputs, optionally rebuild demos."""

import argparse
import hashlib
import json
import re
import shutil
from pathlib import Path
from urllib.parse import unquote
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".cache" / "io"
DEMOS = ROOT / "silvercellar" / "data" / "demos"
CATALOGUE = "https://raw.pixls.us/json/getrepository.php"
MANIFEST = json.loads(Path(__file__).with_name("photos.json").read_text("utf-8"))


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def cc0_urls():
    with urlopen(CATALOGUE, timeout=60) as response:
        rows = json.load(response)["data"]
    return {
        re.search(r"href='([^']+)'", row[7])[1]: re.search("[a-f0-9]{64}", row[7])[0]
        for row in rows
        if "https://creativecommons.org/publicdomain/zero/1.0/" in row[5]
    }


def fetch(asset, catalogue):
    path = CACHE / asset["file"]
    if path.is_file() and digest(path) == asset["sha256"]:
        return path
    url = asset["url"]
    if asset["license"] != "CC0-1.0":
        raise ValueError(f"Unexpected license for {path.name}")
    if "camera" in asset:
        if catalogue.get(unquote(url)) != asset["sha256"]:
            raise ValueError(f"Missing CC0 declaration or changed sample for {path.name}")
    elif not url.startswith("https://dl.polyhaven.org/file/ph-assets/"):
        raise ValueError("Unrecognized asset host")
    temp = path.with_suffix(".part")
    try:
        with urlopen(url, timeout=180) as response, temp.open("wb") as f:
            shutil.copyfileobj(response, f)
        if digest(temp) != asset["sha256"]:
            raise ValueError(f"Checksum mismatch for {path.name}")
        temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)
    return path


def project(panorama, yaw, fov, shift, gain, width=1800, **kwargs):
    """Rectilinear projection with vertical lens shift to keep verticals upright."""
    import numpy as np
    from scipy.ndimage import map_coordinates
    from PIL import Image

    height = width * 2 // 3
    rows, cols = panorama.shape[:2]
    y, x = np.mgrid[:height, :width].astype(np.float32)
    focus = width * 0.5 / np.tan(np.deg2rad(fov * 0.5))
    x = (x + 0.5 - width * 0.5) / focus
    y = (y + 0.5 - height * (0.5 + shift)) / focus
    u = (0.5 + yaw / 360 + np.arctan(x) / (2 * np.pi)) * cols - 0.5
    v = (0.5 + np.arctan2(y, np.sqrt(1 + x**2)) / np.pi) * rows - 0.5
    linear = np.stack([
        map_coordinates(plane, [v, u], order=1, mode="grid-wrap")
        for plane in panorama.transpose(2, 0, 1)
    ], axis=-1)
    linear = np.maximum(linear * gain, 0)
    # Gentle highlight shoulder for presentation on SDR displays.
    linear = linear / (1.0 + linear)
    srgb = np.where(linear <= 0.0031308, linear * 12.92, 1.055 * linear**(1 / 2.4) - 0.055)
    return Image.fromarray(np.rint(srgb * 255).astype(np.uint8))


def build_demo(path, asset):
    import OpenImageIO as oiio
    import imagecodecs

    fp = oiio.ImageInput.open(str(path))
    if not fp:
        raise OSError(oiio.geterror())
    try:
        photo = project(fp.read_image(), **asset)
    finally:
        fp.close()
    DEMOS.mkdir(parents=True, exist_ok=True)
    result = DEMOS / asset["demo"]
    photo.save(result, quality=97, subsampling=0, icc_profile=imagecodecs.cms_profile("srgb"))
    print(result.name, digest(result))


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--raw", action="store_true", help="Download the five RAW fixtures")
    p.add_argument("--demos", action="store_true", help="Rebuild the two offline demos from EXR")
    args = p.parse_args()
    if not (args.raw or args.demos):
        p.error("Select --raw, --demos or both")
    CACHE.mkdir(parents=True, exist_ok=True)
    catalogue = None
    for item in MANIFEST:
        if "camera" in item:
            if not args.raw:
                continue
            path = CACHE / item["file"]
            if catalogue is None and (not path.exists() or digest(path) != item["sha256"]):
                catalogue = cc0_urls()
            print(item["camera"], fetch(item, catalogue))
        elif args.demos:
            build_demo(fetch(item, None), item)


if __name__ == "__main__":
    main()
