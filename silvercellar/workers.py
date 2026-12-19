"""Render work stays off Qt's event thread. Use an independent lane for exports."""
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from pathlib import Path
import threading
import time
import traceback
from PySide6.QtCore import QObject, Signal
from PySide6.QtGui import QImage
from .catalog import atomic_output, destination
from .model import Settings, STOCKS
from .stocks import CATALOG

class Interrupted(Exception):
    pass

_preview_tasks = ThreadPoolExecutor(2, thread_name_prefix='display')


def _prime(stock):
    """Overlap cold profile decompression and display setup with camera I/O."""
    from . import engine, imaging, darkroom
    engine._profile(CATALOG[stock].profile)
    imaging._display_table()


def bitmap(rgb, monitor=True):
    from . import imaging
    if monitor is True:
        monitor = imaging.monitor_profile()
    h, w = rgb.shape[:2]
    if not monitor and 100000 <= rgb.size < 2**31 and w % 4 == 0:
        import numpy as np
        # Write into Qt-owned, aligned scan lines. No intermediate RGB copy
        # or externally owned buffer is attached to the queued signal.
        result = QImage(w, h, QImage.Format_RGB888)
        if result.isNull():
            raise MemoryError('Could not allocate the preview')
        out = np.frombuffer(result.bits(), np.uint8).reshape(h, w, 3)
        imaging._fast8(rgb, exact=False, out=out)
        return result
    data = imaging.display(rgb, monitor=monitor)
    h, w = data.shape[:2]
    return QImage(data.data, w, h, data.strides[0], QImage.Format.Format_RGB888).copy()

def original_region(source, region, pitch, check):
    """Sample the cropped original at the scan's pixel centers in linear light."""
    import numpy as np
    cx, cy, w, h, spacing = region
    def axis(center, count, length):
        position = center*length + (np.arange(count)+.5-count*.5)*(spacing/pitch) - .5
        position = np.clip(position, 0, length-1)
        index = position.astype(np.intp)
        return index, np.minimum(index+1, length-1), (position-index).astype(np.float32)

    x0, x1, ax = axis(cx, w, source.shape[1])
    y0, y1, ay = axis(cy, h, source.shape[0])
    output = np.empty((h, w, source.shape[2]), np.float32)
    for start in range(0, h, 64):
        check()
        rows = slice(start, start+64)
        def interpolate(y):
            left = source[y[rows, None], x0]
            return left + (source[y[rows, None], x1] - left) * ax[None, :, None]
        top = interpolate(y0)
        output[rows] = top + (interpolate(y1)-top)*ay[rows, None, None]
    return output

class Lane(QObject):
    """One running task and at most one latest preview request."""
    reply = Signal(object)
    def __init__(self, callback, name):
        super().__init__()
        self.pool = ThreadPoolExecutor(1, thread_name_prefix=name)
        self.reply.connect(callback)
        self.event = threading.Event()
        self.ticket = 0
        self.future = None

    def stop(self):
        self.event.set()
        self.ticket += 1
        if self.future:
            self.future.cancel()

    def submit(self, fn, *args, latest=True):
        if latest:
            self.stop()
        ticket = self.ticket
        event = self.event = threading.Event()
        def emit(topic, data):
            if not event.is_set():
                self.reply.emit((ticket, topic, data))
        def run():
            try:
                return fn(emit, event, *args)
            except Interrupted:
                return 'halted', None
            except Exception as exc:
                traceback.print_exc()
                error = str(exc) or type(exc).__name__
                emit('error', error)
                return 'error', error
        self.future = self.pool.submit(run)
        return self.future

    def close(self):
        self.stop()
        self.pool.shutdown(wait=True, cancel_futures=True)

