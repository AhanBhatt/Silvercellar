"""Exercise the Motion window with a six-second sequence of pans over three photographs."""
from pathlib import Path
from tempfile import TemporaryDirectory
import time
import shutil

import av
from PIL import Image, ImageOps
from PySide6.QtCore import Qt

from scripts.record import shot
from scripts.gallery import OUT, style
from silvercellar import video
from silvercellar.__main__ import app
from silvercellar.motion import MotionDialog
from validation.video import inspect


def sequence(path):
    with av.open(str(path),"w") as mux:
        stream=mux.add_stream("libx264",rate=24)
        ctx=stream.codec_context
        ctx.width,ctx.height=1920,1080
        ctx.pix_fmt="yuv420p"
        ctx.color_primaries=1
        ctx.color_trc=13
        ctx.colorspace=1
        ctx.options={"crf":"15","preset":"fast","threads":"4","g":"24"}
        for index,name in enumerate(("harbor","flowers","lake")):
            with Image.open(OUT/(name+"-source.jpg")) as picture:
                field=ImageOps.fit(picture,(2160,1296),Image.Resampling.LANCZOS)
            for n in range(48):
                u=n/47
                x,y=round((1-u if index==1 else u)*188+24),round(80+u*40)
                frame=av.VideoFrame.from_image(field.crop((x,y,x+1920,y+1080)))
                frame=frame.reformat(format="yuv420p",dst_colorspace="ITU709")
                mux.mux(stream.encode(frame))
        mux.mux(stream.encode())


def main():
    qt=app()
    with TemporaryDirectory() as tmp:
        work=Path(tmp)
        source=work/"Three exposures.mp4"
        target=work/"Motion.mp4"
        sequence(source)
        day=style("5203",exposure=.35,balance=.09,contrast=1.11)
        flower=style("gold",paper=True,exposure=.55)
        lake=style("hp5",contrast=1.12)
        dlg=MotionDialog(settings=day,path=source)
        dlg.checkpoint=work/"checkpoint.json"
        dlg.setAttribute(Qt.WA_DontShowOnScreen)
        dlg.resize(1440,924)
        dlg.show()
        def wait(fn):
            end=time.monotonic()+420
            while not fn():
                qt.processEvents()
                if time.monotonic()>end:raise TimeoutError(dlg.status.text())
                time.sleep(.01)
        try:
            wait(lambda:not dlg.screen.image.isNull())
            clip=dlg.clip
            assert len(clip)==144
            print("Cuts",clip.cuts,"transfer",clip.curve,flush=True)
            assert clip.cuts==(0,48,96) and clip.curve==video.SRGB
            dlg.line=video.Timeline(day,keys=((0,day),(48,flower),(96,lake)),audio=False)
            dlg.sync()
            key=dlg.screen.image.cacheKey()
            dlg.seek(70)
            wait(lambda:dlg.screen.image.cacheKey()!=key and dlg.number==70)
            qt.processEvents()
            shot(dlg).save(OUT/"motion.png")
            dlg.start_job(target)
            wait(lambda:not dlg.task)
            assert target.is_file(),dlg.status.text()
            info=inspect(target)
            assert len(info["times"])==144 and all(abs(t-i/24)<.0001 for i,t in enumerate(info["times"]))
            shutil.copyfile(target,OUT/"motion.mp4")
            print("144 developed frames at 24 fps",target.stat().st_size,flush=True)
        finally:
            dlg.reject()
            qt.processEvents()


if __name__=="__main__":
    main()
