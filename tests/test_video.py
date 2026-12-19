from dataclasses import replace
import json
import numpy as np
import pytest

from silvercellar import video, motion_color as mc
from silvercellar.model import Settings
from validation.video import generate, inspect


def test_grouped_parameter_interpolation_and_roundtrip():
    base = Settings(stock=2, exposure=-1)
    line = video.Timeline(base).key(
        12, replace(base, stock=3, paper=True, exposure=2, grain=0.1)
    )
    assert line.at(6).exposure == 0.5 and line.at(6).stock == 2 and not line.at(6).paper
    assert line.at(12).stock == 3 and line.at(77).paper
    assert line.at(6).grain == pytest.approx(0.55)
    assert video.Timeline.deserialize(json.loads(json.dumps(line.serialize()))) == line
    assert line.key(12, None).at(12) == base


def test_motion_project_validation():
    line = video.Timeline(Settings())
    for invalid in (
        replace(line, codec=8),
        replace(line, codec=3, output_curve=mc.PQ),
        replace(line, meter=4),
        replace(line, base=Settings(stock=10_000)),
        replace(line, base=Settings(depth_map=r"\\remote\depth.jpg")),
        line.key(-1, Settings()),
        line.key(5, Settings(exposure=float("nan"))),
    ):
        with pytest.raises(ValueError):
            video.Timeline.deserialize(invalid.serialize())
    with pytest.raises(ValueError):
        video.analyze("https://example.invalid/clip.mp4")
    for codec in (3, 4):
        hardware = replace(line, codec=codec)
        assert video.Timeline.deserialize(hardware.serialize()) == hardware


@pytest.mark.parametrize("code", range(7))
def test_transfer_round_trip(code):
    values = np.linspace(0.01, 0.79, 33, dtype=np.float32)
    rgb = np.stack([values, values[::-1], np.full_like(values, 0.22)], axis=-1)
    np.testing.assert_allclose(mc.decode(mc.encode(rgb, code), code), rgb, atol=1e-4)
    codes = np.round(mc.encode(rgb, code) * 65535).astype(np.uint16)
    np.testing.assert_allclose(mc.linearize(codes, code), rgb, atol=2e-4)


def test_published_log_and_pq_anchors():
    # S-Log3 and LogC3 18% grey, PQ reference white at 203 nit.
    for curve, signal, expected in (
        (mc.SLOG, 420 / 1023, 0.18),
        (mc.LOGC, 0.39100683, 0.18),
        (mc.PQ, 0.58068888, 1.0),
        (mc.HLG, 0.75, 1.0),
    ):
        rgb = mc.decode(np.full((1, 3), signal), curve)
        np.testing.assert_allclose(rgb, expected, atol=0.0004)


def test_motion_temporal_stability_and_grain():
    rgb = np.full((100, 200, 3), 0.18, np.float32)
    rgb[48:52, 98:102] = 3.0
    settings = Settings(stock=2, halation=1.0, grain=0.0, seed=7)
    a = mc.develop(rgb, settings, 24)
    b = mc.develop(rgb, settings, 36)
    np.testing.assert_array_equal(a, b)
    settings = replace(settings, grain=1.0)
    c, d, e = [mc.develop(rgb, settings, n) for n in (24, 36, 24)]
    np.testing.assert_array_equal(c, e)
    assert not np.allclose(c, d)
    assert len({mc.frame_seed(3, n) for n in range(4000)}) == 4000


def test_seek_shot_lock_and_source_changes(tmp_path):
    source = tmp_path / "vfr.mp4"
    generate(source, variable=True)
    clip = video.analyze(source)
    assert clip.cuts == (0, 6)
    line = video.Timeline(Settings())
    assert clip.exposure(0, line) == clip.exposure(4, line) != clip.exposure(6, line)
    assert clip.exposure(9, replace(line, meter=2)) == 0
    assert clip.exposure(9, replace(line, meter=1)) == clip.first_ev
    a, b, c = [clip.sample(n, line) for n in [9, 0, 9]]
    np.testing.assert_array_equal(a, c)
    assert not np.array_equal(a, b)
    source.write_bytes(b"changed")
    with pytest.raises(RuntimeError):
        clip.sample(1, line)


@pytest.mark.parametrize(
    ("codec", "curve", "tags"),
    [(0, 0, [1, 1, 1]), (1, mc.PQ, [9, 16, 9]), (2, mc.HLG, [9, 18, 9])],
)
def test_timestamped_exports(tmp_path, codec, curve, tags):
    source = tmp_path / "in.mp4"
    stamps = generate(source, variable=True)
    original = source.read_bytes()
    clip = video.analyze(source)
    line = video.Timeline(Settings(), codec=codec, output_curve=curve)
    saved = video.export(
        clip, line, tmp_path / ("final" + line.extension), chunk_size=5
    )
    proof = inspect(saved)
    assert proof["tags"] == tags
    assert proof["dimensions"] == list(clip.size)
    assert proof["onset_s"] == pytest.approx(0.25, abs=0.001)
    np.testing.assert_allclose(proof["times"], stamps, atol=0.0001)
    assert source.read_bytes() == original
    assert video.analyze(saved).curve == curve


def test_pause_resume_validates_each_checkpoint_and_keeps_existing_output(
    tmp_path, monkeypatch
):
    source = tmp_path / "in.mov"
    generate(source, pcm=True)
    target = tmp_path / "final.mp4"
    target.write_bytes(b"keep")
    clip = video.analyze(source)
    line = video.Timeline(Settings())

    def pause(n, total):
        if n == 9:
            raise InterruptedError

    with pytest.raises(InterruptedError):
        video.export(clip, line, target, progress=pause, chunk_size=4)
    complete = sorted(tmp_path.glob(".silvercellar-*/*.mov"))
    assert len(complete) == 2
    complete[1].write_bytes(b"bad part")
    written = []
    original = video._write_chunk

    def track(*args):
        written.append(args[3])
        original(*args)

    monkeypatch.setattr(video, "_write_chunk", track)
    result = video.export(clip, line, target, chunk_size=4)
    assert written == [4, 8]
    assert not list(tmp_path.glob(".silvercellar-*"))
    assert target.read_bytes() == b"keep"
    assert result != target
    assert inspect(result)["onset_s"] == pytest.approx(0.25, abs=0.001)


def test_mute_and_validate_hdr_choice(tmp_path):
    source = tmp_path / "in.mp4"
    generate(source, count=4)
    clip = video.analyze(source)
    line = video.Timeline(Settings(), audio=False)
    target = tmp_path / "muted.mp4"
    with pytest.raises(ValueError, match="10-bit"):
        video.export(clip, replace(line, output_curve=mc.PQ), target)
    assert inspect(video.export(clip, line, target))["audio"] is None


def test_cut_structure_separates_similar_exposures_and_brightness_changes():
    def signature(encoded):
        rgb = np.broadcast_to(encoded[..., None], (*encoded.shape, 3)).astype("f")
        return video._signature(mc.decode(rgb, mc.REC709))

    # Two scenes with equal mean code values. Half of their histograms overlap.
    # A block permutation (horizontal pan) should not change the meter.
    y, x = np.indices((48, 96))
    a = np.array([.18, .31, .51, .60])[x // 24]
    b = np.array([.18, .39, .43, .60])[y // 12]
    assert video._cut(signature(a), signature(b))
    assert not video._cut(signature(a), signature(np.roll(a, 23, axis=1)))
    assert not video._cut(signature(a), signature(.20 + a * .95))
    assert not video._cut(signature(a), signature(a * .96))
    assert not video._cut(signature(a), signature(a))

