"""Bake additional Silvercellar film profiles and withhold density checks.

Python 3.13, v1 calibration dependencies and PyMuPDF. Run from repo root.
The raw references are retrieved only by this authoring tool, never in the app.
"""
import csv
import hashlib
import json
import os
from pathlib import Path
import sys
import urllib.request

os.environ["OPENBLAS_NUM_THREADS"] = "1"
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from scripts import bake_engine as b
from silvercellar.stocks import CATALOG
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import gaussian_filter1d
from scipy.optimize import least_squares
import numpy as np
import pymupdf

CACHE = ROOT / '.cache/stocks'
GRID, W = b.EV_GRID, b.WAVELENGTHS
PROFILES = b.DATA / 'profiles'
DYE = np.stack(np.meshgrid(*[b.D_GRID] * 3, indexing='ij'), -1).reshape(-1, 3)
D65 = b.STANDARD_OBSERVER_CMFS[:] * b.standard_illuminant('D65')[:, None]
D65 = D65 @ b.colour.RGB_COLOURSPACES['sRGB'].matrix_XYZ_to_RGB.T
D65 /= D65.sum(axis=0)
SF = dict(portra160='kodak_portra_160', portra800='kodak_portra_800',
          gold='kodak_gold_200', ektar='kodak_ektar_100', ultra='kodak_ultramax_400',
          c200='fujifilm_c200', xtra='fujifilm_xtra_400', provia='fujifilm_provia_100f',
          k64='kodak_kodachrome_64')
SF.update({'5213': 'kodak_vision3_200t', '5207': 'kodak_vision3_250d',
           '5206': 'kodak_verita_200d', '400h': 'fujifilm_pro_400h'})


def sources():
    CACHE.mkdir(parents=True, exist_ok=True)
    for name, ref in json.loads(Path(__file__).with_name('stock_sources.json').read_text()).items():
        path = CACHE / name
        if not path.exists():
            with urllib.request.urlopen(ref['url'], timeout=60) as response:
                path.write_bytes(response.read())
        if hashlib.sha256(path.read_bytes()).hexdigest() != ref['sha256']:
            raise RuntimeError('Unverified reference: ' + name)
    sys.path.insert(0, str(CACHE / 'lohse.zip') +
                    '/spectral_film_lut-dd6b3ff2131c3c52ffabcc72196d71d73e717a2c/src')
    import spectral_film_lut
    from spectral_film_lut.core.densiometry import STATUS_A
    a = np.column_stack([np.interp(W, W[::2], y) for y in STATUS_A.T])
    return spectral_film_lut, a / a.sum(0)


def polaroid():
    """Extract the normal-temperature density, spectrogram and MTF paths."""
    with pymupdf.open(CACHE / "spectra.pdf") as doc:
        def points(page, ids):
            paths = doc[page - 1].get_drawings()
            pairs = [(q.x, q.y) for i in ids for item in paths[i]['items'] for q in item[1:]]
            return np.array(sorted(pairs)).T

        curves, sensitivity = [], []
        for ids in ([4], [2, 3], [5, 6]):
            x, y = points(2, ids)
            t = np.linspace(-2.96, -.04, 23)
            curves.append((t + 1.75, np.interp(t, (x-267)/86-3, (506.5-y)/96.6)))
        for ids in ([5], [4], [3, 6]):
            x, y = points(4, ids)
            sensitivity.append(np.interp(W, 350+(x-73)*350/211, 10**((337-y)/40),
                                         left=0., right=0.))
        x, y = points(3, [13])
        mtf = [dict(zip(3.5*(x-72)/250, (675-y)/176))]
    return curves, np.column_stack(sensitivity), mtf


