"""Measure Qt input through paint using the same JPEG dimensions as benchmark.py."""
from pathlib import Path
import hashlib
import json
import subprocess
import sys
import tempfile

from PIL import Image, ImageOps
from .benchmark import DATA, SIZES, fingerprints


def main():
    runs = {}
    files = fingerprints()
    with tempfile.TemporaryDirectory(prefix="Silvercellar-slider-") as folder:
        for size, dims in SIZES.items():
            photo = Path(folder) / f"{size}.jpg"
            with Image.open(DATA / "demos/Hansaplatz.jpg") as source:
                ImageOps.fit(source.convert("RGB"), dims, method=Image.Resampling.LANCZOS).save(
                    photo, quality=95, subsampling=0
                )
            data = json.loads(subprocess.check_output(
                [sys.executable, "-m", "validation.interactive", str(photo)]
            ))
            data.update(input_px=dims, sha256=hashlib.sha256(photo.read_bytes()).hexdigest())
            runs[str(size)] = data
            print(size, data["median_develop_paint"], data["p95_develop_paint"], flush=True)
    if files != fingerprints():
        raise RuntimeError("Renderer changed during Qt test")
    for name in ("window.py", "viewer.py"):
        files["silvercellar/" + name] = hashlib.sha256(
            (DATA.parent / name).read_bytes().replace(b"\r\n", b"\n")
        ).hexdigest()
    record = dict(files=files, runs=runs)
    Path(__file__).with_name("interaction.json").write_text(
        json.dumps(record, indent=2) + "\n", encoding="utf-8"
    )


if __name__ == "__main__":
    main()
