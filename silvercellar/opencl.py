"""Windows OpenCL 1.2 renderer. Uses the system driver, with no bundled SDK."""
from __future__ import annotations

import atexit
import ctypes as C
from functools import lru_cache
import os
import threading

import numpy as np

from .opencl_kernels import SOURCE

P, I, U, Q, N = C.c_void_p, C.c_int, C.c_uint, C.c_uint64, C.c_size_t
S, F = C.c_char_p, C.c_float
_ref = C.byref
_lock = threading.RLock()
_renderer = None
_error = ''


class DriverError(OSError):
    def __init__(self, code, operation):
        self.code = code
        super().__init__(f'{operation} failed (OpenCL {code})')


def _check(code, operation):
    if code:
        raise DriverError(code, operation)


@lru_cache(maxsize=1)
def _api():
    # LOAD_LIBRARY_SEARCH_SYSTEM32 excludes the working and photo directories.
    if os.name != 'nt':
        raise OSError('OpenCL driver discovery requires Windows')
    dll = C.WinDLL('OpenCL.dll', winmode=0x800)

    def declare(suffix, result, *args):
        func = getattr(dll, 'cl' + suffix, None)
        if func is None:
            raise OSError('Driver does not expose cl' + suffix)
        func.restype, func.argtypes = result, args

    declare('GetPlatformIDs', I, U, P, P)
    declare('GetDeviceIDs', I, P, Q, U, P, P)
    declare('GetDeviceInfo', I, P, U, N, P, P)
    declare('CreateContext', P, P, U, P, P, P, P)
    declare('CreateCommandQueue', P, P, P, Q, P)
    declare('CreateProgramWithSource', P, P, U, P, P, P)
    declare('BuildProgram', I, P, U, P, S, P, P)
    declare('GetProgramBuildInfo', I, P, P, U, N, P, P)
    declare('CreateKernel', P, P, S, P)
    declare('CreateBuffer', P, P, Q, N, P, P)
    declare('SetKernelArg', I, P, U, N, P)
    declare('EnqueueNDRangeKernel', I, P, P, U, P, P, P, U, P, P)
    for direction in ('Write', 'Read'):
        declare('Enqueue' + direction + 'Buffer', I, P, P, U, N, N, P, U, P, P)
    declare('Finish', I, P)
    for resource in ('MemObject', 'Kernel', 'Program', 'CommandQueue', 'Context'):
        declare('Release' + resource, I, P)
    return dll


def _info(device, code):
    size = N()
    cl = _api()
    _check(cl.clGetDeviceInfo(device, code, 0, None, _ref(size)), 'device info size')
    data = C.create_string_buffer(size.value)
    _check(cl.clGetDeviceInfo(device, code, size.value, data, None), 'device info')
    return data.value.decode('utf8', 'replace')


def _devices():
    cl = _api()
    total = U()
    _check(cl.clGetPlatformIDs(0, None, _ref(total)), 'platform count')
    platforms = (P * total.value)()
    _check(cl.clGetPlatformIDs(total, platforms, None), 'platform list')
    for platform in platforms:
        count = U()
        if cl.clGetDeviceIDs(platform, 4, 0, None, _ref(count)) or not count.value:
            continue
        ids = (P * count.value)()
        if cl.clGetDeviceIDs(platform, 4, count, ids, None):
            continue
        for device in ids:
            try:
                vendor, title = _info(device, 0x102C), _info(device, 0x102B)
                extensions = _info(device, 0x1030).split()
                if 'cl_amd_device_attribute_query' in extensions:
                    try:
                        title = _info(device, 0x4038) or title  # CL_DEVICE_BOARD_NAME_AMD
                    except DriverError:
                        pass
                if 'Advanced Micro Devices' in vendor:
                    vendor = 'AMD'
                yield device, title if title.startswith(vendor.split()[0]) else f'{vendor} {title}', 'cl_khr_fp64' in extensions
            except DriverError:
                continue


def devices():
    """Enumerate the GPU names without initializing contexts."""
    try:
        return tuple(label for _, label, _ in _devices())
    except OSError:
        return ()