def ilford(st):
    """Read the source bitmaps, excluding narrow grid lines and tick labels."""
    # Page and width, origin, tick pitch, last trace pixel, relative log-H anchor.
    # Spectrogram width, x400, x650, origin, y1, first and last trace pixel.
    density, spectral = {
        'fp4': ((5, 463, 8, 263, 86.25, 84.5, 362, 2), (483, 66, 338, 178, 54, 29, 357)),
        'delta100': ((4, 502, 10, 294, 96, 94.5, 395, 2.5), (532, 71, 378, 192, 65, 16, 383)),
        'delta400': ((6, 514, 10, 294, 95.5, 94.5, 426, 2), (542, 77, 381, 192, 55, 22, 439)),
        'panf': ((4, 494, 11, 317, 90.3, 91.8, 400, 2.5), (476, 61, 346, 172, 61, 36, 347)),
    }[st.key]
    name = 'fp4-1' if st.key == 'fp4' else st.source
    with pymupdf.open(CACHE / (name + '.pdf')) as doc:
        def trace(page, width, start, stop, step, top, bottom, grid):
            item = next(i for i in doc[page-1].get_image_info(xrefs=True) if i['width'] == width)
            pix = pymupdf.Pixmap(pymupdf.csGRAY, pymupdf.Pixmap(doc, item['xref']))
            data = np.frombuffer(pix.samples, 'u1').reshape(pix.height, pix.width)
            for x in range(start, stop, step):
                ys = top + np.where(data[top:bottom, x] < 100)[0]
                if 0 < len(ys) < 30:
                    clean = [y for y in ys if all(abs(y-line) > 2 for line in grid)]
                    if clean:
                        yield x, np.median(clean)

        page, width, x0, y0, dx, dy, stop, anchor = density
        grid = y0 - np.arange(0, 2.6, .5)*dy
        x, y = np.array(list(trace(page, width, x0+12, stop, 9, int(y0-2.45*dy), y0-1, grid))).T
        curves = [((x-x0)/dx-anchor, (y0-y)/dy)]
        width, left, right, origin, top, start, stop = spectral
        x, y = np.array(list(trace(1, width, start, stop, 1, 25, origin-1, []))).T
        sensitivity = np.interp(W, 400+(x-left)*250/(right-left), (origin-y)/(origin-top),
                                left=0, right=0)
    return curves, np.tile(sensitivity[:, None], (1, 3)), []


def xy(d):
    return np.asarray(sorted(d.items())).T


def spectrum(d, floor=None):
    x, y = xy(d)
    return np.interp(W, x, y, left=floor, right=floor)


def split(curves, stock, check):
    """Never train on every fifth interior point. Retain both endpoints."""
    out = []
    for channel, (x, y) in enumerate(curves):
        held = (np.arange(len(x)) % 5 == 2) & (x < x[-1])
        for u, v in zip(x[held], y[held]):
            check.append((stock.key, channel, f'{u:.8f}', f'{v:.8f}'))
        interpolate = PchipInterpolator(x[~held], y[~held])
        out.append(interpolate(GRID.clip(x[0], x[-1])))
    return np.column_stack(out * (3 if len(out) == 1 else 1))


def bake_camera(st, ref, A, check):
    base = np.zeros(len(W))
    basis = None
    light = 'D55'
    sfkey = st.source[3:] if st.source.startswith('sf:') else SF.get(st.key)
    film = b.sf.load_profile(sfkey) if sfkey else None
    if film:
        base = b.fill(film.data.base_density)
        basis = np.column_stack([b.fill(y) for y in film.data.channel_density.T])
    if st.key == 'spectra':
        curves, sensitivity, mtf = polaroid()
    elif st.brand == 'Ilford':
        curves, sensitivity, mtf = ilford(st)
    elif st.source.startswith('sf:'):
        d = film.data
        D = -np.log10(b.spectral(film)(d.density_curves) @ A)
        curves = [(d.log_exposure, y) for y in D.T]
        sensitivity = np.nan_to_num(10**d.log_sensitivity)
        mtf = []
    else:
        curves = []
        for series in ref.sensiometric_curve:
            x, y = xy(series)
            u = (x*np.log10(2) if ref.exposure_base == 2 else x-np.log10((6.25 if st.category == 'Instant' else 12.5)/st.iso))
            curves.append((u, y))
        sensitivity = np.column_stack([10**spectrum(d, -6.) for d in ref.log_sensitivity])
        if st.mono:
            sensitivity = np.tile(sensitivity, (1, 3))
        if st.key == 'infrared':
            sensitivity[W < 500] = 0.  # yellow taking filter
        if ref.exposure_kelvin == 3200 or st.key in ('5247ii', '5293'):
            light = 'BB3200'
        mtf = ref.mtf
        if not film:
            if ref.d_min_sd:
                base = spectrum(ref.d_min_sd)
            if ref.spectral_density:
                basis = np.column_stack([spectrum(d) for d in ref.spectral_density])
            elif ref.d_ref_sd:
                # Infer the dye partition from the measured gray-minus-mask spectrum.
                bands = np.column_stack([W>=590, (W>=495)&(W<590), W<495]).astype(float)
                basis = gaussian_filter1d(bands, 3.6, axis=0) * np.maximum(
                    .02, spectrum(ref.d_ref_sd)-base)[:, None]
    raw = b.rgb_to_raw_mallett2019(b.CHROMA, sensitivity, apply_cctf_decoding=False,
                                   reference_illuminant=light)
    raw /= .54 * np.maximum(1.e-9, raw[80, 80])
    if st.key == 'infrared':
        # A visible image lacks reflectance beyond 780 nm. Use a foliage proxy.
        r, g, blue = b.CHROMA.transpose(2, 0, 1)
        foliage = np.maximum(g-np.maximum(r, blue), 0.)
        raw[..., 0] = (.65*g + .25*r + .1*blue + 2.75*foliage) / .18
    target = split(curves, st, check)
    return raw, base, basis, target, mtf


