"""Supplementary diagnostics using synthetic targets, HDRs and real registered film."""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import cv2
import numpy as np

from silvercellar import engine, imaging
from silvercellar.advisor import LUMA
from silvercellar.advisor_profile import register
from silvercellar.model import DATA, STOCKS, Settings
from . import measure, targets
from .advisor_pairs import FRAMES, ROOT


CACHE = Path(".cache")


def ssim(a, b, mask=None):
    """Mean local SSIM on lightness, sigma 1.5, valid 11 × 11 windows."""
    x, y = [cv2.cvtColor(np.clip(frame, 0, 1).astype("float32"),
                         cv2.COLOR_LRGB2Lab)[..., 0]/100 for frame in (a, b)]
    def blur(image):
        return cv2.GaussianBlur(image, (11, 11), 1.5)
    mx, my = blur(x), blur(y)
    vx, vy = blur(x*x) - mx*mx, blur(y*y) - my*my
    cov = blur(x*y) - mx*my
    const1, const2 = .01**2, .03**2
    scores = ((2*mx*my+const1)*(2*cov+const2))/((mx*mx+my*my+const1)*(vx+vy+const2))
    valid = np.ones(x.shape, bool) if mask is None else cv2.erode(
        mask.astype("uint8"), np.ones((11, 11), "uint8")).astype(bool)
    valid[:5] = valid[-5:] = valid[:, :5] = valid[:, -5:] = False
    if not valid.any():
        raise ValueError("No valid SSIM windows")
    return float(scores[valid].mean(dtype=np.float64))


def scores(a, b, valid=None):
    if a.shape != b.shape:
        raise ValueError("Comparison frames must have identical dimensions")
    differences = []
    for i in range(0, len(a), 60):
        x, y = a[i:i+60], b[i:i+60]
        if valid is not None:
            x, y = x[valid[i:i+60]], y[valid[i:i+60]]
        if x.size:
            differences.append(measure.delta_e(np.clip(x, 0, 1), np.clip(y, 0, 1)).ravel())
    d = np.concatenate(differences)
    return dict(mean_de00=d.mean(), median_de00=np.median(d), p95_de00=np.quantile(d, .95),
                samples=len(d), ssim_lightness=ssim(a, b, valid))


def spectral_chart():
    """Independent radiometric integration of 24 Ohta reflectances under D55."""
    import colour
    import spektrafilm as sf
    shape = colour.SpectralShape(380, 780, 5)
    ohta = colour.SDS_COLOURCHECKERS["ColorChecker N Ohta"]
    surfaces = np.array([sd.copy().align(shape).values for sd in ohta.values()])
    source = colour.SDS_ILLUMINANTS["D55"].copy().align(shape).values
    observer = colour.MSDS_CMFS["CIE 1931 2 Degree Standard Observer"].copy().align(shape).values
    xyz = (surfaces*source) @ observer / (source @ observer[:, 1])
    rgb = colour.XYZ_to_sRGB(xyz, illuminant=colour.CCS_ILLUMINANTS[
        "CIE 1931 2 Degree Standard Observer"]["D55"], apply_cctf_encoding=False)
    params = sf.init_params("kodak_portra_400", "kodak_portra_endura")
    response = np.nan_to_num(10.**params.film.data.log_sensitivity)
    direct = (surfaces*source) @ response / (source @ response)
    # Same two-dimensional bilinear interpolation as the native renderer.
    with np.load(DATA/"profiles/portra.npz") as profile:
        raw = profile["raw"]
    intensity = rgb.sum(axis=1, keepdims=True)
    coordinates = (40+120*rgb[:, :2]/intensity).T
    from scipy.ndimage import map_coordinates
    observed = np.stack([map_coordinates(raw[..., channel], coordinates, order=1)
                         for channel in range(3)], axis=-1)*intensity
    observed /= 3.*raw[80, 80]
    errors = np.log2(np.maximum(1.e-6, observed) / direct)
    # Screen-space difference under the two independently configured print paths.
    params.io.input_color_space = "sRGB"
    params.io.output_cctf_encoding = False
    params.debug.lut_mode = True
    cards = rgb.astype("float32").reshape(4, 6, 3)
    reference = sf.simulate(cards.copy(), params)
    silver = engine.render(cards, Settings(stock=4, paper=True, grain=0., halation=0.),
                           pixel_um=1000., meter_ev=0.)
    diff = measure.delta_e(np.clip(reference, 0, 1), np.clip(silver, 0, 1))
    # Reference input for the independent chart detector.
    board = np.full((400, 600, 3), .006, np.float32)
    for y, x in np.ndindex(4, 6):
        board[y*100+8:y*100+92, x*100+8:x*100+92] = cards[y, x]
    imaging.write(CACHE/"ohta-24.tif", board, "tiff16")
    return dict(chart="N. Ohta 1997, 24 surfaces", lamp="D55", grid_nm=[380, 780, 5],
                patches=list(ohta), out_of_gamut=np.count_nonzero(((rgb < 0) | (rgb > 1)).any(axis=1)),
                peak_nm=params.film.data.wavelengths[response.argmax(axis=0)],
                spectral_error_stops=errors, rms_stops=np.sqrt((errors**2).mean(axis=0)),
                mean_de00=diff.mean(), p95_de00=np.quantile(diff, .95), patch_de00=diff.ravel())


