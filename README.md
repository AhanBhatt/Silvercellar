[![Silvercellar · From pixels to film grains](docs/gallery/cover.jpg)](https://ahanbhatt.github.io/Silvercellar/)

<p align="center">
  <a href="https://ahanbhatt.github.io/Silvercellar/"><img src="docs/gallery/open-darkroom.svg" width="408" alt="Open Silvercellar in your browser"></a>
</p>

<p align="center">
  <strong>Physics-based film simulation for photos and video. Runs on your phone or computer. Your files stay on your device.</strong><br>
  <a href="docs/BROWSER.md">Browser guide</a> · <a href="https://github.com/AhanBhatt/Silvercellar/releases/tag/v2.2.0">Download for Windows</a> · <a href="docs/STOCKS.md">56 films</a> · <a href="#how-close-is-it-to-real-film">Measurements</a> · <a href="#why-i-built-silvercellar">Inspiration</a>
</p>

<h3 align="center"><a href="docs/TUTORIALS.md">Open the illustrated guide · Step-by-step tutorials and practice files</a></h3>

<p align="center">
  <a href="#develop-video-in-your-browser">Video</a> · <a href="#light-the-subject-with-ai">AI masking</a> · <a href="#preview-a-print-with-an-icc-profile">ICC soft proofing</a> · <a href="#explore-film-in-3d-without-webgl-2">Software 3D</a> · <a href="docs/TUTORIALS.md#save-to-photos-on-an-iphone">Save to Photos</a>
</p>

<a id="why-i-built-silvercellar"></a>

## What Silvercellar does and why I built it

Silvercellar uses the physics of light and the chemistry of film to simulate what your digital photo or video would look like if you’d shot it on film. Choose from 56 films, adjust the exposure, then scan the negative, make a print or develop a movie.

**Silvercellar turns pixels into simulated film grains.** It uses each pixel’s color and brightness to estimate how light would expose tiny silver halide crystals in the film. Zoom in with **Strata**, the 3D microscope, to see the silver grains or dye clouds that form your image.

I wanted to try several films on the same patch of light without losing my place. [AaronFilm](https://apps.apple.com/us/app/aaronfilm/id6834455803) got me hooked on looking at grain, but I found it hard to compare ideas quickly while waiting for each frame to develop. [spektrafilm](https://github.com/andreavolpato/spektrafilm) taught me how to model light passing through film. I built the tools I missed in that workflow, including a phone editor, side-by-side comparisons across a roll and editable recipes matched to a reference photo.

Both projects were huge inspirations. Thank you to Andrea Volpato and the spektrafilm contributors for sharing their research and code, and to Aanalog for AaronFilm’s Grain Microscope.

## Develop video in your browser

**Watch the monarch’s wings cross the line.** Motion splits each frame down the middle, keeps the original on the left and develops the right half on Silver 400. Both halves stay in sync in [one exported MP4](docs/gallery/tutorials/motion-split.mp4).

<p align="center">
  <a href="docs/gallery/tutorials/motion-split.mp4"><img src="docs/gallery/tutorials/motion-split.gif" width="650" alt="A monarch opens its wings across a fixed divider. Its left wing appears in the original color and its right wing in Silver 400 black and white."></a>
</p>

Tap **Motion** on [your phone](docs/gallery/tutorials/motion-phone.jpg) or press **V** on a computer. Open [the monarch clip](docs/gallery/tutorials/motion-split-source.mp4) or choose your own video. Pick a film and tap **[Split](docs/gallery/tutorials/motion-split-ui.jpg)** to see the difference as it plays. To save that view, turn on **Output → Export split video** and choose **Export split**.

**Pick a camera roll.** New clips start on **16mm · Eastman 7247** for an early ’80s look. Open the film library under **Grade** for [ten cinema rolls](docs/STOCKS.md#motion-camera-rolls). For a home movie in daylight, try [Super 8 Ektachrome at 18 fps](docs/TUTORIALS.md#develop-a-super-8-home-movie). **Output → Frame rate** offers the source timing and lower rates.

**Change films on the cut.** In the **Three exposures** sample, use keyframes to brighten the harbor, switch to Gold 200 for the flowers and finish in black and white. The meter can hold steady within each shot while a new pattern of grain forms on every frame.

<p align="center">
  <a href="docs/TUTORIALS.md#develop-a-video-in-motion"><img src="docs/gallery/tutorials/motion-demo.gif" width="820" alt="The Motion playhead moves across three shots, changing film and exposure at the marked keyframes."></a>
</p>

Export with source audio, pause a long job and resume from a saved checkpoint. Choose H.264 for a shareable MP4, 10-bit HEVC for HDR or ProRes 422 HQ for editing.

On desktop, [see how many frames the GPU developed](docs/TUTORIALS.md#check-gpu-use-during-a-video-export). For Rec. 709 video, supported browsers also offer **H.264 · Prefer hardware** for accelerated encoding without checkpoints.

**[See the timeline and try the three-shot tutorial](docs/TUTORIALS.md#develop-a-video-in-motion)** · [Practice clip](docs/gallery/tutorials/motion-source.mp4) · [Finished project](docs/gallery/tutorials/motion-grade.scmotion) · [Result with sound](docs/gallery/tutorials/motion-result.mp4)

| Zoom into a paused frame | Develop the northern lights |
| --- | --- |
| ![Zooming into a monarch’s wing and rotating the simulated grains in Strata](docs/gallery/tutorials/motion-inspect.gif) | [![Green and crimson aurora seen from the International Space Station, developed on Velvia 50](docs/gallery/tutorials/motion-cinema.gif)](docs/gallery/tutorials/motion-cinema.mp4) |
| Pause on a detail, choose **Zoom**, then tap **Strata** and drag to rotate the grains. Press **Play** to return to the clip. | [Try the Velvia 50 grade](docs/TUTORIALS.md#try-the-aurora-grade-from-the-readme) on all 90 frames of the **Northern lights** sample, or [watch the export](docs/gallery/tutorials/motion-cinema.mp4). |

Monarch footage by [Truem, CC0](https://commons.wikimedia.org/wiki/File:Monarch_butterfly_3.webm). [Aurora footage](https://svs.gsfc.nasa.gov/31375) courtesy of the Earth Science and Remote Sensing Unit, NASA Johnson Space Center.

## No filter, just physics

Watch the glowing sign in Hamburg’s Hansaplatz resolve into individual dye clouds. Silvercellar simulates how light spreads through **Aura 640T** and exposes its grains. The microscope shows the same grains that formed the print.

<p align="center">
  <img src="docs/gallery/grain-zoom.gif" width="360" height="360" alt="A slow zoom from a glowing street sign into individual dye clouds in Aura 640T">
</p>

## In your pocket

The [Hansaplatz street scene](https://ahanbhatt.github.io/Silvercellar/) opens on **Chrome 640T**. Pick a photo from your phone and it starts on **Aura 640T**. Touch and hold any film in the library for a shooting tip.

<p align="center">
  <a href="docs/gallery/phone-library.png"><img width="248" src="docs/gallery/phone-library.png" alt="Original and the recommended films in the phone library, with Chrome 640T selected"></a>
  <a href="docs/gallery/phone-split.gif"><img width="248" src="docs/gallery/phone-split.gif" alt="A divider moves from left to right, revealing Chrome 640T over the original photograph"></a>
  <a href="docs/gallery/phone-strata.gif"><img width="248" src="docs/gallery/phone-strata.gif" alt="Rotating the same photograph to see the emulsion in cross-section on a phone"></a>
</p>

Tap **Split** and drag across the streetlamp to compare Chrome with the original. Tap **Original** on side B to try another film. Pinch into the light, then drag to turn the emulsion on its side and see the layers.

Tap **Compare** for two full prints side by side. **Default view** brings you back to your developed photo. To remove a photo from the roll, hold its thumbnail or right-click it on a computer.

[Phone editor](docs/gallery/phone-chrome.png) · [Cross-section](docs/gallery/phone-section.png) · [Compare two films](docs/TUTORIALS.md#compare-the-original-and-two-films) · [Save to Photos](docs/TUTORIALS.md#save-to-photos-on-an-iphone)

## Light the subject with AI

The snow is bright enough, but the bison are in shadow. **Detect subject** runs U²-Net on your device. Check the orange overlay, then warm the coats and lift them by half a stop while keeping the snow cool.

<p align="center">
  <a href="docs/TUTORIALS.md#light-a-subject-with-ai"><img width="720" src="docs/gallery/tutorials/studio-subject.gif" alt="U²-Net picks out three bison in the snow and an exposure adjustment brings out their fur"></a>
</p>

**[Try the subject mask](docs/TUTORIALS.md#light-a-subject-with-ai)** · [Recover a sky](docs/TUTORIALS.md#darken-a-sky-before-development) · [Dodge and burn a print](docs/TUTORIALS.md#dodge-part-of-the-finished-print). Photograph by [Kevin C. Weber, Yellowstone National Park](https://www.flickr.com/photos/yellowstonenps/53806950949).

## Preview a print with an ICC profile

How much pink will the printer keep? Check the **RGB parade** for lost detail, then load an output profile to soft proof the print. Watch the petals fade in this deliberately narrow color gamut. The parade stays put because it measures the developed image before the proof.

<p align="center">
  <a href="docs/TUTORIALS.md#read-an-rgb-parade-and-soft-proof-a-print"><img width="580" src="docs/gallery/tutorials/studio-proof.gif" alt="RGB parade and red and blue clipping warnings followed by the same flower through a narrow-gamut ICC proof"></a>
</p>

**[Read the parade and make a soft proof](docs/TUTORIALS.md#read-an-rgb-parade-and-soft-proof-a-print)** · [Fit a film profile to paired scans](docs/TUTORIALS.md#calibrate-a-profile-with-two-scenes)

## Explore film in 3D without WebGL 2

Strata follows a point in your photograph down to the silver grains or dye clouds that made it. If the browser can’t use WebGL 2, **the software renderer draws the emulsion in 3D**. Drag to rotate it, slice through its layers or pick a single site to read its depth and density.

<p align="center">
  <a href="docs/TUTORIALS.md#explore-the-emulsion-in-strata"><img width="500" src="docs/gallery/tutorials/editor-orbit.gif" alt="Scientific view rotating through the simulated color records, drawn by the browser software renderer"></a>
</p>

The animation above uses software rendering. The choice of 3D renderer is independent of whether WebGPU or WebAssembly develops the photo.

**[Inspect the same grains yourself](docs/TUTORIALS.md#explore-the-emulsion-in-strata)** · [See a cross-section](docs/gallery/tutorials/editor-section.jpg) · [Record a fly-through](docs/TUTORIALS.md#record-a-view-or-save-a-still)

## Make a double exposure

Expose the same frame twice. A dark silhouette leaves room for a second scene. With the forest half a stop down, the trees come through the coat and dissolve into the sky.

[![A misty pine forest filling a silhouette against a sunset, developed together on Aura 640T](docs/gallery/tutorials/editor-combined.jpg)](docs/TUTORIALS.md#make-a-double-exposure)

**[Try it with both source photographs](docs/TUTORIALS.md#make-a-double-exposure)** · [Photography credits](docs/gallery.md#tutorial-photographs-and-footage)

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

The [library](docs/STOCKS.md) distinguishes 42 fitted profiles, seven estimates and seven artistic interpretations. Aura, Chrome, Arc and Disposable are creative films. The measurements above apply to the named stocks.

[Source readings](docs/measurements.md) · [Real film and other renderers](docs/comparison.md) · [Blind comparison](docs/comparison.md#reproduction) · [Latency and memory](docs/performance.md)

## Choosing a film

The first tile, **Original**, shows your source photo and keeps your edits ready to resume. Four recommended films follow it.

* **[Aura 640T](docs/gallery/proofs/55-ember.jpg)** is the default for your photos. It keeps window light soft and gives a lone lamp a copper glow.
* **[Chrome 640T](docs/gallery/proofs/02-chrome.jpg)** gives city streets cool shadows and crisp contrast. Try it at dusk.
* **[Arc 640T](docs/gallery/arc-print.jpg)** brings out cobalt shadows and cyan halos around neon and fluorescent lights.
* **[Disposable](docs/gallery/disposable-print.jpg)** pairs soft edges with visible grain and olive shadows. Try a close flash portrait.

### Two films after dark

Watch the light spill from the signs in this Tokyo alley. The original photograph appears first. The center opens to **Aura 640T on the left** and **Arc 640T on the right**. The divider sweeps left for a full view of Arc, then right for Aura.

<p align="center">
  <a href="docs/gallery/tokyo-after-dark.gif"><img src="docs/gallery/tokyo-after-dark.gif" width="500" alt="The original Tokyo street photograph opens into an animated split between Aura and Arc, then shows each print in full"></a>
</p>

### Disposable, day and night

The same settings in two kinds of light. For a close portrait after dark, use flash when taking the picture.

| [Hamburg harbor](docs/gallery/harbor-source.jpg) | [Hansaplatz](docs/gallery/night-source.jpg) |
| --- | --- |
| [![Cool sky and brick reflected in the harbor](docs/gallery/proofs/56-disposable.jpg)](docs/gallery/proofs/56-disposable.jpg) | [![Streetlights over the olive shadows of the square at night](docs/gallery/disposable-print.jpg)](docs/gallery/disposable-print.jpg) |

[All 56 films at one exposure](docs/gallery/sheet.jpg) · [How the four recommended films work](docs/STOCKS.md#recommended-films)

## Browser or Windows?

**No account or installation required.** GitHub Pages delivers the app and film data. Your browser [develops the photo on your device](docs/BROWSER.md#what-leaves-your-device) using WebGPU or, when unavailable, WebAssembly. Silvercellar never uploads your photo. You decide where to save or share an export. You can also [download the film library for offline use](docs/BROWSER.md#reopening-work-and-working-offline).

The [browser app](docs/BROWSER.md) can develop [high-precision RAW and HDR images](web/raw/README.md), [invert a negative](docs/BROWSER.md#darkroom-tools), fit a [personal film profile](docs/BROWSER_CALIBRATION.md) and proof a print through an ICC profile. Open **…** to build a local catalog or queue a roll. Choose **Motion** to [develop video](docs/BROWSER.md#develop-video). Save 16-bit PNG or TIFF, float TIFF or OpenEXR for further editing.

On a computer, the [GPU indicator](docs/BROWSER.md#hardware-and-feature-limits) shows which processor is developing the photo. Hover or click for details. Strata has a software renderer when WebGL 2 is unavailable.

Choose Windows for [direct editor integrations](docs/EDITORS.md), native GPU backends and NVENC video encoding. In the browser, **External editor** exchanges a 16-bit TIFF and an editable sidecar. The browser and current Windows source include the new films and guides. The [2.2.0 Windows release](https://github.com/AhanBhatt/Silvercellar/releases/tag/v2.2.0) has the earlier 53-film library.

## First exposure on Windows

Run **Silvercellar-2.2.0-Setup-x64.exe** or extract the entire portable ZIP and open **Silvercellar.exe**. Both include two sample photographs. The Windows binaries are unsigned. Check their [SHA-256 digests](docs/STRATA_QA.md) before opening them.

1. Drag a file or folder into Silvercellar. Select the **film canister** to choose a stock.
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

<a id="prints-from-the-darkroom"></a>

## Digital photos and film prints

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

| Try it in the browser | Follow the illustrated steps |
| --- | --- |
| Find a look | [Contact sheets and exposure strips](docs/TUTORIALS.md#compare-stocks-and-bracket-exposure) · [Five suggestions](docs/TUTORIALS.md#try-five-developments) · [Match a reference](docs/TUTORIALS.md#match-a-reference-and-test-it-across-a-roll) |
| Shape the negative | [Lens and depth maps](docs/TUTORIALS.md#choose-a-lens-and-control-focus) · [Double exposure](docs/TUTORIALS.md#make-a-double-exposure) · [Development sweep](docs/TUTORIALS.md#run-a-development-sweep) · [Scan inversion and dust](docs/TUTORIALS.md#invert-a-negative-and-repair-dust) |
| Finish a series | [Light table](docs/TUTORIALS.md#pick-a-set-on-the-light-table) · [Three recipes across a roll](docs/TUTORIALS.md#compare-three-looks-across-a-virtual-roll) · [Batch ZIP](docs/TUTORIALS.md#download-a-batch-as-a-zip) · [Color LUT](docs/TUTORIALS.md#export-a-color-lut) |

## Motion on Windows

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
| **Start here** | **[Illustrated feature guide, tutorials and practice files](docs/TUTORIALS.md)** |
| Browser | [Tools and offline use](docs/BROWSER.md) · [Camera RAW](web/raw/README.md) · [Build and tests](docs/BROWSER.md#reproduce) |
| Strata | [Microscope](docs/STRATA.md) · [GPU and software rendering](docs/STRATA_GRAPHICS.md) · [Release notes](docs/RELEASE-2.2.0.md) |
| Photographs | [File formats and profiles](docs/io.md) · [Local adjustments and proofing](docs/guide.md#open-the-studio-controls) · [Film calibration](docs/advisor.md) |
| Motion | [Log, HDR, keyframes and audio](docs/MOTION.md) · [Resolve OpenFX](ofx/README.md) |
| Other editors | [Lightroom Classic, Photoshop and Capture One](docs/EDITORS.md) · [Host verification limits](docs/QA.md) |
| Development | [Build from source](docs/BUILD.md) · [OpenCL](docs/OPENCL.md) · [Research notebook](docs/RESEARCH.md) · [Change history](docs/CHANGELOG.md) |

## Credits

Silvercellar is an independent project released under [GPLv3](LICENSE). The film library draws on [spektrafilm](https://github.com/andreavolpato/spektrafilm) and Jan Lohse’s [Spectral Film LUT](https://github.com/JanLohse/spectral_film_lut). [Adapted data](silvercellar/data/profiles/CHANGELOG.txt) carries its own attribution and [CC BY-SA terms](silvercellar/data/licenses/SPEKTRAFILM_LICENSE.txt).

[Photographic credits](docs/gallery.md) · [Lucide icons](silvercellar/data/licenses/Lucide.txt) · [Third-party software](silvercellar/data/licenses/ThirdParty.txt) · [Licenses](silvercellar/data/licenses)
