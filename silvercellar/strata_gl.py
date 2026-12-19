"""Native interactive Strata microscope. The GPU consumes the emulsion record ABI directly."""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import ctypes as C
from dataclasses import dataclass, replace
from functools import lru_cache
import math
import os
import threading

import numpy as np
from PySide6.QtCore import QObject, QEvent, QRectF, QTimer, Signal
from PySide6.QtGui import QColor, QGuiApplication, QPainter, QSurfaceFormat
from PySide6.QtWidgets import QWidget

from .emulsion import GRAIN

LIGHT_ANGLE = 229.54
BLUR_CAP = 15.  # logical display pixels


@dataclass(frozen=True, slots=True)
class _Scene:
    grains: np.ndarray
    center: np.ndarray
    axes: np.ndarray
    pitch: float
    mode: int = 0
    scientific: bool = False
    gap: float = 0.
    clip: tuple[float, float] = (0., 100.)
    layer: int = -1
    selected: int = -1
    mono: bool = False
    slab: float = 4.
    halide: bool = False
    cell: float = 0.
    pixel_height: float = 0.  # CPU only, after Qt rounds the two axes separately
    span: float = 0.  # Half-width of the navigator prism. Zero disables clipping.
    angle: float = LIGHT_ANGLE
    lamp: float = 0.  # EV of the illustrative lamp, independent of film exposure
    aperture: float = 0.  # objective numerical aperture
    focus: float = 0.  # distance from the target along the viewing axis in µm
    logical_pitch: float = 0.  # retained for the software raster's blur cap

    @property
    def azimuth(self):
        return math.radians(self.angle-LIGHT_ANGLE)

    @property
    def blur_slope(self):
        # NA = n sin(theta). The geometric blur radius at the object
        # plane is abs(depth-focus)*tan(theta). Gelatin index is estimated.
        return math.tan(math.asin(self.aperture/1.5)) if self.mode!=2 else 0.


_EMPTY = np.empty(0, dtype=GRAIN)
_MODES = {"grains": 0, "section": 1, "light": 2}


_cpu_pool = ThreadPoolExecutor(2, thread_name_prefix="strata-raster")


def _pixels(widget):
    # Match Qt's qRound for the backing store. Python rounds .5 to even and
    # can leave the outer row and column unpainted at 125% or 150% scaling.
    size = widget.size() * widget.devicePixelRatioF()
    return max(1, size.width()), max(1, size.height())


class _Frames(QObject):
    """One raster in progress. The widget owns the most recent camera state.

    The worker receives only immutable input, dimensions and a cancellation
    flag. Qt timers poll the result on the GUI thread. There is no worker
    callback into Qt after a widget has been destroyed.
    """
    image = None
    completed = None
    future = None
    fresh = False
    quick = False

    def __init__(self, owner):
        super().__init__(owner)
        self.poll = QTimer(self)
        self.poll.setInterval(8)
        self.poll.timeout.connect(self.finish)
        self.stop = threading.Event()
        owner.installEventFilter(self)
        owner.destroyed.connect(self.stop.set)

    def eventFilter(self, watched, event):
        if event.type() == QEvent.Hide:
            self.invalidate()
            self.poll.stop()
        return False

    def invalidate(self):
        # A worker can already have returned an image when the UI switches
        # records. The completion callback also checks this cancellation flag.
        self.stop.set()
        self.image = self.completed = None
        self.fresh = False

    def key(self):
        w = self.parent()
        return w.revision, *_pixels(w)

    def camera(self, width, height):
        w = self.parent()
        return replace(w.projection(), logical_pitch=w.scene.pitch,pitch=w.scene.pitch * w.width() / width,
                       pixel_height=w.scene.pitch * w.height() / height)

    def finish(self):
        if self.future is None or not self.future.done():
            return
        self.poll.stop()
        future,self.future = self.future,None
        if not self.stop.is_set():
            try:
                self.image = future.result()
            except Exception as exc:
                self.parent().diagnostic = str(exc)
                self.image = None
            self.completed = self.running
            self.fresh = self.image is not None
        self.parent().update()

    def request(self):
        if self.future is not None:
            # A completed preview remains available while refining. Cancel a
            # superseded refinement at its next block to keep motion responsive.
            if self.completed==self.running and self.running!=self.key():
                self.stop.set()
            if not self.poll.isActive():
                self.poll.start()
            return
        current = self.key()
        if current==self.completed and not self.quick:
            return
        from .strata_gl_cpu import raster
        # While moving, draw a lower-sample frame. Only issue the expensive
        # refinement if this pose is still current after the preview returns.
        _, width, height = current
        self.quick = current!=self.completed and width*height > 100_000
        self.stop.clear()
        self.running = current
        self.future = _cpu_pool.submit(raster, self.camera(width, height), width, height,
                                       stop=self.stop, budget=85_000 if self.quick else 600_000)
        self.poll.start()

    def sync(self):
        """An explicit capture always resolves the exact latest frame."""
        from .strata_gl_cpu import raster
        current = self.key()
        if self.future is not None:
            exact = self.running==current and not self.quick and not self.stop.is_set()
            if not exact:
                self.stop.set()
            self.future.result()
            self.finish()
        if current!=self.completed or self.quick:
            self.image = raster(self.camera(*current[1:]), *current[1:])
            self.completed = current
            self.fresh,self.quick = True,False


