"""Numerical consistency thresholds, separate from manufacturer measurements."""

import numpy as np
import pytest

from silvercellar import engine
from silvercellar.emulsion import Field
from silvercellar.model import GATES, Settings, STOCKS
from validation import strata


def test_quadratic_aperture_clipping():
    # One unit-radius footprint on nonuniform pixel intervals. Each clipped
    # half integrates to 2/3, even when most of its pixel is outside support.
    w = strata.weights(np.array([0.]), np.array([1.]), np.array([-3., -2., 0., 1., 2.]))
    np.testing.assert_allclose(w, [[0., 1./3., 2./3., 0.]], atol=1.e-12)


@pytest.mark.parametrize("stock", [2, 5, 17])
def test_volume_and_depth_conditioning(stock):
    result = strata.census(stock, 0., "cpu")
    check = result["z_integral"]
    assert check["rays"] == 480
    assert check["min_D_per_um"] >= 0 and check["inactive_peak"] == 0
    assert check["max_abs_D"] < 5.e-6
    for layer in result["layers"]:
        assert layer["orientation_resultant"] < .05
        bins = layer["depth_bins"]
        assert max(abs(item["z_score"]) for item in bins) < 5.
        assert (bins[0]["observed"] < bins[-1]["observed"]) == (stock == 17)


@pytest.mark.parametrize("backend", ["cpu", "cuda", "opencl"])
@pytest.mark.parametrize("stock", [2, 5, 17])
def test_integrated_records_recover_layer_and_relative_transmission(backend, stock):
    if backend != "cpu" and engine.device() != backend:
        pytest.skip(f"{backend} is not the active device")
    for pitch in (.15, 2., 10.):
        result = strata.projection(stock, pitch, backend, edge=True)
        assert result["residual_rms_D"] > 1.e-3
        assert result["max_abs_D"] < 5.e-6
        assert result["max_abs_transmission"] < 5.e-6


@pytest.mark.parametrize("gate", GATES)
def test_unrounded_subcell_address_survives_large_offsets(gate):
    result = strata.projection(2, .5, "cpu", fmt=gate, center=(.922, .835))
    assert result["rounded_center_max_abs_D"] < .002
    assert result["max_abs_D"] < 1.e-6


@pytest.mark.parametrize("stock", [2, 5])
def test_inspector_contribution_by_removing_one_record(stock, monkeypatch):
    image = strata.ramp(480, 320)
    field = Field(image, Settings(stock=stock, format="8mm", seed=4519, push=.5,
                                  age=2., temperature=-1.), backend="cpu")
    x, y = field.width/2, field.height/2
    sites = field.tile(x, y, x+20., y+20.)
    record = sites[np.argmax(sites["density"])]
    info = field.inspect(record)
    assert info["pixel_density"] > 0
    window = ((info["pixel_x"]+.5)*field.pitch/field.width,
              (info["pixel_y"]+.5)*field.pitch/field.height, 1, 1, field.pitch)
    smooth, _ = field.region(window, _probe=2)
    actual = field.region(window, _probe=3)
    original = field.tile

    def without_site(*bounds):
        a = original(*bounds)
        matches = (a["layer"] == info["layer"]) & (a["cell_x"] == info["cell_x"]) & (
            a["cell_y"] == info["cell_y"])
        assert matches.sum() == 1
        return a[~matches]

    monkeypatch.setattr(field, "tile", without_site)
    (removed, _), _ = strata.reconstruct(field, window, smooth)
    difference = actual[0, 0, :field.layers] - removed[0, 0]
    np.testing.assert_allclose(difference, info["pixel_delta_rgb"][:field.layers], atol=1.e-6)
    np.testing.assert_allclose(10.**-difference, info["transmission_factor"][:field.layers],
                               atol=3.e-6)


def test_reload_and_overlap_all_stocks():
    rows = strata.sweep("cpu")
    assert len(rows) == len(STOCKS)
    assert all(item["n"] > 0 and item["max_delta_shift_D"] < 1.e-6 for item in rows)


