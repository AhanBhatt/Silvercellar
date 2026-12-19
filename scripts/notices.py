"""Rebuild the offline Windows notices from locked wheels and source archives.

The generated file is committed. Only this developer tool fetches license
sources, and cached archives can be used for subsequent offline rebuilds.
"""
from hashlib import file_digest
from importlib.metadata import distribution
import json
from pathlib import Path, PurePosixPath
import posixpath
import re
import shutil
import sys
from tarfile import open as open_tar
from urllib.request import urlopen
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "silvercellar/data/licenses/ThirdParty.txt"
CACHE = ROOT / ".cache/io"
QT = "6.12.1"
QT_SOURCES = {
    "qtbase": "cd837bb9fd631e20439a04eaa0c2f252f19ad92fdf5adf10229d0fbc2fab2d53",
    "qtimageformats": "20a40732228cf0734c5b2335d4a816c1cab97dcdcc6d13073c0b1065e1c6c608",
    "qtsvg": "6a7157a9a0556a129ae6582c7fbe57a0d6c0b83083cfcbd38d5d4a93b30c46e1",
    "pyside-setup": "0aa1cc6fccad1a3d326c01a793597d2c7cc9c81a9da2c2dd37e5d0bab04f2300",
}
CUDA = "https://developer.download.nvidia.com/compute/cuda/redist/cuda_cudart/windows-x86_64/cuda_cudart-windows-x86_64-13.2.75-archive.zip"
CUDA_SHA = "8c7f187543545cefdbf55f66ecb8c990e159e38a78694fda50e251fcb2f4fe5f"
IPP = ("https://raw.githubusercontent.com/opencv/opencv_3rdparty/"
       "4fe81acdb1688d5f2a3fa6f34b1c28793e706f0b/ippicv/"
       "ippicv_2026.1.0_win_intel64_20260922_general.zip")
IPP_SHA = "b3821238b07bd25f33cba7c2756557a90bb7f20584c406003881a480b7a31be4"
EXTRAS = {
    "pthreads.txt": (
        "https://raw.githubusercontent.com/mingw-w64/mingw-w64/v13.0.0/mingw-w64-libraries/winpthreads/COPYING",
        "63263614cdd29f2f93cba85e992f041b31f9fc7b4033692f31269489a8a1b177",
    ),
    "gcc.txt": (
        "https://raw.githubusercontent.com/gcc-mirror/gcc/releases/gcc-15.2.0/COPYING.RUNTIME",
        "9d6b43ce4d8de0c878bf16b54d8e7a10d9bd42b75178153e3af6a815bdc90f74",
    ),
}


def fetch(name, url, expected):
    path = CACHE / name
    if not path.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        with urlopen(url, timeout=120) as response, path.open("wb") as f:
            shutil.copyfileobj(response, f)
    with path.open("rb") as f:
        if file_digest(f, "sha256").hexdigest() != expected:
            raise ValueError(f"Incorrect source digest for {name}")
    return path


def text(data):
    return data.decode("utf-8-sig").replace("\r\n", "\n").strip()


def qt_texts(module, path):
    # Never unpack archive paths. Read attribution metadata and the text
    # files it refers to directly from the verified source tarball.
    files = {}
    with open_tar(path, "r|xz") as archive:
        for member in archive:
            name = member.name.partition("/")[2]
            if not member.isfile() or not name.startswith(("src/", "sources/", "LICENSES/")):
                continue
            if re.search(r"license|licence|copying|copyright|\.txt$|qt_attribution\.json$", name, re.I):
                files[name] = archive.extractfile(member).read()
    if module == "qtbase":
        for key in ("LGPL-3.0-only", "GPL-2.0-only", "GPL-3.0-only", "FTL", "Unicode-3.0",
                    "LicenseRef-Lcs-Telegraphics", "CC0-1.0", "MIT"):
            yield key, text(files[f"LICENSES/{key}.txt"])
    for name, data in sorted(files.items()):
        if not name.endswith("qt_attribution.json"):
            continue
        if any(f"/{token}/" in name for token in (
            "wayland", "android", "cocoa", "gradle", "wasm", "xcb", "testinternal",
            "testlib", "dbus", "forkfd",
        )):
            continue
        records = json.loads(data, strict=False)
        for rec in records if isinstance(records, list) else [records]:
            if "macOS" in rec["Name"]:
                continue
            contents = []
            for key in ("Homepage", "License", "Copyright"):
                value = rec.get(key)
                if value:
                    contents.extend(value if isinstance(value, list) else [value])
            names = list(rec.get("LicenseFiles", ()))
            names += [rec[k] for k in ("LicenseFile", "CopyrightFile") if rec.get(k)]
            for relative in names:
                if relative.endswith(".h"):
                    # The identical Python license is also provided as PSF-3.7.0.txt.
                    continue
                key = posixpath.normpath(str(PurePosixPath(name).parent / relative))
                contents.append(text(files[key]))
            yield f'{module} / {rec["Name"]} {rec.get("Version", "")}', "\n".join(contents)


