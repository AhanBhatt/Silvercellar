"""Exercise the actual native engine against unbundled check samples."""

import json

import numpy as np
import pytest

from silvercellar.engine import device
from validation import measure


@pytest.mark.parametrize("stock", list(measure.NAMES))
def test_held_out_density_goal(stock):
    observed = measure.sensitometry(stock)
    assert np.max(observed["mae"]) <= 0.05, observed["mae"]


@pytest.mark.parametrize("stock", [2, 3])
def test_spatial_response_regression(stock):
    # Regression tolerances compare against our recorded run. They are separate
    # from any acceptance limits against the manufacturer's printed plots.
    name = measure.NAMES[stock]
    baseline = json.loads((measure.BASE / "results.json").read_text(encoding="utf-8"))
    measured = measure.mtf(stock)
    np.testing.assert_allclose(
        measured["measured"], baseline["mtf"][name]["measured"], atol=0.005
    )
    grain = measure.rms(stock)
    np.testing.assert_allclose(
        grain["measured"], baseline["rms"][name]["measured"], rtol=0.01, atol=0.05
    )


def test_point_light_diagnostic():
    tungsten = measure.halo(2)
    creative = measure.halo(0)
    assert creative[0] > tungsten[0] > 0.0
    assert creative[0] > creative[1] > creative[2]


@pytest.mark.parametrize("stock", range(6))
@pytest.mark.parametrize("paper", [False, True])
def test_grain_disabled_cpu_cuda_agreement(stock, paper):
    if device() != "cuda":
        pytest.skip("CUDA unavailable")
    stats = measure.parity(stock, paper)
    assert stats["p95"] < 1.0, stats
