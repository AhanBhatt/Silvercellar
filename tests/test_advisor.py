"""Behavioral tests using real photographs, registered transforms and synthetic targets."""
from dataclasses import replace

import cv2
import numpy as np
import pytest
from PIL import Image

from silvercellar import advisor, advisor_profile as profiles, engine, imaging
from silvercellar.exchange import load_recipe
from silvercellar.model import DATA, Settings


@pytest.fixture(scope="module")
def photos():
    return [imaging.read(path, max_side=420) for path in sorted((DATA/"demos").glob("*.jpg"))]


def test_scene_analysis_suggestions_and_metadata(tmp_path, photos):
    dark = photos[0]*.025
    target = tmp_path/"phone.jpg"
    exif = Image.Exif()
    exif[271], exif[272], exif[305] = "Apple", "iPhone 14", "Smart HDR"
    Image.fromarray(imaging.display(dark)).save(target, exif=exif)
    scene = advisor.analyze(dark, target)
    assert scene.night and scene.phone and scene.processed and scene.hdr
    choices = advisor.suggest(dark, Settings(seed=4), scene=scene)
    assert len({c.settings.dump() for c in choices}) == 5
    assert choices[0].title == "Available light"
    assert all(c.settings.seed == 4 for c in choices)
    assert any(c.title == "Quiet color" for c in choices)
    bright = np.full((200, 120, 3), .1, np.float32)
    bright[:40] = 7.
    bright[50:120, 24:100] = [.58, .32, .18]
    cast = advisor.analyze(bright)
    assert cast.hdr and cast.skin > .06 and cast.clipped > .15 and cast.span > 6
    assert advisor.suggest(bright, Settings())[0].settings.protect_skin > 0


def _practical(dark=6100, lit=330, color=(144, 114, 82)):
    """10,000 samples with separate shadows, colored midtones and a bright source."""
    rgb = np.full((10000, 3), color, dtype=np.float32)
    rgb[:dark] = (14, 14, 14)
    rgb[10000-lit:] = (255, 237, 192)
    return ((rgb.reshape(100, 100, 3) / 255 + .055) / 1.055) ** 2.4


def test_lamplight_uses_portable_look_and_preserves_frame_edits():
    image = _practical()
    mask = ("Brush", ((.2, .3),), .06, .5, .5, .12, False, True)
    previous = Settings(stock=4, seed=77, masks=(mask,), temperature=.5)
    choices = advisor.suggest(image, previous)
    assert len({c.settings.dump() for c in choices}) == 5
    assert choices[0].title == "Lamplight"
    expected = load_recipe(DATA/"Lamplight.silver", previous.seed)
    assert choices[0].settings == replace(expected, masks=previous.masks, temperature=.5)
    assert not expected.calibration
    assert all(c.settings.seed == previous.seed for c in choices)
    assert advisor.suggest(image, previous, scene=advisor.analyze(image)) == choices
    assert np.isfinite(engine.render(image, choices[0].settings)).all()


@pytest.mark.parametrize("dark,lit,ev,grade,vignette", [
    (7500, 20, .35, -.5, -.4),
    (7200, 20, .35, 0, -.4),
    (3200, 1300, -.35, 0, 0),
])
def test_lamplight_adapts_exposure_print_and_warmth(dark, lit, ev, grade, vignette):
    image = _practical(dark, lit, (170, 110, 60))
    choice = advisor.suggest(image, Settings())[0]
    assert choice.title == "Lamplight"
    s = choice.settings
    base = load_recipe(DATA/"Lamplight.silver", s.seed)
    assert (s.exposure, s.grade, s.vignette, s.wb) == pytest.approx(
        (base.exposure + ev, base.grade + grade, base.vignette + vignette, base.wb - .25))


@pytest.mark.parametrize("change", [
    dict(dark=3199), dict(lit=19), dict(lit=1301), dict(dark=8800),
    dict(color=(100, 100, 100)), dict(color=(90, 122, 176)),
    dict(color=(174, 62, 90)), dict(color=(185, 105, 32)),
])
def test_lamplight_rejects_flat_cold_or_extreme_scenes(change):
    scene = advisor.analyze(_practical(**change))
    assert scene.lamplight is None


def test_match_keeps_locked_values_and_orders_proofs(photos):
    source = photos[1]
    settings = Settings(stock=4, seed=20, grain=.31, diffusion=.15, halation=.3)
    target = engine.render(source, replace(settings, exposure=-1.4), max_size=420)
    progress = []
    locks = set(advisor.LOCKS) - {"exposure"}
    choices = advisor.match(source, target, settings, progress.append, locked=locks)
    assert len({c.settings.dump() for c in choices}) == 3
    assert progress == sorted(progress) and progress[0] == 0 and progress[-1] == 1
    assert [c.score for c in choices] == sorted(c.score for c in choices)
    assert all(0 < c.confidence < 1 for c in choices)
    assert all(replace(c.settings, exposure=0.) == settings for c in choices)
    assert abs(choices[0].settings.exposure+1.4) < .25
    with pytest.raises(ValueError, match="Unlock"):
        advisor.match(source, target, settings, locked=advisor.LOCKS)
    with pytest.raises(ValueError, match="Unknown"):
        advisor.match(source, target, settings, locked=["foo"])


def test_match_runs_renderer_across_native_stocks(photos):
    a, b = photos
    ranked = advisor.match(a, b, Settings())
    assert len({choice.settings.stock for choice in ranked}) == 3
    for choice in ranked:
        assert Settings.load(choice.settings.dump()) == choice.settings
        assert np.isfinite(engine.render(a, choice.settings, max_size=220)).all()
    assert len(advisor._response(a, b)) == 30