def media_notices():
    import av

    if av.ffmpeg_version_info != "9.1" or av.__version__ != "19.1.0":
        raise ValueError("Recheck FFmpeg sources and license terms for the new wheel")
    meta = av._core.library_meta["libavcodec"]
    yield "FFmpeg 9.1 via PyAV 19.1.0", (
        "This product includes libraries from the FFmpeg project and its contributors.\n"
        "https://ffmpeg.org/legal.html\n"
        "The upstream PyAV wheel uses pyav-ffmpeg 9.1-2. Its patches/ffmpeg.patch\n"
        "moves libx264 and libx265 out of the configure GPL list. These separately\n"
        "licensed GPL libraries are enabled. The DLL runtime label alone does not\n"
        "describe the distribution. We supply the combined video software under\n"
        "the GNU GPL v3 with corresponding source and upstream build patches.\n"
        "The DLLs can be replaced with compatible versions. Modification for your\n"
        "own use and reverse engineering for debugging modifications are permitted.\n"
        "No patent licenses are implied by these notices.\n"
        "https://github.com/PyAV-Org/pyav-ffmpeg/tree/9.1-2\n"
        f"Runtime label: {meta['license']}\nConfiguration: {meta['configuration']}")
    yield "OpenFX SDK headers", text((ROOT / "ofx/include/LICENSE.md").read_bytes())
    with ZipFile(fetch("ippicv_2026.zip", IPP, IPP_SHA)) as archive:
        OUTPUT.with_name("IntelIPP.rtf").write_bytes(archive.read("ippicv_win/EULA.rtf"))
        yield "OpenCV / Intel Integrated Performance Primitives", (
            "See the unmodified IntelIPP.rtf terms supplied alongside this notice.\n"
            + IPP + "\nSHA-256 " + IPP_SHA + "\n"
            + text(archive.read("ippicv_win/third-party-programs.txt")))
    headers = {
        "x264.h": "*/",
        "source/x265.h": "*/",
        "include/ffnvcodec/nvEncodeAPI.h": "*/",
        "AMF/core/Platform.h": "#ifndef",
    }
    cv_files = {
        "clapack/lapack_LICENSE", "flatbuffers/LICENSE.txt", "harfbuzz/COPYING",
        "libjpeg-turbo/LICENSE.md", "libpng/LICENSE", "libtiff/LICENSE.md",
        "libwebp/COPYING", "openjpeg/LICENSE", "protobuf/LICENSE", "zlib/LICENSE",
    }
    for asset in json.loads(Path(__file__).with_name("third_party_sources.json").read_text("utf-8")):
        name = asset["name"]
        if name not in {"opencv-python-headless", "FFmpeg", "GNU libiconv", "zlib"} and (
            not asset["file"].startswith("av-") or name == "av"
        ):
            continue
        archive = fetch(asset["file"], asset["url"], asset["sha256"])
        title = name + " " + asset["version"]
        found = 0
        with open_tar(archive, "r|*") as package:
            for entry in package:
                if not entry.isfile():
                    continue
                key = entry.name.partition("/")[2]
                if name == "opencv-python-headless":
                    if key not in {"opencv/3rdparty/" + item for item in cv_files}:
                        continue
                elif key not in headers and key != "docs/FTL.TXT" and not re.fullmatch(
                    r"(COPYING|COPYRIGHT|LICENSE|LICENCE|NOTICE|PATENTS)([-.][^/]*)?", key
                ):
                    continue
                notice = text(package.extractfile(entry).read())
                if key in headers:
                    delim = headers[key]
                    notice = notice.partition(delim)[0].rstrip() + ("*/" if delim == "*/" else "")
                yield f"{title} / {key}", notice
                found += 1
        if not found:
            raise ValueError(f"Missing license for {name}")


