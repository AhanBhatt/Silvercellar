"""Indexed local playback and restartable video development.

Each checkpoint is an independent closed-GOP movie. Final assembly preserves
the original presentation timeline and interleaves audio by timestamp.
"""

from __future__ import annotations
from bisect import bisect_right
from dataclasses import dataclass, replace
from fractions import Fraction
from hashlib import sha256
import heapq
import json
from pathlib import Path
import os

import av
from av.video.reformatter import VideoReformatter
import numpy as np

from .catalog import atomic_output
from .model import Settings, STOCKS
from .motion_films import motion_grade
from .motion_color import (
    REC709,
    SRGB,
    LINEAR,
    PQ,
    HLG,
    SLOG,
    LOGC,
    decode,
    linearize,
    encode,
    develop,
)
from . import engine

INPUTS = (".mov", ".mp4", ".m4v", ".mkv", ".avi", ".webm", ".mts", ".m2ts", ".mxf")
CODECS = (
    "H.264  ·  8-bit",
    "HEVC  ·  10-bit",
    "ProRes 422 HQ  ·  10-bit",
    "H.264  ·  NVIDIA 8-bit",
    "HEVC  ·  NVIDIA 10-bit",
)
ENCODERS = ("libx264", "libx265", "prores_ks", "h264_nvenc", "hevc_nvenc")
EIGHT_BIT = (0, 3)
METERING = ("Per shot", "Lock to first frame", "Manual")
FIELDS = ("exposure", "wb", "push", "halation", "grain", "contrast", "balance")
CHUNK = 24
# New model versions should never accidentally reuse previously developed stock.
VERSION = "silvercellar-motion-2.0.0-1"
# The project stores numbers shared with web/motion/timeline.js. Keep NTSC
# rates exact for sampling and encoding, rounding only the displayed labels.
OUTPUT_RATES = {
    float(rate): Fraction(rate)
    for rate in (
        8, 10, 12, 15, 16, 18, 20, Fraction(24000, 1001), 24, 25,
        Fraction(30000, 1001), 30, 48, 50, Fraction(60000, 1001), 60, 100, 120,
    )
}


def validate_rate(fps, clip=None):
    if type(fps) not in (float, int) or (
        fps != 0 and (fps not in OUTPUT_RATES or (clip and fps > clip.source_fps))
    ):
        raise ValueError("Choose a supported frame rate at or below the source frame rate.")


@dataclass(frozen=True)
class Timeline:
    base: Settings
    keys: tuple[tuple[int, Settings], ...] = ()
    input_curve: int = -1
    output_curve: int = REC709
    codec: int = 0
    meter: int = 0
    audio: bool = True
    output_fps: float = 0

    def at(self, number):
        if not self.keys:
            return self.base
        points = dict(self.keys)
        points.setdefault(0, self.base)
        order = sorted(points)
        idx = bisect_right(order, number)
        lower = order[max(0, idx - 1)]
        left = points[lower]
        if idx == len(order) or number == lower:
            return left
        upper = order[idx]
        right = points[upper]
        weight = (number - lower) / (upper - lower)
        # Discrete stock and paper decisions hold until the next key.
        return replace(
            left,
            **{
                f: getattr(left, f) * (1 - weight) + getattr(right, f) * weight
                for f in FIELDS
            },
        )

    def key(self, number, edits):
        changes = dict(self.keys)
        if edits is None:
            changes.pop(number, None)
        else:
            changes[number] = edits
        return replace(self, keys=tuple(sorted(changes.items())))

    @property
    def extension(self):
        return ".mov" if self.codec == 2 else ".mp4"

    def serialize(self):
        data = dict(
            base=self.base.dump(),
            keys=[[n, s.dump()] for n, s in self.keys],
            input_curve=self.input_curve,
            output_curve=self.output_curve,
            codec=self.codec,
            meter=self.meter,
            audio=self.audio,
        )
        # Keep old source-rate projects and their checkpoint identity intact.
        if self.output_fps:
            data["output_fps"] = self.output_fps
        return data

    @classmethod
    def deserialize(cls, data):
        values = dict(data)
        values["base"] = motion_grade(Settings.load(values["base"]))
        values["keys"] = tuple((int(n), motion_grade(Settings.load(s))) for n, s in data["keys"])
        line = cls(**values)
        validate_rate(line.output_fps)
        if (
            line.input_curve not in range(-1, LOGC + 1)
            or line.output_curve not in (REC709, PQ, HLG)
            or line.codec not in range(len(CODECS))
            or line.meter not in range(len(METERING))
            or (line.codec in EIGHT_BIT and line.output_curve != REC709)
            or not all(type(i) is int for i in (line.input_curve, line.output_curve, line.codec, line.meter))
        ):
            raise ValueError("Invalid motion project settings.")
        last = -1
        for index, _ in line.keys:
            if index <= last:
                raise ValueError("Invalid keyframe order.")
            last = index
        for settings in (line.base, *(s for _, s in line.keys)):
            if type(settings.stock) is not int or settings.stock not in range(len(STOCKS)):
                raise ValueError("This project uses an unavailable film.")
            if not all(np.isfinite(getattr(settings, name)) for name in FIELDS):
                raise ValueError("Invalid numeric setting.")
            for path in (settings.double_path, settings.depth_map):
                if path:
                    local_path(path)
        return line


