"""Check digitized references and calibration/check separation without fetching PDFs."""

import hashlib
import json
from pathlib import Path

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[1]
FIT = ROOT / "silvercellar/data/curves"
CHECK = ROOT / "validation/checks"


def load(path):
    data = np.loadtxt(path, delimiter=",", skiprows=1)
    assert np.isfinite(data).all()
    return data


def test_reference_hashes():
    records = json.loads((ROOT / "validation/datasheets.json").read_text())
    assert set(records) == {"5219", "5203", "portra", "hp5", "status"}
    for name, item in records.items():
        assert item["license"] and item["version"]
        assert item["url"].startswith("https://")
        assert len(bytes.fromhex(item["sha256"])) == 32
        cached = ROOT / f".cache/datasheets/{name}.pdf"
        if cached.is_file():
            assert hashlib.sha256(cached.read_bytes()).hexdigest() == item["sha256"]


@pytest.mark.parametrize("name", ["5219", "5203", "portra", "hp5"])
def test_unseen_wedges_are_between_fit_samples(name):
    fit, check = (load(path / f"{name}.csv") for path in (FIT, CHECK))
    assert np.all(check[:, 0] > fit[:-1, 0])
    assert np.all(check[:, 0] < fit[1:, 0])
    assert len(check) >= 12
    points = np.vstack([fit, check])
    d = points[points[:, 0].argsort(), 1:]
    assert np.all((d > 0) & (d < 3.2))
    assert np.all(np.diff(d, axis=0) > -0.02)
    if name == "hp5":
        assert np.all(d[:, 0] == d[:, 2])
    else:
        assert (np.diff(d, axis=1) > 0).all()


@pytest.mark.parametrize("name", ["5219", "5203", "portra"])
def test_frequency_response_tables(name):
    fit, check = (load(path / f"{name}_mtf.csv") for path in (FIT, CHECK))
    assert not np.intersect1d(fit[:, 0], check[:, 0]).size
    for a in [fit, check]:
        assert np.all(a[:, 1:] > 0)
        assert np.all(np.diff(a[:, 0]) > 0)
        assert np.all((a[0, 1:] > 0.95) & (a[0, 1:] < 1.1))
        assert np.all(a[-1, 1:] < 0.6)


@pytest.mark.parametrize("name", ["5219", "5203"])
def test_rms_tables(name):
    fit, check = (load(path / f"{name}_rms.csv") for path in (FIT, CHECK))
    assert not set(map(tuple, fit)).intersection(map(tuple, check))
    assert np.all((fit[:, 3:] > 0.001) & (fit[:, 3:] < 0.1))
    assert np.all(np.diff(fit[:, :3], axis=0) >= 0)


def test_panchromatic_profile():
    nm, sensitivity = load(FIT / "hp5_sensitivity.csv").T
    assert np.all(np.diff(nm) == 5)
    assert np.all(sensitivity[(nm > 400) & (nm < 630)] > 0.65)
    assert np.all(sensitivity[nm >= 660] == 0)
    assert np.max(sensitivity) == 1
