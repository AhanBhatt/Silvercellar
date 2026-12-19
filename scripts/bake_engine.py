"""Generate spectral transfer tables using spektrafilm 3bb2c2d and Colour.

The generated profiles are CC BY-SA 4.0, see the bundled notice and changelog.
No photos, no holdout samples, and no fit to a particular output image.
"""
from pathlib import Path

import colour
import numpy as np
import spektrafilm as sf
from scipy.interpolate import PchipInterpolator
from scipy.optimize import least_squares
from spektrafilm.config import STANDARD_OBSERVER_CMFS
from spektrafilm.model.couplers import (compute_density_curves_before_dir_couplers,
                                        compute_dir_couplers_matrix)
from spektrafilm.model.illuminants import standard_illuminant
from spektrafilm.runtime.pipeline import SimulationPipeline
from spektrafilm.utils.spectral_upsampling import rgb_to_raw_mallett2019

DATA = Path(__file__).resolve().parents[1] / 'silvercellar/data'
WAVELENGTHS = np.arange(380, 781, 5)
STOCKS = {
    '5219': ('kodak_vision3_500t', 'kodak_2383'),
    '5203': ('kodak_vision3_50d', 'kodak_2383'),
    'portra': ('kodak_portra_400', 'kodak_portra_endura'),
    'hp5': (None, None),
}


def read(name):
    return np.loadtxt(DATA / 'curves' / (name + '.csv'), delimiter=',', skiprows=1)


def status_m():
    """ISO 5-3:1995, table 4. Interpolate log spectral products at 5 nm.
    https://law.resource.org/pub/us/cfr/ibr/001/aimm.it2.18.1996.pdf#page=17
    """
    bands = [
        (620, -0.04, [2.109, 4.479, 5, 4.899, 4.578, 4.252, 3.875, 3.491,
                       3.099, 2.687, 2.269, 1.859, 1.449, 1.054, .654, .254]),
        (470, -0.12, [1.152, 2.207, 3.156, 3.804, 4.272, 4.626, 4.872,
                       5, 4.995, 4.818, 4.458, 3.915, 3.172, 2.239, 1.070]),
        (410, -0.22, [2.103, 4.111, 4.632, 4.871, 5, 4.955, 4.743, 4.343,
                       3.743, 2.990, 1.852]),
    ]
    result = []
    for (start, fall, logs), rise in zip(bands, [.26, .106, .25]):
        x = start + 10 * np.arange(len(logs))
        curve = np.interp(WAVELENGTHS, x, logs)
        curve += np.minimum(WAVELENGTHS - x[0], 0) * rise
        curve += np.maximum(WAVELENGTHS - x[-1], 0) * fall
        result.append(10 ** curve)
    w = np.array(result).T
    return w / w.sum(axis=0)


def create_params(film, paper):
    # 3bb2c2d calls the profile constructor init_params.
    params = sf.init_params(film, paper)
    params.debug.lut_mode = True
    params.io.input_color_space = 'sRGB'
    params.io.output_cctf_encoding = False
    params = sf.digest_params(params)
    if film == "kodak_vision3_500t":
        # The upstream 'T' uses Colour's generic incandescent lamp. Specify
        # 3200 K and preserve each layer's measured neutral exposure anchor.
        grey = np.full((1, 1, 3), .184)
        anchor = SimulationPipeline(params).process(grey, collect='log_e_film')
        params.film.info.reference_illuminant = "BB3200"
        lamp = SimulationPipeline(params).process(grey, collect='log_e_film')
        params.film.data.log_sensitivity += (anchor - lamp)[0, 0]
    return params


def fill(a):
    a = np.asarray(a)
    valid = np.isfinite(a)
    return np.interp(WAVELENGTHS, WAVELENGTHS[valid], a[valid])


def spectral(film):
    assert np.array_equal(WAVELENGTHS, film.data.wavelengths)
    dyes = np.column_stack([fill(d) for d in film.data.channel_density.T])
    base = fill(film.data.base_density)
    return lambda d: 10 ** -(d @ dyes.T + base)

