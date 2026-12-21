"""Strata camera and bounded working sets. World coordinates are micrometres."""
from __future__ import annotations

from collections import OrderedDict
from dataclasses import dataclass
import math

import numpy as np


def spin(ax, ay, az):
    """Rodrigues rotation in camera coordinates. No polar stops or Euler singularities."""
    angle = math.hypot(ax, ay, az)
    if angle < 1e-12:
        return np.eye(3)
    x, y, z = ax/angle, ay/angle, az/angle
    skew = np.array(((0., -z, y), (z, 0., -x), (-y, x, 0.)))
    return np.eye(3) + math.sin(angle)*skew + (1.-math.cos(angle))*(skew@skew)


class Camera:
    """A and B share the in-plane target, screen pitch and orbit.

    Photo uses a straight ray along the film normal, including after an orbit.
    A relative depth target lets silver and colour stacks share one control.
    """
    def __init__(self):
        self.xy = np.array((.5, .5))
        self.depth = .5
        self.pitch = .085
        self.mode = "grains"
        self.fitted = False
        self.native_from = None
        self.reset_angles()

    def reset_angles(self, *, face_on=False):
        self.rotations = {
            "grains": np.eye(3) if face_on else spin(0., 0., -.14) @ spin(-.62, .15, 0.),
            "section": spin(-math.pi/2, 0., 0.),
            "light": np.eye(3),
        }
        self.depth = .5

    @property
    def rotation(self):
        return self.rotations.get(self.mode, np.eye(3))

    def orbit(self, dx, dy, roll=False):
        if self.mode == "photo":
            return
        r = spin(0, 0, dx*.009) if roll else spin(dy*.008, -dx*.008, 0)
        self.rotations[self.mode] = r @ self.rotation

    def center(self, field):
        return np.array((self.xy[0]*field.width, self.xy[1]*field.height,
                         self.depth*field.thickness))

    def pan(self, dx, dy, field, rotation=None):
        rot = self.rotation if rotation is None else rotation
        delta = (dx*rot[0]+dy*rot[1])*self.pitch
        self.xy = np.clip(self.xy-delta[:2]/(field.width, field.height), 0., 1.)
        self.depth = float(np.clip(self.depth-delta[2]/field.thickness, 0., 1.))
        self.fitted = False

    @staticmethod
    def fit_pitch(field, w, h):
        return max(field.width/max(w-30, 1), field.height/max(h-30, 1))

    def fit(self, field, w, h):
        self.native_from = None
        self.pitch = self.fit_pitch(field, w, h)
        self.xy[:] = .5
        self.reset_angles(face_on=True)
        self.fitted = True

    def zoom(self, factor, field, w, h, dx=0., dy=0., rotation=None):
        self.native_from = None
        old = self.pitch
        step = self.fit_pitch(field, w, h)
        self.pitch = max(.003, min(step, old / max(.001, factor)))
        if self.pitch >= step:
            self.fit(field, w, h)
        else:
            delta = 1.-old/self.pitch
            self.pan(dx*delta, dy*delta, field, rotation)

    def pixel_grid(self, field, width, height, dpr):
        """Intersection of the sensor grid with the actual device pixels.

        Qt rounds a device extent of N + 0.5 up. The crop origin must also
        land on an integer pixel. Keep the unsnapped target for the trip back.
        """
        def axis(total, center, displayed):
            pixels = round(total / field.pitch)
            size = math.floor(displayed*dpr+.5)
            origin = math.floor(size*.5 - center*pixels + .5)
            start, end = max(0,-origin), min(pixels,size-origin)
            return origin, (start+end)*.5/pixels, end-start
        left,x,w = axis(field.width, self.xy[0], width)
        top,y,h = axis(field.height, self.xy[1], height)
        return (left/dpr,top/dpr), (x,y,w,h,field.pitch)

    def footprint(self, field, w, h, spread, section, flat, clip=(0.,1.), layer=-1):
        """Intersect the sampled film prism with the four camera edge planes.

        Project its convex vertices onto the film for the full-frame navigator.
        In an edge-on view only the local inspection volume contributes.
        """
        if flat:
            x, y = self.xy
            a, b = w*self.pitch/(2*field.width), h*self.pitch/(2*field.height)
            return np.clip([(x-a,y-b),(x+a,y-b),(x+a,y+b),(x-a,y+b)],0,1)
        radius = reach(field, self.pitch, w, h)
        p = self.center(field)
        r = self.rotation
        # Clip each physical record BEFORE display separation. Include only
        # those bands that can reach this view, even in edge-on orientation.
        z0,z1 = np.array(clip)*field.thickness
        bands = []
        for i in range(field.layers):
            if layer>=0 and field.layers-1-i!=layer:
                continue
            band = field.thickness/field.layers
            gap = (i-1)*spread if field.layers>1 else 0.
            lo,hi = max(z0,band*i),min(z1,band*(i+1))
            if hi>lo:
                bands.append((lo+gap,hi+gap))
        if not bands:
            return np.empty((0,2))
        half = np.array([radius, min(section/2, radius) if self.mode=="section" else radius,0.])
        u,v = w*self.pitch/2, h*self.pitch/2
        # Clip the XY polygon against each frustum plane at each end of
        # the stack and include the box-edge intersections in between.
        axes = np.array([*np.eye(3), *r[:2]])
        limits = np.array([*half, u, v])
        origin = axes.copy()
        origin[3:] = 0
        import itertools
        vertices = []
        for ids in itertools.combinations(range(5),3):
            rows = list(ids)
            mat = axes[rows]
            if abs(np.linalg.det(mat)) < 1e-8:
                continue
            inv = np.linalg.inv(mat).T
            for lo,hi in bands:
                limits[2] = (hi-lo)*.5
                centers = origin[:,2]*((lo+hi)*.5-p[2])
                pts = (CORNERS*limits[rows]+centers[rows]) @ inv
                mask = (np.abs(pts@axes.T-centers) <= limits+1e-6).all(1)
                vertices.extend(pts[mask,:2])
        if not vertices:
            return np.empty((0,2))
        import cv2
        hull = cv2.convexHull(np.float32(vertices)).reshape(-1,2)
        return np.clip((hull+p[:2])/(field.width,field.height),0,1)


