"""Measure the application worker paths, including decode and encoding.

Each test case starts in a separate process so prior allocations cannot pollute
the peak working set. No app database, user photos or persistent exports.
"""

from __future__ import annotations

from dataclasses import replace
import argparse
import ctypes
import hashlib
import json
import os
from pathlib import Path
import platform
import subprocess
import sys
import tempfile
import threading
from time import perf_counter

import psutil
from PIL import Image, ImageOps

from silvercellar.model import DATA, Settings
from . import measure

SIZES = {12: (4242, 2828), 24: (6000, 4000), 48: (8484, 5656)}
MIB = 1024**2


class GPU:
    """Sample total device usage via the driver. This includes other applications."""

    def __init__(self):
        self.lib = ctypes.CDLL("nvml.dll")
        self.handle = ctypes.c_void_p()
        self.call("nvmlInit_v2")
        self.call("nvmlDeviceGetHandleByIndex_v2", 0, ctypes.byref(self.handle))
        name = ctypes.create_string_buffer(128)
        self.call("nvmlDeviceGetName", self.handle, name, len(name))
        self.name = name.value.decode()
        self.call("nvmlSystemGetDriverVersion", name, len(name))
        self.driver = name.value.decode()

    def call(self, name, *args):
        result = getattr(self.lib, name)(*args)
        if result:
            raise OSError(f"{name} failed ({result})")

    def sample(self):
        info = (ctypes.c_uint64 * 3)()
        self.call("nvmlDeviceGetMemoryInfo", self.handle, ctypes.byref(info))
        return info[2] / MIB


class Memory:
    def __init__(self):
        self.stop = threading.Event()
        self.process = psutil.Process()
        self.rss = self.process.memory_info().rss / MIB
        self.samples = 0
        self.rss_peak = self.rss
        self.vram_peak = self.vram = None
        try:
            self.gpu = GPU()
            self.vram_peak = self.vram = self.gpu.sample()
        except (OSError, AttributeError):
            self.gpu = None

    def monitor(self):
        while not self.stop.wait(0.01):
            self.samples += 1
            self.rss_peak = max(self.rss_peak, self.process.memory_info().rss / MIB)
            if self.gpu:
                self.vram_peak = max(self.vram_peak, self.gpu.sample())

    def __enter__(self):
        self.thread = threading.Thread(target=self.monitor)
        self.thread.start()
        return self

    def __exit__(self, *_):
        self.stop.set()
        self.thread.join()
        info = self.process.memory_info()
        self.rss_peak = max(self.rss_peak, getattr(info, "peak_wset", info.rss) / MIB)
        if self.gpu:
            self.gpu.call("nvmlShutdown")


def one(photo, size):
    # Run the same worker functions and display conversion used by the Qt window.
    # Import before timing to measure a ready worker rather than Python startup.
    from silvercellar import engine, imaging, workers

    stop = threading.Event()
    preview = workers.Developer()
    edits = Settings(seed=1234567)
    events, result = {}, {}

    def emit(topic, value):
        elapsed = perf_counter() - start
        events[topic] = value
        if topic == "positive":
            result[frame] = elapsed
        elif topic == "original" and frame == "open_s":
            result["original_s"] = elapsed
        elif topic == "done":
            result["export_s"] = elapsed

    with Image.open(photo) as source:
        result["input_px"] = list(source.size)
    with Memory() as ram:
        result["device"] = engine.device()
        frame = "open_s"
        start = perf_counter()
        preview.process(emit, stop, str(photo), edits, 0, size)
        bitmap = events["positive"]
        assert not bitmap.isNull() and not events["negative"].isNull()
        result["preview_px"] = [bitmap.width(), bitmap.height()]
        frame = "edit_s"
        start = perf_counter()
        preview.process(emit, stop, str(photo), replace(edits, exposure=1.0), 0, size)
        assert events["positive"] != bitmap
        job = dict(
            path=str(photo),
            kind="jpeg",
            edits=edits.dump(),
            strip=True,
            dest=str(photo.parent),
        )
        start = perf_counter()
        workers.export_job(emit, stop, job, threading.Event())
        with Image.open(events["done"]) as developed:
            result["output_px"] = list(developed.size)
            assert developed.info.get("icc_profile")
            assert developed.size == tuple(result["input_px"])
            developed.verify()

    result.update(
        rss_base_mib=ram.rss,
        rss_peak_mib=ram.rss_peak,
        vram_base_mib=ram.vram,
        vram_peak_mib=ram.vram_peak,
        samples=ram.samples,
        gpu=ram.gpu.name if ram.gpu else None,
        driver=ram.gpu.driver if ram.gpu else None,
    )
    return {k: round(v, 4) if isinstance(v, float) else v for k, v in result.items()}