class _Viewport:
    scene = _Scene(_EMPTY, np.zeros(3), np.eye(3), 1.)
    backend = "CPU"
    diagnostic = ""
    frames = None
    revision = 0

    def present(self, particles, center, rotation, pitch, *, mode="grains", scientific=False,
                separation=0., clip=(0., 100.), layer=-1, selected=-1, mono=False,
                section_um=8., precursors=None, cell=0., angle=LIGHT_ANGLE, lamp=0., aperture=0., focus=0.):
        """Set a snapshot. The caller retains immutable grain buffers until replaced."""
        if particles is None:
            particles = _EMPTY
        if particles.ndim != 1 or particles.dtype != GRAIN:
            raise ValueError("Strata requires a vector of emulsion.GRAIN records")
        old = self.scene
        self.scene = _Scene(np.ascontiguousarray(particles), np.array(center, float),
                            np.array(rotation, float), float(pitch), _MODES[mode],
                            bool(scientific), 0. if mono else float(separation),
                            tuple(clip), int(layer), int(selected), bool(mono),
                            section_um * .5, scientific if precursors is None else precursors,
                            float(cell),angle=float(angle),lamp=max(-3.,min(3.,float(lamp))),
                            aperture=max(0.,min(.6,float(aperture))),focus=float(focus))
        if self.frames is not None:
            # Pan and orbit may still display intermediate poses. An obsolete
            # set of sites, clip interval, layer or material must never reappear.
            if (old.grains is not self.scene.grains or
                    any(getattr(old, key) != getattr(self.scene, key) for key in
                        ("mode", "scientific", "layer", "mono", "halide", "clip",
                         "slab", "selected", "cell", "angle", "lamp", "aperture", "focus"))):
                self.frames.invalidate()
        self.revision += 1
        self.update()

    def projection(self):
        # The cache returns complete world-aligned tiles. Clip them to the
        # same moving film prism used to draw the navigator's footprint.
        if not self.scene.cell:
            return self.scene
        from .strata_space import reach
        radius = reach(self.scene, self.scene.pitch, self.width(), self.height())
        return replace(self.scene, span=radius)

    def pick(self, x, y):
        """Return the nearest intersected particle's row at a logical pixel."""
        from .strata_gl_cpu import pick
        return pick(self.projection(), x-self.width()*.5, y-self.height()*.5)

    def _frames(self):
        if self.frames is None:
            self.frames = _Frames(self)
        return self.frames

    def _software(self):
        frames = self._frames()
        frames.request()
        p = QPainter(self)
        if frames.image is None:
            p.fillRect(self.rect(), QColor("#0b0d13"))
        else:
            p.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform)
            _, width, height = frames.key()
            scale = self.devicePixelRatioF()
            p.drawImage(QRectF(0., 0., width/scale, height/scale), frames.image)
        p.end()
        if frames.fresh:
            frames.fresh = False
            self.painted.emit()


class _Software(QWidget, _Viewport):
    painted = Signal()

    def paintEvent(self, event):
        self._software()

    def capture(self):
        self._frames().sync()
        return self.grab().toImage()


def _format():
    fmt = QSurfaceFormat()
    fmt.setVersion(3, 3)
    fmt.setProfile(QSurfaceFormat.OpenGLContextProfile.CoreProfile)
    fmt.setDepthBufferSize(0)
    fmt.setStencilBufferSize(0)
    fmt.setSamples(0)
    fmt.setSwapInterval(0)
    return fmt