def local_path(path):
    if str(path).startswith(("\\\\", "//")) or "://" in str(path):
        raise ValueError("Select a clip or project on a local drive.")
    return Path(path)


def _read(path):
    # Never let demuxers follow network references from an input file.
    if not path.is_file() or path.suffix.lower() not in INPUTS:
        raise ValueError("Choose a supported local video file.")
    return av.open(str(path), mode="r", options={"protocol_whitelist": "file"})


def _trc(frame):
    if frame.color_trc == 16:
        return PQ
    if frame.color_trc == 18:
        return HLG
    if frame.color_trc == 13:
        return SRGB
    if frame.color_trc == 8:
        return LINEAR
    return REC709


def _decode(frame, curve, max_size=None):
    if frame.is_corrupt:
        raise ValueError("Corrupt frame at timestamp " + str(frame.pts))
    w, h = frame.width, frame.height
    if max_size and max(w, h) > max_size:
        scale = max_size / max(w, h)
        w, h = max(1, round(w * scale)), max(1, round(h * scale))
    # libswscale handles YCbCr matrix and range once, independently of transfer.
    matrix = frame.colorspace
    if matrix not in (1, 4, 5, 6, 7, 9):
        matrix = 9 if curve in (PQ, HLG) else 1
    if matrix == 6:
        matrix = 5
    rgb = (
        VideoReformatter()
        .reformat(
            frame,
            width=w,
            height=h,
            format="rgb48le",
            src_colorspace=matrix,
            src_color_range=frame.color_range,
            dst_color_range=2,
            threads=4,
        )
        .to_ndarray()
    )
    return np.ascontiguousarray(
        np.rot90(linearize(rgb, curve), (frame.rotation // 90) % 4)
    )


def _digest(path, cancel=None):
    digest = sha256()
    with path.open("rb") as source:
        while block := source.read(4 * 1024 * 1024):
            if cancel:
                cancel()
            digest.update(block)
    return digest.hexdigest()


def _signature(rgb):
    # Spatial thumbnails and channel histograms are complementary. A camera
    # move alone should not split shots with essentially unchanged colours.
    values = np.clip(encode(rgb, REC709), 0, 1)
    histogram = np.concatenate(
        [
            np.bincount((values[..., i] * 15).astype(int).ravel(), minlength=16)
            for i in range(3)
        ]
    )
    return values, histogram / values.size


def _cut(a, b):
    pixel = np.mean(np.abs(a[0] - b[0]))
    hist = np.sum(np.abs(a[1] - b[1])) / 2
    strong = (pixel > 0.135 and hist > 0.45) or (pixel > 0.39 and hist > 0.24)
    if not strong and (pixel < 0.09 or hist < 0.30):
        return False
    # Contrast-normalized structure distinguishes a camera exposure change
    # from a cut between scenes with much the same overall brightness.
    left = a[0].mean(axis=2)
    right = b[0].mean(axis=2)
    left -= left.mean()
    right -= right.mean()
    power = np.sqrt(np.mean(left * left) * np.mean(right * right))
    if power < 1e-5:
        return bool(strong)  # flat fields contain little spatial evidence
    correlation = np.mean(left * right) / power
    return bool(correlation < (0.96 if strong else 0.60))


@dataclass(frozen=True)
class Clip:
    path: Path
    digest: str
    size: tuple[int, int]
    pts: tuple[int, ...]
    last_duration: int
    time_base: Fraction
    rate: Fraction
    curve: int
    cuts: tuple[int, ...]
    levels: tuple[float, ...]
    first_ev: float
    audio: str
    stamp: tuple[int, int]

    def __len__(self):
        return len(self.pts)

    def seconds(self, index):
        n = self.pts[index] if index < len(self) else self.pts[-1] + self.last_duration
        return float((n - self.pts[0]) * self.time_base)

    @property
    def duration(self):
        return (self.pts[-1] + self.last_duration - self.pts[0]) * self.time_base

    @property
    def source_fps(self):
        return float(min(self.rate, len(self) / self.duration))

    def exposure(self, number, line):
        if line.meter == 0:
            return self.levels[bisect_right(self.cuts, number) - 1]
        return self.first_ev if line.meter == 1 else 0.0

    def frames(self, number):
        if number < 0 or number >= len(self):
            raise IndexError("Frame is outside this clip")
        st = self.path.stat()
        if self.stamp != (st.st_size, st.st_mtime_ns):
            raise RuntimeError("The source changed. Reopen it before developing.")
        # Seek to the preceding keyframe and decode forward to the exact PTS.
        # A demuxer without a correct index gets a verified sequential fallback.
        for seek in ((True, False) if number else (False,)):
            with _read(self.path) as source:
                stream = source.streams.video[0]
                if seek:
                    try:
                        source.seek(self.pts[number], stream=stream, backward=True)
                    except av.FFmpegError:
                        continue
                index = number
                for frame in source.decode(stream):
                    if index >= len(self):
                        return
                    if frame.pts is None:
                        raise ValueError("Missing presentation timestamp")
                    if frame.pts < self.pts[number]:
                        continue
                    if frame.pts != self.pts[index]:
                        if index == number and seek:
                            break
                        raise ValueError("Unexpected timestamp while seeking")
                    yield frame
                    index += 1
                if index == len(self):
                    return
                if index != number or not seek:
                    raise ValueError("The decoder ended before the indexed final frame")
        raise ValueError("Could not locate the requested frame")

    def sample(self, number, line, size=960, original=False):
        frames = self.frames(number)
        try:
            rgb = _decode(next(frames), self.curve, size)
        finally:
            frames.close()
        if original:
            return rgb
        return develop(
            rgb, line.at(number), number, self.exposure(number, line), preview=size
        )


def analyze(path, input_curve=-1, progress=None, cancel=None):
    """Build an exact frame index, estimate hard cuts and freeze each shot's meter."""
    path = local_path(path).resolve()
    pts = []
    meters = []
    cuts = [0]
    last = before = None
    stat = path.stat()
    with _read(path) as source:
        if not source.streams.video:
            raise ValueError("No video stream")
        stream = source.streams.video[0]
        time_base = stream.time_base
        average = stream.average_rate
        rate = average or stream.guessed_rate or Fraction(24)
        total = stream.frames or round((stream.duration or 0) * rate * time_base)
        audio = (
            source.streams.audio[0].codec_context.name if source.streams.audio else ""
        )
        for i, frame in enumerate(source.decode(stream)):
            if cancel:
                cancel()
            if frame.pts is None or (pts and frame.pts <= pts[-1]):
                raise ValueError(
                    "This clip requires unique increasing presentation timestamps."
                )
            if frame.interlaced_frame:
                raise ValueError("Deinterlace this clip before film development.")
            if i == 0:
                curve = input_curve if input_curve >= 0 else _trc(frame)
            rgb = _decode(frame, curve, 96)
            current_size = (frame.width, frame.height)
            if frame.rotation % 180:
                current_size = current_size[::-1]
            if not i:
                size = current_size
            if size != current_size:
                raise ValueError("Changing frame dimensions are unsupported.")
            pts.append(frame.pts)
            meters.append(engine.meter(rgb))
            signature = _signature(rgb)
            if last and _cut(last, signature):
                if (
                    before
                    and cuts[-1] == i - 1
                    and cuts[-1] > 0
                    and not _cut(before, signature)
                ):
                    cuts.pop()  # one-frame flash
                else:
                    cuts.append(i)
            before, last = last, signature
            if progress and i % 8 == 0:
                progress(i + 1, total)
        if not pts:
            raise ValueError("No decodable video frames")
        last_duration = frame.duration if frame.duration > 0 else (
            pts[-1] - pts[-2] if len(pts) > 1 else max(1, round(1 / rate / time_base))
        )
        if not average:
            rate = len(pts) / ((pts[-1] + last_duration - pts[0]) * time_base)
    levels = tuple(
        float(np.median(meters[start:end]))
        for start, end in zip(cuts, cuts[1:] + [len(pts)])
    )
    if progress:
        progress(len(pts), len(pts))
    return Clip(
        path,
        _digest(path, cancel),
        size,
        tuple(pts),
        last_duration,
        time_base,
        rate,
        curve,
        tuple(cuts),
        levels,
        meters[0],
        audio,
        (stat.st_size, stat.st_mtime_ns),
    )


@dataclass(frozen=True)
class ExportPlan:
    source: Clip
    indices: range | tuple[int, ...]
    pts: tuple[int, ...]
    last_duration: int
    time_base: Fraction
    rate: Fraction

    def __len__(self):
        return len(self.indices)

    def frames(self, start, cancel):
        # Seek once per uninterrupted run of checkpoints. Advance past dropped
        # frames without developing them. A long VFR exposure can span ticks.
        first = self.indices[start]
        decoded = self.source.frames(first)
        try:
            for source_n, frame in enumerate(decoded, first):
                if cancel:
                    cancel()
                while self.indices[start] == source_n:
                    yield source_n, frame
                    start += 1
                    if start == len(self):
                        return
        finally:
            decoded.close()


def export_plan(clip, fps):
    validate_rate(fps, clip)
    if not fps:
        return ExportPlan(clip, range(len(clip)), clip.pts, clip.last_duration, clip.time_base, clip.rate)
    rate = OUTPUT_RATES[fps]
    # Use the same nearest-microsecond clock as browser Motion. Calculate
    # every tick from the origin to avoid accumulating rounding error.
    def nearest(value):
        return (2 * value.numerator + value.denominator) // (2 * value.denominator)

    total = min(len(clip), max(1, nearest(clip.duration * rate)))
    tick = Fraction(1_000_000) / rate
    pts = tuple(nearest(i * tick) for i in range(total))
    scale = clip.time_base * 1_000_000
    indices = []
    source = 0
    for t in pts:
        while source + 1 < len(clip) and nearest((clip.pts[source + 1] - clip.pts[0]) * scale) <= t:
            source += 1
        indices.append(source)
    tail = max(1, nearest(clip.duration * 1_000_000) - pts[-1])
    return ExportPlan(clip, tuple(indices), pts, tail, Fraction(1, 1_000_000), rate)


def _encode_format(out, plan, line):
    codec = ENCODERS[line.codec]
    stream = out.add_stream(codec, rate=plan.rate)
    stream.cctx.width, stream.cctx.height = plan.source.size
    stream.cctx.pix_fmt = ("yuv420p", "yuv420p10le", "yuv422p10le", "yuv420p", "p010le")[line.codec]
    cc = stream.codec_context
    cc.time_base = plan.time_base
    cc.color_range = 1
    cc.colorspace = cc.color_primaries = 9 if line.output_curve in (PQ, HLG) else 1
    cc.color_trc = {REC709: 1, PQ: 16, HLG: 18}[line.output_curve]
    cc.thread_count = 4
    if line.codec == 0:
        stream.cctx.options = {
            "crf": "16",
            "preset": "veryfast",
            "bf": "0",
            "tune": "zerolatency",
        }
    elif line.codec == 1:
        stream.cctx.options = {
            "crf": "16",
            "preset": "fast",
            "bf": "0",
            "x265-params": "bframes=0:open-gop=0:pools=4:log-level=error",
        }
        cc.codec_tag = "hvc1"
    elif line.codec == 2:
        stream.cctx.options = {"profile": "3", "vendor": "apl0"}
    else:
        cc.options = {
            "preset": "p5", "tune": "hq", "rc": "vbr", "cq": "16",
            "b": "0", "bf": "0", "forced-idr": "1",
        }
        if line.codec == 4:
            cc.codec_tag = "hvc1"
        try:
            cc.open()
        except av.FFmpegError as exc:
            raise RuntimeError(
                "NVIDIA encoding is unavailable for this clip. "
                "Choose a software H.264 or HEVC encoder."
            ) from exc
    return stream


def _write_chunk(path, plan, line, start, end, decoded, progress, cancel):
    clip = plan.source
    reformatter = VideoReformatter()
    with av.open(str(path), "w", format="mov") as out:
        stream = _encode_format(out, plan, line)
        cc = stream.codec_context
        for i in range(start, end):
            if cancel:
                cancel()
            n, raw = next(decoded)
            rgb = _decode(raw, clip.curve)
            positive = develop(
                rgb,
                line.at(n),
                n,
                clip.exposure(n, line),
                progress=(lambda _: cancel()) if cancel else None,
            )
            encoded = encode(positive, line.output_curve)
            code = (np.clip(encoded, 0.0, 1.0) * 65535 + 0.5).astype(np.uint16)
            frame = av.VideoFrame.from_ndarray(code, format="rgb48le")
            frame = reformatter.reformat(
                frame,
                format=stream.cctx.pix_fmt,
                src_color_range=2,
                dst_color_range=1,
                dst_colorspace=cc.colorspace,
                dst_color_trc=cc.color_trc,
                dst_color_primaries=cc.color_primaries,
                threads=4,
            )
            frame.time_base = plan.time_base
            frame.pts = plan.pts[i] - plan.pts[start]
            for packet in stream.encode(frame):
                out.mux(packet)
            if progress:
                progress(i + 1, len(plan))
        for packet in stream.encode():
            out.mux(packet)


def _packets(path):
    with _read(path) as chunk:
        for packet in chunk.demux(video=0):
            if packet.size and packet.pts is not None:
                yield packet


def _mux(path, parts, plan, line, cancel):
    clip = plan.source
    with _read(clip.path) as source, _read(parts[0]) as first, av.open(
        str(path),
        "w",
        format="mov" if line.codec == 2 else "mp4",
        options={"movflags": "+write_colr"},
    ) as out:
        video = out.add_stream_from_template(first.streams.video[0])
        video.time_base = plan.time_base
        audio = source.streams.audio[0] if clip.audio and line.audio else None
        origin = clip.pts[0] * clip.time_base
        if audio is not None:
            if audio.start_time is not None:
                origin = min(origin, audio.start_time * audio.time_base)
            direct = clip.audio in ("aac", "mp3", "alac", "ac3") or (
                clip.audio.startswith("pcm_") and line.codec == 2
            )
            if direct:
                sound = out.add_stream_from_template(audio)
            else:
                sound = out.add_stream("aac", rate=48000)
                sound.cctx.layout = "stereo"
                sound.cctx.bit_rate = 256000

        def frames():
            i = 0
            video_start = round((clip.pts[0] * clip.time_base - origin) / plan.time_base)
            for part in parts:
                for packet in _packets(part):
                    if packet.dts != packet.pts:
                        raise ValueError("Checkpoint contains reordered frames")
                    packet.stream = video
                    packet.time_base = plan.time_base
                    packet.pts = packet.dts = video_start + plan.pts[i] - plan.pts[0]
                    packet.duration = (
                        plan.pts[i + 1] - plan.pts[i]
                        if i + 1 < len(plan)
                        else plan.last_duration
                    )
                    i += 1
                    yield packet
            if i != len(plan):
                raise ValueError("Incomplete video checkpoints")

        def sounds():
            if audio is None:
                return
            if direct:
                for packet in source.demux(audio):
                    if packet.dts is None or packet.pts is None:
                        continue
                    offset = round(origin / packet.time_base)
                    packet.pts -= offset
                    packet.dts -= offset
                    packet.stream = sound
                    yield packet
            else:
                convert = av.AudioResampler(format="fltp", layout="stereo", rate=48000)
                for decoded in source.decode(audio):
                    if decoded.pts is not None:
                        decoded.pts -= round(origin / decoded.time_base)
                    for frame in convert.resample(decoded):
                        yield from sound.encode(frame)
                for frame in convert.resample(None):
                    yield from sound.encode(frame)
                yield from sound.encode(None)

        for packet in heapq.merge(
            frames(), sounds(), key=lambda p: p.dts * p.time_base
        ):
            if cancel:
                cancel()
            out.mux(packet)


def export(clip, line, destination, progress=None, cancel=None, chunk_size=CHUNK):
    """Resume complete verified segments, preserving incomplete jobs on cancellation."""
    destination = local_path(destination).resolve()
    if destination.suffix.lower() != line.extension:
        raise ValueError("Output filename must end with " + line.extension)
    if destination == clip.path:
        raise ValueError("Choose a separate output file")
    if line.input_curve >= 0 and line.input_curve != clip.curve:
        raise ValueError("Reanalyse with the selected input transfer first")
    if line.codec in EIGHT_BIT and line.output_curve != REC709:
        raise ValueError("Choose HEVC or ProRes for 10-bit HDR output")
    if clip.size[0] % 2 or (clip.size[1] % 2 and line.codec != 2):
        raise ValueError("This codec requires even frame dimensions")
    if chunk_size < 1:
        raise ValueError("Invalid checkpoint size")
    plan = export_plan(clip, line.output_fps)
    if _digest(clip.path, cancel) != clip.digest:
        raise ValueError("Source file changed")
    config = dict(
        version=VERSION,
        source=clip.digest,
        timeline=line.serialize(),
        chunk=chunk_size,
        levels=clip.levels,
        cuts=clip.cuts,
    )
    record = json.dumps(config, sort_keys=True)
    uid = sha256(record.encode()).hexdigest()[:24]
    root = destination.parent / f".silvercellar-{uid}"
    from PySide6.QtCore import QLockFile

    lock = QLockFile(str(root) + ".lock")
    lock.setStaleLockTime(0)
    if not lock.tryLock(0):
        raise RuntimeError(
            "This development is active in another process, or the output folder is not writable."
        )
    try:
        return _finish(
            root, record, destination, plan, line, progress, cancel, chunk_size
        )
    finally:
        lock.unlock()


def _finish(root, record, destination, plan, line, progress, cancel, chunk_size):
    clip = plan.source
    root.mkdir(parents=True, exist_ok=True)
    manifest = root / "job.json"
    if manifest.exists() and manifest.read_text(encoding="utf-8") != record:
        raise RuntimeError("Checkpoint configuration differs")
    if not manifest.exists():
        temporary = manifest.with_suffix(".new")
        temporary.write_text(record, encoding="utf-8")
        os.replace(temporary, manifest)
    decoded = None
    parts = []
    try:
        for start in range(0, len(plan), chunk_size):
            if cancel:
                cancel()
            end = min(start + chunk_size, len(plan))
            path = root / f"{start:09}.mov"
            parts.append(path)
            checksum = path.with_suffix(".sha256")
            if (
                path.is_file()
                and checksum.is_file()
                and _digest(path, cancel) == checksum.read_text()
            ):
                if decoded:
                    decoded.close()
                    decoded = None
                if progress:
                    progress(end, len(plan))
                continue
            if decoded is None:
                decoded = plan.frames(start, cancel)
            tmp = path.with_suffix(".partial")
            try:
                _write_chunk(tmp, plan, line, start, end, decoded, progress, cancel)
                digest = _digest(tmp)
                os.replace(tmp, path)
                checksum.write_text(digest)
            finally:
                tmp.unlink(missing_ok=True)
        if cancel:
            cancel()
        with atomic_output(destination) as (temp, final):
            _mux(temp, parts, plan, line, cancel)
            st = clip.path.stat()
            if clip.stamp != (st.st_size, st.st_mtime_ns):
                raise RuntimeError("Source file changed while exporting. Reopen the clip.")
    finally:
        if decoded:
            decoded.close()
    # Leave unrecognized files alone, even if placed in this job's folder.
    try:
        for path in parts:
            path.unlink(missing_ok=True)
            path.with_suffix(".sha256").unlink(missing_ok=True)
        manifest.unlink(missing_ok=True)
        root.rmdir()
    except OSError:
        pass
    return final[0]
