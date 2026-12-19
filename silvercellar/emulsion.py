"""Physical film coordinates and sampled grain records shared with Strata.

The frame is in micrometres with x right, y down, z toward the support.
Coordinates and radii are physical values before any inspector exaggeration.
The identity is (frame seed, layer, cell_x, cell_y), not a row index or a hash.
"""
from __future__ import annotations

from collections import OrderedDict
import math
import threading
import numpy as np

from . import engine, darkroom
from .stocks import CATALOG

GRAIN = np.dtype(
    [(name, "<f4") for name in "x y z rx ry rz angle rough".split()]
    + [("layer", "<i4"), ("state", "<i4")]
    + [(name, "<f4") for name in "exposure probability density delta".split()]
    + [("cell_x", "<i4"), ("cell_y", "<i4"), ("seed", "<u4"), ("radius", "<f4")]
)
HALIDE, SILVER, DYE = range(3)
LAYER_UM = 6.0
MAX_ROWS = 512_000
WINDOW_PX = 128
WINDOW_COUNT = 24


class Field:
    """Read-only, random-access view over one immutable decoded photograph."""

    def __init__(self, image, settings, *, meter_ev=None, backend="auto", pixel_um=None):
        if image.ndim != 3 or image.shape[2] != 3 or not image.size:
            raise ValueError("Expected a nonempty RGB photograph")
        if not 0 <= settings.stock < len(CATALOG):
            raise ValueError("Unknown stock")
        self.image = image
        self.settings = settings
        self.backend = backend
        self.meter_ev = engine.meter(image) if meter_ev is None else meter_ev
        self.stock = stock = CATALOG[settings.stock]
        self._light = engine.aura_light(image) if stock.native == 8 else None
        self.pitch = engine.pitch(image, settings) if pixel_um is None else float(pixel_um)
        if not .001 <= self.pitch <= 1e6:
            raise ValueError('Invalid source pitch')
        source = engine.crop(image, settings)
        self._h, self._w = h, w = source.shape[:2]
        self.width = w * self.pitch
        self.height = h * self.pitch
        self.cell = float(np.float32(stock.spacing or {3: 2.45, 4: 3., 5: 2.6}.get(stock.native, 3.65)))
        self.layers = 1 if stock.mono else 3
        self.thickness = LAYER_UM * self.layers

        self._process = darkroom.process(settings, self.meter_ev)[0]
        self._lock = threading.Lock()
        self._windows = OrderedDict()
        self._prepared_image = self._skin_mask = None

    @property
    def _prepared(self):
        # Photo, tile and probe workers can arrive together. A second full
        # optical pass could double the transient memory of a large image.
        with self._lock:
            if self._prepared_image is None:
                source = engine.crop(self.image, self.settings)
                s = self._process
                if darkroom.before(s):
                    source = darkroom.prepare(source, s, self.pitch)
                if s.diffusion:
                    from .scan import diffuse
                    source = diffuse(source, s.diffusion, self.pitch)
                self._prepared_image = source
            return self._prepared_image

    def region(self, region=None, **kwargs):
        """Develop a window with engine.render's normalized region convention."""
        kwargs.setdefault("backend", self.backend)
        kwargs.setdefault("pixel_um", self.pitch)
        kwargs.setdefault("_light", self._light)
        if region is not None or not kwargs.get("max_size"):
            kwargs.setdefault("_prepared", self._prepared)
        positive = (region is not None and not kwargs.get("_probe") and kwargs.get("layer", -1) < 0
                    and kwargs.get("negative") not in (True, "status"))
        if positive and self.settings.protect_skin and not self.stock.mono:
            # Skin detection resizes the input and blurs its confidence map.
            # Running it independently on every crop shifts the result on pan.
            with self._lock:
                if self._skin_mask is None:
                    from .masks import skin
                    self._skin_mask = skin(engine.crop(self.image, self.settings))
                kwargs["_skin"] = self._skin_mask
        spatial = self.settings.scanner != "Neutral" or self.settings.print_mode == "Slide projection"
        guard = self._scan_window(region) if positive and spatial else None
        image = engine.render(self.image, self.settings, meter_ev=self.meter_ev,
                              region=guard[0] if guard else region, **kwargs)
        if guard is None:
            return image
        _, crop, padding = guard

        def trim(a):
            # Release the expanded buffer even for a one-pixel request.
            if any(side for axis in padding for side in axis):
                return np.pad(a[crop], padding, mode="edge")
            return a[crop].copy()

        if kwargs.get("negative") == "both":
            return tuple(trim(a) for a in image)
        return trim(image)

    def inspect(self, record):
        """Values of a single physical site, plus its source-pixel aperture."""
        info = {name: record[name].item() for name in GRAIN.names}
        r = info["radius"]
        mass = 1.
        source = []
        for key, shift, n in (("x", 0, self._w), ("y", 8, self._h)):
            # Development samples the packed float32 position. The physical
            # center can be across a pixel boundary on large film gates.
            address = math.floor(record[key]/np.float32(self.pitch))
            source.append(min(n-1, max(0, address)))
            centre = (info["cell_" + key]+((info["seed"] >> shift & 255)+.5)/256.)*self.cell
            info[key] = centre
            pixel = min(n-1, max(0, math.floor(centre/self.pitch)))
            info["pixel_" + key] = pixel
            start = pixel*self.pitch - centre
            mass *= _cdf((start+self.pitch)/r) - _cdf(start/r)

        def gain(x, y):
            d, _ = self._window(x//WINDOW_PX, y//WINDOW_PX)
            return self._sigma(d[y % WINDOW_PX, x % WINDOW_PX], np.arange(3))

        # The scanner uses the receiving aperture's RMS curve. For sites
        # beyond the film boundary report the nearest exported pixel.
        target = [info["pixel_x"], info["pixel_y"]]
        c = info["layer"]
        fraction = mass * (4*r/(3*self.pitch))**2
        if not self.stock.mono or target != source:
            sigma = gain(*target)
            if target != source:
                local = gain(*source)[c]
                if local > 0.:
                    fraction *= float(sigma[c]/local)
        info["pixel_density"] = info["density"] * fraction
        info["pixel_delta"] = info["delta"] * fraction
        if self.stock.mono:
            change = [info["pixel_delta"]]*3
        else:
            change = [0., 0., 0.]
            change[c] = info["pixel_delta"]
            if sigma[c] > 0.:
                change[c-1] = float(change[c]*(.28/.96)*sigma[c-1]/sigma[c])
        info["pixel_delta_rgb"] = tuple(change)
        info["transmission_factor"] = tuple(10.**-v for v in change)
        return info

    def _window(self, i, j):
        """Small shared exposure/density cache for inspector and tile workers."""
        with self._lock:
            hit = self._windows.get((i, j))
            if hit is not None:
                self._windows.move_to_end((i, j))
                return hit
        x0, y0 = i*WINDOW_PX, j*WINDOW_PX
        w, h = min(self._w-x0, WINDOW_PX), min(self._h-y0, WINDOW_PX)
        window = ((x0+w*.5)/self._w, (y0+h*.5)/self._h, w, h, self.pitch)
        d, e = self.region(window, _probe=2)
        with self._lock:
            self._windows[i, j] = d, e
            if len(self._windows) > WINDOW_COUNT:
                self._windows.popitem(last=False)
        return d, e

    def _sigma(self, density, layer):
        table = engine._profile(self.stock.profile)["sigma"].reshape(-1, 3)
        pos = np.clip((density+3.)*200., 0., 1399.9998)
        base = pos.astype(np.int32)
        lo = table[base, layer]
        return lo + (table[base+1, layer]-lo)*(pos-base.astype("f"))

    def _sites(self, records):
        """Sample the original photosites. Sparse requests never expand to a whole frame."""
        x = np.clip(np.floor(records["x"] / np.float32(self.pitch)).astype(np.int32), 0, self._w-1)
        y = np.clip(np.floor(records["y"] / np.float32(self.pitch)).astype(np.int32), 0, self._h-1)
        values = np.empty(len(x), dtype="f")
        columns = (self._w+WINDOW_PX-1)//WINDOW_PX
        blocks = (y//WINDOW_PX).astype(np.int64)*columns + x//WINDOW_PX
        if blocks.min() == blocks.max():
            groups = [slice(None)]
        else:
            order = np.argsort(blocks)
            groups = np.split(order, np.nonzero(np.diff(blocks[order]))[0]+1)
        for group in groups:
            j, i = divmod(int(blocks[group][0]), columns)
            d, e = self._window(i, j)
            at = y[group]-j*WINDOW_PX, x[group]-i*WINDOW_PX, records["layer"][group]
            values[group] = d[at]
            records["exposure"][group] = e[at]
        return values

    def tile(self, x0, y0, x1, y1, stride=1):
        """Sites whose centres lie in the half-open rectangle, in micrometres.

        One stratum per address (layer, i, j). Coarser views select an aligned
        subset of exactly the same sites. Outside the frame the renderer
        continues the coating over edge-extended exposure for filter support.
        """
        if stride < 1 or int(stride) != stride or not all(map(math.isfinite, (x0, y0, x1, y1))):
            raise ValueError("Invalid tile geometry")
        if x0 >= x1 or y0 >= y1 or self.settings.invert:
            return np.empty(0, dtype=GRAIN)
        step = int(stride)
        # Include a guard cell for rounding of float32 positions on large gates.
        def bounds(a, b):
            first = (math.floor(a/self.cell)-1+step-1)//step*step
            last = math.ceil(b/self.cell)+1
            if max(abs(first), abs(last)) >= 2**30:
                raise ValueError("Tile outside film coordinate range")
            return range(first, last, step)

        xx, yy = bounds(x0, x1), bounds(y0, y1)
        count = len(xx)*len(yy)*self.layers
        if count > MAX_ROWS:
            raise ValueError("Tile exceeds grain budget. Subdivide or increase stride.")
        records = np.empty(count, dtype=GRAIN)
        ix, iy, layer = records["cell_x"], records["cell_y"], records["layer"]
        shape = self.layers, len(yy), len(xx)
        ix.reshape(shape)[:] = np.asarray(xx, dtype=np.int32)
        iy.reshape(shape)[:] = np.asarray(yy, dtype=np.int32)[:, None]
        layer.reshape(shape)[:] = np.arange(self.layers, dtype=np.int32)[:, None, None]
        key = _mix(np.uint32(self.settings.seed & 0xffffffff) + layer.view("u4") * _GOLDEN)
        h = _mix(ix.view("u4") ^ _mix(iy.view("u4") ^ key))
        records["seed"] = h
        records["x"] = (ix.astype("f")+_byte(h, 0))*np.float32(self.cell)
        records["y"] = (iy.astype("f")+_byte(h, 8))*np.float32(self.cell)
        # World-space membership follows the projection's precise centers,
        # even where packed GPU coordinates round onto a tile boundary.
        x = (ix.astype("d")+_byte(h, 0))*self.cell
        y = (iy.astype("d")+_byte(h, 8))*self.cell
        r = records[(x >= x0) & (x < x1) & (y >= y0) & (y < y1)]
        if not len(r):
            return r
        h = r["seed"]
        layer = r["layer"]
        radius = (1.03+((h >> 16) & 255).astype("f")*(.86/255))*self.cell
        r["radius"] = radius

        # The depth-dependent threshold has an analytic marginal. This allows
        # the normal-incidence projection to avoid evaluating morphology.
        d = self._sites(r)
        p = np.clip(.14+.37*d, .12, .87)
        u = (_mix(h ^ _GOLDEN) >> 8).astype("f")*(1./16777216.)
        v0 = _byte(h, 24)
        rho = -.65 if self.stock.positive else .65
        a = rho*(1.-2.*u)
        v = 2.*v0 / (1.+a+np.sqrt((1.+a)**2-4.*a*v0))
        r["z"] = (self.layers-1-layer)*LAYER_UM + .6+4.8*v
        r["probability"] = p + rho*(1.-2.*v)*p*(1.-p)
        event = u < p
        r["state"] = np.where(event, SILVER if self.stock.mono else DYE, HALIDE)

        # Random orientation and mildly log-normal precursor dimensions. The
        # dye-cloud support is larger than the high-concentration core.
        shape = _mix(h ^ np.uint32(0xce23c999))
        size = _mix(h ^ np.uint32(0x4788b5d1))
        normal = (sum(_byte(size, b) for b in (0, 8, 16, 24))-2.)*math.sqrt(3.)
        precursor = np.clip(.20*self.cell*np.exp(.47*normal), .17, 2.)
        r["angle"] = math.tau*_byte(shape, 0)
        r["rough"] = .30+.70*_byte(shape, 8)
        dye = r["state"] == DYE
        r["rx"] = np.where(dye, .34*radius, precursor)
        r["ry"] = r["rx"]*(.55+.44*_byte(shape, 16))
        depth = _byte(shape, 24)
        half_height = np.where(dye, .64+depth*.66,
                               np.where(event, precursor*(.3+.5*depth), .05+.015*depth))
        r["rz"] = np.minimum(half_height, .55*(.6+4.8*np.minimum(v, 1.-v)))

        # Peak normal-incidence optical densities. The scanner applies the
        # *receiving* layer's local granularity after integrating the aperture.
        scale = self._sigma(d, layer)
        if self.stock.native in (7, 8):
            toe = np.clip(d/.19, 0., 1.)
            scale *= toe*toe*(3.-2.*toe)
        scale *= self._process.grain*(1.+.15*self._process.push)*45.*self.cell
        scale *= (.75/radius)**2*(1. if self.stock.mono else .96)/np.sqrt(p*(1.-p))
        r["density"] = scale*event
        r["delta"] = scale*(event-p)
        return r

    def _scan_window(self, region):
        """Add filter support, respecting the original frame's true boundaries."""
        cx, cy, w, h, pitch = region
        if not .001 <= pitch <= 1e6 or not (abs(cx) <= 10 and abs(cy) <= 10):
            raise ValueError("Invalid scan region")
        w, h = int(w), int(h)
        s = self.settings
        # CV_32F GaussianBlur truncates at four standard deviations. In
        # scan.view the second blur receives the already blurred source.
        radius = 0
        if s.scanner != "Neutral":
            from .scan import DEVICES
            spread = DEVICES[s.scanner][0]
            radius += math.ceil(4*min(96., spread/pitch)) + math.ceil(4*min(96., max(.6, 12./pitch)))
        if s.print_mode == "Slide projection":
            radius += math.ceil(4*min(96., 24./pitch))
        # At extreme magnification up to three 96 px sigmas would add
        # 2,304 pixels per dimension. Only bound the display overscan,
        # never source-pitch comparisons or single optical measurements.
        if pitch < self.pitch*(1.-1.e-8) and w*h > 1:
            radius = min(radius, 128)

        def axis(center, length, extent):
            # Work in sample indices on the *requested* lattice so adding an
            # odd number of guard pixels cannot shift the sampling phase.
            origin = center*extent/pitch - .5*length
            start = math.ceil(-origin-.5-1e-8)
            stop = math.ceil(extent/pitch-origin-.5-1e-8)
            lo, hi = max(0, start), min(length, stop)
            if hi <= lo:
                return None
            first, last = max(start, -radius), min(stop, length+radius)
            pos = center + .5*(first+last-length)*pitch/extent
            return pos, last-first, slice(lo-first, hi-first), (lo, length-hi)

        x = axis(cx, w, self.width)
        y = axis(cy, h, self.height)
        if x is None or y is None or (x[1] == w and y[1] == h
                                     and x[3] == y[3] == (0, 0)):
            return None
        # Each Gaussian runs with its own border handling at a true gate
        # edge. Replicate out-of-frame pixels only after the last filter.
        window = (x[0], y[0], x[1], y[1], pitch)
        return window, (y[2], x[2]), (y[3], x[3], (0, 0))

    def ray(self, x, y, pitch=None, *, views=True):
        """Sample a normal square aperture. Set views=False for film-only reads."""
        pitch = self.pitch if pitch is None else pitch
        window = (x/self.width, y/self.height, 1, 1, pitch)
        d = (self.region(window, negative="status") if self.settings.invert
             else self.region(window, _probe=3))[0, 0]
        result = dict(density=d, transmission=10.**(-d))
        if views:
            negative, positive = self.region(window, negative="both")
            result.update(negative=negative[0, 0].copy(), positive=positive[0, 0].copy())
        return result


_GOLDEN = np.uint32(0x9e3779b9)


def _mix(n):
    n = (n ^ (n >> 16))*np.uint32(0x7feb352d)
    n = (n ^ (n >> 15))*np.uint32(0x846ca68b)
    return n ^ (n >> 16)


def _byte(h, shift):
    return (((h >> shift) & 255).astype("f")+.5)/256.


def _cdf(t):
    t = max(-1., min(1., t))
    return .5+t*(.75-.25*t*t)


def profile(record, x, y, z):
    """Developed column density per micrometre at any 3-D point or array."""
    u = (np.asarray(x)-record["x"])/record["radius"]
    v = (np.asarray(y)-record["y"])/record["radius"]
    c, s = np.cos(record["angle"]), np.sin(record["angle"])
    a, b = u*c+v*s, v*c-u*s
    phase = math.tau*(record["seed"] & 255)/256.
    centre = record["z"] + record["rz"]*.20*record["rough"]*(
        a+np.sin(4*a+phase)*np.sin(3*b))
    half = record["rz"]*(1.+.18*record["rough"]*np.cos(4*b+phase))
    w = (np.asarray(z)-centre)/half
    return (record["density"]*np.maximum(0., 1.-u*u)*np.maximum(0., 1.-v*v)
            *.75*np.maximum(0., 1.-w*w)/half)
