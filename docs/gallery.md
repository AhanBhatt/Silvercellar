# Printing notes

[Open the comparison page from a local copy](gallery/index.html) or extract the Gallery ZIP and open **index.html** in your browser. The page uses local images and works offline. Move the divider with a finger, mouse or arrow keys. The two links under the photograph open the full-size JPEGs.

## Compare films

Choose **Browse 53 individual proofs** below the contact sheet or open [library.html](gallery/library.html) locally. Filter by maker, stock family or evidence, then choose two cards. The first selection stays active when changing filters. Use the two menus above the comparison to switch stock independently. Click a photograph for its 1280 px proof, or press Escape to return to the library. Each proof uses the same 35 mm gate, meter reading and seed. The printed speed is the catalog exposure index.

## The photographs

The [source inventory](../scripts/photos.json) records the download URL, version, license, camera and SHA-256 of each original. The camera files come from [raw.pixls.us](https://raw.pixls.us/) under CC0. Greg Zaal made [Hansaplatz](https://polyhaven.com/a/hansaplatz) and Andreas Mischok made [Urban Street 02](https://polyhaven.com/a/urban_street_02) for Poly Haven, also CC0. Silvercellar projects the panoramas into rectilinear views for its desktop samples. The Urban Street sample appears in the roll.

| Photograph | Camera or source | Development |
| --- | --- | --- |
| [Hamburg](gallery/harbor.jpg) | 804.NEF · Nikon D40X | Daylight 50D, exposure +0.35 EV, contrast 1.11, balance +0.09 |
| [Hansaplatz](gallery/night.jpg) | Bundled SDR crop of the HDR panorama | Night 640T, exposure +0.22 EV |
| [Geranium](gallery/flowers.jpg) | 2088.ARW · Sony DSLR-A500 | Gold 200, exposure +0.55 EV, print |
| [Lakeside](gallery/lake.jpg) | 4264.DNG · iPhone 12 Pro | Silver 400, contrast 1.12 |

The digital side is Silvercellar's decoded, display-encoded photograph. The developed side starts from the same linear array. Both use JPEG quality 95, 4:4:4, for the gallery. The [cover](gallery/cover.jpg) uses the Hamburg print. The [contact sheet](gallery/sheet.jpg) uses the unadjusted source, seed 212067 and a single meter reading across all stocks. The grain, halation and lens plates isolate selected controls at the sampling and exposure settings in [gallery.py](../scripts/gallery.py).

## Experiments and recordings

- [Reference match](gallery/match.jpg) starts with an 1100 px Hamburg photograph. A Silver 400 development with contrast 1.08 and grain 0.8 serves as the target. The search returns three editable attempts. Load [A](gallery/match-1.json), [B](gallery/match-2.json) or [C](gallery/match-3.json) through **Exchange → Load recipe**. All three files were checked with the desktop loader. This exercise uses a synthetic reference. [Actual film scans](comparison.md#what-transfers-to-real-film) are evaluated separately.
- [From import to microscope](gallery/develop.mp4) and [reference to roll](gallery/match.mp4) are silent, scripted recordings of the Windows Qt application at 1440 × 924. The recorder captures completed widget paints from an isolated catalog. It holds each view for reading and omits processing waits. These are workflow demonstrations. Use the [latency tests](performance.md) for responsiveness.
- [Three exposures](gallery/motion.mp4) is a six-second development rendered through the [Motion dialog](gallery/motion.png). The input is a sequence of digital camera moves over Hamburg, Geranium and Lakeside. Each lasts two seconds. At frames 48 and 96, keyframes change film. The source and export use 1920 × 1080 at 24 fps. The [script](../scripts/motion_gallery.py) checks the two hard cuts and all 144 exported timestamps.
- [Sixty proofs](gallery/roll.png) compares the first match, Portrait 400 and Night 640T. The roll contains two samples, three camera files and 15 reframed details made from the four digital images. The [review view](gallery/review.png) shows the lighting and exposure controls.
- The [source curves](gallery/science.png) plot the [published chart readings](../validation/README.md). [Timing](gallery/timing.png) and [renderer comparison](gallery/comparison.png) use the committed JSON observations. The [film plate](gallery/process.png) uses a negative, a microscope region and a 2383 print of Hansaplatz. The [architecture](gallery/architecture.png) shows which stages stills and motion share.

## Reproduction

Run in the [locked Windows development environment](BUILD.md) from the source root. The first command downloads missing input photographs. The rest work from local files. The scripts write to this repository’s gallery directory. They do not read the user's catalog. The still plates use the Windows fonts Georgia, Consolas and Segoe UI. Font files are excluded from the distribution.

```powershell
.venv/Scripts/python.exe scripts/fetch_photos.py --raw --demos
.venv/Scripts/python.exe -m scripts.gallery
.venv/Scripts/python.exe -m scripts.stock_gallery
.venv/Scripts/python.exe -m scripts.record
.venv/Scripts/python.exe -m scripts.motion_gallery
.venv/Scripts/python.exe -m scripts.plates
```

Refresh the [benchmarks](performance.md#reproduce) before regenerating the graphs for another system. The recorder uses real UI events and asynchronous preview workers. Window scaling, display profiles, per-import grain seeds, library versions and machine timing can affect the recordings.
