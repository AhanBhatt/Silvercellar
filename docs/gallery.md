# Printing notes

[Open the comparison page from a local copy](gallery/index.html) or extract the Gallery ZIP and open **index.html** in your browser. The page uses local images and works offline. Move the divider with a finger, mouse or arrow keys. The two links under the photograph open the full-size JPEGs.

## Compare films

Choose **Browse 56 individual proofs** below the contact sheet or open [library.html](gallery/library.html) locally. Filter by maker, stock family or evidence, then choose two cards. The first selection stays active when changing filters. Use the two menus above the comparison to switch stock independently. Click a photograph for its 1280 px proof, or press Escape to return to the library. Each proof uses the same 35 mm gate, meter reading and seed. The printed speed is the catalog exposure index.

The [Arc](gallery/arc-print.jpg), [Aura](gallery/ember-print.jpg) and [Disposable](gallery/disposable-print.jpg) prints use the same [Hansaplatz frame](gallery/night-source.jpg). The stock gallery script renders all three with the default settings and seed 212067. Look at the sky around the streetlamp and the light reflected on the paving. The original Windows 2.2.0 gallery contains 53 proofs and predates these additions.

## The photographs

The [source inventory](../scripts/photos.json) records the download URL, version, license, camera and SHA-256 of each original. The camera files come from [raw.pixls.us](https://raw.pixls.us/) under CC0. Greg Zaal made [Hansaplatz](https://polyhaven.com/a/hansaplatz) and Andreas Mischok made [Urban Street 02](https://polyhaven.com/a/urban_street_02) for Poly Haven, also CC0. Silvercellar projects the panoramas into rectilinear views for its desktop samples. The Urban Street sample appears in the roll.

| Photograph | Camera or source | Development |
| --- | --- | --- |
| [Hamburg](gallery/harbor.jpg) | 804.NEF · Nikon D40X | Daylight 50D, exposure +0.35 EV, contrast 1.11, balance +0.09 |
| [Hansaplatz](gallery/night.jpg) | Bundled SDR crop of the HDR panorama | Night 640T, exposure +0.22 EV |
| [Geranium](gallery/flowers.jpg) | 2088.ARW · Sony DSLR-A500 | Gold 200, exposure +0.55 EV, print |
| [Lakeside](gallery/lake.jpg) | 4264.DNG · iPhone 12 Pro | Silver 400, contrast 1.12 |

The digital side is Silvercellar's decoded, display-encoded photograph. The developed side starts from the same linear array. Both use JPEG quality 95, 4:4:4, for the gallery. The [cover](gallery/cover.jpg) uses the Hamburg print. The [contact sheet](gallery/sheet.jpg) uses the unadjusted source, seed 212067 and a single meter reading across all stocks. The grain, halation and lens plates isolate selected controls at the sampling and exposure settings in [gallery.py](../scripts/gallery.py).

## Tutorial photographs and footage

The [illustrated feature guide](TUTORIALS.md) uses the gallery sources above and the following practice files. The first six photos are CC0 images from Wikimedia Commons. Follow each credit for the original file and license record.

| Exercise | Practice photo | Photographer |
| --- | --- | --- |
| Compose a frame and set focus | [Gondola](gallery/tutorials/source-gondola.jpg) | [Marco Ceschi](https://commons.wikimedia.org/wiki/File:Gondola_in_Venice_%28Unsplash%29.jpg) |
| Compare films and print the lake | [Pragser Wildsee](gallery/tutorials/source-mountains.jpg) | [Markus Spiske](https://commons.wikimedia.org/wiki/File:Turquoise_mountain_lake_1_%28Unsplash%29.jpg) |
| Inspect halation and the negative | [Glowing doorway](gallery/tutorials/source-doorway.jpg) | [Khusen Rustamov](https://commons.wikimedia.org/wiki/File:Human-silhouette-1725041_1280.jpg) |
| Sweep development settings | [Venice canal](gallery/tutorials/source-canal.jpg) | [Alisa Anton](https://commons.wikimedia.org/wiki/File:Canal_in_Venice_%28Unsplash%29.jpg) |
| Expose the silhouette | [Sunset](gallery/tutorials/source-silhouette.jpg) | [freestocks.org](https://commons.wikimedia.org/wiki/File:Silhouette_woman_standing_sunset_%28Unsplash%29.jpg) |
| Add the second exposure | [Misty forest](gallery/tutorials/source-forest.jpg) | [Jaymantri](https://commons.wikimedia.org/wiki/File:Nature-forest-trees-fog.jpg) |
| Detect a subject | [Bison in Snow](gallery/tutorials/studio-practice/Bison%20in%20Snow.jpg) | [Kevin C. Weber, Yellowstone National Park](https://www.flickr.com/photos/yellowstonenps/53806950949) · [U.S. public domain](https://commons.wikimedia.org/wiki/File:Bison_in_Snow_-_Flickr_-_YellowstoneNPS.jpg#Licensing) |

The two calibration targets, practice negative and narrow-gamut ICC profile are synthetic examples.

### Motion footage

- **Monarch.** The [practice clip](gallery/tutorials/motion-split-source.mp4) is a 4.5-second crop of [*Monarch butterfly 3* by Truem](https://commons.wikimedia.org/wiki/File:Monarch_butterfly_3.webm), released under [CC0](https://creativecommons.org/publicdomain/zero/1.0/). In [Motion on desktop](gallery/tutorials/motion-split-ui.jpg) and [on a phone](gallery/tutorials/motion-phone.jpg), frame 43 crosses the divider. Motion exported [one MP4](gallery/tutorials/motion-split.mp4) with the original on the left and Silver 400 on the right. The [split GIF](gallery/tutorials/motion-split.gif) is a smaller copy of that export. The [microscope recording](gallery/tutorials/motion-inspect.gif) follows the same paused frame into Strata on Aura 640T.
- **Three exposures.** The [practice video](gallery/tutorials/motion-source.mp4) uses camera moves across the Hamburg, geranium and lakeside photographs with synthesized tones. The [timeline recording](gallery/tutorials/motion-demo.gif) shows the [completed project](gallery/tutorials/motion-grade.scmotion) playing in Motion.
- **Northern lights.** The [aurora export](gallery/tutorials/motion-cinema.mp4) uses an excerpt from [NASA’s orbital time lapse](https://svs.gsfc.nasa.gov/31375), originally edited by Marit Jentoft-Nilsen. Video courtesy of the Earth Science and Remote Sensing Unit, NASA Johnson Space Center.

### Reproduce the tutorials

Build and serve the [browser app](BROWSER.md#reproduce) locally. The capture scripts use Node, Playwright Core, Edge, Playwright WebKit for the phone export, and a local server at `http://127.0.0.1:7160/`. Set `SITE` for a different local port. Make `playwright-core` and `gifenc` available to Node. Use the project's Python environment with `imagecodecs` for the profile, and FFmpeg with libx264 on the path or in `FFMPEG`. The cinema script uses curl to download the NASA footage.

```sh
node scripts/tutorials/editor.cjs
node scripts/tutorials/studio.cjs
node scripts/tutorials/library.cjs
node scripts/tutorials/motion.cjs
node scripts/tutorials/cinema.cjs
```

The editor script withholds WebGL 2 for the 3D walkthrough, checks the software canvas for rendered detail and captures the actual orbit. The Motion script reopens its project, resumes an export and checks the finished video. Pass `--rolls` for the [18 fps Super 8 export](gallery/tutorials/motion-super8.mp4) of Truem’s monarch clip, or `--split`, `--inspect` or `--timeline` to recapture another lesson. To rebuild the practice clips first, run `node scripts/tutorials/motion.cjs --sources`. This uses curl to fetch the monarch footage and FFmpeg to prepare both clips. The [phone gallery](../web/tests/phone-gallery.cjs) and [tour encoder](../web/tests/tour.py) produce the phone comparisons and rotation.

## Experiments and recordings

- [Strata](gallery/strata.mp4) shows the native microscope on the bundled Hansaplatz sample, Portrait 400 with seed 417. The comparison uses Silver 400, +0.5 EV and a one-stop push. Follow the [selected grain into the photograph](gallery/strata-pixel.png) and [read the same pixel in both developments](gallery/strata-paired.png). Rebuild the 614-frame recording, shorter GIF and full-size stills with `.venv/Scripts/python.exe -m scripts.record_strata`. The script sends real Qt input, waits for developed frames, captures the application window and holds views for reading. The recording omits calculation waits.
- [Section](gallery/strata-density.png), [chart readings](gallery/strata-response.png) and [frame times](gallery/strata-timing.png) are generated by `.venv/Scripts/python.exe -m scripts.strata_plates` from the same seeded field and the checked-in experiments. [Test conditions](STRATA_QA.md) accompany the timing observations.

- [Reference match](gallery/match.jpg) starts with an 1100 px Hamburg photograph. A Silver 400 development with contrast 1.08 and grain 0.8 serves as the target. The search returns three editable attempts. Load [A](gallery/match-1.json), [B](gallery/match-2.json) or [C](gallery/match-3.json) through **Exchange → Load recipe**. All three files were checked with the desktop loader. This exercise uses a synthetic reference. [Actual film scans](comparison.md#what-transfers-to-real-film) are evaluated separately.
- [From import to microscope](gallery/develop.mp4) and [reference to roll](gallery/match.mp4) are silent, scripted recordings of the Windows Qt application at 1440 × 924. The recorder captures completed widget paints from an isolated catalog. It holds each view for reading and omits processing waits. These are workflow demonstrations. Use the [latency tests](performance.md) for responsiveness.
- [Three exposures](gallery/motion.mp4) is a six-second development rendered through the [Motion dialog](gallery/motion.png). The input is a sequence of digital camera moves over Hamburg, Geranium and Lakeside. Each lasts two seconds. At frames 48 and 96, keyframes change film. The source and export use 1920 × 1080 at 24 fps. The [script](../scripts/motion_gallery.py) checks the two hard cuts and all 144 exported timestamps.
- [Sixty proofs](gallery/roll.png) compares the first match, Portrait 400 and Night 640T. The roll contains two samples, three camera files and 15 reframed details made from the four digital images. The [review view](gallery/review.png) shows the lighting and exposure controls.
- The [source curves](gallery/science.png) plot the [published chart readings](../validation/README.md). [Timing](gallery/timing.png) and [renderer comparison](gallery/comparison.png) use the committed JSON observations. The [film plate](gallery/process.png) uses a negative, a microscope region and a 2383 print of Hansaplatz. The [architecture](gallery/architecture.png) shows which stages stills and motion share.

### Browser recordings

The [square zoom](gallery/grain-zoom.gif) follows the illuminated sign in the bundled Hansaplatz photograph into the dye clouds of Aura 640T. The browser renderer develops each progressively smaller area and Strata draws the individual sites. To reproduce it, run `node scripts/grain_zoom.cjs` with the local site running and `playwright-core` and `gifenc@1.0.3` available to Node.

The [desktop zoom](gallery/browser.mp4) and [phone microscope](gallery/phone-strata.gif) show the same scene in the editor. The phone view uses a 390 × 844 touch viewport in Edge. In scientific mode, the colors identify sensitivity records. The final light transport view shows estimated absorption through the coating. These are compositor recordings with the original frame timestamps and a short hold at the end.

Serve the [browser build](BROWSER.md#reproduce) on port 7142. With Playwright Core, Edge and the Python environment installed, run these commands in a second terminal.

```powershell
node web/tests/tour.cjs
.venv/Scripts/python.exe web/tests/tour.py
node web/tests/phone-gallery.cjs
.venv/Scripts/python.exe web/tests/tour.py --phone
```

The [phone split](gallery/phone-split.gif) reveals Chrome 640T over the original Hansaplatz photograph. The phone script also writes lossless screenshots under `.cache/phone-gallery`. Review the library, print, section and comparison captures before copying them to `docs/gallery`. The scripts use a fresh browser context and bundled photographs.

The [Tokyo comparison](gallery/tokyo-after-dark.gif) opens with the original street photograph and then shows Aura on the left and Arc on the right. Both prints use seed 417. To repeat the comparison with a local JPEG, run `node scripts/tokyo_comparison.cjs "path/to/photo.jpg"` from the project root with the same Node dependencies as the square zoom. This overwrites the gallery GIF and includes the full original view in the animation.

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
