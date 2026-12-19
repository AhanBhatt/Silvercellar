"""Calibrate the numerical instruments independently of the film implementation."""

import numpy as np
import pytest

from validation import targets
from validation.measure import compared, delta_e


def test_wedge_keeps_stops_and_highlight_headroom():
    wedge = targets.wedge(np.arange(-8, 9))
    assert np.all(wedge[:, 1:] == 2 * wedge[:, :-1])
    assert np.max(wedge) > 40
    assert np.allclose(wedge[:, 8], 0.18)


def test_patches_distinct_and_neutral_axis_present():
    centers = targets.patches()[12::24, 12::24].reshape(-1, 3)
    assert len(np.unique(centers, axis=0)) == 512
    assert np.sum(np.ptp(centers, axis=-1) == 0) == 8


def test_delta_e_srgb_and_linear_transfer():
    # D65 linear 18% grey is L* ≈ 49.5, near the pivot of ΔE00.
    # A linear value of 1.0 is L* 100. See Sharma et al., CIEDE2000.
    x = np.array([[0.18, 0.18, 0.18]])
    assert np.max(delta_e(x, x)) < 1.0e-8
    assert 36 < float(delta_e(x, np.ones_like(x))[0]) < 38


@pytest.mark.parametrize("frequency", [1, 4, 8, 15, 25, 40, 60])
def test_modulation_recovers_known_modulation_depth(frequency):
    sine = targets.sine(frequency)
    exposure = np.log2(sine / 0.18)
    d = 1.1 + exposure * np.array([0.1, 0.2, 0.3])
    np.testing.assert_allclose(
        targets.modulation(d, frequency), [0.003, 0.006, 0.009], atol=1e-7
    )


def test_aperture_integrates_transmission_and_skips_corners():
    image = targets.solid(1.0, 64)
    image[:32, :16] = 0.0
    image[0, 0] = 200.0
    d = targets.aperture_densities(image)
    assert d.shape == (4, 3)
    np.testing.assert_allclose(d[0], -np.log10(0.55))
    np.testing.assert_allclose(d[1:], 1.0)


def test_point_light_ring_avoids_source():
    photo, annulus = targets.point_light()
    assert annulus.any() and not annulus[128, 128]
    assert photo[annulus].max() < 0.01
    assert photo[128, 128, 0] >= 18


def test_signed_residual_and_mean_absolute_error():
    stats = compared([1, 2], [[1.0, 2.0], [1.5, 1.0]], [[0.5, 3.0], [1.4, 1.6]])
    np.testing.assert_allclose(stats["mae"], [0.3, 0.8])
    np.testing.assert_allclose(stats["residual"], [[0.5, -1], [0.1, -0.6]])
