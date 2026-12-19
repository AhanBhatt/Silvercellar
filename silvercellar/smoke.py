"""End-to-end exercise for release builds, isolated from the user's catalog."""
import json
import shutil
import time
import traceback
from pathlib import Path
from PySide6.QtCore import Qt
from .window import Window, DEMOS
from .model import Settings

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
        if not target.grab().save(str(output/(name+".png"))):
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
        assert w.settings.stock==0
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
        w.scope_mode()
        wait(lambda: not w.viewer.micro.isNull())
        capture("scope")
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
        wait(lambda: w.queue.current is None)
        jobs=db.jobs()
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
        result["passed"]=True
    except BaseException:
        result["passed"]=False
        result["exception"]=traceback.format_exc()
    finally:
        if w and not w.closed:
            w.close()
        (output/"smoke.json").write_text(json.dumps(result,indent=2),encoding="utf-8")
    return 0 if result["passed"] else 1
