![Silvercellar · An offline film darkroom for Windows](docs/gallery/cover.jpg)

**Silvercellar is a local film darkroom.** Open a photograph, choose a film and follow a detail from the finished print down to an individual grain. The same exposure drives the print and the microscope.

**[Develop a photo in your browser](https://ahanbhatt.github.io/Silvercellar/)** &nbsp; · &nbsp; [Download for Windows](https://github.com/AhanBhatt/Silvercellar/releases/tag/v2.2.0) &nbsp; · &nbsp; [Film library](docs/STOCKS.md) &nbsp; · &nbsp; [Darkroom guide](docs/guide.md) &nbsp; · &nbsp; [Measurements](docs/measurements.md)

## From the street to the emulsion

Scroll into the lights above the street, or spread two fingers on a phone. Keep going until the image resolves into dye clouds. Drag to rotate the emulsion. Use the navigator to cross the street at the same magnification.

[![An actual browser session zooming into Hansaplatz, rotating the emulsion and comparing two cross-sections](docs/gallery/browser.gif)](docs/gallery/browser.mp4)

[Watch the recording](docs/gallery/browser.mp4) &nbsp; · &nbsp; [See the phone layout](docs/BROWSER.md) &nbsp; · &nbsp; [Explore four corners](docs/BROWSER.md#four-corners-of-one-exposure) &nbsp; · &nbsp; [Inspect the tests](docs/BROWSER.md#evidence)

The **browser preview** runs on your own device with WebGPU or a WebAssembly fallback. Photographs stay local. Choose **Save frame with original** before closing a tab to keep your edits. Strata needs WebGL 2. Physical phone performance remains unverified.

On a phone, tap **[Compare](docs/BROWSER.md#compare-on-a-phone)** and drag the line to reveal the original. Tap **Original** beside B to try a second film. Touch and hold any film in the library for a shooting tip. Tap the **ⓘ** next to the active film to read its guide.

You can [invert a negative](docs/BROWSER.md#darkroom-tools), choose a lens and [calibrate a look against two film scans](docs/BROWSER_CALIBRATION.md). The browser accepts 8-bit sRGB at the film engine, even for RAW. Save the computed result as a 16-bit PNG, float TIFF or OpenEXR for further editing. Use Windows for high-bit-depth input, [motion](docs/MOTION.md), ICC proofing and editor integrations.

## Choosing a film

New photographs start on **Portrait 400**. Its restrained contrast gives you room to adjust faces and backlit scenes. The four recommended films come first. Open the **ⓘ** on a desktop film card for advice on when to use it.

**[Disposable](docs/STOCKS.md#disposable)** pairs soft edges and visible grain with cool daylight and olive shadows. On a night out, use flash with your subjects close to the camera. Here are two prints made with the same settings.

| [Hamburg harbor](docs/gallery/harbor-source.jpg) | [Hansaplatz](docs/gallery/night-source.jpg) |
| --- | --- |
| [![Cool, soft sky and warm brick reflected in the harbor](docs/gallery/proofs/56-disposable.jpg)](docs/gallery/proofs/56-disposable.jpg) | [![Streetlights over the olive shadows of the square at night](docs/gallery/disposable-print.jpg)](docs/gallery/disposable-print.jpg) |

## Two films after dark

Open the film picker in the [browser darkroom](https://ahanbhatt.github.io/Silvercellar/) and search for **640T**. Compare the light around the streetlamp in these two prints of [Hansaplatz](docs/gallery/night-source.jpg). Both use the same meter reading.

| Arc 640T | Ember 640T |
| --- | --- |
| [![Cool blue shadows and cyan spill around shop windows](docs/gallery/arc-print.jpg)](docs/gallery/arc-print.jpg) | [![Amber paving and a red halo around the streetlamp](docs/gallery/ember-print.jpg)](docs/gallery/ember-print.jpg) |
| Try it with neon, screens and fluorescent strips. | Try it with a face lit by a lamp or a single window. |

[Ember](docs/STOCKS.md#arc-and-ember-640t) keeps the warm glow of a small light in a dark room. In brighter surroundings it softens the grain and keeps whites closer to neutral. The new library and film guides are in the browser and current Windows source. The 2.2.0 downloads predate these changes.

## First exposure on Windows

Run **Silvercellar-2.2.0-Setup-x64.exe** or extract the entire portable ZIP and open **Silvercellar.exe**. Both include two sample photographs. The Windows binaries are unsigned. Check their [SHA-256 digests](docs/STRATA_QA.md) before opening them.

1. Drag a file or folder onto the darkroom. Select the **film canister** to choose a stock.
2. Try **Contact sheet** to compare stocks at one meter reading. Choose **Test strip** to bracket the exposure. Hold **Space** to see the original.
3. Press **Ctrl+E** to export. The original stays where you put it. The catalog keeps the recipe and grain seed for every version.

[![Recorded desktop session showing the split view, contact sheet, exposure strip and microscope](docs/gallery/develop.gif)](docs/gallery/develop.mp4)

[Watch the full-size recording](docs/gallery/develop.mp4) &nbsp; · &nbsp; [Keyboard shortcuts](docs/guide.md#keyboard-shortcuts) &nbsp; · &nbsp; [Moving from version 1](docs/UPDATES.md#catalog-and-recovery)

## Strata  /  Inside a photograph

Scroll into the developed print or press **M** to recall the microscope. Start with a bright window in Hansaplatz. Zoom until the window disappears and you can pick out a single dye cloud. Click it to read its depth, exposure and contribution to the pixel. Switch back to **Photo**. A ring marks the same spot on the print. Choose **1:1** to see each export pixel on a single display pixel.

[![The Strata microscope in motion, rotating through a developed photograph, selecting a site and comparing two films](docs/gallery/strata.gif)](docs/gallery/strata.mp4)

[Watch the 26-second walkthrough](docs/gallery/strata.mp4) &nbsp; · &nbsp; [Try the controls](docs/STRATA.md) &nbsp; · &nbsp; [Inspect a grain at full size](docs/gallery/strata-inspect.png)

| A section through three color records | One location, two films |
| --- | --- |
| [![Blue, green and red sensitivity records isolated in a section](docs/gallery/strata-section.png)](docs/gallery/strata-section.png) | [![Portrait 400 beside Silver 400 at the same magnification](docs/gallery/strata-compare.png)](docs/gallery/strata-compare.png) |
| [Read the layer colors](docs/STRATA_GRAPHICS.md) | [Compare one pixel](docs/gallery/strata-paired.png) · [See both prints](docs/gallery/strata-prints.png) |

The microscope and the exported photograph use the same seeded positions and development events. A site represents a simulated grain or cluster. The renderer integrates its optical density across a pixel. The microscope can also show how that density changes with depth.

<details>
<summary><strong>Can the site records explain an exported pixel?</strong></summary>

![Optical density through a 48 micrometre section of the Hansaplatz emulsion](docs/gallery/strata-density.png)

An independent calculation reconstructed 576 pixels from site records and film response tables. Its largest difference from the exported float TIFFs was below 3.23 × 10⁻⁷ in linear RGB. A [second test](docs/EMULSION.md) compared 49 windows with seven full TIFF exports, including the edges of the frame. The largest channel difference was below 1.20 × 10⁻⁷. These checks test agreement within the software. Physical agreement depends on the stock, process and measurements available. Depth, shape and coating thickness are estimates.

![Kodak 5219 green-channel chart readings and simulated response](docs/gallery/strata-response.png)

[Six films under different apertures](docs/APERTURE_STUDY.md) · [Model and sources](docs/EMULSION.md) · [Chart residuals and open questions](docs/STRATA_SCIENCE.md) · [Windows frame times](docs/STRATA_QA.md) · [Raw observations](validation/strata.json)

</details>

## Printing notes

In the Hamburg photograph, look at the fading light on the windows. In Hansaplatz, follow the light from the lamp across the stonework. Each pair starts with the same decoded pixels. The links below open the full-size JPEG proofs.

[![The glass facade in Hamburg before and after Daylight 50D](docs/gallery/harbor.jpg)](docs/gallery/harbor-film.jpg)

[![Hansaplatz at night before and after Night 640T](docs/gallery/night.jpg)](docs/gallery/night-film.jpg)

| Photograph | Input | Development |
| --- | --- | --- |
| Hamburg | [Nikon D40X](docs/gallery/harbor-source.jpg) | [Daylight 50D](docs/gallery/harbor-film.jpg) |
| Hansaplatz | [HDR panorama crop](docs/gallery/night-source.jpg) | [Night 640T](docs/gallery/night-film.jpg) |
| Geranium | [Sony DSLR-A500](docs/gallery/flowers-source.jpg) | [Gold 200 on paper](docs/gallery/flowers-film.jpg) |
| Lakeside | [iPhone ProRAW](docs/gallery/lake-source.jpg) | [Silver 400](docs/gallery/lake-film.jpg) |

Download **Silvercellar-2.2.0-Gallery.zip** from the [release](https://github.com/AhanBhatt/Silvercellar/releases/tag/v2.2.0) and open `index.html` to slide between the photographs offline. Open `library.html` to search all 53 proofs and compare any two at the same exposure. The [gallery notes](docs/gallery.md) include settings, credits and the commands used to reproduce these images.

<details>
<summary><strong>View all 56 stocks at a single exposure</strong></summary>

![Contact sheet of all 56 developments of Hamburg](docs/gallery/sheet.jpg)

[42 fitted profiles, seven estimates and seven artistic interpretations](docs/STOCKS.md). The stock browser shows the evidence behind each entry.

</details>

<details>
<summary><strong>Inspect grain, halation and the Helios lens model</strong></summary>

![Red-layer transmission, with and without grain](docs/gallery/grain.jpg)

![Night 640T with the backing reflection turned off and then doubled](docs/gallery/halation.jpg)

![Portrait 400 with and without estimated Helios optics](docs/gallery/lens.jpg)

[Optics, chemistry and scanning](docs/PROCESS.md)

</details>

## Carry a look across a roll

Start with **Suggest** for five developments based on the photograph. Or bring a reference. Lock anything you want to keep and compare three editable recipes. The score describes visual similarity. A finished scan rarely reveals the actual camera, film and chemistry that made it.

[![Search for a reference look, make a local adjustment and compare twenty frames](docs/gallery/match.gif)](docs/gallery/match.mp4)

[Watch the matching workflow](docs/gallery/match.mp4) &nbsp; · &nbsp; [Inspect three matches](docs/gallery/match.jpg) &nbsp; · &nbsp; [Compare 60 proofs](docs/gallery/roll.png)

A virtual roll groups frames by light, flags outliers and lets you adjust individual exposures. For a personal profile, bring paired digital photographs and film scans, then reserve a separate pair for validation. The [calibration tutorial](docs/advisor.md) includes a real Gold 200 example and its residual errors.

## Three exposures in motion

Watch the light change as the sequence moves from the harbor to a geranium, then to the lake. Each cut changes the film. The meter stays fixed within a shot while the grain changes frame by frame.

[![Motion timeline with three keyed stocks and the Gold 200 flower shot](docs/gallery/motion.png)](docs/gallery/motion.mp4)

[View the six-second export](docs/gallery/motion.mp4) · [How it was made](docs/gallery.md#experiments-and-recordings) · [Video test results](docs/MOTION.md)

## Inside the darkroom

Light that spreads across the emulsion changes the exposure of nearby grains. Printing through a developed negative changes how those grain clouds appear. Silvercellar keeps exposure, development and printing separate so you can inspect each step and change the size of the film gate without losing the physical scale of the grain.

![Hansaplatz as incident light, a negative, a microscopic red-layer sample and a cinema print](docs/gallery/process.png)

The engine works in extended linear RGB. It estimates layer exposures from spectral data, models scatter and inhibitor diffusion, develops a seeded grain field, then averages density over the pixel aperture before converting to transmission. The [rendering model](docs/ENGINE.md) describes the calibrated stages. The [process guide](docs/PROCESS.md) explains where lens, chemistry and scanner controls rely on estimates.

<details>
<summary><strong>From the desktop and OpenFX host to the renderer</strong></summary>

![Software architecture connecting stills and video to a common renderer](docs/gallery/architecture.png)

CUDA, OpenCL and CPU paths share the film model. Local processing needs no service or sign-in. [Update checks](docs/UPDATES.md) are optional and disabled by default.

</details>

## What the measurements show

![Digitized density, MTF and RMS granularity readings for Kodak VISION3 500T](docs/gallery/science.png)

On four calibration stocks, the largest channel mean absolute error against held-out density readings was **0.0194 D**. The readings came from the same published charts used for fitting. In a separate test of real Gold 200 scans, mean color differences ranged from **10.39 to 14.65 ΔE00**. Scene alignment, exposure and inversion all affected the results. Matching a chart is a much narrower test than matching a photograph.

[Source readings and residuals](docs/measurements.md) &nbsp; · &nbsp; [Transferring a match between photographs](docs/REAL_FILM.md) &nbsp; · &nbsp; [Real film and competing renderers](docs/comparison.md) &nbsp; · &nbsp; [Latency and memory](docs/performance.md) &nbsp; · &nbsp; [Blind comparison](docs/comparison.md#reproduction)

## Working with Silvercellar

| | |
| --- | --- |
| Browser | [Tools and offline use](docs/BROWSER.md) · [Camera RAW](web/raw/README.md) · [Build and tests](docs/BROWSER.md#reproduce) |
| Strata | [Microscope](docs/STRATA.md) · [GPU and software rendering](docs/STRATA_GRAPHICS.md) · [Release notes](docs/RELEASE-2.2.0.md) |
| Photographs | [File formats and profiles](docs/io.md) · [Local adjustments and proofing](docs/guide.md#open-the-studio-controls) · [Film calibration](docs/advisor.md) |
| Motion | [Log, HDR, keyframes and audio](docs/MOTION.md) · [Resolve OpenFX](ofx/README.md) |
| Other editors | [Lightroom Classic, Photoshop and Capture One](docs/EDITORS.md) · [Host verification limits](docs/QA.md) |
| Development | [Build from source](docs/BUILD.md) · [OpenCL](docs/OPENCL.md) · [Research notebook](docs/RESEARCH.md) · [Change history](docs/CHANGELOG.md) |

## Credits

Silvercellar is an independent project released under [GPLv3](LICENSE). [AaronFilm](https://apps.apple.com/us/app/aaronfilm/id6834455803) inspired the drop-in workflow. Andrea Volpato’s [spektrafilm](https://github.com/andreavolpato/spektrafilm) and Jan Lohse’s [Spectral Film LUT](https://github.com/JanLohse/spectral_film_lut) provide foundations for the library. [Adapted data](silvercellar/data/profiles/CHANGELOG.txt) carries its own attribution and [CC BY-SA terms](silvercellar/data/licenses/SPEKTRAFILM_LICENSE.txt).

[Photographic credits](docs/gallery.md) · [Lucide icons](silvercellar/data/licenses/Lucide.txt) · [Third-party software](silvercellar/data/licenses/ThirdParty.txt) · [Licenses](silvercellar/data/licenses)