def fingerprints():
    files = measure.fingerprint()
    for name in ["workers.py", "imaging.py", "catalog.py"]:
        source = DATA.parent / name
        files["silvercellar/" + name] = hashlib.sha256(
            source.read_bytes().replace(b"\r\n", b"\n")
        ).hexdigest()
    files["silvercellar/data/demos/Hansaplatz.jpg"] = hashlib.sha256(
        (DATA / "demos/Hansaplatz.jpg").read_bytes()
    ).hexdigest()
    return {k: v for k, v in files.items() if k.startswith("silvercellar/")}


def throughput(photo):
    """Warm kernels and time full-frame film development isolated from I/O."""
    from silvercellar import engine, imaging

    image = imaging.read(photo)
    edits = Settings(seed=1234567)
    ev = engine.meter(image)
    times = {}
    for backend in ("cpu", "cuda"):
        if backend == "cuda" and engine.device() != backend:
            continue
        engine.render(image[:160, :240], edits, backend=backend, meter_ev=ev)
        start = perf_counter()
        result = engine.render(image, edits, backend=backend, meter_ev=ev)
        elapsed = perf_counter() - start
        assert result.shape == image.shape
        del result
        times[backend] = round(elapsed, 5)
    return times


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, help=argparse.SUPPRESS)
    parser.add_argument("--size", type=int, default=1600)
    parser.add_argument(
        "--out", type=Path, default=Path(__file__).with_name("benchmark.json")
    )
    args = parser.parse_args()
    if args.input:
        args.out.write_text(json.dumps(one(args.input, args.size)), encoding="utf-8")
        return

    result = dict(
        system=platform.system(),
        release=platform.release(),
        python=platform.python_version(),
        threads=os.cpu_count(),
        ram_mib=round(psutil.virtual_memory().total / MIB),
        preview_size=args.size,
        files=fingerprints(),
        runs={},
    )
    with tempfile.TemporaryDirectory(prefix="Silvercellar-benchmark-") as temp:
        for mp, dims in SIZES.items():
            photo = Path(temp) / f"{mp}.jpg"
            output = Path(temp) / f"{mp}.json"
            with Image.open(DATA / "demos/Hansaplatz.jpg") as original:
                ImageOps.fit(
                    original.convert("RGB"), dims, method=Image.Resampling.LANCZOS
                ).save(photo, quality=95, subsampling=0)
            subprocess.run(
                [
                    sys.executable,
                    "-m",
                    "validation.benchmark",
                    "--input",
                    str(photo),
                    "--size",
                    str(args.size),
                    "--out",
                    str(output),
                ],
                check=True,
            )
            run = json.loads(output.read_text(encoding="utf-8"))
            print(mp, run, flush=True)
            result["runs"][str(mp)] = run
        result["render_s"] = throughput(Path(temp) / "12.jpg")
        print("12 MP render (s)", result["render_s"], flush=True)

    if result["files"] != fingerprints():
        raise RuntimeError("Renderer changed during benchmarks. Re-run.")
    args.out.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