def fit_mtf(st, mtf):
    if not mtf:
        a, b2, w = (9., 24., .52) if st.key == 'instax' else (1.7, 5.5, .42)
        return np.repeat([a, b2, w, 16.], [3, 3, 3, 1])
    p = []
    for line in mtf:
        x, y = xy(line)
        k = -2 * (np.pi*x*.001)**2

        def error(q):
            a, t, weight = q
            return (1-weight)*np.exp(k*a*a)+weight*np.exp(k*t*t)-y
        limit = 110 if st.key == 'spectra' else 28
        p.append(least_squares(error, [2, 9, .55],
                               bounds=([.8, 4, 0], [limit*.7, limit, 1])).x)
    return np.r_[np.array(p * (3 if len(p)==1 else 1)).T.ravel(), 16.]


def granularity(st, ref, target, coord, scale):
    rms = []
    for c in range(3):
        if ref and ref.rms_curve and ref.rms_density:
            k = 0 if st.mono else c
            t, s = xy(ref.rms_curve[k])
            density = np.interp(t, *xy(ref.rms_density[k]))
            density -= density.min()
            i = np.argsort(density)
            if ref.rms:
                s *= ref.rms * .001 / np.interp(1., density[i], s[i])
            s = np.interp(target[:, c]-target[:, c].min(), density[i], s[i])
        else:
            amplitude = dict(fp4=.009, panf=.006, delta100=.007, delta400=.011).get(
                st.key, .012 if st.category == 'Instant' else .009)
            s = amplitude * (.35+.65*np.sqrt(np.clip(coord[:, c]/scale, 0, 1)))
        i = np.argsort(coord[:, c])
        rms.append(np.interp(GRID, coord[i, c], s[i]*scale))
    return np.column_stack(rms)


def pre_inhibition(curves, matrix):
    corrected = GRID[:, None] - curves @ matrix
    return np.column_stack([np.interp(GRID, np.maximum.accumulate(x), y)
                            for x, y in zip(corrected.T, curves.T)])


def spectral_basis(st, basis, base, filters, target):
    """Fit effective dye concentrations against densitometer readings."""
    if basis is None:
        # Spectra has published neutral-channel densities but no individual dyes.
        assert st.key == 'spectra'
        basis = np.exp(-.5*((W[:, None]-[660., 550., 445.])/[55., 39., 43.])**2)
    # Linearize the three dye axes in the local Status coordinates. Bound the
    # extrapolation outside each measured band in the source's far UV/IR tails.
    Y = np.clip(basis @ np.linalg.inv(filters.T @ basis), -.35, 1.7)
    floor = target.min(0)
    for _ in range(9):
        base = base + Y @ (floor + np.log10(10**-base @ filters))
    coord = target - floor
    for _ in range(12):
        error = target + np.log10(10**-(base + coord @ Y.T) @ filters)
        coord += error
    scale = min(1., 2.32 / coord.max())
    print(st.key, 'residual %.4f' % abs(error).max(), 'coordinates',
          np.round([coord.min()*scale, coord.max()*scale], 3))
    return base, Y / scale, coord*scale, scale


def printer(st, mid):
    """Normalize the enlarger at the modeled 18% patch and project the print."""
    name = 'kodak_2383' if st.native == 2 else 'kodak_portra_endura'
    paper = b.sf.load_profile(name)
    d = paper.data
    spectrum = b.standard_illuminant('TH-KG3')[:, None] * np.nan_to_num(10**d.log_sensitivity)
    spectrum /= mid @ spectrum
    trans = b.spectral(paper)

    def project(t):
        x = np.log10(t @ spectrum)
        density = np.column_stack([np.interp(u, d.log_exposure, y)
                                   for u, y in zip(x.T, d.density_curves.T)])
        return trans(density) @ D65
    scale = .18 / np.maximum(.025, project(mid[None]))
    return lambda t: project(t)*scale


