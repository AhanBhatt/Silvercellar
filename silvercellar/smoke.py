"""End-to-end exercise for release builds, isolated from the user's catalog."""
import json
import shutil
import time
import traceback
from pathlib import Path
from PySide6.QtCore import Qt
from .window import Window, DEMOS
from .model import Settings
from .stocks import DEFAULT_STOCK

def smoke(app,folder):
    output=Path(folder).resolve()
    output.mkdir(parents=True,exist_ok=True)
    result={}
    w=None
    def wait(predicate):
        end=time.monotonic()+90
        while time.monotonic()<end:
            app.processEvents()
            if predicate():
                return
            if w.status.text()=="Could not develop":
                raise RuntimeError(w.status.toolTip())
            time.sleep(.015)
        raise RuntimeError("Timed out. "+w.status.text()+" "+w.status.toolTip())

    def capture(name):
        for _ in range(3):
            app.processEvents()
        target=w.queue if name=="queue" else w
        shot=target.grab()
        if name in ("scope","section","light","comparison"):
            # Sample the composed window, away from the HUD and the split.
            for pane in w.strata.panes:
                if not pane.isVisible():
                    continue
                center=pane.mapTo(w,pane.rect().center())
                ratio=shot.devicePixelRatioF()
                patch=shot.copy(round(center.x()*ratio)-64, round(center.y()*ratio)-64,128,128)
                check_pixels(patch.toImage())
        if not shot.save(str(output/(name+".png"))):
            raise RuntimeError("Screenshot failed")
    try:
        from . import imaging
        import rawpy
        import pillow_heif
        result["codecs"]=[rawpy.__version__,pillow_heif.__version__]
        imaging.read(DEMOS[0],max_side=256)
        samples=output/"samples"
        if samples.is_dir():
            result["inputs"]={p.name:list(imaging.read(p).shape) for p in samples.iterdir()
                              if p.is_file() and p.suffix.lower() in imaging.EXTENSIONS}
        root=output/"local"
        test=output/"Test photograph.jpg"
        shutil.copyfile(DEMOS[0],test)
        w=Window(root)
        w.setAttribute(Qt.WA_DontShowOnScreen)
        w.queue.setAttribute(Qt.WA_DontShowOnScreen)
        w.resize(1440,924)
        w.viewer.motion=False
        w.show()
        w.import_files([test])
        wait(lambda: not w.viewer.positive.isNull() and not w.pending)
        result["device"]=w.info.text()
        capture("darkroom")
        w.rail.apply(exposure=.25)
        wait(lambda: not w.debounce.isActive() and not w.loading)
        w.duplicate()
        w.rail.apply(stock=3)
        wait(lambda: not w.debounce.isActive() and not w.loading)
        w.history(-1)
        assert w.settings.stock==DEFAULT_STOCK
        w.history(1)
        assert w.settings.stock==3
        w.switch(1)
        wait(lambda: len(w.comparison.tiles)==6)
        capture("contact")
        w.apply_tile(0)
        w.switch(2)
        wait(lambda: len(w.comparison.tiles)==5)
        capture("strip")
        w.apply_tile(3)
        wait(lambda: not w.loading)
        assert w.settings.exposure==1
        w.split.click()
        capture("split")
        w.split.click()
        capture("side-by-side")
        w.split.click()
        w.scope_mode()
        view=w.strata.panes[0]
        wait(lambda: view.batch is not None and not view.pending)
        if not len(view.batch):
            raise RuntimeError("Strata returned an empty emulsion")
        result["strata_sites"]=len(view.batch)
        result["strata_device"]=view.surface.backend
        import numpy as np
        def check_pixels(im):
            from PySide6.QtGui import QImage
            im=im.convertToFormat(QImage.Format_RGBA8888)
            if im.isNull() or np.frombuffer(im.constBits(),dtype=np.uint8).reshape(
                    im.height(),im.bytesPerLine())[:,:im.width()*4].reshape(-1,4)[:,:3].std(axis=0).max()<.4:
                raise ValueError("Empty microscope frame")
        def verify_surface(pane):
            check_pixels(pane.surface.capture())
        # A software surface paints asynchronously. Resolve the current
        # pose before sampling the complete window for the evidence record.
        verify_surface(view)
        capture("scope")
        w.modes.pick(2)
        w.strata.appearance.pick(1)
        w.strata.tracks["separation"][0].setValue(160)
        verify_surface(view)
        capture("section")
        w.modes.pick(3)
        wait(lambda:w.strata.reading.isVisible())
        verify_surface(view)
        capture("light")
        w.modes.pick(1)
        w.dual.click()
        w.dual.click()
        b=w.strata.panes[1]
        wait(lambda:b.batch is not None and not b.pending and not view.pending)
        verify_surface(view)
        verify_surface(b)
        capture("comparison")
        x,y=w.strata.camera.xy
        w.modes.pick(0)
        wait(lambda:view.detail is not None and b.detail is not None)
        assert tuple(w.strata.camera.xy)==(x,y)
        w.strata.actual.click()
        wait(lambda:all(p.detail is not None and p.detail[0][-1]==p.field.pitch and
                        not p.pending for p in (view,b)))
        for p in (view,b):
            _,region = w.strata.camera.pixel_grid(p.field,p.width(),p.height(),p.devicePixelRatioF())
            if region!=p.detail[0]:
                raise RuntimeError("Misaligned 1:1 export grid")
        from PySide6.QtCore import QPointF
        view.pick_pixel(QPointF(view.rect().center()))
        wait(lambda:w.strata.reading.isVisible() and "B RGB" in w.strata.reading.text())
        capture("native")
        result["native_grid"]=True
        result["strata_views"]=["grains","section","light","compare","photo","1:1"]
        w.switch(3)
        capture("table")
        w.switch(0)
        db=w.catalog
        job=db.frame(w.key)
        db.enqueue([job],output,"jpeg")
        db.enqueue([job],output,"tiff16")
        db.enqueue([job],output,"tiff32")
        db.enqueue([job],output,"png")
        db.enqueue([job],output,"original")
        w.queue.pump()
        w.show_jobs()
        capture("queue")
        # pump() starts the next queued item synchronously on completion.
        # A slow CPU can take over 90 seconds to encode the entire batch.
        # Apply the existing watchdog separately to each serial export.
        result["export_wait_seconds"]={}
        while w.queue.current is not None:
            current=w.queue.current
            kind=next(j["kind"] for j in db.jobs() if j["id"]==current)
            started=time.monotonic()
            try:
                wait(lambda: w.queue.current!=current)
            except RuntimeError as exc:
                raise RuntimeError(f"Export {kind} stalled at {w.queue.percent:.1%}") from exc
            result["export_wait_seconds"][kind]=round(time.monotonic()-started,3)
        jobs=db.jobs()
        assert len(jobs)==5
        result["exports"]={j["kind"]:j["state"] if j["state"]=="done" else j["result"] for j in jobs}
        assert all(j["state"]=="done" and Path(j["result"]).stat().st_size>1000 for j in jobs)
        assert test.read_bytes()==DEMOS[0].read_bytes()
        seed=w.settings.seed
        w.queue.close()
        w.close()
        w=Window(root)
        w.setAttribute(Qt.WA_DontShowOnScreen)
        w.show()
        wait(lambda: not w.viewer.positive.isNull())
        assert w.settings.seed==seed and w.settings.exposure==1
        result["reopened"]=True
        from . import engine, masks, advisor, exchange, video, studio
        from .model import STOCKS
        from .motion import MotionDialog
        import av, cv2
        src=imaging.read(test,240)
        mask=masks.subject(src)
        assert mask.shape==src.shape[:2]
        styles=advisor.suggest(src,Settings())
        assert len(styles)==5
        custom=Settings(stock=len(STOCKS)-1,lens="Canon FD",temperature=1.5,
                        scanner="Frontier",format="16mm",bleach=.35)
        photo=engine.render(src,custom,max_size=240)
        imaging.write(output/"frame.exr",photo,"exr")
        assert imaging.read(output/"frame.exr").shape==src.shape
        exchange.save_recipe(output/"recipe.silver",custom)
        assert exchange.load_recipe(output/"recipe.silver",custom.seed)==custom
        exchange.export_cube(output/"look.cube",custom,17)
        source_clip=output/"input.mp4"
        with av.open(str(source_clip),"w") as media:
            stream=media.add_stream("libx264",rate=24)
            stream.width=src.shape[1]
            stream.height=src.shape[0]
            stream.pix_fmt="yuv420p"
            for a in (src,photo,src):
                for packet in stream.encode(av.VideoFrame.from_ndarray(imaging.display(a),format="rgb24")):
                    media.mux(packet)
            for packet in stream.encode():media.mux(packet)
        clip=video.analyze(source_clip)
        movie=video.export(clip,video.Timeline(Settings(stock=2)),output/"output.mp4")
        with av.open(str(movie)) as data:
            assert len(list(data.decode(video=0)))==3
        result["additional"]=dict(stocks=len(STOCKS),suggestions=len(styles),opencv=cv2.__version__,
                                  pyav=av.__version__,frames=3,exr=True,recipe=True,subject=True)

        result["passed"]=True
    except BaseException:
        result["passed"]=False
        result["exception"]=traceback.format_exc()
    finally:
        if w and not w.closed:
            w.close()
        (output/"smoke.json").write_text(json.dumps(result,indent=2),encoding="utf-8")
    return 0 if result["passed"] else 1