CORNERS = np.array([(i,j,k) for i in (-1,1) for j in (-1,1) for k in (-1,1)])


def reach(field, pitch, width, height):
    # A guard band protects oblique views and clouds straddling the view.
    return .73*math.hypot(width,height)*pitch + 3.*field.cell


@dataclass(frozen=True)
class Plan:
    stride: int
    tiles: tuple


def plan(field, center, pitch, width, height):
    """Padded, world-aligned LOD lattice. Keep the same grid phase on pan."""
    # Include sites just outside the physical inspection prism. Their
    # maximum support radius is 1.89 cells, so they can still cross a cut.
    radius = reach(field,pitch,width,height) + 2.*field.cell
    stride = 1
    while True:
        step = 32*field.cell*stride
        def limits(pos, bound):
            return range(max(0, math.floor((pos-radius)/step)),
                         min(math.ceil(bound/step),math.ceil((pos+radius)/step)))
        xs,ys = limits(center[0],field.width),limits(center[1],field.height)
        if len(xs)*len(ys)*1024*field.layers <= 165000:
            break
        stride *= 2
    tiles = tuple((i,j) for j in ys for i in xs)
    return Plan(stride,tiles)


class TileCache:
    """One worker owns this cache. Only the latest compact batch reaches GL."""
    def __init__(self, capacity=24*1024**2):
        self.capacity = capacity
        self.used = 0
        self.store = OrderedDict()
        self.owner = None

    def gather(self, field, job, stop):
        if self.owner is not field:
            self.store.clear()
            self.used = 0
            self.owner = field
        step = 32*field.cell*job.stride
        blocks = []
        for i,j in job.tiles:
            if stop.is_set():
                return None
            key = job.stride,i,j
            block = self.store.get(key)
            if block is None:
                block = field.tile(i*step,j*step,min(field.width,(i+1)*step),
                                   min(field.height,(j+1)*step),stride=job.stride)
                self.store[key] = block
                self.used += block.nbytes
                while self.store and (self.used>self.capacity or len(self.store)>384):
                    self.used -= self.store.popitem(last=False)[1].nbytes
            else:
                self.store.move_to_end(key)
            blocks.append(block)
        if blocks:
            return np.concatenate(blocks)
        from .emulsion import GRAIN
        return np.empty(0,GRAIN)


def ruler(pitch, available=116):
    """Readable length in micrometres and exact fractional display width."""
    target = max(1,available)*pitch
    base = 10.**math.floor(math.log10(target))
    length = max(x*base for x in (1,2,5) if x*base<=target*(1+1e-12))
    unit, value = ("mm",length*.001) if length>=1000 else (
        ("nm",length*1000) if length<1 else ("µm",length))
    return length/pitch, f"{value:g} {unit}"
