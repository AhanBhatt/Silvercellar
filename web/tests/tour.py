"""Encode the Edge compositor frames at the timestamps recorded by tour.cjs."""
import bisect, json
from pathlib import Path
import av
from PIL import Image

folder = Path(".cache/browser-tour")
frames = sorted(json.loads((folder/"frames.json").read_text()))
times = [t - frames[0][0] for t, _ in frames]
gallery = Path("docs/gallery")
fps = 24
small = []
source = None
with av.open(str(gallery/"browser.mp4"), "w") as output:
    video = output.add_stream("libx264", rate=fps)
    video.cctx.width, video.cctx.height, video.cctx.pix_fmt = 1280, 832, "yuv420p"
    video.cctx.options = {"crf": "18", "preset": "medium"}
    for j in range(round((times[-1]+.8)*fps)):
        name = frames[bisect.bisect_right(times, j/fps)-1][1]
        if name != source:
            source = name
            img = Image.open(folder/name).convert("RGB")
            assert img.size == (1280,832)
        if j%3==0:
            small.append(img.resize((800,520),Image.Resampling.LANCZOS))
        for packet in video.encode(av.VideoFrame.from_image(img)):
            output.mux(packet)
    for packet in video.encode():
        output.mux(packet)
small[0].save(gallery/"browser.gif", save_all=True, append_images=small[1:],
              optimize=True, loop=0, duration=[120,130]*(len(small)//2)+[120]*(len(small)%2))