EV_GRID = np.linspace(-3., 4., 1401)  # upstream log10 axis
D_GRID = np.linspace(-.15, 2.45, 53)
R_GRID = np.linspace(-1/3, 4/3, 201)
CHROMA = np.stack(np.meshgrid(R_GRID, R_GRID, indexing='ij'), axis=-1)
CHROMA = np.dstack([CHROMA, 1 - CHROMA.sum(-1)])


def profile(name):
    """Reference CMY development, adjusted spectral base and dye strength."""
    params = create_params(*STOCKS[name])
    pipe = SimulationPipeline(params)
    target = read(name)
    sample = .18 * 2**target[:, :1, None] * np.ones(3)
    density = pipe.process(sample, collect='cmy_film')[:, 0]
    data = params.film.data
    trans = spectral(params.film)
    filters = status_m()

    def error(coeff):
        m = -np.log10(trans(density * coeff[:3] + coeff[3:]) @ filters)
        return (m - target[:, 1:]).ravel()

    fit = least_squares(error, [1., 1., 1., 0., 0., 0.]).x
    data.base_density += data.channel_density @ fit[3:]
    data.channel_density *= fit[:3]
    # Rebalance the dichroic enlarger from the neutral patch after the correction.
    mid = np.full((1, 1, 3), .184)
    pipe = SimulationPipeline(params)

    def gray(shifts):
        pipe.soft_update(m_filter_neutral=shifts[0], y_filter_neutral=shifts[1])
        rgb = pipe.process(mid)[0, 0]
        return (rgb[0] - rgb[1], rgb[2] - rgb[1])

    shifts = least_squares(gray, [params.enlarger.m_filter_neutral,
                                  params.enlarger.y_filter_neutral], bounds=(0., 190.)).x
    params.enlarger.m_filter_neutral, params.enlarger.y_filter_neutral = shifts
    print(name, 'spectral fit (gain, offset)', fit, 'filters (M, Y)', shifts)
    return params


def fit_mtf(name, slope, matrix, jac):
    """Small-signal optical response under neutral sine modulation near grey."""
    data = read(name + '_mtf')
    f = (data[:, :1] * .001 * np.pi)**2 * -2
    release = matrix.T * slope
    downstream = jac @ np.diag(slope / (1 - release.sum(1)))
    normalize = jac @ slope
    halo = np.exp(f * (65 if name == 'portra' else 50)**2)
    strength = np.array([.015, .005, 0.])

    def response(p):
        a, b, w = np.split(p[:9], 3)
        optics = (1-w)*np.exp(f*a*a) + w*np.exp(f*b*b)
        optics = (optics + strength*halo) / (1 + strength)
        inhibited = optics - np.exp(f * p[9]**2) * (optics @ release.T)
        return (inhibited @ downstream.T) / normalize

    init = np.repeat([2., 8., .55, 16.], [3, 3, 3, 1])
    sol = least_squares(lambda p: (response(p) - data[:, 1:]).ravel(),
                        init, bounds=([.8]*3+[4.]*3+[0.]*3+[8.],
                                      [6.]*3+[25.]*3+[1.]*3+[45.]))
    print('scatter (core, diffuse, fraction), DIR sigma', sol.x)
    return sol.x


def granularity_targets(name, scan, nominal):
    if name in ('5219', '5203'):
        data = read(name + '_rms')
        return np.column_stack([np.interp(scan[:, c], data[:, c], data[:, c+3])
                                for c in range(3)])
    # Generic unverified estimates. HP5 has only one neutral layer.
    return (.004 + .006 * np.sqrt(np.maximum(0., np.sin(np.pi * nominal / 2.5)))) * (
        1.45 if name == 'hp5' else np.array([.75, .85, 1.1]))


