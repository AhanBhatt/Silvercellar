"""Numerical and image regressions for the real Strata surfaces.

Run on the Windows desktop to exercise both backends. Qt's offscreen platform
has no desktop OpenGL context, so only native graphics tests are skipped there.
"""
from __future__ import annotations

import numpy as np
import pytest
from PySide6.QtCore import Qt
from PySide6.QtGui import QImage
from PySide6.QtWidgets import QApplication

from silvercellar import emulsion
from silvercellar.strata_gl import _Scene, create_surface
from silvercellar.strata_gl_cpu import _rays
from silvercellar.strata_space import spin


CENTER = np.array([18000., 12000., 9.])


def grains(count=1):
    g = np.zeros(count, dtype=emulsion.GRAIN)
    g["x"], g["y"], g["z"] = CENTER
    g["rx"], g["ry"], g["rz"] = 1., .75, .55
    g["layer"], g["state"] = 1, emulsion.DYE
    g["angle"], g["seed"], g["rough"] = .2, 1386, .75
    g["radius"], g["density"] = 4., np.log10(2)
    return g


@pytest.fixture(scope="module")
def app():
    return QApplication.instance() or QApplication([])


@pytest.fixture(params=("cpu", "gl"))
def surface(request, app, monkeypatch):
    monkeypatch.setenv("SILVERCELLAR_STRATA", request.param)
    w = create_surface()
    if request.param == "gl" and w.backend == "CPU":
        assert not w.diagnostic, w.diagnostic
        pytest.skip("Desktop OpenGL 3.3 unavailable on " + app.platformName())
    w.setAttribute(Qt.WA_DontShowOnScreen)
    w.resize(101, 101)
    try:
        w.show()
        app.processEvents()
        assert w.backend.startswith("OpenGL · ") if request.param == "gl" else w.backend == "CPU"
        assert not w.diagnostic, w.diagnostic
        yield w
    finally:
        w.close()
        w.deleteLater()
        app.processEvents()


def snapshot(surface):
    image = surface.capture().convertToFormat(QImage.Format_RGBA8888)
    assert not image.isNull() and not surface.diagnostic, surface.diagnostic
    return np.frombuffer(image.constBits(), np.uint8).reshape(image.height(), -1, 4)[:, :, :3].copy()