def sheet_offset(stock):
    """Keep the last page full, including when the current stock is Aura."""
    return min(stock // 6 * 6, max(0, len(STOCKS) - 6))


class Developer:
    def __init__(self):
        self.key = self.source = self.ev = None
        self.preview_key = self.preview = self.before = None
        self.positive_only = False

    def process(self, emit, stop, path, settings, mode, size, region=None, layer=-1):
        from . import engine, imaging
        def check(*_):
            if stop.is_set():
                raise Interrupted()
        positive_only = self.positive_only
        key = (path, Path(path).stat().st_mtime_ns)
        if key != self.key:
            self.source = self.key = None
            self.preview_key = self.preview = self.before = None
            primed = _preview_tasks.submit(_prime, settings.stock)
            self.source = imaging.read(Path(path))
            self.ev = engine.meter(self.source)
            self.aura_light = None
            primed.result()
            self.key = key
        check()
        source = self.source
        crop = engine.crop(source, settings)
        h, w = crop.shape[:2]
        emit('meta', (w, h, engine.pitch(source, settings), self.ev, engine.device()))
        if mode in (0, 1, 2, 6):
            cache_key = (key, settings.format, size)
            if self.preview_key != cache_key:
                self.preview = imaging.resize(crop, size)
                self.preview_id = engine.cache_id()
                self.before = bitmap(self.preview)
                self.preview_key = cache_key
            source = self.preview
        def render(s, **kw):
            check()
            if CATALOG[s.stock].native == 8 and self.aura_light is None:
                self.aura_light = engine.aura_light(self.source)
            return engine.render(source, s, meter_ev=self.ev, progress=check, _light=self.aura_light, **kw)
        if mode == 0:
            # Both sides of a comparison share one transform. Even the original is monitor managed.
            emit('original', self.before)
            check()
            if positive_only:
                emit('positive', bitmap(render(settings, max_size=size, source_id=self.preview_id)))
                return
            neg, pos = render(settings, max_size=size, negative='both', source_id=self.preview_id)
            monitor = imaging.monitor_profile()
            pending = _preview_tasks.submit(bitmap, neg, monitor)
            display = bitmap(pos, monitor)
            emit('negative', pending.result())
            emit('positive', display)
        elif mode in (1, 2):
            start = sheet_offset(settings.stock)
            for i in range(min(6, len(STOCKS)-start) if mode == 1 else 5):
                s = replace(settings, stock=start+i) if mode == 1 else replace(settings, exposure=i-2)
                emit('tile', (i, bitmap(render(s, max_size=size))))
            emit('ready', None)
        elif mode == 5:
            neg, pos = render(settings, region=region, negative='both')
            original = original_region(crop, region, engine.pitch(source, settings), check)
            check()
            emit('detail', (region, bitmap(pos), bitmap(original), bitmap(neg)))
        elif mode == 6:
            emit('overview', bitmap(render(settings, max_size=size, source_id=self.preview_id)))

def thumbnail(emit, stop, key, path, edits):
    from . import imaging, engine
    try:
        image = imaging.read(Path(path), max_side=540)
        emit('thumb', (key, None, bitmap(image)))
        if not stop.is_set():
            enhanced = engine.render(image, Settings.load(edits), max_size=440)
            emit('thumb', (key, edits, bitmap(enhanced)))
    except Exception as err:
        emit('badthumb', (key, str(err)))

def export_job(emit, stop, job, control):
    from . import imaging, engine
    started = time.monotonic()
    def progress(done):
        if stop.is_set():
            raise Interrupted()
        if control.is_set():
            raise Interrupted()
        elapsed = time.monotonic() - started
        emit('progress', (done, int(min(86400, elapsed*(1-done)/max(done,.001)))))
    try:
        path = Path(job['path'])
        kind = job['kind']
        progress(0)
        output = None
        if kind != 'original':
            image = imaging.read(path)
            progress(.08)
            output = engine.render(image, Settings.load(job['edits']), meter_ev=engine.meter(image),
                                   progress=lambda fraction: progress(.08 + .82*fraction))
            del image
        progress(.92)
        with atomic_output(destination(job)) as (temp, result):
            imaging.write(temp, output, kind, source=path, strip_gps=bool(job['strip']))
            progress(.99)
        outcome = ('done', str(result[0]))
    except Interrupted:
        outcome = ('halted', None)
    emit(*outcome)
    return outcome
