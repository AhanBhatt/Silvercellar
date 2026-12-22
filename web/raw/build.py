"""Build the isolated RAW decoder with the same WASI SDK as the film renderer."""

from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import os
from pathlib import Path
import re
import shutil
import subprocess
import tarfile
from tempfile import TemporaryDirectory
from time import sleep
from urllib.request import urlopen

HERE = Path(__file__).resolve().parent
TAG = "0.22.3"
COMMIT = "cf02d66eb5c19d4e46df7aee0582e47a4918509a"
HASH = "f2d01366f36640e8a5079b2ea8e3ec64d4c4a844e005257fca2f65c95b87670d"
ARCHIVE = f"LibRaw-{TAG}.tar.gz"
URL = f"https://codeload.github.com/LibRaw/LibRaw/tar.gz/{COMMIT}"


def acquire(target):
    for file in (HERE / ARCHIVE, target):
        if file.exists() and sha256(file.read_bytes()).hexdigest() == HASH:
            if file != target:
                shutil.copyfile(file, target)
            return
    for retry in range(3):
        try:
            with urlopen(URL, timeout=40) as response:
                payload = response.read(2_000_000)
            break
        except OSError:
            if retry == 2:
                raise
            sleep(2 ** retry)
    if sha256(payload).hexdigest() != HASH:
        raise ValueError("Unexpected LibRaw archive digest")
    target.write_bytes(payload)


def compile_raw(source, wrapper, compiler, dest):
    # Full LTO also lowers the C++ runtime to the older, more widely available
    # WebAssembly EH encoding. All compiled files use LibRaw's single-thread ABI.
    cc = [str(compiler), "-std=c++17", "-O3", "-ffp-contract=off", "-flto",
          "-fwasm-exceptions", "-DLIBRAW_NOTHREADS", "-DNDEBUG", "-I", str(source)]
    files = re.findall(r"src/[\w/]+\.cpp", (source / "Makefile.am").read_text(encoding="utf-8"))

    def compile_one(path):
        obj = source.parent / (Path(path).stem + ".o")
        subprocess.run([*cc, "-w", "-c", str(source / path), "-o", str(obj)], check=True)
        return str(obj)

    if len({Path(f).stem for f in files}) != 79:
        raise ValueError("Unexpected LibRaw build manifest")
    with ThreadPoolExecutor(max_workers=min(os.cpu_count() or 1, 8)) as workers:
        objects = list(workers.map(compile_one, files))
    subprocess.run([*cc, str(wrapper), *objects, "-lunwind", "-mexec-model=reactor",
                    "-mllvm", "-wasm-use-legacy-eh", "-Wl,-mllvm,-wasm-use-legacy-eh",
                    "-Wl,--export=decode,--export=read_rows,--export=image_width,--export=image_height,"
                    "--export=malloc,--strip-all,--max-memory=1073741824,-z,stack-size=8388608",
                    "-o", str(dest)], check=True)


def notice(source):
    notes = f"""Silvercellar camera RAW decoder

LibRaw {TAG}, unmodified source under the GNU Lesser General Public License 2.1
https://github.com/LibRaw/LibRaw/tree/{COMMIT}
Distributed with source at ../raw/{ARCHIVE}
SHA-256 {HASH}

The Silvercellar wrapper and build recipe are available as ../raw/decode.cpp
and ../raw/build.py under GPL-3.0-only. See GPL-3.0.txt and WASM-NOTICES.txt.

Rebuilding or relinking the decoder
Save those two files and the source archive in the same folder. With Python
3.13 and WASI SDK 35, run python build.py --compiler /path/to/bin/clang++.
To relink with local modifications, unpack the library, edit the tree and add
--source /path/to/unpacked/LibRaw to that command. Replace raw/decode.wasm
in a local site build with the generated decode.wasm and clear old site data.
"""
    for path in ("COPYRIGHT", "src/demosaic/dcb_demosaic.cpp",
                 "src/x3f/x3f_utils_patched.cpp", "LICENSE.LGPL"):
        text = (source / path).read_text(encoding="utf-8")
        if path.endswith(".cpp"):
            text = text[text.index("/*"):text.index("*/") + 2]
        notes += "\n\n" + text.strip() + "\n"
    return notes


def build(site, compiler):
    dest = Path(site) / "raw"
    licences = Path(site) / "licences"
    dest.mkdir(exist_ok=True, parents=True)
    licences.mkdir(exist_ok=True, parents=True)
    acquire(dest / ARCHIVE)
    with TemporaryDirectory() as work:
        with tarfile.open(dest / ARCHIVE) as archive:
            archive.extractall(work, filter="data")
        source = Path(work) / ("LibRaw-" + COMMIT)
        compile_raw(source, HERE / "decode.cpp", compiler, dest / "decode.wasm")
        (licences / "RAW.txt").write_text(notice(source), encoding="utf-8", newline="\n")
    for path in ("decode.cpp", "build.py"):
        if (HERE / path) != (dest / path):
            shutil.copyfile(HERE / path, dest / path)


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--compiler", type=Path, required=True)
    parser.add_argument("--source", type=Path, help="Use a modified local LibRaw tree")
    parser.add_argument("--out", type=Path, default=Path.cwd())
    args = parser.parse_args()
    if args.source:
        # Keep local object files separate from other builds.
        with TemporaryDirectory() as temp:
            tree = Path(temp) / "LibRaw"
            shutil.copytree(args.source, tree)
            compile_raw(tree, HERE / "decode.cpp", args.compiler, args.out / "decode.wasm")
    else:
        build(args.out, args.compiler)