def test_periodogram_normalization_and_frequency_scale():
    sine = np.broadcast_to(np.cos(np.arange(256)*2*np.pi/8), (256, 256))
    psd = strata.spectrum(sine, 2.)
    # 8 samples × 2 µm gives 62.5 cycles/mm. A Hann window broadens the
    # line into the neighboring bands at a bin boundary.
    assert psd["windowed_variance_D2"] == pytest.approx(.5, abs=1.e-5)
    peak = int(np.argmax(psd["density"]))
    lo, hi = psd["edges_cy_mm"][peak:peak+2]
    assert lo <= 62.5 <= hi
    total = psd["disc_D2"] + psd["outside_disc_D2"]
    assert total == pytest.approx(psd["windowed_variance_D2"], abs=1.e-10)


def test_resolution_and_aperture_operator():
    readings = strata.power_test(2, "cpu")["resolutions"]
    assert np.all(np.diff([r["sd_D"] for r in readings]) < 0)
    for r in readings[1:]:
        assert r["mean_density_error_D"] < 1.e-6
        assert r["transmission_gap_D"] > 0


def test_float_tiffs_from_queue_match_microscope_and_independent_scan():
    for item in strata.exports():
        assert max(p["max_abs"] for p in item["patches"]) < 1.e-5
        assert max(p["max_abs"] for p in item["rays"]) < 1.e-5
        for patch in item["from_sites"]:
            assert patch["max_abs"] < 1.e-5
            assert patch["mae"] < .01 * patch["without_sites_mae"]


@pytest.mark.parametrize("pitch", [.75, 1.5, 3.])
def test_disc_integrates_flux_before_logarithm(pitch):
    side = round(48/pitch)
    image = np.full((side, side), .1)
    image[:, side//2:] = .9
    # The two halves cover equal areas, independent of sampling pitch.
    assert strata.disc_density(image, pitch)[0] == pytest.approx(-np.log10(.5), abs=1.e-12)


def test_48_um_disc_matches_original_chart_measurement():
    density = np.random.default_rng(8).uniform(.02, 2., (64, 96, 3))
    expected = strata.targets.aperture_densities(density)
    for c in range(3):
        result = strata.disc_density(10.**-density[..., c], 1.5)
        np.testing.assert_allclose(result, expected[:, c], atol=1.e-12)


def test_bootstrap_preserves_whole_fields_and_between_field_variance():
    samples = np.array([[.2, .3, .4], [.51, .52, .53], [.8, .8, .8]])
    summary = strata.sampling_summary(samples)
    draw = np.random.default_rng(71153).integers(3, size=(10000, 3))
    direct = 1000*samples[draw].std(axis=(1, 2), ddof=1)
    assert summary["rms"] == pytest.approx(1000*samples.std(ddof=1))
    np.testing.assert_allclose(summary["seed_percentiles_025_975"], np.quantile(direct, [.025, .975]),
                               atol=1.e-12)


@pytest.mark.parametrize("stock", [14, 15, 18, 19])
def test_granularity_exposure_and_reference_density(stock):
    slide = stock in (18, 19)
    signal = "D65_Y" if slide else "G"
    ev, target = strata.exposure_for_density(stock, signal)
    if slide:
        assert target == 1.
    else:
        base = strata.measure.density(strata.targets.solid(0., 3), stock, 10.)[1, 1, 1]
        assert target == pytest.approx(base+1)
    field = strata.plate_transmission(stock, signal, .18 * 2**ev, 128, 1.5, seed=401)
    measured = strata.disc_density(field, 1.5)
    assert measured.std() > 0
    assert measured.mean() == pytest.approx(target, abs=.02)


def test_report_separates_rms_holdouts_from_source_anchors():
    import json

    report = json.loads(strata.measure.BASE.joinpath("strata.json").read_text("utf8"))
    checks = {r["stock"]: r for r in report["granularity_checks"]}
    for i in (14, 15, 18, 19):
        row = checks[STOCKS[i]]
        assert row["rms_held_out"] == (i in (18, 19))
        assert row["diameter_um"] == 48
        for sample in row["at_1p5_um"].values():
            assert len(sample["rms_by_seed"]) == len(row["seeds"]) == 12
            assert sample["discs"] == 1728
        assert [p["pitch_um"] for p in row["paired_pitch"]] == [3., 1.5, .75]
        assert all(p["seeds"] == row["seeds"][:3] for p in row["paired_pitch"])
