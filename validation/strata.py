"""Strata metrology. Run from the repository root with python -m validation.strata."""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event

import numpy as np

from silvercellar import emulsion, engine
from silvercellar.model import DATA, GATES, Settings, STOCKS
from . import measure, targets


def ramp(width, height):
    """Linear RGB, hard vertical edge, continuous wedge and two flat fields."""
    x = np.linspace(-6, 4, width)
    values = .18 * np.exp2(x)
    values[:width // 4] = .001
    values[width // 2:] *= 4
    values[3 * width // 4:] = 2.5
    return np.broadcast_to(values[None, :, None] * [.94, 1., 1.14],
                           (height, width, 3)).astype(np.float32, order="C")


def quantiles(a):
    return np.quantile(a, [.05, .5, .95])


def integrate_z(rows):
    """Midpoint quadrature through the physical volume at five ray offsets."""
    offsets = np.array([[0, 0], [.13, -.51], [-.87, .6], [.49, .99], [1.01, 0]])
    x = rows["x"][:, None] + rows["radius"][:, None] * offsets[:, 0]
    y = rows["y"][:, None] + rows["radius"][:, None] * offsets[:, 1]
    n = 1024
    dz = 5. * rows["rz"].astype(float) / n
    z = rows["z"][:, None] + dz[:, None] * (np.arange(n) + .5 - n/2)
    volume = emulsion.profile(rows[:, None, None], x[..., None], y[..., None], z[:, None])
    integral = volume.sum(axis=-1) * dz[:, None]
    expected = rows["density"][:, None] * np.maximum(1 - offsets**2, 0).prod(axis=1)
    return dict(rays=int(integral.size), max_abs_D=np.max(np.abs(integral - expected)),
                min_D_per_um=volume.min(), inactive_peak=volume[rows["state"] == 0].max())


def census(stock, ev, backend):
    """Per-layer population and conditional development calibration by depth."""
    field = emulsion.Field(targets.solid(.18, 96), Settings(stock=stock, exposure=ev,
                           seed=4812), meter_ev=0., backend=backend)
    x, y = field.width/2, field.height/2
    rows = field.tile(x-190, y-190, x+190, y+190)
    layers, rays = [], []
    for c in range(field.layers):
        layer = rows[rows["layer"] == c]
        active = layer["state"] != 0
        for mask in (active, ~active):
            sub = layer[mask]
            rays.append(sub[np.linspace(0, len(sub)-1, 48//field.layers, dtype=int)])
        depth = layer["z"] - (field.layers - 1 - c) * emulsion.LAYER_UM
        if (depth < 0).any() or (depth >= emulsion.LAYER_UM).any():
            raise ValueError("Site center escaped the physical layer")
        thirds = []
        for i in range(3):
            group = (depth >= 2*i) & (depth < 2*i+2)
            p = layer["probability"][group].astype(float)
            if not len(p) or (p <= 0).any() or (p >= 1).any():
                raise ValueError("Empty depth bin or invalid site probability")
            # This checks marginal calibration under the assumed independent-site law.
            events = int(active[group].sum())
            thirds.append(dict(n=int(len(p)), expected=p.mean(), observed=events/len(p),
                               z_score=(events - p.sum()) / np.sqrt((p*(1-p)).sum())))
        layers.append(dict(layer=c, n=len(layer), developed=int(active.sum()),
                           exposure_log10=quantiles(layer["exposure"]),
                           center_z_um=quantiles(layer["z"]),
                           active_diameter_um=quantiles(2*layer["rx"][active]),
                           precursor_diameter_um=quantiles(2*layer["rx"][~active]),
                           precursor_thickness_um=quantiles(2*layer["rz"][~active]),
                           orientation_resultant=abs(np.exp(2j*layer["angle"].astype(float)).mean()),
                           support_radius_um=quantiles(layer["radius"]),
                           delta_D=quantiles(layer["delta"]),
                           depth_bins=thirds))
    return dict(stock=STOCKS[stock], stops=ev, cell_um=field.cell, layers=layers,
                z_integral=integrate_z(np.concatenate(rays)))


def weights(centers, radii, edges):
    """Mean of a unit-height quadratic footprint over each aperture interval.

    Use two-point Gauss quadrature, exact for these polynomials after clipping
    each interval to its support. Independent of the renderer's CDF and hashes.
    """
    lo = np.maximum(edges[:-1], centers[:, None] - radii[:, None])
    hi = np.minimum(edges[1:], centers[:, None] + radii[:, None])
    width = np.maximum(0, hi - lo)
    center = .5*(lo + hi) - centers[:, None]
    shift = width / np.sqrt(12.)
    avg = 1 - ((center - shift)**2 + (center + shift)**2) / (2*radii[:, None]**2)
    return width * avg / np.diff(edges)


def centers(rows, cell):
    """Recover the exact subcell offsets independently of packed draw coordinates."""
    x = cell*(rows["cell_x"] + ((rows["seed"] & 255) + .5)/256)
    y = cell*(rows["cell_y"] + ((rows["seed"] >> 8 & 255) + .5)/256)
    return x, y


def reconstruct(field, region, base):
    """Project the *actual records* in a window onto the smooth layer image.

    Reweight each site's signed density from the local response at its center
    to the local response at the aperture, then include layer coupling.
    """
    cx, cy, w, h, pitch = region
    x = cx * field.width + (np.arange(w+1) - .5*w) * pitch
    y = cy * field.height + (np.arange(h+1) - .5*h) * pitch
    guard = 2 * field.cell
    sites = field.tile(x[0]-guard, y[0]-guard, x[-1]+guard, y[-1]+guard)
    # Re-sample the native film image at source pitch, before grain. This also
    # allows a site straddling a sharp edge to keep its original amplitude.
    ix = np.floor(sites["x"] / np.float32(field.pitch)).astype(int)
    iy = np.floor(sites["y"] / np.float32(field.pitch)).astype(int)
    # Extend the nearest exposure at the film boundary, including any sites
    # centered just outside the frame whose support intersects the aperture.
    ix = np.clip(ix, 0, round(field.width/field.pitch)-1)
    iy = np.clip(iy, 0, round(field.height/field.pitch)-1)
    x0, y0 = ix.min(), iy.min()
    sw, sh = int(np.ptp(ix))+1, int(np.ptp(iy))+1
    src, _ = field.region(((x0 + .5*sw) * field.pitch/field.width,
                           (y0 + .5*sh) * field.pitch/field.height, sw, sh, field.pitch), _probe=2)
    grid = np.linspace(-3, 4, 1401)
    table = engine._profile(field.stock.profile)["sigma"].reshape(-1, 3)
    normalized = np.zeros((2, h, w, field.layers))
    gain = np.empty((h, w, field.layers))
    for c in range(field.layers):
        which = sites["layer"] == c
        layer = sites[which]
        local = np.interp(src[iy[which]-y0, ix[which]-x0, c], grid, table[:, c])
        if not np.all(local > 0):
            raise ValueError("Cannot infer the residual of a zero-sigma site")
        gain[..., c] = np.interp(base[..., c], grid, table[:, c])
        coeff = layer["delta"] / local
        # Test both the unrounded cell offsets retained in each site and
        # the absolute float32 centers transferred to the 3-D viewer.
        x_exact, y_exact = centers(layer, field.cell)
        r = layer["radius"].astype(float)
        for j, (xc, yc) in enumerate(((x_exact, y_exact), (layer["x"], layer["y"]))):
            wx = weights(xc.astype(float), r, x)
            wy = weights(yc.astype(float), r, y)
            normalized[j, ..., c] = np.einsum("ni,nj,n->ij", wy, wx, coeff)
    if field.layers == 3:
        normalized += (.28/.96) * np.roll(normalized, -1, axis=-1)
    return base[..., :field.layers] + normalized*gain, len(sites)


def projection(stock, pitch, backend, *, edge=False, fmt="8mm", center=(.5, .5)):
    image = ramp(480, 320) if edge else targets.solid(.18, 96)
    s = Settings(stock=stock, format=fmt, seed=8601, push=.5, grain=.86)
    field = emulsion.Field(image, s, meter_ev=0., backend=backend)
    window = (*center, 16, 12, pitch)
    smooth, _ = field.region(window, _probe=2)
    actual = field.region(window, _probe=3)[..., :field.layers]
    (predicted, rounded), count = reconstruct(field, window, smooth)
    trans = np.stack([field.region(window, layer=c)[..., 0] for c in range(field.layers)], -1)
    residual = actual - smooth[..., :field.layers]
    return dict(stock=STOCKS[stock], gate=fmt, input="edge" if edge else "grey", center=center,
                aperture_um=pitch, sites=count, rmse_D=np.mean((predicted-actual)**2)**.5,
                rounded_center_max_abs_D=np.max(np.abs(rounded-actual)),
                max_abs_D=np.max(np.abs(predicted-actual)), residual_rms_D=np.mean(residual**2)**.5,
                max_abs_transmission=np.max(np.abs(trans - np.power(10., -predicted))),
                min_D=actual.min(), max_D=actual.max(), peak_transmission=trans.max())


def spectrum(a, pitch, bins=16):
    """Area-normalized radial periodogram, D² per (cycle/mm)²."""
    a = a.astype(float)
    h, w = a.shape
    window = np.outer(np.hanning(h), np.hanning(w))
    centered = a - np.average(a, weights=window)
    u = np.fft.fftfreq(w, d=pitch/1000.)
    v = np.fft.fftfreq(h, d=pitch/1000.)
    freq = np.hypot(u[None, :], v[:, None])
    power = np.abs(np.fft.fft2(window*centered))**2 / ((h*w)*np.sum(window**2))
    limits = np.linspace(0, 500/pitch, bins+1)
    counts = np.histogram(freq, limits)[0]
    shells = np.histogram(freq, limits, weights=power)[0]
    if (counts == 0).any():
        raise ValueError("Frequency bins too fine for test window")
    return dict(edges_cy_mm=limits, density=shells / (counts * u[1]*v[1]),
                outside_disc_D2=power[freq > limits[-1]].sum(),
                disc_D2=shells.sum(), windowed_variance_D2=np.average(centered**2, weights=window**2))


def power_test(stock, backend):
    """Projected density vs integrated transmitted light across resolutions."""
    field = emulsion.Field(targets.solid(.18, 96), Settings(stock=stock, seed=9901),
                           backend=backend, meter_ev=0.)
    report = []
    for pitch in (1., 2., 4., 8.):
        n = int(512/pitch)
        layer = 0 if field.layers == 1 else 1
        d = field.region((.5, .5, n, n, pitch), _probe=3)[..., layer].astype(float)
        noise = (d - d.mean()) / d.std()
        result = dict(aperture_um=pitch, n=n*n, mean_D=d.mean(), sd_D=d.std(),
                      skew=(noise**3).mean(), excess_kurtosis=(noise**4).mean()-3,
                      quantiles_D=quantiles(d), psd=spectrum(d, pitch))
        if pitch == 1:
            ref = d
        else:
            def pool(a):
                return a.reshape(n, int(pitch), n, int(pitch)).mean(axis=(1, 3))
            result["mean_density_error_D"] = np.max(np.abs(pool(ref)-d))
            result["transmission_gap_D"] = (d + np.log10(pool(10.**-ref))).mean()
        report.append(result)
    return dict(stock=STOCKS[stock], layer=layer, resolutions=report)


def sweep(backend):
    """Test site identity and format-dependent coordinate precision across the library."""
    data = ramp(160, 128)
    rows = []
    for i, name in enumerate(STOCKS):
        gate = tuple(GATES)[i % len(GATES)]
        s = Settings(stock=i, format=gate, seed=6219+i)
        f = emulsion.Field(data, s, backend=backend)
        x, y = f.width*.873, f.height*.937
        tile = f.tile(x-32, y-32, x+32, y+32)
        second = emulsion.Field(data, Settings.load(s.dump()), backend=backend)
        halo = second.tile(x-64, y-64, x+64, y+64)
        xx, yy = centers(halo, f.cell)
        inside = halo[(xx >= x-32) & (xx < x+32) & (yy >= y-32) & (yy < y+32)]
        keys = ["layer", "cell_x", "cell_y"]
        a, b = (np.sort(z, order=keys) for z in (tile, inside))
        if not len(a) or len(np.unique(a[keys])) != len(a) or len(a) != len(b):
            raise ValueError(f"Missing or repeated identities on {name}")
        for k in ("cell_x", "cell_y", "layer", "state", "seed", "x", "y", "z"):
            if not np.array_equal(a[k], b[k]):
                raise ValueError(f"{k} drifted across tile and recipe reload on {name}")
        rows.append(dict(stock=name, gate=gate, n=len(a), developed=int((a["state"] > 0).sum()),
                         max_delta_shift_D=np.max(np.abs(a["delta"] - b["delta"]))))
    return rows


def fuji_proxy(stock):
    """Keep the v2.1.0 C200 / PRO 400H comparison reproducible.

    Both profiles already draw on the published granularity via the upstream
    data. These numbers are diagnostics and cannot serve as held-out evidence.
    """
    def green(level):
        return float(measure.density(targets.solid(level, 3), stock, 10)[1, 1, 1])

    dmin = green(0)
    target = dmin + 1.
    low, high = -8., 8.
    if not (green(.18 * 2**low) < target < green(.18 * 2**high)):
        raise ValueError("Unreachable green density")
    for _ in range(18):
        mid = (low + high) / 2
        if green(.18 * 2**mid) < target:
            low = mid
        else:
            high = mid
    samples = []
    for seed in (200, 201, 202):
        density = measure.density(targets.solid(.18 * 2**mid, 768), stock, 1.5, grain=1., seed=seed)
        samples.append(targets.aperture_densities(density))
    samples = np.stack(samples)
    return dict(stock=STOCKS[stock], aperture_diameter_um=48, manufacturer=4, green_min_D=dmin,
                stops=mid, mean_D=samples.mean(axis=(0, 1)), n=len(samples)*samples.shape[1],
                status_m_rms=1000*samples.reshape(-1, 3).std(axis=0, ddof=1),
                status_m_rms_by_seed=1000*samples.std(axis=1, ddof=1))


def disc_density(transmission, pitch):
    """Integrate 48 µm discs with the same 256² coverage grid at each pitch."""
    if not 0 < pitch <= 48:
        raise ValueError("Invalid aperture pitch")
    side = round(48/pitch)
    h, w = transmission.shape
    if side * pitch != 48 or 256 % side or h % side or w % side:
        raise ValueError("Aperture diameter must cover whole pixels and subpixels")
    grid = np.arange(256) - 127.5
    disc = np.hypot(grid[:, None], grid[None, :]) <= 128
    weights = disc.reshape(side, 256//side, side, 256//side).mean(axis=(1, 3))
    weights /= weights.sum()
    blocks = transmission.reshape(h//side, side, w//side, side)
    mean = np.einsum("iajb,ab->ij", blocks, weights)
    if np.any(mean <= 0) or not np.isfinite(mean).all():
        raise ValueError("Invalid aperture transmission")
    return -np.log10(mean).ravel()


def plate_transmission(stock, signal, level, n, pitch, seed=None):
    """One uniform exposure in either a simulated status band or D65 luminance."""
    visual = signal == "D65_Y"
    settings = Settings(stock=stock, grain=float(seed is not None), seed=1 if seed is None else seed)
    data = engine.render(targets.solid(level, n), settings, meter_ev=0., backend="cpu",
                         pixel_um=pitch, negative=True if visual else "status")
    if visual:
        # Uninverted linear D65 transmission, before the positive or slide view.
        return data @ [.2126, .7152, .0722]
    return 10.**-data[..., "RGB".index(signal)].astype(float)


def exposure_for_density(stock, signal):
    """Grain off. Target +1 D above minimum on negatives, gross 1 D on slides."""
    def density(level):
        return float(-np.log10(plate_transmission(stock, signal, level, 3, 10.)[1, 1]))

    reversal = engine.CATALOG[stock].positive
    target = 1. if reversal else density(0.) + 1.
    # Endpoints ordered by increasing density, including descending slide curves.
    lo, hi = (8., -8.) if reversal else (-8., 8.)
    if not density(.18*2**lo) < target < density(.18*2**hi):
        raise ValueError("Aperture target outside the film response")
    for _ in range(20):
        ev = (lo+hi)/2
        actual = density(.18*2**ev)
        if actual < target:
            lo = ev
        else:
            hi = ev
    if abs(target-actual) > .001:
        raise ValueError("Density solve failed")
    return ev, target


def sampling_summary(samples):
    """Bootstrap entire independently seeded fields to preserve spatial structure."""
    n = len(samples)
    means = samples.mean(axis=1)
    centered = ((samples-means[:, None])**2).sum(axis=1)
    idx = np.random.default_rng(71153).integers(n, size=(10000, n))
    resampled = means[idx]
    # Pooled sum of squares = within-field SS + between-field SS.
    ss = centered[idx].sum(axis=1) + samples.shape[1]*np.sum(
        (resampled-resampled.mean(axis=1, keepdims=True))**2, axis=1)
    pooled = 1000*np.sqrt(ss/(samples.size-1))
    return dict(discs=samples.size, mean_D=samples.mean(), rms=1000*samples.std(ddof=1),
                rms_by_seed=1000*samples.std(axis=1, ddof=1),
                seed_percentiles_025_975=np.quantile(pooled, [.025, .975]))


def plate_samples(stock, signal, ev, pitch, seeds):
    """One 576 × 576 µm field per seed, disjoint 48 µm apertures."""
    return np.stack([disc_density(plate_transmission(
        stock, signal, .18*2**ev, round(576/pitch), pitch, seed), pitch) for seed in seeds])


def rms_sensitivity(stock):
    """Keep acquisition settings independent of the manufacturer's RMS value."""
    reversal = engine.CATALOG[stock].positive
    principal = "D65_Y" if reversal else "G"
    seeds = list(range(401, 413))
    report = dict(stock=STOCKS[stock], primary=principal, seeds=seeds,
                  status="A" if reversal else "M", density_basis="gross" if reversal else "above_minimum",
                  diameter_um=48, field_side_um=576, at_1p5_um={}, paired_pitch=[])
    for signal in (("D65_Y", "G") if reversal else ("G", "R", "B", "D65_Y")):
        ev, target = exposure_for_density(stock, signal)

        discs = plate_samples(stock, signal, ev, 1.5, seeds)
        report["at_1p5_um"][signal] = dict(stops=ev, target_D=target, **sampling_summary(discs))
        if signal == principal:
            # The same three realizations at every pitch isolate aperture discretization.
            for pitch in (3., 1.5, .75):
                group = discs[:3] if pitch == 1.5 else plate_samples(stock, signal, ev, pitch, seeds[:3])
                report["paired_pitch"].append(dict(pitch_um=pitch, seeds=seeds[:3],
                                                   rms=1000*group.std(ddof=1)))
    return report


def granularity_checks():
    # Sources and processing conditions in docs/STRATA_SCIENCE.md. Never pass
    # the published RMS to the renderer, exposure solve or measurement operator.
    out = []
    for key, reference, independent in (("c200", 4, False), ("400h", 4, False),
                                        ("velvia100", 8, True), ("e100", 8, True)):
        stock = next(i for i, item in enumerate(engine.CATALOG) if item.key == key)
        item = rms_sensitivity(stock)
        item.update(manufacturer=reference, rms_held_out=independent)
        out.append(item)
    return out


def holdouts():
    """Re-render all relevant film-only chart readings using the CPU path."""
    readings = {}
    for stock, key in measure.NAMES.items():
        item = dict(wedge=measure.sensitometry(stock))
        if stock != 5:
            item["mtf"] = measure.mtf(stock)
        if stock in (2, 3):
            item["rms"] = measure.rms(stock)
        readings[key] = item
    return readings


def neutral_scan(field, smooth, projected):
    """Independent float64 scan for the three fixed export recipes below."""
    projected = projected.astype(float)
    profile = engine._profile(field.stock.profile)
    if field.stock.mono:
        status = projected + profile["status"][0]
    else:
        residual = projected - smooth
        common = residual @ [.28, .58, .14]
        scan = smooth + common[..., None] + (residual - common[..., None]) * [.4, .4, .21]
        # Trilinear Status M / paper interpolation in density space.
        cube = profile["paper" if field.settings.paper else "status"].reshape(53, 53, 53, 3)
        coord = np.clip((scan+.15)*20, 0., 51.99999)
        index = coord.astype(int)
        frac = coord-index
        status = np.zeros_like(smooth, dtype=float)
        for corner in np.ndindex(2, 2, 2):
            weight = np.prod(np.where(corner, frac, 1-frac), axis=-1)
            status += weight[..., None]*cube[tuple(np.moveaxis(index+corner, -1, 0))]
        if field.settings.paper:
            # This fixture's 25 µm pitch is beyond the enlarger blur cutoff.
            return status
    linear = .215 * 10.**(profile["gamma"]*(status-profile["mid"]))
    return .0011 + linear/(1 + .925*linear)


def from_sites(field, pixels, x, y, n=8):
    """Predict a saved TIFF crop using sites, pre-grain density and scan tables."""
    h, w = pixels.shape[:2]
    window = ((x+n/2)/w, (y+n/2)/h, n, n, field.pitch)
    smooth, _ = field.region(window, _probe=2)
    (predicted, _), count = reconstruct(field, window, smooth)
    crop = pixels[y:y+n, x:x+n]
    error = np.abs(neutral_scan(field, smooth, predicted)-crop)
    control = np.abs(neutral_scan(field, smooth, smooth[..., :field.layers])-crop)
    return dict(x=x, y=y, pixels=n*n, sites=count, mae=error.mean(), max_abs=error.max(),
                without_sites_mae=control.mean())


def exports():
    """Exercise the actual offline export queue worker, including disk I/O."""
    from silvercellar import imaging, workers
    import tifffile

    results = []
    with TemporaryDirectory() as tmp:
        target = Path(tmp) / "wedge.tif"
        imaging.write(target, ramp(480, 320), "tiff32")
        for source, settings in (
            (target, Settings(stock=2, format="8mm", seed=581, push=.5)),
            (DATA / "demos" / "Hansaplatz.jpg", Settings(stock=5, format="16mm", seed=291)),
            (DATA / "demos" / "Urban Street 02.jpg",
             Settings(stock=4, format="35mm", seed=177, paper=True, exposure=-.3)),
        ):
            job = dict(path=str(source), kind="tiff32", edits=settings.dump(), strip=True, dest=tmp)
            state, path = workers.export_job(lambda *args: None, Event(), job, Event())
            if state != "done":
                raise RuntimeError("Export failed")
            pixels = tifffile.imread(path)
            image = imaging.read(source)
            field = emulsion.Field(image, settings)
            h, w, _ = image.shape
            if pixels.shape != image.shape or pixels.dtype != np.float32:
                raise ValueError("Unexpected export format")
            patches, rays = [], []
            size = 64
            for x, y in ((0, 0), (w//2-size//2, h//2-size//2), (w-size, h-size)):
                region = ((x+size/2)/w, (y+size/2)/h, size, size, field.pitch)
                sampled = field.region(region)
                err = np.abs(sampled - pixels[y:y+size, x:x+size])
                patches.append(dict(x=x, y=y, pixels=size*size, mae=err.mean(), max_abs=err.max()))
            for x, y in ((0, 0), (w//2, h//2), (w-1, h-1)):
                ray = field.ray((x+.5)*field.pitch, (y+.5)*field.pitch)
                rays.append(dict(x=x, y=y, density=ray["density"], transmission=ray["transmission"],
                                 max_abs=np.abs(ray["positive"]-pixels[y, x]).max()))
            # Synthetic TIFF metadata includes creation time. Hash the decoded
            # little-endian float32 RGB samples so reruns have stable evidence.
            if source == target:
                rgb = image.astype("<f4", copy=False).tobytes()
                digest = dict(linear_rgb_sha256=hashlib.sha256(rgb).hexdigest())
            else:
                digest = dict(source_sha256=hashlib.sha256(source.read_bytes()).hexdigest())
            results.append(dict(source=source.name, stock=STOCKS[settings.stock], gate=settings.format,
                                **digest,
                                size=[w, h], pitch_um=field.pitch, patches=patches, rays=rays,
                                from_sites=[from_sites(field, pixels, x, y)
                                            for x, y in ((0, 0), (w//2-4, h//2-4), (w-8, h-8))]))
    return results


def fingerprint():
    manifest = measure.fingerprint()
    root = Path(__file__).resolve().parent.parent
    for path in [Path(__file__), root/"scripts/bake_stocks.py", root/"scripts/stock_sources.json",
                 *(root / "silvercellar" / f"{p}.py"
                                 for p in ("emulsion", "workers", "imaging", "catalog"))]:
        manifest[path.relative_to(root).as_posix()] = hashlib.sha256(
            path.read_bytes().replace(b"\r\n", b"\n")).hexdigest()
    return hashlib.sha256(json.dumps(manifest, sort_keys=True).encode()).hexdigest()


def run(backend):
    return dict(
        source_fingerprint=fingerprint(), numpy=np.__version__,
        backend=backend, export_preference=engine.device(), chart_backend="cpu",
        library=sweep(backend),
        census=[census(i, ev, backend) for i in (2, 3, 5, 17) for ev in (-3, 0, 3)],
        projection=[projection(i, p, backend, edge=edge)
                    for i in (2, 3, 5, 17) for p in (.15, 2., 10.) for edge in (False, True)],
        profiles=[projection(i, 2., backend, edge=True, center=(x, .5))
                  for i in (2, 3, 4, 5, 17) for x in (.1, .38, .65, .85)],
        gates=[projection(2, .5, backend, fmt=g, center=(.922, .835)) for g in GATES],
        spectrum=[power_test(i, backend) for i in (2, 3, 5)],
        chart=holdouts(), fuji_proxy=[fuji_proxy(i) for i in (14, 15)],
        granularity_checks=granularity_checks(), exports=exports())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--backend", choices=("cpu", "cuda", "opencl"), default="cpu")
    parser.add_argument("--out", type=Path, default=Path(__file__).with_suffix(".json"))
    args = parser.parse_args()
    result = run(args.backend)
    args.out.write_text(json.dumps(result, allow_nan=False, indent=2,
                                    default=lambda v: v.tolist()) + "\n", encoding="utf-8")
    print(f"Wrote {args.out}")


if __name__ == "__main__":
    main()