@lru_cache(maxsize=1)
def _supported():
    # Avoid installing a QOpenGLWidget on systems with no framebuffer support.
    from PySide6.QtGui import QOffscreenSurface, QOpenGLContext
    ctx = QOpenGLContext()
    ctx.setFormat(_format())
    if not ctx.create() or ctx.isOpenGLES() or ctx.format().version() < (3, 3):
        return False
    surface = QOffscreenSurface()
    surface.setFormat(ctx.format())
    surface.create()
    if not surface.isValid() or not ctx.makeCurrent(surface):
        return False
    try:
        _Functions(ctx)
        return True
    finally:
        ctx.doneCurrent()
        surface.destroy()


class _Functions:
    """Resolve native driver functions through the current Qt context.

    PySide's versioned GL wrappers omit pointer arguments needed by instancing.
    Use Qt's context-specific dispatch addresses instead of an SDK dependency.
    """
    def __init__(self, ctx):
        proc = getattr(C, "WINFUNCTYPE", C.CFUNCTYPE)
        i, u, f, p = C.c_int, C.c_uint, C.c_float, C.c_void_p
        def bind(name, *args, returns=None):
            addr = ctx.getProcAddress(("gl" + name).encode("ascii"))
            if not addr:
                raise RuntimeError("OpenGL entry point unavailable: " + name)
            setattr(self, name, proc(returns, *args)(addr))
        bind("GetString", u, returns=C.c_char_p)
        bind("GenVertexArrays", i, p)
        bind("DeleteVertexArrays", i, p)
        bind("BindVertexArray", u)
        bind("GenBuffers", i, p)
        bind("DeleteBuffers", i, p)
        bind("BindBuffer", u, u)
        bind("BufferData", u, C.c_ssize_t, p, u)
        bind("EnableVertexAttribArray", u)
        bind("VertexAttribPointer", u, i, u, C.c_ubyte, i, p)
        bind("VertexAttribIPointer", u, i, u, i, p)
        bind("VertexAttribDivisor", u, u)
        bind("GetUniformLocation", u, C.c_char_p, returns=i)
        bind("Uniform1i", i, i)
        bind("Uniform1f", i, f)
        bind("Uniform2f", i, f, f)
        bind("Uniform3f", i, f, f, f)
        bind("DrawArraysInstanced", u, i, i, i)
        bind("DrawArrays", u, i, i)
        bind("DrawBuffers", i, p)
        bind("BindFramebuffer", u, u)
        bind("ClearColor", f, f, f, f)
        bind("Clear", u)
        bind("Disable", u)
        bind("Enable", u)
        bind("Viewport", i, i, i, i)
        bind("BlendEquation", u)
        bind("BlendFunc", u, u)
        bind("ActiveTexture", u)
        bind("BindTexture", u, u)