def pixel(surface):
    rgb = snapshot(surface)
    return rgb[rgb.shape[0] // 2, rgb.shape[1] // 2]


def test_objective_and_lamp_leave_geometry_and_light_unchanged(surface):
    data=grains()
    def render(**kwargs):
        surface.present(data,CENTER,np.eye(3),.05,**kwargs)
        assert surface.pick(50.5,50.5)==0
        return snapshot(surface).astype('f')
    sharp=render()
    assert np.max(np.abs(render(angle=70.)-sharp))>10
    assert render(lamp=1.).mean()>sharp.mean()
    assert render(lamp=-1.).mean()<sharp.mean()
    near=render(aperture=.38,focus=-.42)
    far=render(aperture=.38,focus=5.)
    assert surface.scene.blur_slope==pytest.approx(np.tan(np.arcsin(.38/1.5)))
    assert np.abs(near-sharp).mean()<np.abs(far-sharp).mean()
    assert np.abs(np.diff(far,axis=1)).max()<np.abs(np.diff(near,axis=1)).max()
    np.testing.assert_array_equal(render(),sharp)
    light=render(mode="light")
    np.testing.assert_array_equal(light,render(mode="light",angle=123.,lamp=-2.,aperture=.6,focus=-8.))


def test_ray_picking_visibility_and_buffer_reuse(surface):
    g = grains(3)
    g["layer"] = [0, 1, 2]
    g["z"] = [15., 9., 3.]
    g["state"][2] = emulsion.HALIDE
    cx, cy = surface.width() / 2, surface.height() / 2
    surface.present(g, CENTER, np.eye(3), .05)
    assert surface.scene.grains is g
    assert surface.pick(cx, cy) == 1
    assert surface.pick(cx + 40, cy) == -1
    plain = snapshot(surface)
    surface.present(g, CENTER, np.eye(3), .05, selected=1)
    assert np.any(plain != snapshot(surface))
    surface.present(g, CENTER, np.eye(3), .05, scientific=True)
    assert surface.pick(cx, cy) == 2
    surface.present(g, CENTER, np.eye(3), .05, scientific=True, precursors=False)
    assert surface.pick(cx, cy) == 1
    surface.present(g, CENTER, np.eye(3), .05, clip=(10., 18.))
    assert surface.pick(cx, cy) == 0
    surface.present(g, CENTER, np.eye(3), .05, layer=2)
    assert surface.pick(cx, cy) == -1
    surface.present(g, CENTER, spin(np.pi, 0., 0.), .05)
    assert surface.pick(cx, cy) == 0
    surface.present(g, CENTER, np.eye(3), .05)
    np.testing.assert_array_equal(plain, snapshot(surface))


def test_section_clip_partial_grain_and_separation(surface):
    g = grains(2)
    g["z"], g["layer"] = [9., 3.], [1, 2]
    g["y"][0] += 1.5
    section = spin(-np.pi/2, 0., 0.)
    cx, cy = surface.width() / 2, surface.height() / 2
    surface.present(g, CENTER, section, .25, mode="section", section_um=.4)
    assert surface.pick(cx, cy) == -1
    assert surface.pick(cx, cy - 24) == 1
    assert pixel(surface).max() < 32
    # The center of row zero lies outside this slice. Its front extends into it.
    surface.present(g, CENTER, section, .25, mode="section", section_um=2.6, separation=2.)
    assert surface.pick(cx, cy) == 0
    assert surface.pick(cx, cy - 24) == -1
    assert surface.pick(cx, cy - 32) == 1
    assert pixel(surface).max() > 40


@pytest.mark.parametrize("state", (emulsion.HALIDE, emulsion.SILVER, emulsion.DYE))
def test_camera_and_silhouette_agree_with_pick(surface, state):
    g = grains()
    g["state"] = state
    g["rz"] = .08 if state == emulsion.HALIDE else .6
    surface.present(g, CENTER, spin(-.69, .54, -.13), .025, scientific=True)
    rgb = snapshot(surface)
    # Compare the rendered contour against independent NumPy ray intersections,
    # including tilted plate edges, in logical rather than device pixels.
    h, w = rgb.shape[:2]
    v, u = np.mgrid[:h, :w]
    x = ((u+.5)/w-.5)*surface.width()*.025
    y = ((v+.5)/h-.5)*surface.height()*.025
    _, mass, _ = _rays(surface.scene, np.repeat(g, x.size), x.ravel(), y.ravel())
    geometry = mass.reshape(h, w)>0.
    foreground = rgb.max(2)>32
    assert foreground.sum() > .05*w*h
    assert (foreground ^ geometry).sum() < .025*geometry.sum()


def test_column_attenuation_and_false_color(surface):
    g = grains(2)
    def light(rows, **kwargs):
        surface.present(rows, CENTER, np.eye(3), .025, mode="light", **kwargs)
        return pixel(surface)
    # 0.30103 density transmits half intensity (sRGB 188). Two such
    # exposures transmit one quarter (137). Half a column transmits sqrt(.5).
    np.testing.assert_allclose(light(g[:1]), [255, 188, 255], atol=1.)
    np.testing.assert_allclose(light(g), [255, 137, 255], atol=1.)
    np.testing.assert_allclose(light(g[:1], clip=(9., 12.)), [255, 219, 255], atol=1.)
    np.testing.assert_allclose(light(g[:1], scientific=True), [0, 188, 0], atol=1.)
    silver = grains()
    silver["state"], silver["layer"], silver["z"] = emulsion.SILVER, 0, 3.
    np.testing.assert_allclose(light(silver, mono=True, separation=40.), [188]*3, atol=1.)
    halide = grains()
    halide["state"] = emulsion.HALIDE
    np.testing.assert_array_equal(light(halide, precursors=True), [255]*3)
    assert surface.pick(50.5, 50.5) == -1


def test_large_gate_subcell_position(surface):
    g = grains()
    cell = float(np.float32(3.65))
    g["cell_x"], g["cell_y"], g["seed"] = 64000, 50225, 15165
    x = (64000 + ((15165 & 255)+.5)/256.)*cell
    y = (50225 + ((15165 >> 8)+.5)/256.)*cell
    g["x"], g["y"], g["rx"], g["ry"], g["radius"] = x, y, .022, .022, .022
    # At this pitch, a single float32 gate coordinate can span five pixels.
    surface.present(g, [x, y, 9.], np.eye(3), .003, mode="light", cell=cell)
    code = snapshot(surface)[:, :, 1].astype(float)
    v, u = np.mgrid[:code.shape[0], :code.shape[1]]
    for axis, size in ((v, code.shape[0]), (u, code.shape[1])):
        centroid = np.average(axis+.5, weights=255.-code)
        assert centroid == pytest.approx(size/2, abs=.05)
    assert surface.pick(50.5 + 7, 50.5) == 0
    assert surface.pick(50.5 + 8, 50.5) == -1


def test_nearest_light_hit_uses_warped_extent(surface):
    g = grains(2)
    # Row zero has a larger bounding box but begins behind row one.
    g["rz"] = [1., .25]
    g["rough"], g["z"] = 0., [9.94, 9.]
    for angle in (0., .03):
        surface.present(g, CENTER, spin(angle, 0., 0.), .04, mode="light")
        assert surface.pick(50.5, 50.5) == 1


@pytest.mark.parametrize("angle", (0., .04, .45, 1., 1.3, np.pi/2, 2.2, np.pi))
def test_oblique_transport_against_volume_profile(angle):
    g = grains()
    g["rz"], g["density"] = 1., 1.
    scene = _Scene(g, CENTER, spin(angle, 0., 0.), 1., mode=2)
    _, actual, _ = _rays(scene, g, np.zeros(1), np.zeros(1))
    t = np.linspace(-6., 6., 20001)
    points = CENTER[:, None] + scene.axes[2, :, None]*t
    expected = np.trapezoid(emulsion.profile(g[0], *points), t)
    assert actual[0] == pytest.approx(expected, rel=.006)



def test_fallback_never_blocks_ui_or_builds_up_stale_poses(app, monkeypatch):
    from threading import Event, current_thread, main_thread
    from time import monotonic, sleep
    from silvercellar import strata_gl_cpu

    monkeypatch.setenv("SILVERCELLAR_STRATA", "cpu")
    original = strata_gl_cpu.raster
    calls, paints = [], []
    started, resume = Event(), Event()

    def hold(scene, width, height, *, stop, budget):
        calls.append((scene.pitch, stop, current_thread()))
        if len(calls) == 1:
            started.set()
            assert resume.wait(4.)
        return original(scene, width, height, stop=stop, budget=budget)

    def until(check):
        deadline = monotonic() + 4.
        while monotonic() < deadline:
            app.processEvents()
            if check():
                return
            sleep(.005)
        pytest.fail("Timed out waiting for a software frame")

    monkeypatch.setattr(strata_gl_cpu, "raster", hold)
    widget = create_surface()
    widget.painted.connect(lambda: paints.append(widget.frames.completed))
    widget.setAttribute(Qt.WA_DontShowOnScreen)
    widget.resize(101, 101)
    g = grains()
    try:
        widget.present(g, CENTER, np.eye(3), .01)
        widget.show()
        until(started.is_set)
        for i in range(1, 31):
            widget.present(g, CENTER, np.eye(3), .01+i*.001)
            app.processEvents()
        assert len(calls) == 1
        resume.set()
        until(lambda: paints and paints[-1][0] == widget.revision)
        _, width, _ = widget.frames.key()
        assert [n[0]*width/widget.width() for n in calls] == pytest.approx([.01, .04])
        assert all(thread != main_thread() for _, _, thread in calls)
        widget.hide()
        assert calls[-1][1].is_set() and widget.frames.image is None
        widget.show()
        until(lambda: len(calls) == 3 and widget.frames.future is None)
    finally:
        resume.set()
        widget.close()
        widget.deleteLater()
        app.processEvents()



def test_side_view_and_clipped_corner_of_a_plate(surface):
    g = grains()
    g["state"], g["angle"], g["rz"] = emulsion.HALIDE, 0., .2
    surface.present(g, CENTER, spin(np.pi/2, 0., 0.), .025, scientific=True)
    assert surface.pick(50.5, 50.5) == 0
    assert pixel(surface).max() > 40
    # The projected corner of a hexagonal plate falls outside its
    # inscribed ellipsoid when viewed diagonally.
    surface.present(g, CENTER, spin(0., np.arctan(5.), 0.), .01, scientific=True)
    assert surface.pick(50.5+36, 50.5) == 0
    assert surface.pick(50.5+42, 50.5) == -1
    image = snapshot(surface)
    h, w = image.shape[:2]
    assert image[h//2, int(w*(.5+36/101))].max() > 40


def test_oblique_transport_framebuffer(surface):
    g = grains()
    g["rz"] = 1.
    rotation = spin(1., 0., 0.)
    surface.present(g, CENTER, rotation, .005, mode="light", clip=(8.7, 10.5))
    t = np.linspace(-6., 6., 20001)
    pos = CENTER[:, None] + rotation[2, :, None]*t
    profile = emulsion.profile(g[0], *pos)
    density = np.trapezoid(np.where((pos[2]>=8.7)&(pos[2]<=10.5), profile, 0.), t)
    green = 255.*(1.055*10.**(-density/2.4)-.055)
    np.testing.assert_allclose(pixel(surface), [255, green, 255], atol=2.)


def test_fractional_scaling_covers_every_device_pixel(surface, app):
    # At 150% Qt rounds 103 * 1.5 to 155, whereas Python round gives 154.
    # At 125% the analogous case is a 106 pixel dimension.
    for size in (103, 106):
        surface.resize(size, size)
        surface.present(None, CENTER, np.eye(3), .01, mode="light")
        app.processEvents()
        np.testing.assert_array_equal(snapshot(surface), 255)


def test_narrow_viewport_keeps_film_y_at_fractional_dpi(surface, app):
    surface.resize(27, 333)
    g = grains()
    g["y"], g["radius"] = CENTER[1]+1.2, .07
    surface.present(g, CENTER, np.eye(3), .01, mode="light")
    app.processEvents()
    transmission = snapshot(surface)[:, :, 1]
    y = np.arange(transmission.shape[0])+.5
    center = np.average(y, weights=(255.-transmission).sum(axis=1))
    expected = (.5+(float(g["y"][0])-CENTER[1])/(.01*surface.height()))*len(y)
    assert center == pytest.approx(expected, abs=.1)


def test_edge_on_padded_sites_cannot_hide_the_inspected_volume(surface):
    # The second center is between the eye and the first, but belongs to
    # a padded part of the cache well outside the navigator prism.
    g = grains(2)
    g["seed"], g["rough"], g["rz"] = 0, 0., 1.
    g["cell_x"], g["cell_y"] = 6000, [4000, 4006]
    g["x"], g["y"] = CENTER[0], [CENTER[1], CENTER[1]+18.]
    center = CENTER + [3./512., 3./512., 0.]
    section = spin(-np.pi/2, 0., 0.)
    for mode in ("grains", "section", "light"):
        surface.present(g, center, section, .01, mode=mode, cell=3., section_um=100.)
        assert surface.pick(50.5, 50.5) == 0
        reference = snapshot(surface)
        surface.present(g[:1], center, section, .01, mode=mode, cell=3., section_um=100.)
        np.testing.assert_array_equal(snapshot(surface), reference)
        # Raw diagnostic records have no physical lattice or cache padding.
        surface.present(g, CENTER, section, .01, mode=mode, section_um=100.)
        assert surface.pick(50.5, 50.5) == 1


def test_light_integrates_the_part_of_a_cloud_inside_the_prism(surface):
    from silvercellar.strata_space import reach
    g = grains()
    g["seed"], g["rough"], g["rz"] = 0, 0., 1.
    g["cell_x"], g["cell_y"] = 6000, 4003
    center = CENTER + [3./512., 3./512., 0.]
    surface.present(g, center, spin(-np.pi/2, 0., 0.), .01, mode="light", cell=3.)
    limit = reach(surface.scene, .01, surface.width(), surface.height())
    # The central ray runs from y = limit to the far cloud boundary y = 5.
    u = (limit-9.)/4.
    mass = .75*4.*(u-u**3/3.+2./3.)
    green = 255.*(1.055*2.**(-mass/2.4)-.055)
    np.testing.assert_allclose(pixel(surface), [255, green, 255], atol=2.)


def test_fallback_discards_a_late_frame_from_a_hidden_layer(app, monkeypatch):
    from threading import Event
    from time import monotonic, sleep
    from silvercellar import strata_gl_cpu

    monkeypatch.setenv("SILVERCELLAR_STRATA", "cpu")
    original = strata_gl_cpu.raster
    started, resume = Event(), Event()
    painted = []

    def delay(scene, width, height, **kwargs):
        image = original(scene, width, height, **kwargs)
        if scene.layer == 1:
            started.set()
            assert resume.wait(4.)
        return image

    def until(check):
        end = monotonic()+4.
        while monotonic()<end:
            app.processEvents()
            if check():
                return
            sleep(.005)
        pytest.fail("Timed out waiting for layer change")

    monkeypatch.setattr(strata_gl_cpu, "raster", delay)
    w = create_surface()
    w.setAttribute(Qt.WA_DontShowOnScreen)
    w.resize(48, 48)
    w.painted.connect(lambda: painted.append(w.frames.completed))
    g = grains()
    try:
        w.present(g, CENTER, np.eye(3), .05, layer=1)
        w.show()
        until(started.is_set)
        w.present(g, CENTER, np.eye(3), .05, layer=2)
        app.processEvents()
        resume.set()
        until(lambda: painted and painted[-1][0] == w.revision)
        assert all(frame[0] == w.revision for frame in painted)
        assert w.pick(24, 24) == -1
        assert pixel(w).max() < 32
    finally:
        resume.set()
        w.close()
        w.deleteLater()
        app.processEvents()
