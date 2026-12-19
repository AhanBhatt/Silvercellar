"""Measure the actual Strata workspace in a disposable catalog on a Windows desktop.

Run as python -m validation.strata_navigation. No screenshots, swaps from
another widget, or worker completion notifications count as viewport paints.
"""
import argparse
from hashlib import sha256
import json
import math
from pathlib import Path
import platform
import tempfile
import time

import numpy as np
from PySide6.QtCore import Qt, qVersion
from PySide6.QtTest import QTest

from silvercellar.__main__ import app
from silvercellar.model import Settings
from silvercellar.window import Window, DEMOS
from validation.benchmark import Memory


def wait(qt, condition, timeout=90):
    end = time.perf_counter()+timeout
    while not condition():
        qt.processEvents()
        if time.perf_counter()>end:
            raise TimeoutError("No viewport update")
        if not condition():
            time.sleep(.001)


def source_digest():
    names = sorted(Path("silvercellar").glob("strata*.py"))
    names += [Path("silvercellar/emulsion.py"), Path("silvercellar/physical/renderer.cu")]
    return {p.name:sha256(p.read_bytes().replace(b"\r\n",b"\n")).hexdigest() for p in names}


def measure(qt,w,frames,target=None):
    w.viewer.motion = False
    w.resize(1440,924)
    w.show()
    w.change(Settings(stock=4,seed=417))
    wait(qt,lambda:not w.loading and not w.viewer.positive.isNull() and not w.debounce.isActive())
    start = time.perf_counter()
    QTest.keyClick(w,Qt.Key_M)
    if w.mode!=4:
        w.scope.click()  # Qt shortcuts require a foreground window
    s = w.strata
    p,b = s.panes
    wait(qt,lambda:p.batch is not None and p.surface.isVisible() and not p.pending)
    qt.processEvents()
    first = 1000*(time.perf_counter()-start)
    if target:
        dpr = p.devicePixelRatioF()
        w.setFixedSize(w.width()+round(target[0]/dpr)-p.width(),
                 w.height()+round(target[1]/dpr)-p.height())
        QTest.qWait(200)
        wait(qt,lambda:not p.pending)
    gl = hasattr(p.surface,"frameSwapped")
    # Exclude this synchronous readback from the timed event loop.
    physical = p.surface.capture().size().toTuple()
    if target and tuple(target)!=physical:
        raise ValueError(f"Requested {target}, got {physical}")
    result = dict(os=platform.platform(), qt=qVersion(), backend=p.surface.backend,
        frame=Path(w.path).name, recipe=json.loads(w.settings.dump()),
        input_sha256=sha256(Path(w.path).read_bytes()).hexdigest(),
        initial_batch_ms=round(first,2), display_ratio=w.devicePixelRatioF(),
        viewport=[p.width(),p.height()], window=[w.width(),w.height()],
        framebuffer_pixels=physical,screen_logical=list(w.screen().size().toTuple()),
        source_sha256=source_digest(), frames_per_trial=frames, trials=[])
    swaps = []
    painted = []
    p.surface.painted.connect(lambda:painted.append(time.perf_counter()))
    if gl:
        p.surface.frameSwapped.connect(lambda:swaps.append(time.perf_counter()))
    def frame(action):
        t0 = time.perf_counter()
        old = len(painted)
        action()
        while len(painted)<=old or (gl and (not swaps or swaps[-1]<painted[old])):
            qt.processEvents()
            if time.perf_counter()-t0>30:
                raise TimeoutError("Incomplete Qt frame")
        return 1000*((swaps[-1] if gl else painted[-1])-t0)

    def trial(label,mode,pan=False,dual=False):
        w.modes.pick(mode)
        s.reset()
        if dual!=s.comparing:
            w.set_comparison("compare" if dual else "single",s)
        s.appearance.pick(int(mode==2))
        QTest.qWait(120)
        wait(qt,lambda:not p.pending and (not dual or b.batch is not None and not b.pending))
        def step(i):
            if pan:
                s.camera.pan(13.,math.sin(i*.04)*6.,p.field)
            else:
                s.camera.orbit(2.3*math.sin(i*.055),3.1*math.cos(i*.044))
            s.refresh()
        for i in range(12):
            frame(lambda:step(i))
        start = time.perf_counter()
        times = [frame(lambda:step(i)) for i in range(frames)]
        elapsed = time.perf_counter()-start
        stats = dict(name=label, fps=round(frames/elapsed,2),
            p50_ms=round(float(np.median(times)),3),
            p95_ms=round(float(np.percentile(times,95)),3),
            worst_ms=round(max(times),3),
            over_16_67_ms=sum(x>1000/60 for x in times),
            stride=p.job.stride, sites=len(p.batch), pitch_um=s.camera.pitch,
            tile_cache_bytes=sum(v.cache.used for v in s.panes),
            frame_ms=[round(x,3) for x in times])
        result["trials"].append(stats)
        print(label,stats["fps"],stats["p95_ms"],flush=True)
        assert not p.issue and not b.issue
    trial("Orbit",1)
    trial("Pan",1,pan=True)
    trial("Section",2)
    trial("Light",3)
    trial("Two stocks",1,dual=True)
    result["completion"] = "QOpenGLWidget.frameSwapped after painted" if gl else "QWidget painted"
    return result


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--frames",type=int,default=180)
    args.add_argument("--pixels",type=int,nargs=2,metavar=("W","H"),
                      help="Resize the window for this physical viewport. May extend off screen.")
    args.add_argument("--output",type=Path,default=Path("validation/strata-navigation.json"))
    options = args.parse_args()
    qt = app()
    with tempfile.TemporaryDirectory() as temp, Memory() as memory:
        w = Window(Path(temp),[DEMOS[0]])
        try:
            result = measure(qt,w,options.frames,options.pixels)
        finally:
            w.close()
            qt.processEvents()
    result["peak_rss_mib"]=round(memory.rss_peak,2)
    if memory.vram is not None:
        result.update(system_gpu_start_mib=round(memory.vram,2),
                      system_gpu_peak_mib=round(memory.vram_peak,2),
                      driver=memory.gpu.driver, adapter=memory.gpu.name)
    options.output.write_text(json.dumps(result,indent=2)+"\n",encoding="utf-8",newline="\n")


if __name__=="__main__":
    main()