@lru_cache(maxsize=1)
def _gl_widget_type():
    from PySide6.QtOpenGLWidgets import QOpenGLWidget
    from PySide6.QtOpenGL import QOpenGLFramebufferObject as FBO, QOpenGLShader, QOpenGLShaderProgram
    from . import strata_gl_shader as shaders

    class Surface(QOpenGLWidget, _Viewport):
        painted = Signal()
        backend = "OpenGL"
        accum = None
        lens = None
        focus_prog = None
        gpu = None
        uploaded = None
        dims = None

        def __init__(self, owner):
            super().__init__(owner)
            self.setFormat(_format())

        def _link(self, vertex, fragment, names):
            prog = QOpenGLShaderProgram(self)
            if not (prog.addShaderFromSourceCode(QOpenGLShader.Vertex, vertex)
                    and prog.addShaderFromSourceCode(QOpenGLShader.Fragment, fragment)
                    and prog.link()):
                raise RuntimeError(prog.log()[:900])
            uniforms = {key:self.gpu.GetUniformLocation(prog.programId(),key.encode())
                        for key in names.split()}
            return prog, uniforms

        def initializeGL(self):
            try:
                self.setup()
                self.context().aboutToBeDestroyed.connect(self.cleanup)
            except Exception as exc:
                self.fallback(exc)

        def fallback(self, exc):
            self.diagnostic = str(exc)
            self.backend = "CPU"
            self.gpu = None

        def setup(self):
            gl = self.gpu = _Functions(self.context())
            self.backend = "OpenGL · " + gl.GetString(0x1F01).decode(errors="replace")
            self.grain_prog, self.locations = self._link(
                shaders.VERTEX, shaders.FRAGMENT,
                "screen center rightAxis downAxis forward pitch mode selected layerFilter "
                "zClip slab prism gap scientific halide mono cellSize originCell originFraction "
                "illumination lamp focusEnabled")
            self.resolve_prog, self.resolve = self._link(
                shaders.QUAD, shaders.COMPOSITE,"lightTex mediumTex mode scientific focus blurFactor depthScale")
            self.vao = C.c_uint()
            gl.GenVertexArrays(1,C.byref(self.vao))
            gl.BindVertexArray(self.vao.value)
            self.vbo = C.c_uint()
            gl.GenBuffers(1,C.byref(self.vbo))
            gl.BindBuffer(0x8892,self.vbo.value)  # ARRAY_BUFFER
            for slot, (field, n, fmt) in enumerate((
                    ("x",4,0x1406),("ry",4,0x1406),("layer",2,0x1404),
                    ("exposure",4,0x1406),("seed",1,0x1405),("radius",1,0x1406),
                    ("cell_x",2,0x1404))):
                offset = GRAIN.fields[field][1]
                if fmt == 0x1406:
                    gl.VertexAttribPointer(slot,n,fmt,0,GRAIN.itemsize,offset)
                else:
                    gl.VertexAttribIPointer(slot,n,fmt,GRAIN.itemsize,offset)
                gl.EnableVertexAttribArray(slot)
                gl.VertexAttribDivisor(slot,1)
            gl.BindVertexArray(0)
            gl.BindBuffer(0x8892,0)

        def cleanup(self):
            if self.gpu:
                self.makeCurrent()
                self.gpu.DeleteVertexArrays(1,C.byref(self.vao))
                self.gpu.DeleteBuffers(1,C.byref(self.vbo))
                self.accum = self.uploaded = self.dims = None
                self.lens = self.focus_prog = None
                self.gpu = None
                self.doneCurrent()

        def paintGL(self):
            if self.gpu:
                try:
                    self.render_view()
                except Exception as exc:
                    self.gpu.BindFramebuffer(0x8D40,self.defaultFramebufferObject())
                    self.fallback(exc)
            if not self.gpu:
                self._software()
            else:
                self.painted.emit()

        def render_view(self):
            gl = self.gpu
            w,h = self.width(),self.height()
            output = _pixels(self)
            # Bound all floating accumulation planes per pane to 128 MiB,
            # including the extra linear image used only for objective focus.
            slope = self.scene.blur_slope
            limit = 5_300_000 if slope else 8_000_000
            factor = min(1.,(limit/max(1,output[0]*output[1]))**.5)
            dims = max(1,int(output[0]*factor)),max(1,int(output[1]*factor))
            if self.dims != dims:
                self.lens = None
                self.accum = FBO(*dims,FBO.NoAttachment,0x0DE1,0x881A) # RGBA16F
                self.accum.addColorAttachment(*dims,0x881A)
                if not self.accum.isValid() or len(self.accum.textures()) != 2:
                    raise RuntimeError("Floating point framebuffer unavailable")
                self.dims = dims
            if slope and self.lens is None:
                if self.focus_prog is None:
                    self.focus_prog,self.focus_locations = self._link(shaders.QUAD,shaders.FOCUS,"surface disk")
                self.lens = FBO(*dims,FBO.NoAttachment,0x0DE1,0x881A)
                if not self.lens.isValid():
                    raise RuntimeError("Floating-point focus buffer unavailable")
            if not slope:
                self.lens = None
            view = self.projection()
            data = view.grains
            gl.Disable(0x0B71) # DEPTH_TEST
            gl.Disable(0x0C11) # SCISSOR_TEST
            gl.Disable(0x0B44) # CULL_FACE
            gl.BindVertexArray(self.vao.value)
            if self.uploaded is not data:
                gl.BindBuffer(0x8892,self.vbo.value)
                gl.BufferData(0x8892,data.nbytes,data.ctypes.data,0x88E8)
                gl.BindBuffer(0x8892,0)
                self.uploaded = data
            self.accum.bind()
            gl.Viewport(0,0,*dims)
            gl.DrawBuffers(2,(C.c_uint*2)(0x8CE0,0x8CE1))
            gl.ClearColor(0.,0.,0.,0.)
            gl.Clear(0x00004000)
            gl.Enable(0x0BE2) # BLEND
            gl.BlendEquation(0x8006)
            gl.BlendFunc(1,1)
            self.grain_prog.bind()
            loc = self.locations
            gl.Uniform2f(loc["screen"],w,h)
            gl.Uniform3f(loc["center"],*view.center)
            for key,v in zip(("rightAxis","downAxis","forward"),view.axes):
                gl.Uniform3f(loc[key],*v)
            gl.Uniform1f(loc["cellSize"], view.cell)
            if view.cell:
                # Subtract the integral part first, before single precision
                # rounds the camera position to several pixels on sheet film.
                coordinate = view.center[:2] / view.cell
                origin = np.floor(coordinate)
                gl.Uniform2f(loc["originCell"], *origin)
                gl.Uniform2f(loc["originFraction"], *(coordinate-origin))
            gl.Uniform1f(loc["pitch"],view.pitch)
            gl.Uniform1f(loc["gap"],view.gap)
            gl.Uniform1f(loc["slab"],view.slab)
            gl.Uniform1f(loc["prism"],view.span)
            gl.Uniform2f(loc["zClip"],*view.clip)
            gl.Uniform1i(loc["layerFilter"],view.layer)
            gl.Uniform1i(loc["selected"],view.selected)
            gl.Uniform1i(loc["mode"],view.mode)
            gl.Uniform1i(loc["mono"],view.mono)
            gl.Uniform1i(loc["halide"],view.halide)
            gl.Uniform1i(loc["scientific"],view.scientific)
            c,s = math.cos(view.azimuth),math.sin(view.azimuth)
            gl.Uniform3f(loc["illumination"],-.58*c+.68*s,-.58*s-.68*c,.54)
            gl.Uniform1f(loc["lamp"],2.**view.lamp)
            gl.Uniform1i(loc["focusEnabled"],int(bool(slope)))
            if len(data):
                gl.DrawArraysInstanced(0x0005,0,4,len(data)) # TRIANGLE_STRIP
            gl.Disable(0x0BE2)
            if self.lens:
                self.lens.bind()
            else:
                gl.BindFramebuffer(0x8D40,self.defaultFramebufferObject())
                gl.Viewport(0,0,*output)
            self.resolve_prog.bind()
            loc = self.resolve
            for i,tex in enumerate(self.accum.textures()):
                gl.ActiveTexture(0x84C0+i)
                gl.BindTexture(0x0DE1,tex)
            gl.Uniform1i(loc["lightTex"],0)
            gl.Uniform1i(loc["mediumTex"],1)
            gl.Uniform1i(loc["scientific"],view.scientific)
            gl.Uniform1i(loc["mode"],view.mode)
            gl.Uniform1f(loc["focus"],view.focus)
            gl.Uniform1f(loc["blurFactor"],slope/(view.pitch*BLUR_CAP))
            gl.Uniform1f(loc["depthScale"],22.+2.*view.gap)
            gl.DrawArrays(0x0004,0,3)
            gl.BindTexture(0x0DE1,0)
            gl.ActiveTexture(0x84C0)
            if self.lens:
                gl.BindFramebuffer(0x8D40,self.defaultFramebufferObject())
                gl.Viewport(0,0,*output)
                self.focus_prog.bind()
                gl.BindTexture(0x0DE1,self.lens.texture())
                gl.Uniform1i(self.focus_locations["surface"],0)
                gl.Uniform2f(self.focus_locations["disk"],BLUR_CAP/w,BLUR_CAP/h)
                gl.DrawArrays(0x0004,0,3)
            gl.BindTexture(0x0DE1,0)
            gl.BindVertexArray(0)
            self.resolve_prog.release()

        def capture(self):
            if self.backend=="CPU":
                self._frames().sync()
            return self.grabFramebuffer()

    return Surface


def create_surface(parent=None):
    """Use native desktop OpenGL where available. Software mode needs no GL context."""
    problem = ""
    if (os.environ.get("SILVERCELLAR_STRATA","").lower() != "cpu"
            and QGuiApplication.platformName() not in ("offscreen","minimal")):
        try:
            if _supported():
                return _gl_widget_type()(parent)
        except (ImportError, RuntimeError, OSError) as exc:
            problem = str(exc)
    widget = _Software(parent)
    widget.diagnostic = problem
    return widget