class _Renderer:
    def __init__(self, device, label, fp64):
        self.label, self.fp64, self.cl = label, fp64, _api()
        self.context = self.queue = self.program = None
        self.kernels, self.buffers = {}, {}
        self.developed = 0
        try:
            self.context = self.create('Context', None, 1, _ref(P(device)), None, None)
            self.queue = self.create('CommandQueue', self.context, device, 0)
            text = S(SOURCE.encode('utf8'))
            self.program = self.create('ProgramWithSource', self.context, 1, _ref(text), None)
            options = b'-cl-std=CL1.2' + (b' -DUSE_DOUBLE' if fp64 else b'')
            result = self.cl.clBuildProgram(self.program, 1, _ref(P(device)), options, None, None)
            if result:
                size = N()
                args = (self.program, device, 0x1183)
                self.cl.clGetProgramBuildInfo(*args, 0, None, _ref(size))
                log = C.create_string_buffer(size.value)
                self.cl.clGetProgramBuildInfo(*args, size, log, None)
                raise DriverError(result, log.value.decode('utf8', 'replace'))
            for k in ('expose', 'filter_axis', 'spill', 'inhibit', 'develop', 'bleach', 'scan_film'):
                self.kernels[k] = self.create('Kernel', self.program, k.encode())
        except BaseException:
            self.close()
            raise

    def create(self, kind, *args):
        err = I()
        resource = getattr(self.cl, 'clCreate' + kind)(*args, _ref(err))
        _check(err.value, 'create ' + kind)
        if not resource:
            raise DriverError(-4, 'create ' + kind)
        return P(resource)

    def clear(self):
        if self.queue:
            self.cl.clFinish(self.queue)
        for ptr, _, _ in self.buffers.values():
            self.cl.clReleaseMemObject(ptr)
        self.buffers.clear()
        self.developed = 0

    def close(self):
        self.clear()
        for ptr in self.kernels.values():
            self.cl.clReleaseKernel(ptr)
        self.kernels.clear()
        if self.program:
            self.cl.clReleaseProgram(self.program)
        if self.queue:
            self.cl.clReleaseCommandQueue(self.queue)
        if self.context:
            self.cl.clReleaseContext(self.context)
        self.context = self.queue = self.program = None

    def alloc(self, key, count, host=None, generation=0):
        nbytes = count * 4
        ptr, capacity, previous = self.buffers.get(key, (None, 0, 0))
        if nbytes > capacity:
            if ptr:
                self.cl.clReleaseMemObject(ptr)
                del self.buffers[key]
            ptr = self.create('Buffer', self.context, 1, nbytes, None)
            capacity, previous = nbytes, 0
            self.buffers[key] = (ptr, capacity, 0)
        if host and (not generation or previous != generation):
            _check(self.cl.clEnqueueWriteBuffer(self.queue, ptr, 1, 0, nbytes, host, 0,
                                                None, None), 'upload ' + key)
            self.buffers[key] = (ptr, capacity, generation)
        return ptr

    def read(self, ptr, host, count):
        _check(self.cl.clEnqueueReadBuffer(self.queue, ptr, 1, 0, count*4, host, 0,
                                           None, None), 'download')

    def run(self, stage, count, *args):
        kernel = self.kernels[stage]
        for i, value in enumerate(args):
            _check(self.cl.clSetKernelArg(kernel, i, C.sizeof(value), _ref(value)), stage)
        _check(self.cl.clEnqueueNDRangeKernel(self.queue, kernel, 1, None, _ref(N(count)),
                                              None, 0, None, None), stage)

    def process(self, g, params, source, out, negative, spectral, density, pre, sigma, scan, neg):
        pixels, n = g.w*g.h, g.ow*g.oh
        count = pixels * 3
        profile = (F * 25).from_address(params)
        layout = g
        if not self.fp64:
            layout = C.create_string_buffer(C.string_at(_ref(g), C.sizeof(g)), C.sizeof(g))
            (F*4).from_buffer(layout)[:] = (g.x0, g.y0, g.pitch, g.source_pitch)
        stamp = g.profile_id
        size = 1 if g.stock == 5 else 53**3*3
        reuse = self.developed and self.developed == g.developed_id
        self.developed = 0
        raw = self.alloc('raw', count)
        signal = self.alloc('signal', count)
        dye = self.alloc('dye', count)
        granularity = self.alloc('granularity', 4203, sigma, stamp)
        scanner = self.alloc('scan', size, scan, stamp*4+(2 if g.mode else g.paper))
        lightbox = self.alloc('neg', size, neg, stamp) if negative else P()
        result = self.alloc('out', n*3)
        original = self.alloc('original', n*3) if negative else P()
        if not reuse:
            src = self.alloc('src', count, source, g.source_id)
            chroma = self.alloc('chroma', 201*201*3, spectral, stamp)
            curves = self.alloc('curves', 4203, density, stamp)
            corrected = self.alloc('corrected', 4203, pre, stamp)
            temp = self.alloc('temp', count)
            pitch = F(g.source_pitch).value
            width = {4: 65, 7: 92, 8: 83}.get(g.stock, 50)
            spill = {7: [195, 395, 520], 8: [295, 180, 125]}.get(g.stock, [103, 80, 65])
            lens = [4., 4., 4.] if g.stock == 5 else [4.2, 4., 4.4]
            scatter = profile[:6]
            if g.stock in (7, 8, 9):
                spread = {7: 16, 8: 34, 9: 17}[g.stock]
                scatter = [F((x*x + spread*spread)**.5).value for x in scatter]
            spreads = (scatter[:3], scatter[3:6], [width]*3, spill,
                       [profile[9]]*3, [x*g.print_blur for x in lens])
            weights, radii = _filters(tuple(tuple(s) for s in spreads), pitch)
            factors = self.alloc('filters', weights.size, weights.ctypes.data)
            a, b, z = ((.28, .059, .007) if g.stock <= 1 else (.015, .005, 0))
            if g.stock == 7:
                a, b, z = .025, .15, .31
            elif g.stock == 8:
                a, b, z = .55, .14, .045
            a, b, z = tuple(F(g.halation*F(x).value).value for x in (a, b, z))
            if g.stock == 5:
                b = z = a

            def blur(i, start, end, gain=(1., 1., 1.), add=False):
                spec = (factors, I(i*129*3), I(radii[i]), I(g.w), I(g.h))
                args = (I(int(add)), *(F(x) for x in gain))
                if radii[i]:
                    self.run('filter_axis', count, start, temp, *spec, I(0), *args)
                    start = temp
                self.run('filter_axis', count, start, end, *spec, I(1), *args)

            self.run('expose', pixels, layout, src, chroma, raw)
            blur(0, raw, signal, tuple(1.-x for x in profile[6:9]))
            blur(1, raw, signal, profile[6:9], True)
            if a > 0:
                blur(2, raw, signal, (a, b, z), True)
                if g.stock in (0, 1, 7, 8):
                    self.run('spill', count, raw)
                    gain = (a*F(1.65).value, b*F(.8).value, 0.)
                    if g.stock in (7, 8):
                        spill_scale = (.115, 1.17, 2.65) if g.stock == 7 else (.92, .22, .035)
                        gain = tuple(g.halation*F(x).value for x in spill_scale)
                    blur(3, raw, signal, gain, True)
            self.run('inhibit', pixels, profile, signal, curves, raw, dye, F(a), F(b), F(z))
            if g.stock != 5:
                blur(4, dye, signal)
            self.run('develop', count, layout, raw, signal, corrected, dye)
            if g.bleach > 0 and g.stock != 5:
                self.run('bleach', pixels, layout, dye)
            if g.paper and not g.mode and g.layer < 0 and pitch < 13*g.print_blur:
                blur(5, dye, signal)
        self.run('scan_film', n, layout, profile, raw, dye, signal, granularity, scanner,
                 lightbox, result, original)
        self.read(result, out, n*3)
        if negative:
            self.read(original, negative, n*3)
        self.developed = g.developed_id


