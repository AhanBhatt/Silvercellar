"""Install the pinned, unmodified FFmpeg worker runtime in the static site."""
import base64
import hashlib
import io
import os
from pathlib import Path
import subprocess
import tarfile
from urllib.request import urlopen


VERSION = "0.12.10"
URL = f"https://registry.npmjs.org/@ffmpeg/core/-/core-{VERSION}.tgz"
SHA512 = "dzNplnn2Nxle2c2i2rrDhqcB19q9cglCkWnoMTDN9Q9l3PvdjZWd1HfSPjCNWc/p8Q3CT+Es9fWOR0UhAeYQZA=="
CACHE = Path(__file__).resolve().parents[2] / ".cache" / "motion-browser"
KV_REV = "6040962bed5cc68c5ad01234c38c08b8b2822068"
KV_SHA = "12fd0f8f63627c8ce7c8e8398c0dddbaa9e3c7bec9d9af9260f45447c4d56fae"


def hevc(target, compiler):
    wrapper = Path(__file__).with_name("hevc.c")
    binary = target / "hevc.wasm"
    if binary.exists() and binary.stat().st_mtime >= max(wrapper.stat().st_mtime, Path(__file__).stat().st_mtime):
        return
    if compiler is None:
        sdk = Path(os.environ.get("WASI_SDK_PATH", CACHE.parent/"wasi-sdk-35.0-x86_64-windows"))
        compiler = sdk / "bin/clang++"
    cc = Path(compiler).with_name("clang.exe" if os.name == "nt" else "clang")
    archive = CACHE / f"kvazaar-{KV_REV}.tgz"
    if not archive.exists():
        with urlopen(f"https://codeload.github.com/ultravideo/kvazaar/tar.gz/{KV_REV}", timeout=120) as response:
            data = response.read()
        if hashlib.sha256(data).hexdigest() != KV_SHA:
            raise ValueError("Kvazaar integrity check failed")
        archive.write_bytes(data)
    if hashlib.sha256(archive.read_bytes()).hexdigest() != KV_SHA:
        raise ValueError("Kvazaar integrity check failed")
    with tarfile.open(archive) as package:
        for entry in package:
            if entry.isfile() and "/src/" in entry.name and entry.name.endswith((".c", ".h")):
                package.extract(entry, CACHE, filter="data")
    src = CACHE / f"kvazaar-{KV_REV}/src"
    files = [str(f.relative_to(src)) for f in sorted(src.rglob("*.c"))
             if ("extras" not in f.parts or f.name == "libmd5.c") and f.name not in ("cli.c", "encmain.c", "yuv_io.c")]
    subprocess.run([str(cc.resolve()), "-std=gnu11", "-O3", "-DNDEBUG", "-DKVZ_BIT_DEPTH=10",
                    "-D_WASI_EMULATED_PROCESS_CLOCKS", "-I.", "-mexec-model=reactor", *files, str(wrapper),
                    "-Wl,--export=start,--export=push,--export=packet,--export=finish,--strip-all,-z,stack-size=4194304",
                    "-o", str(binary.resolve())], cwd=src, check=True)


def build(site, compiler=None):
    CACHE.mkdir(exist_ok=True, parents=True)
    target = site / "motion"
    target.mkdir(exist_ok=True, parents=True)
    hevc(target, compiler)
    path = CACHE / f"core-{VERSION}.tgz"
    if path.exists():
        data = path.read_bytes()
    else:
        with urlopen(URL, timeout=120) as response:
            data = response.read()
    if hashlib.sha512(data).digest() != base64.b64decode(SHA512):
        raise ValueError("Motion runtime integrity check failed")
    if not path.exists():
        path.write_bytes(data)
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as package:
        for file in ("ffmpeg-core.js", "ffmpeg-core.wasm"):
            asset = package.extractfile("package/dist/esm/" + file)
            (target / file).write_bytes(asset.read())


if __name__ == "__main__":
    build(Path(__file__).resolve().parents[2] / "build" / "site")
