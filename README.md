# Silvercellar

An offline film darkroom for Windows 11 x64. Drop in a photograph, choose a stock, then export the developed frame. The negative, print and microscope all come from the same development settings and frame seed.

[Download version 1.0.0](https://github.com/AhanBhatt/Silvercellar/releases/tag/v1.0.0) · [Measured results](docs/measurements.md) · [Rendering model](docs/ENGINE.md) · [Image formats](docs/io.md) · [Build and test](docs/BUILD.md)

![Silvercellar running on Windows with a night street photograph, the adjustment panel and the roll](docs/screens/darkroom.png)

## Start with a photograph

Run **Silvercellar-1.0.0-Setup-x64.exe** for a per-user installation, or extract the entire portable ZIP and open **Silvercellar.exe**. Keep its adjacent `_internal` folder. Both editions include the runtime, local profiles, sample photos and a CPU renderer. Compatible NVIDIA drivers enable automatic CUDA acceleration. The installer is unsigned. Check SHA-256 against the private release before running it.

1. Drop a picture or folder into the window. Open and clipboard paste work too. The samples in the roll demonstrate the app before import.
2. Click the film canister to change stock. **Night 640T** develops automatically. Press **N** to view its actual modeled negative, or hold **Space** to check the source.
3. Click **Export**. The default writes a full-size sRGB JPEG to a Silvercellar folder in Pictures. Change the destination, scope or encoding in the dialog. Check **Queue** for progress and the saved path.

All work stays local. There is no login, telemetry, sync or in-app downloader. The desktop application can run without Python, a CUDA toolkit, administrative rights or a network connection.

## Choose a film

**Contact sheet** compares six stocks at one meter reading. Pick a tile to return to the darkroom. **Test strip** sets the exposure adjustment to −2, −1, 0, +1 or +2 EV relative to the same meter. Zoom with the wheel, pan by dragging, or double-click for detail.

![Six developments from a single exposure](docs/screens/contact.png)

| Key | Stock | Starting point |
| --- | --- | --- |
| 1 | Night 640T | Creative 5219 at EI 640 with stronger warm backing reflection |
| 2 | Chrome 640T | Creative EI 640 with cooler shadows, deeper blacks and more contrast |
| 3 | Tungsten 500T | 5219, 3200 K, ECN-2 |
| 4 | Daylight 50D | 5203, daylight, ECN-2 |
| 5 | Portrait 400 | Portra 400, C-41, with Portra Endura when Paper print is selected |
| 6 | Silver 400 | HP5 Plus, ILFOTEC HC 1+31, 6½ minutes at 20 °C, intermittent agitation |

Exposure multiplies the metered signal by 2^EV. White balance shifts the input towards blue or amber. Push/pull approximates development changes separately from exposure. Halation sets reflected light, grain scales the density variation, and scan contrast and print balance act on the finished view. Double-click a slider for its default. Reset returns to Night 640T while preserving the frame seed.

**35 mm** fits the whole photo inside a 36 × 24 mm gate, rotating for portrait orientation. **6 × 6** center-crops to a square and fills 56 × 56 mm. Check the displayed output dimensions before exporting. Paper prints use 2383 for the color cinema stocks, Portra Endura for Portrait and a modeled monochrome paper for Silver.

## Inspect the film

![Original and developed photograph sharing the same transform at 150 percent Windows scaling](docs/screens/split-150.png)

**Split** places the source and the development on a shared viewport. Drag the seam. **Microscope** samples the same physical grain field as the full-resolution scan. Drag the view or click the small overview to move from shadows to highlights. The lower scale bar is in micrometres. The top readout is micrometres per logical screen pixel. Red, green and blue isolate layer transmission. Silver uses a single layer.

![Continuous grain field with overview locator and physical scale](docs/screens/scope.png)

## Keep versions and export safely

- **New copy** keeps the source and current seed, then lets you edit the copy independently. **Light table** arranges versions beside each original. Right-click a roll thumbnail to remove a version from the catalog. It leaves the file on disk.
- **Save** stores a named recipe. **Recipes** applies it using each destination frame’s own seed. Undo and redo persist per version for up to 80 edits.
- A queue entry records the settings at submission. Current version, all versions of the photo, all imports excluding demos and the entire roll are available. Pause, cancel, retry and move-to-front work at job or tile boundaries. An interrupted render restarts that photograph from its saved settings. Completed files are preserved.
- JPEG uses 8-bit sRGB. PNG and integer TIFF use 16-bit sRGB. Floating TIFF stores extended linear RGB in 32 bits per channel. Each render has an embedded ICC profile. Existing filenames acquire a numbered suffix. GPS is stripped by default. An exact original copy always keeps its original metadata.
- Silvercellar reads JPEG, PNG, TIFF, HEIC/HEIF, supported camera RAW and DNG. The tested Apple ProRAW case was an iPhone 12 Pro linear DNG. LibRaw support varies by camera and compression. Apple’s local image adjustments are outside the model. See the [tested input matrix](docs/io.md).
- The catalog is in `%LOCALAPPDATA%\Silvercellar`. Original files are referenced by absolute path. Keep them in place. Pasted pixels are saved as PNGs in its `Pasted` folder. Back up this directory with the application closed, along with your actual photographs. Uninstalling the program leaves your catalog, clipboard imports and exports alone.

## Keyboard

| Command | Shortcut |
| --- | --- |
| Open photo, folder, paste | Ctrl+O, Ctrl+Shift+O, Ctrl+V |
| Previous or next frame | Left or Right when a slider is not active |
| Select film | 1–6 |
| Original, negative, split | Hold Space, N, B |
| Microscope, grid, adjustment panel | M, G, Tab |
| Zoom in, zoom out, fit | +, −, 0 |
| New copy, undo, redo | Ctrl+D, Ctrl+Z, Ctrl+Y |
| Export, queue | Ctrl+E, Ctrl+J |
| Darkroom, help | Esc, F1 |

The **…** menu includes **Reduce motion**. Windows animation preferences supply the initial value.

## What was measured

The largest channel mean absolute error on the four held-out neutral wedges was 0.0194 density units. These are interleaved readings from the same published plots used for calibration. The 5219 Status M interpretation is provisional. The largest 95th-percentile ΔE00 against the calibrated spektrafilm paper reference was 0.135 with grain and spatial effects disabled. See [validation](docs/measurements.md), [reference comparison](docs/ENGINE.md) and [verification](docs/QA.md) for conditions and scope.

A processed RGB image does not determine a unique scene spectrum or recover lost highlights. Grain clusters, optical spread, push/pull and scanning contain estimates. The two 640T looks are creative interpretations. There is no claim of measured equivalence to a proprietary app or a particular roll of film.

## Credits and licenses

Silvercellar code is supplied under [GPLv3](LICENSE). **Andrea Volpato** created [spektrafilm](https://github.com/andreavolpato/spektrafilm) and the original color profiles. Silvercellar’s adapted tables are [CC BY-SA 4.0](silvercellar/data/licenses/SPEKTRAFILM_LICENSE.txt). See the [profile changelog](silvercellar/data/profiles/CHANGELOG.txt) for modifications.

[Lucide](https://lucide.dev/) icons carry [ISC and MIT notices](silvercellar/data/licenses/Lucide.txt). The app mark is original. Greg Zaal’s [Hansaplatz](https://polyhaven.com/a/hansaplatz) and Andreas Mischok’s [Urban Street 02](https://polyhaven.com/a/urban_street_02) are CC0. The [runtime notices](silvercellar/data/licenses/ThirdParty.txt) and release source companion describe the included third-party components. The GPU library uses NVIDIA's CUDA runtime under its own terms.

[AaronFilm](https://apps.apple.com/us/app/aaronfilm/id6834455803) was a workflow reference. Silvercellar is an independent application.
