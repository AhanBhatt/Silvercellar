"""Build static, same-origin color management, HEIF and U²-Net assets."""
import base64
import hashlib
import shutil
import tarfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PACKAGES = (
    ("onnxruntime-web", "1.17.3", "MSDrNUWgc1biP0YzY488OJ9n/jTMS9EXysgm9Aw4CUj2A836ALbO2J1sgzguWJeVUHTlM6p7tRzo8IGAgaXWKw==",
     ("ort.wasm.min.js", "ort-wasm-simd.wasm", "ort-wasm.wasm")),
    ("lcms-wasm", "1.0.5", "bQpBF4BvoHY//Gq7k67VD9l+BEk6dmaROAB+ci83ZajOurOUPAcwfi3z5VzzAf27qccIE867kYc+jk6/wPelcA==",
     ("lcms.min.js", "lcms.wasm")),
    ("libheif-js", "1.23.7", "jX25Uc3WYfIG3w3FJAMOIsW+H1mbnjcTA9S0E+a272o4WKQNgUBXMhWpPFijvwzHU2D0nKVuNx0zJY4qYk0dwg==",
     ("libheif-bundle.mjs", "LICENSE")),
)
HEIF_SOURCES = (
    ("libheif", "v1.23.7", "90e389caad285ca4946461d56d1c115e56bcbb5141d9038050282af91064fbc7"),
    ("libde265", "v1.0.15", "d4e55706dfc5b2c5c9702940b675ce2d3e7511025c6894eaddcdbaf0b15fd3f3"),
)


def build(site):
    target = site / "studio"
    target.mkdir(exist_ok=True)
    cache = ROOT / ".cache/browser-studio"
    cache.mkdir(exist_ok=True, parents=True)
    for package, version, digest, files in PACKAGES:
        name = f"{package}-{version}.tgz"
        path = cache / name
        if not path.exists():
            with urllib.request.urlopen(f"https://registry.npmjs.org/{package}/-/{name}", timeout=120) as response:
                data = response.read()
            if hashlib.sha512(data).digest() != base64.b64decode(digest):
                raise ValueError(f"Bad download for {name}")
            path.write_bytes(data)
        if hashlib.sha512(path.read_bytes()).digest() != base64.b64decode(digest):
            raise ValueError(f"Bad cache entry for {name}")
        with tarfile.open(path, "r:gz") as archive:
            for file in files:
                if package=="libheif-js":
                    dest = "heif.js" if file.endswith(".mjs") else "HEIF-LICENSE.txt"
                    (target / dest).write_bytes(archive.extractfile("package/libheif-wasm/" + file).read())
                else:
                    (target / file).write_bytes(archive.extractfile("package/dist/" + file).read())
    # Ship source beside the replaceable LGPL module. Keep the source
    # archives outside the offline shell alongside the LibRaw sources.
    for name, tag, digest in HEIF_SOURCES:
        path = cache / f"{name}-{tag}.tar.gz"
        if not path.exists():
            url = f"https://codeload.github.com/strukturag/{name}/tar.gz/refs/tags/{tag}"
            with urllib.request.urlopen(url, timeout=120) as response:
                data = response.read()
            if hashlib.sha256(data).hexdigest() != digest:
                raise ValueError(f"Bad download for {name}")
            path.write_bytes(data)
        if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            raise ValueError(f"Bad cache entry for {name}")
        shutil.copyfile(path, target / path.name)
    (target / "u2netp.onnx").write_bytes((ROOT / "silvercellar/data/u2netp.onnx").read_bytes())
