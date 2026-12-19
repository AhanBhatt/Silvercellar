"""Independent checks for the addressable emulsion and its native projection."""
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace

import numpy as np
import pytest

from silvercellar import darkroom, emulsion, engine
from silvercellar.emulsion import DYE, HALIDE, SILVER, Field, LAYER_UM, profile
from silvercellar.model import GATES, Settings
from silvercellar.stocks import CATALOG


def frame(h=42, w=64):
    y, x = np.mgrid[:h, :w]
    a = np.stack((.01+x/w, .02+y/h, .4+x*y/(h*w)), axis=-1)
    a[:, :w//2] *= .12
    a[:h//5, 2*w//3:] *= 6
    return a.astype("f")


def test_entire_catalog_and_gate_coordinates():
    image = frame()
    for stock, spec in enumerate(CATALOG):
        f = Field(image, Settings(stock=stock), pixel_um=6, backend="cpu")
        rows = f.tile(112, 40, 232, 130)
        assert set(rows["layer"]) == set(range(1 if spec.mono else 3)), spec.name
        assert set(rows["state"]) == {HALIDE, SILVER if spec.mono else DYE}
        assert (rows["density"][rows["state"] == HALIDE] == 0).all()
        assert (rows["density"][rows["state"] != HALIDE] > 0).all()
        for key in rows.dtype.names:
            assert np.isfinite(rows[key]).all(), (spec.name, key)
        assert np.all((0 < rows["probability"]) & (rows["probability"] < 1))
        z = rows["z"] - (f.layers-1-rows["layer"])*LAYER_UM
        assert np.all(np.minimum(z, LAYER_UM-z) > 1.8*rows["rz"])
        assert np.all(rows["rx"] >= rows["ry"])
        assert np.all(rows["ry"] > 0)
    for gate in GATES:
        f = Field(image, Settings(format=gate), backend="cpu")
        h, w = engine.crop(image, f.settings).shape[:2]
        assert (f.width, f.height) == (w*f.pitch, h*f.pitch)
        corner = f.tile(f.width-30, f.height-30, f.width, f.height)
        assert len(corner) and corner["x"].max() < f.width and corner["y"].max() < f.height


def test_identity_reopen_lod_and_eviction(monkeypatch):
    # Span source-window boundaries, then evict and re-read them.
    monkeypatch.setattr(emulsion, "WINDOW_COUNT", 2)
    image = frame(268, 352)
    s = Settings(seed=0xf9231721, exposure=.14, push=.5, diffusion=.3)
    opts = dict(backend="cpu", pixel_um=6.85, meter_ev=-.2)
    f = Field(image, s, **opts)
    box = (766., 756., 930., 920.)
    rows = f.tile(*box)
    assert len(f._windows) == 2
    expected = rows[(rows["cell_x"] % 3 == 0) & (rows["cell_y"] % 3 == 0)]
    np.testing.assert_array_equal(f.tile(*box, stride=3), expected)
    reopened = Field(image.copy(), Settings.load(s.dump()), **opts)
    np.testing.assert_array_equal(reopened.tile(*box), rows)
    overlap = f.tile(792., 728., 940., 894.)
    np.testing.assert_array_equal(rows[(rows["x"] >= 792) & (rows["y"] < 894)],
                                  overlap[(overlap["x"] < 930) & (overlap["y"] >= 756)])
    assert not np.array_equal(Field(image, replace(s, seed=2), **opts).tile(*box), rows)
    for bounds in ((0., 0., 1.e6, 1.e6), (0., 0., np.nan, 1.), (0., 1., 3., 5., 0)):
        with pytest.raises(ValueError):
            f.tile(*bounds)
    assert not len(f.tile(1., 1., 1., 1.))


@pytest.mark.parametrize("stock", [2, 5, 17])
def test_development_coupling_and_depth_calibration(stock):
    image = np.full((40, 64, 3), .18, "f")
    s = Settings(stock=stock, seed=372841)

    def sites(ev, grain=1.):
        film = Field(image, replace(s, exposure=ev, grain=grain), meter_ev=0., backend="cpu")
        return film.tile(360., 460., 880., 980.)

    low, high = sites(-1.), sites(1.)
    for key in ("x", "y", "z", "angle", "seed", "layer", "radius"):
        np.testing.assert_array_equal(low[key], high[key])
    assert np.all(low["exposure"] < high["exposure"])
    direction = -1. if CATALOG[stock].positive else 1.
    assert (high["probability"].mean()-low["probability"].mean())*direction > .02
    assert (high["state"].mean()-low["state"].mean())*direction > .02
    muted = sites(-1., 0.)
    np.testing.assert_array_equal(muted["state"], low["state"])
    assert not muted["density"].any() and not muted["delta"].any()
    for layer in np.unique(low["layer"]):
        group = low[low["layer"] == layer]
        depth = np.floor((group["z"] % LAYER_UM)/2.)
        for band in range(3):
            p = group["probability"][depth == band].astype(float)
            observed = np.count_nonzero(group["state"][depth == band])
            assert abs(observed-p.sum()) < 5.5*np.sqrt((p*(1.-p)).sum())


def test_warped_volume_integrates_to_projected_density():
    f = Field(frame(), Settings(seed=692), backend="cpu", pixel_um=6.)
    rows = f.tile(100, 75, 230, 173)[::17, None]
    step = 2. * LAYER_UM / 16384
    z = rows["z"].astype(float) + step*(np.arange(16384)+.5-8192)
    for u, v in ((0., 0.), (.68, -.35), (-1.05, .03)):
        x = rows["x"].astype(float)+u*rows["radius"].astype(float)
        y = rows["y"].astype(float)+v*rows["radius"].astype(float)
        volume = profile(rows, x, y, z)
        assert np.all(volume >= 0)
        expected = rows["density"][:, 0]*max(0., 1-u*u)*max(0., 1-v*v)
        np.testing.assert_allclose(volume.sum(axis=1)*step, expected, atol=3e-7)


def aperture(rows, f, x, y):
    # Exact two-node Gauss quadrature of the *clipped* projected polynomial.
    # Do not use the native aperture CDF or the inspector's antiderivative.
    weight = np.ones(len(rows))
    r = rows["radius"].astype(float)
    for key, start, shift in (("x", x, 0), ("y", y, 8)):
        offset = (((rows["seed"] >> shift) & 255).astype(float)+.5)/256
        center = f.cell*(rows["cell_"+key].astype(float)+offset)
        a = np.maximum(start*f.pitch-center, -r)
        b = np.minimum((start+1)*f.pitch-center, r)
        mid = .5*(b+a)
        t = (b-a)/np.sqrt(12.)
        weight *= np.maximum(0., b-a)/f.pitch * (1.-((mid+t)**2+(mid-t)**2)/(2.*r*r))
    return weight


@pytest.mark.parametrize("backend", ["cpu", "cuda", "opencl"])
@pytest.mark.parametrize("stock", [2, 5, 17])
def test_sites_reconstruct_native_aperture_and_transmission(stock, backend):
    try:
        engine._load(backend)
    except OSError as exc:
        pytest.skip(str(exc))
    s = Settings(stock=stock, seed=412, push=.6, age=12, temperature=2., cross_process=.2)
    f = Field(frame(), s, backend=backend, pixel_um=6.45)
    # Include the wedge edge and all clouds intersecting a source pixel.
    i, j = 32, 22
    x, y = (i+.5)*f.pitch, (j+.5)*f.pitch
    extent = .5*f.pitch + 2*f.cell
    rows = f.tile(x-extent, y-extent, x+extent, y+extent)
    weight = aperture(rows, f, i, j)
    d, e = f.region(_probe=2)
    c = rows["layer"]
    xx = np.floor(rows["x"]/f.pitch).astype(int)
    yy = np.floor(rows["y"]/f.pitch).astype(int)
    np.testing.assert_allclose(rows["exposure"], e[yy, xx, c], atol=1e-6)
    # A site is developed at its source location. The receiving aperture
    # controls the RMS scale of the integrated density on the scanned image.
    sig = engine._profile(f.stock.profile)["sigma"].reshape(-1, 3)
    grid = np.linspace(-3., 4., 1401)
    q, scale = np.empty(f.layers), np.empty(f.layers)
    for k in range(f.layers):
        mask = c == k
        gain = np.interp(d[yy[mask], xx[mask], k], grid, sig[:, k])
        q[k] = weight[mask] @ (rows["delta"][mask]/gain)
        scale[k] = np.interp(d[j, i, k], grid, sig[:, k])
    if f.layers == 3:
        q += (.28/.96) * np.roll(q, -1)
    expected = d[j, i]+scale*q
    ray = f.ray(x, y, views=False)
    assert set(ray) == {"density", "transmission"}
    np.testing.assert_allclose(ray["density"], expected, atol=2e-6)
    np.testing.assert_allclose(ray["transmission"], 10.**-expected, atol=3e-6)
    for k in range(f.layers):
        isolated = f.region(layer=k)
        np.testing.assert_allclose(isolated[j, i], ray["transmission"][k], atol=2e-6)
    for n in np.flatnonzero((xx == i) & (yy == j)):
        row = rows[n]
        info = f.inspect(row)
        assert info["pixel_density"] == pytest.approx(row["density"]*weight[n], abs=1e-8)
        assert info["pixel_delta"] == pytest.approx(row["delta"]*weight[n], abs=1e-8)
        change = (c[n] == np.arange(f.layers))*row["delta"]*weight[n]
        if f.layers == 3:
            change += (.28/.96)*np.roll(change, -1)*scale/scale[c[n]]
        np.testing.assert_allclose(info["pixel_delta_rgb"], np.broadcast_to(change, 3), atol=1e-7)
        np.testing.assert_allclose(info["transmission_factor"], np.broadcast_to(10.**-change, 3), atol=1e-6)


def test_shared_preparation_and_spatial_scanner_probe(monkeypatch):
    image = frame(89, 132)
    original = image.copy()
    mask = ("Gradient", ((.26, .14), (.78, .46)), .6, .35, .66, .22, False)
    s = Settings(seed=3, flash=.3, hdr_ev=.5, diffusion=.5, exposure=1., bleach=.3, age=5.,
                 halation=1.3, pressure=.1, leaks=.5, protect_skin=.8, scanner="Frontier",
                 temperature=2., storage_c=26., seconds=5., exhaustion=.2, masks=(mask, mask+(True,)),
                 texture=.44, print_mode="Slide projection", hdr_gain=.2)
    opts = dict(meter_ev=-.5, pixel_um=5., backend="cpu")
    expected = engine.render(image, s, **opts, negative="both")
    prepare = darkroom.prepare
    calls = []

    def count(*args):
        calls.append(True)
        return prepare(*args)

    monkeypatch.setattr(darkroom, "prepare", count)
    f = Field(image, s, **opts)
    with ThreadPoolExecutor(2) as pool:
        probe = pool.submit(f.tile, 205., 183., 280., 242.)
        np.testing.assert_array_equal(f.region(negative="both"), expected)
        assert len(probe.result()) > 0
    for j, i in ((0, 0), (49, 70), (88, 131)):
        ray = f.ray((i+.5)*f.pitch, (j+.5)*f.pitch)
        for a, key in zip(expected, ("negative", "positive")):
            np.testing.assert_allclose(ray[key], a[j, i], atol=3e-6)
    assert len(calls) == 1
    np.testing.assert_array_equal(original, image)


def test_scan_inversion_has_no_invented_sites():
    f = Field(frame(), Settings(invert=True), pixel_um=7., backend="cpu")
    assert not len(f.tile(50., 50., 100., 100.))
    d = f.ray(73.5, 80.5)
    np.testing.assert_allclose(d["transmission"], f.image[11, 10], atol=1e-6)
    with pytest.raises(ValueError, match="probe"):
        f.region(_probe=2)


def test_protected_skin_uses_whole_frame_masks_across_crops(monkeypatch):
    from silvercellar import masks
    image = np.random.default_rng(5).uniform(0., .6, (96, 1769, 3)).astype("f")
    image[26:29, 870:876] = (.92, .56, .29)
    f = Field(image, Settings(protect_skin=1.), backend="cpu", pixel_um=6.)
    expected = f.region()
    calls = []
    skin = masks.skin

    def detect(source):
        calls.append(source.shape)
        return skin(source)

    monkeypatch.setattr(masks, "skin", detect)
    f.ray(873.5*6., 27.5*6., views=False)
    assert not calls
    for i in (868, 873, 904):
        crop = f.region(((i+12)/1769, 30/96, 24, 26, 6.))
        np.testing.assert_allclose(crop, expected[17:43, i:i+24], atol=2.e-6)
    assert calls == [image.shape]
