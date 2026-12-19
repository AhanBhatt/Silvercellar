"""Same-input comparison of spektrafilm, Silvercellar and optional external proofs."""
from __future__ import annotations

import argparse
import hashlib
import importlib.metadata
import json
from pathlib import Path
import platform
import re
import statistics
import subprocess
import time
import urllib.request
import zipfile

import numpy as np

from silvercellar import engine, imaging
from silvercellar.model import DATA, Settings

CACHE = Path(".cache")
SOURCE = DATA/"demos/Hansaplatz.jpg"
SEED = 1234567
SF_COMMIT = "3bb2c2d2801ff68b92019cf1dbcbb133d60832bc"
GMIC = CACHE/"gmic"
GMIC_FILES = {
    "gmic.zip": ("https://gmic.eu/get_file.php?file=windows/gmic_4.1.1_cli_win64.zip",
                 "f996f5d7b99cd622cfe85cdc063051a9cc226b9e5cf27f78194ed4793f19674c"),
    "portra.png": ("https://gmic.eu/color_presets/negative_new/clut/kodak_portra_400.png",
                   "593e1a9e9074f69e6796b7017ddc6ec3dd04f2cc34041ced2640654bd3e9c8aa"),
}


def gmic(fetch, iterations=7):
    """Time only G'MIC's color-map operator, a non-spatial control."""
    GMIC.mkdir(parents=True, exist_ok=True)
    for key, (url, digest) in GMIC_FILES.items():
        path = GMIC/key
        if fetch and not path.exists():
            urllib.request.urlretrieve(url, path)
        with path.open("rb") as fp:
            if hashlib.file_digest(fp, "sha256").hexdigest() != digest:
                raise ValueError("Unexpected G'MIC archive or preset digest")
    with zipfile.ZipFile(GMIC/"gmic.zip") as zip_file:
        zip_file.extractall(GMIC)
    root = GMIC/"gmic-4.1.1-cli-win64"
    command = [root/"gmic.exe", CACHE/"portra-input.png", GMIC/"portra.png",
               "resize[1]", "64,64,64,3,-1", "/[0]", "257",
               "repeat", str(iterations+1), "tic", "+map_clut[0]", "[1]", "toc",
               "if", "{!$>}", "o[-1]", ".cache/gmic-portra.png,ushort", "fi", "rm[-1]", "done", "rm"]
    result = subprocess.run(command, capture_output=True, text=True, check=True)
    times = [round(float(t)*1000) for t in re.findall(r"Elapsed time: ([0-9.]+) s", result.stderr+result.stdout)]
    if len(times) != iterations+1:
        raise RuntimeError("G'MIC timing incomplete")
    return dict(version="4.1.1", pipeline_ms=times, warm_median_ms=statistics.median(times[1:]),
                preset="Kodak Portra 400, Negative New, Hald CLUT", backend="cpu")


def reference():
    import spektrafilm as sf
    params = sf.init_params("kodak_portra_400", "kodak_portra_endura")
    params.io.input_color_space = params.io.output_color_space = "sRGB"
    params.io.input_cctf_decoding = params.io.output_cctf_encoding = False
    params.camera.auto_exposure = False
    params.camera.film_format_mm = 36.
    params.settings.use_enlarger_lut = params.settings.use_scanner_lut = True
    params.settings.lut_resolution = 53
    params.scanner.unsharp_mask = (0., 0.)
    # Native size, grain/sublayers, scatter, halation and print glare retained.
    params = sf.digest_params(params)
    assert params.film_render.grain.active and params.film_render.halation.active
    return sf.Simulator(params).process


def timed(process, image, count):
    samples = []
    for iteration in range(count+1):
        np.random.seed(SEED+iteration)
        start = time.perf_counter()
        output = process(image)
        duration = round(1000*(time.perf_counter()-start), 3)
        if output.shape != image.shape or not np.isfinite(output).all():
            raise ValueError("Output dimensions or pixel data invalid")
        samples.append(duration)
        print(f"  {iteration}  {duration:.3f} ms", flush=True)
    return output, dict(pipeline_ms=samples, warm_median_ms=statistics.median(samples[1:]))


def system():
    import os
    info = dict(cpu=platform.processor(), os=platform.platform(), threads=os.cpu_count(),
                python=platform.python_version(), numpy=np.__version__)
    try:
        command = ["nvidia-smi", "--query-gpu=name,memory.total,driver_version", "--format=csv,noheader"]
        info["gpu"] = subprocess.check_output(command, text=True).strip()
    except (OSError, subprocess.CalledProcessError):
        pass
    return info


def compare(iterations=3):
    CACHE.mkdir(exist_ok=True)
    test = CACHE/"portra-input.png"
    imaging.write(test, imaging.read(SOURCE), "png")
    image = imaging.read(test)
    assert image.shape == (1200, 1800, 3)
    report = dict(system=system(), source=SOURCE.name, shape=image.shape,
                  source_sha256=hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
                  pixels_sha256=hashlib.sha256(image).hexdigest(), seed=SEED)
    print("spektrafilm", flush=True)
    result, stats = timed(reference(), image, iterations)
    stats.update(version=importlib.metadata.version("spektrafilm"), revision=SF_COMMIT, backend="cpu")
    report["spektrafilm"] = stats
    imaging.write(CACHE/"spektrafilm-portra.tif", result.astype(np.float32), "tiff16")
    for backend in dict.fromkeys(("cpu", engine.device())):
        print("Silvercellar", backend, flush=True)
        settings = Settings(stock=4, paper=True, seed=SEED)
        def develop(rgb):
            return engine.render(rgb, settings, backend=backend, meter_ev=0.)
        result, stats = timed(develop, image, iterations)
        report["Silvercellar-"+backend] = stats
        imaging.write(CACHE/("comparison-"+backend+".tif"), result, "tiff16")
    return report


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--iterations", type=int, default=3)
    p.add_argument("--gmic", action="store_true", help="Include G'MIC on Windows x64")
    p.add_argument("--fetch", action="store_true", help="Download the G'MIC CLI and preset if missing")
    args = p.parse_args()
    if args.iterations < 1:
        p.error("Use at least one warm iteration")
    report = compare(args.iterations)
    if args.gmic:
        report["gmic"] = gmic(args.fetch)
    Path("validation/comparison.json").write_text(json.dumps(report, indent=2)+"\n", "utf-8")