def power_map(field, pitch):
    """Annular energy fractions of the Hann-windowed density residual."""
    h, w = field.shape
    centered = field.astype(float) - field.mean(dtype=float)
    windowed = centered*np.outer(np.hanning(h), np.hanning(w))
    power = abs(np.fft.fft2(windowed))**2
    frequency = np.hypot(np.fft.fftfreq(h)[:, None], np.fft.fftfreq(w)[None, :])*1000/pitch
    steps = np.linspace(0, .5*1000/pitch, 17)
    bins = np.histogram(frequency, weights=power, bins=steps)[0]
    if bins.sum() <= 0:
        raise ValueError("No measurable variation")
    std = centered.std()
    return dict(cycles_per_mm=steps, fraction=bins/bins.sum(), mean_density=field.mean(), sd=std,
                skew=np.mean((centered/std)**3), excess_kurtosis=np.mean((centered/std)**4)-3,
                quantiles=np.percentile(centered, [1, 10, 50, 90, 99]))


def spatial(index):
    stops = np.arange(-6., 10.1, .5)
    wedge = targets.wedge(stops)
    settings = Settings(stock=index, grain=0., halation=0.)
    positive = engine.render(wedge, settings, meter_ev=0., pixel_um=1000.)
    luminance = (positive @ LUMA).ravel()
    grain = engine.render(targets.solid(.18, 512), Settings(stock=index, seed=41),
                          negative="status", meter_ev=0., pixel_um=2.)
    point, _ = targets.point_light()
    halo = engine.render(point, Settings(stock=index, grain=0.), negative="status", meter_ev=0., pixel_um=2.)
    off = engine.render(point, settings, negative="status", meter_ev=0., pixel_um=2.)
    y, x = np.ogrid[-128:129, -128:129]
    r = 2*np.hypot(y, x)
    bins = [6, 15, 30, 60, 90, 120, 150, 180, 220]
    rings = [(halo-off)[(r >= a) & (r < b)].mean(axis=0) for a, b in zip(bins, bins[1:])]
    return dict(wedge_ev=stops, scan_luma=luminance, grad_luma_per_ev=np.gradient(luminance, stops),
                halo_radius_um=bins, halo_mean_delta_density=rings,
                grain=[power_map(channel, 2.) for channel in grain.transpose(2, 0, 1)])


def real_film():
    output = {}
    index = next(i for i, name in enumerate(STOCKS) if "gold 200" in name.lower())
    for number in FRAMES:
        raw = imaging.read(next((ROOT/"digital").glob(f"frame{number}-*.ARW")), max_side=840)
        scan = imaging.read(ROOT/f"positive-{number}.tif", max_side=840)
        aligned = register(raw, scan)
        developed = engine.render(raw, Settings(stock=index, seed=41))
        stats = scores(developed, aligned.scan, aligned.valid)
        stats.update(inliers=aligned.inliers, overlap=aligned.overlap, correlation=aligned.correlation)
        output[str(number)] = stats
        # Identical support in both blind proofs. Alignment is estimated on
        # the raw, never on the film simulation being scored.
        for key, image in [("scan", aligned.scan), ("simulation", developed)]:
            safe = np.where(aligned.valid[..., None], image, .018)
            imaging.write(ROOT/f"registered-{number}-{key}.tif", safe, "tiff16")
    return output


def hdr():
    from scripts.fetch_photos import MANIFEST, digest, fetch
    import OpenImageIO as oiio

    results = {}
    for asset in MANIFEST:
        if not asset["file"].endswith(".exr"):
            continue
        file = fetch(asset, None)
        if digest(file) != asset["sha256"]:
            raise ValueError("HDR digest mismatch")
        source = oiio.ImageInput.open(str(file))
        try:
            photo = source.read_image()[:, :, :3]
            # Preserve extreme lights by taking a peak over each 8x8 area.
            y = photo @ LUMA
            h, w = y.shape
            small = photo.reshape(h//8, 8, w//8, 8, 3).mean(axis=(1, 3))
            peak = y.reshape(h//8, 8, w//8, 8).max(axis=(1, 3))
            levels = np.quantile(y[::3, ::3], [.005, .5, .995])
            del y, photo
        finally:
            source.close()
        small = np.ascontiguousarray(small*asset["gain"], np.float32)
        positive = engine.render(small, Settings(stock=4, grain=0.), meter_ev=0.)
        if not np.isfinite(positive).all():
            raise ValueError("Non-finite HDR response")
        results[file.name] = dict(input_percentiles=levels, raw_peak=peak.max(), gain=asset["gain"],
                                  output_peak=(positive@LUMA).max(),
                                  output_above_white=float(((positive@LUMA) > 1.).mean()))
    return results


def compare_proofs():
    silver = imaging.read(CACHE/("comparison-"+engine.device()+".tif"))
    references = {"spektrafilm": "spektrafilm-portra.tif", "Negs": "negs-out.tif",
                  "GMIC color only": "gmic-portra.png"}
    return {name: scores(silver, imaging.read(CACHE/file)) for name, file in references.items()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--full", action="store_true", help="Include previous CLI outputs, Gold and HDR fixtures")
    parser.add_argument("--out", type=Path, default=Path("validation/quality.json"))
    args = parser.parse_args()
    CACHE.mkdir(exist_ok=True)
    results = dict(backend=engine.device(), chart=spectral_chart(),
                   spatial={STOCKS[i]: spatial(i) for i in (2, 3, 4, 5)})
    print("Chart and spatial analysis finished", flush=True)
    if args.full:
        results["real_film"] = real_film()
        print("Registered pairs measured", flush=True)
        results["hdr"] = hdr()
        print("HDR measurements complete", flush=True)
        results["proofs"] = compare_proofs()
    args.out.write_text(json.dumps(results, indent=2, allow_nan=False,
                                   default=lambda v: np.asarray(v).round(8).tolist())+"\n", "utf-8")
    print(args.out)


if __name__ == "__main__":
    main()
