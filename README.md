[![Silvercellar · Film darkroom for the browser and Windows](docs/gallery/cover.jpg)](https://ahanbhatt.github.io/Silvercellar/)

<p align="center">
  <a href="https://ahanbhatt.github.io/Silvercellar/"><img src="docs/gallery/open-darkroom.svg" width="408" alt="Open Silvercellar in your browser"></a>
</p>

<p align="center">
  <strong>Physics-based film simulation on your phone or computer. Your photos stay on your device.</strong><br>
  <a href="docs/BROWSER.md">Browser guide</a> · <a href="https://github.com/AhanBhatt/Silvercellar/releases/tag/v2.2.0">Download for Windows</a> · <a href="docs/STOCKS.md">56 films</a> · <a href="#how-close-is-it-to-real-film">Measurements</a> · <a href="#why-i-built-silvercellar">Inspiration</a>
</p>

Start with the [street scene](https://ahanbhatt.github.io/Silvercellar/) or open your own photograph. Choose a film, compare the print with the original, then zoom in until you can turn the emulsion on its side and see the layers.

**No account or installation required.** GitHub Pages delivers the app and film data. Silvercellar uses your device’s GPU through WebGPU, with a WebAssembly fallback. Your browser [develops the image locally](docs/BROWSER.md#what-leaves-your-device) without uploading it. You decide where to save or share an export. [Download the film library for offline use](docs/BROWSER.md#reopening-work-and-working-offline).

<p align="center">
  <img src="docs/gallery/grain-zoom.gif" width="360" height="360" alt="A slow zoom from a glowing street sign into individual dye clouds in Aura 640T">
</p>

## In your pocket

<p align="center">
  <a href="docs/gallery/phone-library.png"><img width="248" src="docs/gallery/phone-library.png" alt="Phone library with Aura, Arc and Disposable pinned first"></a>
  <a href="docs/gallery/phone-split.png"><img width="248" src="docs/gallery/phone-split.png" alt="The same streetlamp on Aura at left and Arc at right"></a>
  <a href="docs/gallery/phone-strata.gif"><img width="248" src="docs/gallery/phone-strata.gif" alt="Rotating the same photograph to see the emulsion in cross-section on a phone"></a>
</p>

Touch and hold a film for a shooting tip. Tap **Split** and drag the divider across the streetlamp. B starts with the original. Tap its name to try another stock, then pinch into the light to inspect the grain.

Tap **Compare** for two full prints side by side. **Default view** brings you back to your developed photo. To remove a photo from the roll, hold its thumbnail or right-click it on a computer.

[Phone editor](docs/gallery/phone-aura.png) · [Cross-section](docs/gallery/phone-section.png) · [Phone controls](docs/BROWSER.md#compare-on-a-phone)

These are real browser captures in Edge’s phone layout with touch emulation. Performance on physical phones still needs testing.

<a id="from-the-street-to-the-emulsion"></a>
<a id="inside-the-darkroom"></a>

## How light becomes a print

**Two identical gray pixels can develop differently.** A color filter that remaps RGB values alone would treat them alike. Silvercellar also models the light that reaches each pixel from its neighbors. Light spreads in the coating, reflects back through the base and exposes nearby grains. The bright edge of a lamp can leave a halo in a shadow. The same shadow farther from the lamp stays dark.

[![The same lamp with backing return disabled and at twice its normal setting](docs/gallery/halation.jpg)](docs/gallery/halation.jpg)

Try this in the [browser](https://ahanbhatt.github.io/Silvercellar/). Choose **Night 640T** on the street scene and move **Halation** from 0 to 2. Watch the wall beside the lamp. For the pair above, only the amount of returning light changed.

[![One exposure shown as incoming light, negative transmission, a microscopic sample of dye clouds and a cinema print](docs/gallery/process.png)](docs/ENGINE.md)

The [film engine](docs/ENGINE.md) uses linear RGB and the film’s spectral response to estimate how much light reaches each layer. It simulates development, builds optical density from silver or dye, then samples the negative for scanning or printing. A saved grain seed keeps the same sites in place as you move between the print and **Strata**, the 3D microscope.

[![Silvercellar in a desktop browser, zooming through the print, rotating the emulsion and comparing two sections](docs/gallery/browser.gif)](docs/gallery/browser.mp4)

[Watch the full recording](docs/gallery/browser.mp4) · [Inspect the grain](docs/gallery/grain.jpg) · [Explore four corners](docs/BROWSER.md#four-corners-of-one-exposure) · [Read the physical model](docs/EMULSION.md)

<a id="what-the-measurements-show"></a>

## How close is it to real film?

[![Kodak VISION3 500T green record, showing the manufacturer's chart readings alongside the simulation for density, contrast transfer and grain](docs/gallery/strata-response.png)](docs/STRATA_SCIENCE.md#agreement-with-published-charts)

**The model follows Kodak’s published curves closely.** For VISION3 500T, the average difference in negative density was **0.0115 D** across the color records. The model’s contrast transfer, a measure of how much fine detail survives, differed by **1.33 percentage points** on average. Those checks use points between the ones used for fitting on the same [published charts](docs/STRATA_SCIENCE.md#agreement-with-published-charts).

**Real scans are a harder test.** On three scenes from one roll of Kodak Gold 200, the browser’s stock profile averaged **13.73 ΔE00** in color difference. Applying a recipe learned from a different scene brought that to **11.98**, close to **12.06** with exposure adjustment alone. Lower is closer. Visible differences remain, and the scanner, inversion and framing all matter. [See the six comparisons](docs/REAL_FILM.md#results).

**Two slide films came out finer than expected.** Through a simulated 48 µm aperture, the Velvia 100 and Ektachrome E100 profiles measured 6.66 and 6.92 on the RMS granularity scale. Both manufacturers report 8. The [test](docs/STRATA_SCIENCE.md#two-held-out-granularity-measurements) approximates the measuring instrument. Individual grain shapes and depths are estimates.

The [library](docs/STOCKS.md) distinguishes 42 fitted profiles, seven estimates and seven artistic interpretations. Aura, Arc and Disposable are creative films. The measurements above apply to the named stocks.

[Source readings](docs/measurements.md) · [Real film and other renderers](docs/comparison.md) · [Blind comparison](docs/comparison.md#reproduction) · [Latency and memory](docs/performance.md)

## Choosing a film

**[Aura 640T](docs/gallery/proofs/55-ember.jpg)** opens on new photographs. Window light gives it quieter whites and cooler shadows. A small lamp in a dark room brings out copper tones. **Arc 640T** takes the same light toward cobalt and cyan. **Disposable** pairs soft edges with visible grain and olive shadows.

### Two films after dark

Both prints use the same [Hansaplatz photograph](docs/gallery/night-source.jpg) and meter reading. Look at the paving below the streetlamp.

| Aura 640T | Arc 640T |
| --- | --- |
| [![Copper street light and illuminated windows on Aura](docs/gallery/ember-print.jpg)](docs/gallery/ember-print.jpg) | [![Blue shadows and cyan spill around shop windows on Arc](docs/gallery/arc-print.jpg)](docs/gallery/arc-print.jpg) |
| Try a single lamp or a portrait beside a window. | Try neon, screens and fluorescent strips. |

### Disposable, day and night

The same settings in two kinds of light. For a close portrait after dark, use flash when taking the picture.

| [Hamburg harbor](docs/gallery/harbor-source.jpg) | [Hansaplatz](docs/gallery/night-source.jpg) |
| --- | --- |
| [![Cool sky and brick reflected in the harbor](docs/gallery/proofs/56-disposable.jpg)](docs/gallery/proofs/56-disposable.jpg) | [![Streetlights over the olive shadows of the square at night](docs/gallery/disposable-print.jpg)](docs/gallery/disposable-print.jpg) |

[All 56 films at one exposure](docs/gallery/sheet.jpg) · [How the three recommended films work](docs/STOCKS.md#recommended-films)

## Browser or Windows?

The [browser preview](docs/BROWSER.md) works on a phone, tablet or desktop. You can [invert a negative](docs/BROWSER.md#darkroom-tools), fit a [personal film profile](docs/BROWSER_CALIBRATION.md) or export a 16-bit PNG, float TIFF or OpenEXR. The browser film engine receives 8-bit sRGB, including for RAW inputs. Strata needs WebGL 2. Choose **Save frame with original** to keep the photo and edits together, or **Save recipe** to share just the look.

Choose Windows for high-bit-depth input, [motion](docs/MOTION.md), ICC proofing and editor integrations. The browser and current Windows source include the new films and guides. The [2.2.0 Windows release](https://github.com/AhanBhatt/Silvercellar/releases/tag/v2.2.0) has the earlier 53-film library.

## First exposure on Windows

Run **Silvercellar-2.2.0-Setup-x64.exe** or extract the entire portable ZIP and open **Silvercellar.exe**. Both include two sample photographs. The Windows binaries are unsigned. Check their [SHA-256 digests](docs/STRATA_QA.md) before opening them.

1. Drag a file or folder onto the darkroom. Select the **film canister** to choose a stock.
2. Try **Contact sheet** to compare stocks at one meter reading. Choose **Test strip** to bracket the exposure. Hold **Space** to see the original.
3. Press **Ctrl+E** to export. The original stays where you put it. The catalog keeps the recipe and grain seed for every version.

[![Recorded desktop session showing the split view, contact sheet, exposure strip and microscope](docs/gallery/develop.gif)](docs/gallery/develop.mp4)

[Watch the full-size recording](docs/gallery/develop.mp4) &nbsp; · &nbsp; [Keyboard shortcuts](docs/guide.md#keyboard-shortcuts) &nbsp; · &nbsp; [Moving from version 1](docs/UPDATES.md#catalog-and-recovery)

## Strata on Windows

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

[Six films under different apertures](docs/APERTURE_STUDY.md) · [Model and sources](docs/EMULSION.md) · [Chart residuals and open questions](docs/STRATA_SCIENCE.md) · [Windows frame times](docs/STRATA_QA.md) · [Raw observations](validation/strata.json)

</details>

## Prints from the darkroom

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

[Inspect the Helios lens](docs/gallery/lens.jpg) · [Optics, chemistry and scanning](docs/PROCESS.md)

## Carry a look across a roll

Start with **Suggest** for five developments based on the photograph. Or bring a reference. Lock anything you want to keep and compare three editable recipes. The score describes visual similarity. A finished scan rarely reveals the actual camera, film and chemistry that made it.

[![Search for a reference look, make a local adjustment and compare twenty frames](docs/gallery/match.gif)](docs/gallery/match.mp4)

[Watch the matching workflow](docs/gallery/match.mp4) &nbsp; · &nbsp; [Inspect three matches](docs/gallery/match.jpg) &nbsp; · &nbsp; [Compare 60 proofs](docs/gallery/roll.png)

A virtual roll groups frames by light, flags outliers and lets you adjust individual exposures. For a personal profile, bring paired digital photographs and film scans, then reserve a separate pair for validation. The [calibration tutorial](docs/advisor.md) includes a real Gold 200 example and its residual errors.

## Three exposures in motion

Watch the light change as the sequence moves from the harbor to a geranium, then to the lake. Each cut changes the film. The meter stays fixed within a shot while the grain changes frame by frame.

[![Motion timeline with three keyed stocks and the Gold 200 flower shot](docs/gallery/motion.png)](docs/gallery/motion.mp4)

[View the six-second export](docs/gallery/motion.mp4) · [How it was made](docs/gallery.md#experiments-and-recordings) · [Video test results](docs/MOTION.md)

<details>
<summary><strong>From the desktop and OpenFX host to the renderer</strong></summary>

![Software architecture connecting stills and video to a common renderer](docs/gallery/architecture.png)

CUDA, OpenCL and CPU paths share the film model. Local processing needs no service or sign-in. [Update checks](docs/UPDATES.md) are optional and disabled by default.

</details>

## Working with Silvercellar

| | |
| --- | --- |
| Browser | [Tools and offline use](docs/BROWSER.md) · [Camera RAW](web/raw/README.md) · [Build and tests](docs/BROWSER.md#reproduce) |
| Strata | [Microscope](docs/STRATA.md) · [GPU and software rendering](docs/STRATA_GRAPHICS.md) · [Release notes](docs/RELEASE-2.2.0.md) |
| Photographs | [File formats and profiles](docs/io.md) · [Local adjustments and proofing](docs/guide.md#open-the-studio-controls) · [Film calibration](docs/advisor.md) |
| Motion | [Log, HDR, keyframes and audio](docs/MOTION.md) · [Resolve OpenFX](ofx/README.md) |
| Other editors | [Lightroom Classic, Photoshop and Capture One](docs/EDITORS.md) · [Host verification limits](docs/QA.md) |
| Development | [Build from source](docs/BUILD.md) · [OpenCL](docs/OPENCL.md) · [Research notebook](docs/RESEARCH.md) · [Change history](docs/CHANGELOG.md) |

## Why I built Silvercellar

My two biggest inspirations were [spektrafilm](https://github.com/andreavolpato/spektrafilm) and [AaronFilm](https://apps.apple.com/us/app/aaronfilm/id6834455803). Thank you to Andrea Volpato and the spektrafilm contributors for sharing their research and code, and to Aanalog for making the grain itself part of the experience.

AaronFilm’s Grain Microscope made me want to look inside every photograph. I found AaronFilm hard to use when I wanted to compare several ideas quickly. Waiting for each frame to develop broke my rhythm. I wanted to open a picture I already had, switch films, and keep looking at exactly the same patch of light.

I learned from the way spektrafilm models light and film. I also wanted tools I missed in that workflow, so I built a darkroom I could open on my phone, reference matching with editable recipes, comparisons across a roll, and a microscope that follows the print down to a single simulated grain.

## Credits

Silvercellar is an independent project released under [GPLv3](LICENSE). The film library draws on [spektrafilm](https://github.com/andreavolpato/spektrafilm) and Jan Lohse’s [Spectral Film LUT](https://github.com/JanLohse/spectral_film_lut). [Adapted data](silvercellar/data/profiles/CHANGELOG.txt) carries its own attribution and [CC BY-SA terms](silvercellar/data/licenses/SPEKTRAFILM_LICENSE.txt).

[Photographic credits](docs/gallery.md) · [Lucide icons](silvercellar/data/licenses/Lucide.txt) · [Third-party software](silvercellar/data/licenses/ThirdParty.txt) · [Licenses](silvercellar/data/licenses)
