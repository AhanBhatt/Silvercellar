"""Encode the Edge compositor frames at the timestamps recorded by tour.cjs or phone-gallery.cjs."""
import argparse, bisect, json
from contextlib import nullcontext
from pathlib import Path
import av
from PIL import Image

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--phone', action='store_true', help='Use the 390 × 844 mobile recording')
phone = parser.parse_args().phone
folder = Path(".cache/phone-gallery" if phone else ".cache/browser-tour")
stem = "phone-strata" if phone else "browser"
size = (390,844) if phone else (1280,832)
thumbnail = (300,649) if phone else (800,520)
frames = sorted(json.loads((folder/"frames.json").read_text()))
times = [t - frames[0][0] for t, _ in frames]
gallery = Path("docs/gallery")

if phone:
    # One shared palette keeps the static controls stable. The GIF encoder
    # can then store only the rectangle that changes as the divider travels.
    delays, names = zip(*json.loads((folder/"split.json").read_text()))
    with Image.open(folder/names[len(names)//2]) as middle:
        palette = middle.convert("RGB").quantize(colors=256)

    def split_frame(name):
        with Image.open(folder/name) as image:
            assert image.size == size
            return image.convert("RGB").quantize(palette=palette, dither=Image.Dither.NONE)

    split_frame(names[0]).save(
        gallery/"phone-split.gif", save_all=True, loop=0, optimize=False,
        palette=palette.getpalette(), duration=delays,
        append_images=(split_frame(name) for name in names[1:]))

fps = 24
small = []
source = None
with (nullcontext() if phone else av.open(str(gallery/(stem+".mp4")), "w")) as output:
    if output is not None:
        video = output.add_stream("libx264", rate=fps)
        video.cctx.width, video.cctx.height, video.cctx.pix_fmt = *size, "yuv420p"
        video.cctx.options = {"crf": "18", "preset": "medium"}
    for j in range(round((times[-1]+.8)*fps)):
        name = frames[bisect.bisect_right(times, j/fps)-1][1]
        if name != source:
            source = name
            img = Image.open(folder/name).convert("RGB")
            # Capturing a still during mobile playback can produce a
            # full device-resolution compositor frame for that timestamp.
            assert img.size == size or (phone and img.size == (780, 1688))
        if j%3==0:
            small.append(img.resize(thumbnail,Image.Resampling.LANCZOS))
        if output is not None:
            for packet in video.encode(av.VideoFrame.from_image(img)):
                output.mux(packet)
    if output is not None:
        for packet in video.encode():
            output.mux(packet)
small[0].save(gallery/(stem+".gif"), save_all=True, append_images=small[1:],
              optimize=True, loop=0, duration=[120,130]*(len(small)//2)+[120]*(len(small)%2))