def sections():
    python_version = sys.version.split()[0]
    yield f"Python {python_version}   https://www.python.org/", text(
        Path(sys.base_prefix, "LICENSE.txt").read_bytes())
    for package in ("numpy", "OpenImageIO", "Pillow", "pillow-heif", "rawpy", "imagecodecs",
                    "PyInstaller", "pyinstaller-hooks-contrib", "packaging", "av",
                    "tifffile", "opencv-python-headless"):
        dist = distribution(package)
        title = f"{package} {dist.version}"
        yield title, f"https://pypi.org/project/{package}/{dist.version}/"
        for entry in sorted(dist.files, key=str):
            if ".dist-info/" in str(entry) and ("licenses/" in str(entry) or entry.name.startswith("LICENSE")):
                yield title + " / " + entry.name, text(dist.locate_file(entry).read_bytes())
    yield from media_notices()
    for lib in ("lcms2", "liblj92", "jpg_0xc3", "giflib", "openexr", "openjpeg", "libtiff", "zlib"):
        file = distribution("imagecodecs").locate_file(f"imagecodecs/licenses/LICENSE-{lib}")
        yield f"Native library notices / {lib}", text(file.read_bytes())
    for name, (url, sha) in EXTRAS.items():
        yield url, text(fetch(name, url, sha).read_bytes())
    native = {
        "CPython / libffi", "CPython / openssl", "CPython / bzip2", "CPython / zlib",
        "OpenColorIO", "libexpat", "fmt", "libdeflate", "libultrahdr", "minizip-ng",
        "pybind11", "robin-map", "yaml-cpp", "Little-CMS", "Imath", "libpng",
    }
    for asset in json.loads(Path(__file__).with_name("third_party_sources.json").read_text("utf-8")):
        if asset["name"] not in native:
            continue
        archive = fetch(asset["file"], asset["url"], asset["sha256"])
        with open_tar(archive, "r|*") as tar:
            for member in tar:
                if member.name.count("/") == 1 and member.name.split("/")[-1] in {
                    "LICENSE", "LICENSE.txt", "COPYING", "NOTICE",
                }:
                    yield asset["name"] + " " + asset["version"], text(tar.extractfile(member).read())
    for package in ("PySide6-Essentials", "shiboken6"):
        if distribution(package).version != QT:
            raise ValueError(f"Review Qt notice inputs for {package} before rebuilding")
    yield f"Qt {QT}, Qt for Python and Shiboken", """
Copyright The Qt Company Ltd. and contributors. Qt Core, Gui, Widgets, SVG,
Network and associated plugins are used as dynamic libraries under LGPL v3.
The DLLs may be replaced with compatible versions. Modification for your
own use and reverse engineering for debugging such modifications are allowed
as provided by the LGPL. The LGPL v3 and GPL texts are included below.
https://doc.qt.io/qt-6/licensing.html
https://doc.qt.io/qt-6/licenses-used-in-qt.html

The following source packages include third-party notices. Some components
are optional and may be absent from a particular build."""
    for module, digest in QT_SOURCES.items():
        base = (f"https://download.qt.io/official_releases/QtForPython/pyside6/PySide6-{QT}-src/"
                if module == "pyside-setup"
                else f"https://download.qt.io/archive/qt/6.12/{QT}/submodules/")
        filename = f"{module}-everywhere-src-{QT}.tar.xz"
        yield module + " source", base + filename + "\nSHA-256 " + digest
        yield from qt_texts(module, fetch(filename, base + filename, digest))
    with ZipFile(fetch("cudart.zip", CUDA, CUDA_SHA)) as archive:
        terms = text(archive.read(next(key for key in archive.namelist() if key.endswith("/LICENSE"))))
        yield "NVIDIA CUDA Runtime 13.2.75", (
            "Copyright NVIDIA Corporation. CUDA-enabled builds include the static runtime.\n"
            "This component remains subject to NVIDIA's accompanying terms.\n"
            + CUDA + "\nSHA-256 " + CUDA_SHA + "\n\n" + terms)


def main():
    content = ["""Silvercellar | Third-party acknowledgments

This build includes software from the projects below. Their respective
licenses apply to those components. See SPEKTRAFILM_LICENSE.txt for Andrea
Volpato's profiles, SpectralFilmLUT.txt for Jan Lohse's spectral data and
Lucide.txt for control icons. The stock profile notices also appear in the
profiles folder in CHANGELOG.txt and STOCKS_CHANGELOG.txt.

U²-Net by Xuebin Qin and collaborators, Apache License 2.0. See U2Net.txt.
https://github.com/xuebinqin/U-2-Net
Silvercellar uses the smaller U2NetP ONNX weights supplied through rembg.
https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx
SHA-256 309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8

OpenCV wheel notices cover several platforms and optional components.
PyAV supplies Silvercellar's FFmpeg libraries. The matching codec sources
and patch sets accompany the release. See the FFmpeg section below.

The bundled photographic crops are based on CC0 1.0 panoramas.
Hansaplatz by Greg Zaal, https://polyhaven.com/a/hansaplatz
Urban Street 02 by Andreas Mischok, https://polyhaven.com/a/urban_street_02

This product includes software developed by the FreeType Project.
This software is based in part on the work of the Independent JPEG Group.
SQLite is in the public domain. https://sqlite.org/copyright.html
LibRaw 0.22 is included with rawpy. https://github.com/LibRaw/LibRaw
HEIC support includes libheif, libde265 and x265. See pillow-heif below.
See the release's ThirdPartySources.zip and its scripts/third_party_sources.json
for versioned source archives, SHA-256 hashes and upstream locations.
"""]
    for title, body in sections():
        content.append("\n" + "=" * 72 + "\n" + title.strip() + "\n\n" + body.strip() + "\n")
    notices = "\n".join(line.rstrip() for line in "".join(content).splitlines()) + "\n"
    if re.search(r"(?i)(?:[A-Z]:[\\/](?:users|projects)[\\/]|file:///|/home/)", notices):
        raise ValueError("Local path in notices")
    OUTPUT.write_text(notices, "utf-8", newline="\n")
    print(f"{len(content)-1} notices, {OUTPUT.stat().st_size} bytes")


if __name__ == "__main__":
    main()