@lru_cache(maxsize=24)
def _filters(spreads, pitch):
    s = np.maximum(.01, np.array(spreads, dtype='f') / pitch)
    k = np.arange(129, dtype='f')
    with np.errstate(under='ignore'):
        weights = np.exp(-.5*k*k / (s*s)[..., None])
    summands = weights * 2.
    summands[..., 0] = 1.
    weights /= np.cumsum(summands, -1)[..., -1:]
    radii = np.minimum(128, np.ceil(3.*s.max(-1))).astype(int)
    radii[(weights[..., 1] == 0).all(-1)] = 0
    return weights, radii


def available():
    """Use the first working GPU matching an optional adapter substring."""
    global _renderer, _error
    with _lock:
        if _renderer:
            return True
        preferred = os.environ.get('SILVERCELLAR_OPENCL_DEVICE', '').lower()
        _error = 'No matching GPU device'
        try:
            for dev, label, fp64 in _devices():
                if preferred not in label.lower():
                    continue
                try:
                    _renderer = _Renderer(dev, label, fp64)
                    _error = ''
                    return True
                except OSError as exc:
                    _error = str(exc)
        except OSError as exc:
            _error = str(exc)
        return False


def name():
    with _lock:
        return _renderer.label if available() else ''


def diagnostic():
    return _error


def process(plan, *pointers):
    """A lease spans all commands through the last blocking read."""
    global _error
    from .engine import _Geometry
    with _lock:
        if not available():
            return -1001
        try:
            _renderer.process(C.cast(plan, C.POINTER(_Geometry)).contents, *pointers)
            return 0
        except (DriverError, MemoryError) as exc:
            _error = str(exc)
            _renderer.clear()
            code = getattr(exc, 'code', -4)
            return 2 if code in (-4, -5, -6, -61) else -1002


@atexit.register
def release():
    global _renderer
    with _lock:
        if _renderer:
            _renderer.close()
            _renderer = None