def test_automatic_registration_and_bad_pair(photos):
    source, other = photos
    h, w = source.shape[:2]
    transform = cv2.getRotationMatrix2D((w/2, h/2), -3, 1.03)
    transform[:, 2] += (11, -6)
    scan = cv2.warpAffine(source, transform, (w, h))
    registration = profiles.register(source, scan)
    assert registration.inliers >= 100 and registration.overlap > .85
    assert registration.correlation > .90
    with pytest.raises(ValueError, match="Registration"):
        profiles.register(source, other)
    with pytest.raises(ValueError, match="Chart"):
        profiles.calibrate([profiles.Pair(source, other, chart=True)], Settings(), auto_base=False)


def test_chart_in_perspective():
    rng = np.random.default_rng(37)
    patches = rng.uniform(.02, .8, size=(4, 6, 3)).astype(np.float32)
    patches[-1] = np.array([.85, .56, .35, .17, .08, .02])[:, None]
    chart = np.zeros((200, 300, 3), np.float32)
    for y, x in np.ndindex(4, 6):
        chart[50*y+4:50*y+46, 50*x+4:50*x+46] = patches[y, x]
    source = np.float32([[0, 0], [299, 0], [299, 199], [0, 199]])
    corners = np.float32([[72, 54], [420, 63], [460, 295], [47, 278]])
    warped = cv2.warpPerspective(chart, cv2.getPerspectiveTransform(source, corners), (520, 340),
                                 borderValue=(.8, .8, .8))
    scan = np.rot90(warped)
    matrix = profiles.detect_chart(scan)
    assert matrix is not None
    recovered, _ = profiles._patches(scan, matrix)
    np.testing.assert_allclose(recovered, patches.reshape(-1, 3), atol=.001)
    fit = profiles.calibrate([profiles.Pair(chart, scan, chart=True)], Settings(), auto_base=False)
    assert not fit.independent and "24 color patches" in fit.report
    assert "Internal spatial check" in fit.summary
    silver = engine.render(chart, Settings(stock=5, grain=0.), max_size=840)
    assert profiles.detect_chart(silver, allow_mono=True) is not None


def test_brackets_and_independent_check_never_leak(photos):
    settings = Settings(grain=0.)
    a, b = photos

    def pair(src, ev=0., holdout=False):
        predicted = engine.render(src, settings, meter_ev=engine.meter(src)+ev, max_size=840)
        return profiles.Pair(src, predicted * np.float32([1.03, .97, .94]), ev, holdout=holdout)

    training = [pair(a), pair(a, 1.)]
    check = pair(b, holdout=True)
    fit = profiles.calibrate([check, *training], settings, auto_base=False)
    assert fit.independent and "+1.00 EV" in fit.report
    assert len(fit.settings.calibration) == 30
    assert fit.validation < fit.before*.45
    assert 0 <= fit.interval[0] <= fit.interval[1]
    changed = replace(check, scan=check.scan*.8)
    second = profiles.calibrate([changed, *training], settings, auto_base=False)
    np.testing.assert_allclose(fit.settings.calibration, second.settings.calibration)
    assert second.validation > fit.validation
    brackets = profiles.calibrate(training, settings, auto_base=False)
    assert not brackets.independent and "Bracket check" in brackets.summary
    with pytest.raises(ValueError, match="repeated"):
        profiles.calibrate(training+[training[0]], settings, auto_base=False)
    with pytest.raises(ValueError, match="Invalid"):
        advisor.apply_calibration(a, Settings(calibration=(float("nan"),)*30))


def test_cancel_stops_match(photos):
    def stop(value):
        if value > 0.:
            raise InterruptedError
    with pytest.raises(InterruptedError):
        advisor.match(*photos, Settings(), stop)


def test_studio_locks_and_existing_inversion(photos):
    settings = Settings(stock=5, print_mode="Cinema print", grade=3., print_ev=.18,
                        cross_process=.35, bleach=.29, invert=True)
    suggestions = advisor.suggest(photos[0], settings)
    assert len({c.settings.scanner for c in suggestions}) == 5
    assert all(c.settings.invert and c.settings.stock == 5 for c in suggestions)
    matches = advisor.match(*photos, settings, locked=set(advisor.LOCKS)-{"scanner"})
    assert len(matches) == 3
    assert all(replace(c.settings, scanner=settings.scanner) == settings for c in matches)


def test_automatic_base_checks_bracket_and_clears_local_sources(monkeypatch, photos):
    a, b = photos
    model = Settings(stock=4, grain=0., paper=True)
    wrong = Settings(stock=5, grain=0.)

    def alternatives(*args, **kwargs):
        return [advisor.Choice("Mono", "", wrong), advisor.Choice("Color", "", model)]

    monkeypatch.setattr(profiles, "match", alternatives)
    def capture(src, ev):
        return engine.render(src, model, meter_ev=engine.meter(src)+ev, max_size=840)

    pairs = [profiles.Pair(a, capture(a, 0)), profiles.Pair(a, capture(a, .5), .5),
             profiles.Pair(b, capture(b, 0), holdout=True)]
    local = Settings(invert=True, double_path="missing.jpg", depth_map="missing.png")
    result = profiles.calibrate(pairs, local)
    assert result.settings.stock == 4 and not result.settings.invert
    assert result.settings.double_path == result.settings.depth_map == ""
    assert result.independent and result.validation < .05