def bake(st, lut, A, check):
    if st.source.startswith('proxy:'):
        return proxy(st)
    ref = getattr(lut, st.source, None)
    raw, base, basis, target, mtf = bake_camera(st, ref, A, check)
    mid = target[600]
    slope = target[660]-target[540]
    gamma = np.ones(3) if st.positive else .8/slope * (.48 + .52*slope.mean()/.36)
    tables = dict(raw=raw, mid=mid, gamma=gamma, scatter=fit_mtf(st, mtf))
    if st.mono:
        floor = target.min()
        curves = target - floor
        return dict(**tables, status=[floor], neg=[floor], paper=[floor],
                    matrix=np.zeros((3, 3)), curves=curves, pre=curves,
                    sigma=granularity(st, ref, target, curves, 1.))
    filters = A if st.positive else b.status_m()
    base, Y, curves, scale = spectral_basis(st, basis, base, filters, target)
    matrix = np.array([[.18, .13, .08], [.08, .15, .11], [.05, .10, .16]]) / scale
    if st.positive:
        matrix *= -.23
    if st.category == 'Instant':
        matrix *= 0
    tables.update(matrix=matrix, curves=curves, pre=pre_inhibition(curves, matrix),
                  sigma=granularity(st, ref, target, curves, scale))
    white = 10**-(base + curves[600] @ Y.T)
    gain = .18 / np.maximum(.018, white @ D65)
    if not st.positive:
        project = printer(st, white)
    status, neg, paper, view = [], [], [], []
    for chunk in np.array_split(DYE, 12):
        t = 10**-(base + chunk @ Y.T)
        neg.append(t @ D65)
        status.append(-np.log10(t @ filters))
        if st.positive:
            # D65 transmission plus a density-based channel separation estimate.
            light = .78*neg[-1]*gain + .22*.18*10**(mid-status[-1])
            if st.key == 'infrared':
                light = .18*10**(.8*(mid-status[-1]))
            # A soft shoulder above middle gray for reflective and IR scans.
            if st.key in ('spectra', 'infrared'):
                high = np.maximum(0., light-.18)
                light = np.minimum(.18, light) + high/(1.+.93*high)
            positive = np.clip(light, 0., 1.4)
            view.append(positive)
            paper.append(.004 + positive**1.04 / (1. + .16*positive))
        else:
            paper.append(project(t))
    tables.update(status=np.vstack(status), neg=np.vstack(neg), paper=np.vstack(paper))
    if view:
        tables['view'] = np.vstack(view)
    return tables


def proxy(st):
    """Explicitly separate the artistic and estimated derivatives from measurements."""
    donor = next(s for s in CATALOG if s.key == st.source[6:])
    with np.load(PROFILES / (donor.profile + '.npz')) as data:
        p = dict(data)
    if st.key == 'purple':
        p['raw'] = p['raw'] @ np.array([[.58, .06, 0.], [.42, 0., .85], [0., .94, .15]])
    slope, granularity, diffusion = {
        'purple': (1.075, 1.55, 1.2), '800t': (1.11, 1.16, 1.06),
        '50d': (1.09, 1.08, 1.02), '400d': (1.07, 1.18, 1.09)
    }[st.key]
    p['curves'] = p['curves'] * slope
    p['pre'] = pre_inhibition(p['curves'], p['matrix'])
    p['sigma'] *= granularity
    p['scatter'][:6] *= diffusion
    # Keep the donor's scan neutral when the estimated gamma changes.
    floor = p['status'].reshape(53, 53, 53, 3)[3, 3, 3].astype(float)
    p['mid'] = floor + (p['mid']-floor)*slope
    return p


def main(only):
    lut, A = sources()
    checks = []
    for stock in CATALOG[6:]:
        if stock.source == 'v1' or stock.source.startswith('shared:'):  # shared reference tables are baked separately
            continue
        if only and stock.key not in only:
            continue
        tables = bake(stock, lut, A, checks)
        packed = {k: np.asarray(v, np.float16 if k in ('status', 'view', 'neg', 'paper')
                                and not stock.mono else np.float32)
                  for k, v in tables.items()}
        if not all(np.isfinite(v).all() for v in packed.values()):
            raise ArithmeticError(stock.key)
        np.savez_compressed(PROFILES / stock.profile, **packed)
    if not only:
        with (ROOT / 'validation/stock_checks.csv').open('w', newline='') as f:
            out = csv.writer(f, lineterminator='\n')
            out.writerow(('stock', 'channel', 'log_exposure', 'density'))
            out.writerows(checks)


if __name__ == '__main__':
    main(sys.argv[1:])
