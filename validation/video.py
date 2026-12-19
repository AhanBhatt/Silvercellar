"""Local synthetic, synchronized video fixtures. No dependency on test media."""

from fractions import Fraction
from pathlib import Path
import argparse
import json
import tempfile
import time
import av
import numpy as np

from silvercellar.video import analyze, export, Timeline
from silvercellar.model import Settings
from silvercellar import engine
from silvercellar.motion_color import develop


def temporal():
    from dataclasses import replace

    field = np.full((270, 480, 3), 0.09, np.float32)
    field[132:138, 237:243] = 9.0
    settings = Settings(stock=2, seed=501, grain=0.0, halation=1.0)
    base = develop(field, settings, 0)
    off = develop(field, replace(settings, halation=0.0), 0)
    change = float(np.max(np.abs(base - off)))
    assert change > 0
    still = float(np.max(np.abs(base - develop(field, settings, 17))))
    assert still == 0.0
    grain = replace(settings, grain=1.0)
    shots = np.stack(
        [(develop(field, grain, n) - base)[:90, :, 1].ravel() for n in range(12)]
    )
    correlation = np.diag(np.corrcoef(shots), k=1)
    assert np.max(np.abs(correlation)) < 0.05
    return dict(
        max_grain_off_change=still,
        max_halation_effect=change,
        max_abs_adjacent_grain_correlation=float(np.max(np.abs(correlation))),
        median_grain_std=float(np.median(shots.std(axis=1))),
    )


def generate(path, width=192, height=108, count=12, *, variable=False, pcm=False):
    fps = 24
    step = 2000
    with av.open(str(path), "w") as container:
        stream = container.add_stream("libx264", rate=fps)
        stream.cctx.width = width
        stream.cctx.height = height
        stream.cctx.pix_fmt = "yuv420p"
        stream.codec_context.time_base = Fraction(1, 48000)
        stream.codec_context.colorspace = 1
        stream.codec_context.color_primaries = 1
        stream.codec_context.color_trc = 1
        stream.cctx.options = {"crf": "14", "preset": "ultrafast", "g": "5"}
        sound = container.add_stream("pcm_s16le" if pcm else "aac", rate=48000)
        sound.cctx.layout = "mono"
        offsets = []
        for n in range(count):
            pts = n * step + (500 if variable and n % 3 == 1 else 0)
            offsets.append(pts)
            image = np.empty((height, width, 3), np.uint8)
            image[:] = [59, 37, 30] if n < count // 2 else [120, 162, 201]
            image[:, width // 3 : width // 2] = [48, 128, 146]
            x = width * n // count
            image[: height // 6, x : x + width // 12] = [255, 255, 255]
            frame = av.VideoFrame.from_ndarray(image, format="rgb24")
            frame.pts = pts
            frame.time_base = Fraction(1, 48000)
            container.mux(stream.encode(frame))
        container.mux(stream.encode())
        samples = np.arange(count * step)
        audio = np.sin(samples * 2 * np.pi * 880 / 48000) * 0.2
        audio[: offsets[count // 2]] = 0
        for i in range(0, len(audio), 1024):
            arr = audio[i : i + 1024][None].astype(np.float32)
            af = av.AudioFrame.from_ndarray(arr, format="fltp", layout="mono")
            af.sample_rate = 48000
            af.time_base = Fraction(1, 48000)
            af.pts = i
            container.mux(sound.encode(af))
        container.mux(sound.encode())
    return [n / 48000 for n in offsets]


def inspect(path):
    with av.open(str(path)) as vid:
        times = [float(f.pts * f.time_base) for f in vid.decode(video=0)]
        stream = vid.streams.video[0]
        shape = [stream.cctx.width, stream.cctx.height]
        tags = [
            stream.codec_context.color_primaries,
            stream.codec_context.color_trc,
            stream.codec_context.colorspace,
        ]
        audio_name = (
            vid.streams.audio[0].codec_context.name if vid.streams.audio else None
        )
    onset = None
    if audio_name:
        with av.open(str(path)) as vid:
            for sound in vid.decode(audio=0):
                values = np.abs(sound.to_ndarray()[0])
                mask = values > 0.05 if values.dtype.kind == "f" else values > 1700
                if mask.any():
                    onset = (
                        float(sound.pts * sound.time_base)
                        + int(mask.argmax()) / sound.sample_rate
                    )
                    break
    return dict(
        times=times, dimensions=shape, tags=tags, audio=audio_name, onset_s=onset
    )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--encoder", choices=("x264", "nvenc", "nvenc-pq"), default="x264")
    parser.add_argument(
        "--out", type=Path, default=Path(__file__).with_name("motion.json")
    )
    args = parser.parse_args()
    results = {
        "device": engine.device(),
        "encoder": args.encoder,
        "av": av.__version__,
        "cases": [],
        "temporal": temporal(),
    }
    with tempfile.TemporaryDirectory(prefix="sc-motion-") as temp:
        for width, height in [(1920, 1080), (3840, 2160)]:
            path = Path(temp) / f"{height}.mp4"
            target = generate(path, width, height)
            t = time.perf_counter()
            clip = analyze(path)
            analysis_s = time.perf_counter() - t
            assert clip.cuts == (0, 6)
            line = Timeline(
                Settings(stock=2, seed=200),
                codec={"x264": 0, "nvenc": 3, "nvenc-pq": 4}[args.encoder],
                output_curve=3 if args.encoder == "nvenc-pq" else 0,
            )
            a, b, c = [clip.sample(n, line) for n in (9, 0, 9)]
            seek_error = float(np.max(np.abs(a - c)))
            assert seek_error == 0 and np.max(np.abs(a - b)) > 0.01
            t = time.perf_counter()
            final = export(clip, line, path.with_name("film.mp4"), chunk_size=5)
            render_s = time.perf_counter() - t
            summary = inspect(final)
            assert summary["tags"] == ([9, 16, 9] if args.encoder == "nvenc-pq" else [1, 1, 1])
            assert np.max(np.abs(np.array(summary["times"]) - target)) < 0.0001
            assert abs(summary["onset_s"] - 0.25) < 0.001
            case = dict(
                **summary,
                analysis_s=analysis_s,
                render_s=render_s,
                random_seek_error=seek_error,
                cuts=clip.cuts,
                frames_per_second=len(clip) / render_s,
            )
            print(case, flush=True)
            results["cases"].append(case)
    args.out.write_text(json.dumps(results, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
