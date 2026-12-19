"""Assemble the companion source ZIP. Requires only Python 3.13."""
from __future__ import annotations

import argparse
import hashlib
import io
import json
from pathlib import Path
import shutil
import tarfile
import time
from urllib.request import urlopen
import zipfile


ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".cache/io"
MANIFEST = Path(__file__).with_suffix(".json")
DEST = ROOT / "release/Silvercellar-1.0.0-ThirdPartySources.zip"
SPEKTRAFILM = "3bb2c2d2801ff68b92019cf1dbcbb133d60832bc"
README = """Silvercellar 1.0.0 | Companion sources

See scripts/third_party_sources.json for the source inventory including
versions, license labels, original URLs and SHA-256 digests. Each package's
own license files govern its contents. See silvercellar/data/licenses for
the bundled notices. SHA256SUMS covers each member except itself.

The independent Silvercellar application source archive includes the build
and test scripts. Run scripts/third_party_sources.py from that checkout to
recreate this companion file. The script accepts --offline if its inputs
already exist in .cache/io. All compressed source archives here are stored
unchanged. For an offline rebuild copy the contents of sources/ to .cache/io.

Andrea Volpato's spektrafilm is included at commit
""" + SPEKTRAFILM + """.
The profiles and derivative lookup tables are licensed CC BY-SA 4.0.
See silvercellar/data/profiles/CHANGELOG.txt and the unchanged profile
license in the upstream source. Silvercellar builds its runtime tables
with scripts/bake_engine.py in the application source distribution.

The Qt base, SVG, image formats, translation and PySide source packages
correspond to the Qt version in runtime.lock. The pyside-setup source
archive also contains Shiboken. Open-source Qt libraries are dynamically
linked and can be replaced with compatible libraries.

The rawpy directory contains the implementation, build files, license and
upstream build workflows from rawpy v0.26.1. Its separate camera test
photos, documentation, logo and development container are omitted. Unpack
the supplied matching LibRaw and LibRaw-cmake git snapshots into rawpy's
external/LibRaw and external/LibRaw-cmake as specified by .gitmodules.
The rawpy wheel disables the optional GPL demosaic packs.

The HEIC decoder uses the pillow-heif wheel. Sources include the library
versions reported by that wheel, the specific x265 commit reported at
runtime, and MSYS2 source bundles with packaging recipes. The published
wheel is designated GPLv2 by its publisher. The upstream component notices
are preserved in the companion materials.

The package includes upstream source releases for runtime packages and
selected build dependencies. Binary wheels may use vendor patches, build
flags and toolchain revisions that are not published with the wheels.
This archive does not promise a byte-for-byte rebuild of third-party
binaries. Microsoft runtime libraries and the NVIDIA CUDA runtime remain
subject to their respective terms. Their proprietary source code is not
included. The original CUDA renderer source and CPU fallback are in the
application source archive.
"""


def sha(path: Path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def get(name: str, url: str, digest: str, offline: bool):
    dest = CACHE / name
    if not dest.resolve().is_relative_to(CACHE.resolve()) or not url.startswith("https://"):
        raise ValueError("Invalid source manifest")
    if dest.is_file() and sha(dest) == digest:
        return dest
    if offline:
        raise ValueError(f"Missing or changed cache item {name}")
    dest.parent.mkdir(parents=True, exist_ok=True)
    partial = dest.with_name(dest.name + ".part")
    for attempt in range(3):
        try:
            with urlopen(url, timeout=180) as response, partial.open("wb") as out:
                shutil.copyfileobj(response, out)
            if sha(partial) != digest:
                raise ValueError(f"SHA-256 mismatch for {name}")
            partial.replace(dest)
            return dest
        except OSError:
            if attempt == 2:
                raise
            time.sleep(2**attempt)
        finally:
            partial.unlink(missing_ok=True)


def prepare(offline):
    inputs = {}
    for record in json.loads(MANIFEST.read_text("utf-8")):
        name, digest = record["file"], record["sha256"]
        if isinstance(digest, dict):
            for filename, expected in digest.items():
                key = name + "/" + filename
                inputs["sources/" + key] = get(key, record["url"] + filename, expected, offline)
            continue
        file = get(name, record["url"], digest, offline)
        if record["name"] == "spektrafilm":
            with tarfile.open(file) as upstream:
                if upstream.pax_headers.get("comment") != SPEKTRAFILM:
                    raise ValueError("Unexpected spektrafilm commit")
                license_file = "SPEKTRAFILM_LICENSE.txt"
                original = upstream.extractfile(f"spektrafilm-{SPEKTRAFILM}/{license_file}").read()
                bundled = (ROOT / "silvercellar/data/licenses" / license_file).read_bytes()
                if bundled.replace(b"\r\n", b"\n") != original.replace(b"\r\n", b"\n"):
                    raise ValueError("Profile license changed")
            if SPEKTRAFILM not in (ROOT / "requirements.lock").read_text("utf-8"):
                raise ValueError("spektrafilm dependency changed")
        inputs["sources/" + name] = file
    for file in [Path(__file__), MANIFEST, ROOT / "scripts/notices.py",
                 ROOT / "runtime.lock", ROOT / "requirements.lock",
                 ROOT / "silvercellar/data/profiles/CHANGELOG.txt",
                 *sorted((ROOT / "silvercellar/data/licenses").glob("*.txt"))]:
        inputs[file.resolve().relative_to(ROOT).as_posix()] = file
    return inputs


def build(offline=False):
    files = prepare(offline)
    DEST.parent.mkdir(exist_ok=True)
    temp = DEST.with_suffix(".partial")
    try:
        with zipfile.ZipFile(temp, "w") as output:
            checks = []

            def add(name, stream):
                info = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
                info.create_system = 3
                info.external_attr = 0o100644 << 16
                digest = hashlib.sha256()
                with output.open(info, "w") as out:
                    while chunk := stream.read(1024 * 1024):
                        out.write(chunk)
                        digest.update(chunk)
                checks.append(digest.hexdigest() + "  " + name + "\n")

            add("README.txt", io.BytesIO(README.encode()))
            for name, path in sorted(files.items()):
                with path.open("rb") as data:
                    add(name, data)
            add("SHA256SUMS", io.BytesIO("".join(checks).encode()))

        with zipfile.ZipFile(temp) as archive:
            for line in archive.read("SHA256SUMS").decode().splitlines():
                expected, name = line.split("  ", 1)
                with archive.open(name) as stream:
                    if hashlib.file_digest(stream, "sha256").hexdigest() != expected:
                        raise OSError(f"Failed to verify {name}")
        if temp.stat().st_size >= 2_000_000_000:
            raise ValueError("Split the companion sources before publication")
        temp.replace(DEST)
    finally:
        temp.unlink(missing_ok=True)
    print(sha(DEST), DEST.name, DEST.stat().st_size, "bytes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline", action="store_true")
    build(**vars(parser.parse_args()))