def bake_color(name):
    params = profile(name)
    pipe = SimulationPipeline(params)
    d = params.film.data
    trans = spectral(params.film)
    matrix = compute_dir_couplers_matrix(params.film_render.dir_couplers)
    curves = d.density_curves - d.density_curves.min(0)
    pre = compute_density_curves_before_dir_couplers(curves, d.log_exposure, matrix)

    def interp(arr, x):
        return np.stack([np.interp(x, d.log_exposure, y) for y in arr.T], -1)

    raw = pipe._filming_stage._rgb_to_film_raw(CHROMA, color_space='sRGB')
    neutral = .18 * 2.**np.linspace(-11, 13, 601)[:, None, None] * np.ones(3)
    cmy = pipe.process(neutral, collect='cmy_film')[:, 0]
    m = status_m()

    def measure(dye):
        return -np.log10(trans(dye) @ m)

    measured = measure(cmy)
    mid = cmy[275]
    jac = (measure(mid + np.eye(3) * .001) - measure(mid)).T / .001
    slope = (interp(curves, .08) - interp(curves, -.08)) / .16
    scatter = fit_mtf(name, slope, matrix, jac)
    rms = granularity_targets(name, measured, cmy)
    # Solve the covariance transform approximately for independent layer variances.
    variance = np.maximum(np.linalg.solve(jac**2, (rms**2).T).T, (rms * .45)**2)
    sigma = np.column_stack([np.interp(EV_GRID, cmy[:, i], np.sqrt(variance[:, i]))
                             for i in range(3)])

    d65 = standard_illuminant('D65')
    observer = STANDARD_OBSERVER_CMFS[:] * d65[:, None]
    observer /= observer[:, 1].sum()
    xyz_rgb = colour.RGB_COLOURSPACES['sRGB'].matrix_XYZ_to_RGB.T
    cube = np.stack(np.meshgrid(D_GRID, D_GRID, D_GRID, indexing='ij'), -1)
    # Bounded chunks even when NumPy promotes inputs to float64.
    neg, paper, status = [], [], []
    for chunk in np.array_split(cube.reshape(-1, 3), 10):
        t = trans(chunk)
        neg.append(t @ observer @ xyz_rgb)
        status.append(-np.log10(t @ m))
        paper.append(pipe.process(chunk[:, None, :], inject='cmy_film')[:, 0])
    scale = .8 / (measured[300] - measured[250])
    return dict(raw=raw, matrix=matrix, curves=interp(curves, EV_GRID),
                pre=interp(pre, EV_GRID), sigma=sigma, scatter=scatter,
                mid=measured[275], gamma=scale,
                status=np.vstack(status), neg=np.vstack(neg), paper=np.vstack(paper))


def bake_silver():
    name = 'hp5'
    sensitivity = np.interp(WAVELENGTHS, *read('hp5_sensitivity').T, left=0, right=0)
    function = np.tile(sensitivity[:, None], (1, 3))
    raw = rgb_to_raw_mallett2019(CHROMA, function, apply_cctf_decoding=False)
    raw /= .54 * raw[80, 80]
    data = read(name)
    x = data[:, 0] * np.log10(2)
    curve = PchipInterpolator(x, data[:, 1:])(np.clip(EV_GRID, *x[[0, -1]]))
    floor = data[0, 1]
    mid = curve[600]
    sigma = granularity_targets(name, curve, EV_GRID[:, None] - floor) * np.ones(3)
    return dict(raw=raw, matrix=np.zeros((3, 3)), curves=curve-floor, pre=curve-floor,
                sigma=sigma, scatter=[3]*3+[8]*3+[.35]*3+[0],
                mid=mid, gamma=np.full(3, .8 / .39), status=[floor], neg=[floor], paper=[floor])


if __name__ == '__main__':
    for name in STOCKS:
        tables = bake_silver() if name == 'hp5' else bake_color(name)
        # Quantization for the largest tables stays below the interpolation error.
        packed = {key: np.asarray(value, np.float16 if key in ('status', 'neg', 'paper')
                                  and name != 'hp5' else np.float32)
                  for key, value in tables.items()}
        assert all(np.isfinite(v).all() for v in packed.values())
        np.savez_compressed(DATA / 'profiles' / name, **packed)
