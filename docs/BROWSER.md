# Silvercellar in a browser

[Open the darkroom](https://ahanbhatt.github.io/Silvercellar/) · [Watch a zoom into Hansaplatz](gallery/browser.mp4) · [Download the Windows app](https://github.com/AhanBhatt/Silvercellar/releases/latest)

The browser edition is a public preview. A phone, tablet or computer downloads the app and film tables from GitHub Pages. The browser develops the picture on that device. GitHub provides [static hosting](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages). It receives ordinary file requests, including the film tables a visitor needs. There is no editing account, remote render service, analytics script or photograph upload.

| Choose a photograph | Pinch into the emulsion | Compare at the same position |
| --- | --- | --- |
| [![Street photograph developed with Daylight 50D](gallery/touch-print.png)](gallery/touch-print.png) | [![Optical view at 0.0378 micrometres per CSS pixel](gallery/touch-grains.png)](gallery/touch-grains.png) | [![Color and monochrome emulsions at a common film position](gallery/touch-pair.png)](gallery/touch-pair.png) |

These are captures of the running app in Edge at 390 × 844 CSS pixels with touch emulation. The source is Urban Street 02 from [the included demo set](gallery.md). They show layout and rendering on a Windows GPU. Testing on physical iOS and Android devices remains open.

## First photograph

1. The Hansaplatz sample opens on **Chrome 640T**. Use **Open**, drop files or paste a photograph to try **Aura 640T**, the default for new imports. The film name above the controls opens the library. Double-click a slider or tap its value to restore the default.
2. Use the mouse wheel or spread two fingers over the detail you want. Silvercellar [develops the area under your fingers](#zooming-into-the-print) at progressively finer scales. At high magnification, 3D sites appear around the same point. **Strata** jumps directly in. **Fit** returns to the whole print. Zooming within the grains keeps your viewing angle. It resets as soon as the **Strata** button turns off, even while the last grains are fading. Leaving the Strata tab, switching photos or choosing **Photo**, **1:1** or **Fit** also resets the angle.
3. Strata starts in **Scientific**, which color-codes the layers and shows undeveloped sites. Choose **Optical** to inspect the developed silver or dye. This choice affects only the microscope. Drag to orbit. Shift-drag, two-finger drag or the pan tool translates the film. Use the small full-frame navigator to move to another part of the same exposure. Tap a site to see its layer, development state, exposure, dimensions and density. The RGB reading comes from the corresponding export-grid aperture. The modeled site itself can be much smaller than that aperture.
4. **Auto** crosses between the developed photo and grains. Choose **Photo** to keep the print visible at the current magnification. Return to **Grains** to see the same coordinate. **Cross-section** shows a cut through the layers. **Light transport** requires a full set of sites in the viewport. Zoom closer if instructed. Wide microscope views may show a labeled subsample. The export uses its normal aperture integration.
5. **Split** and **Compare** keep both views at the same position and scale. Tap **A** or **B** to edit that film. The illuminator, cut planes, focus and record colors change the microscope only. Use **Export** for the full photograph or **… → Save view as PNG** for the current microscope.

The emulsion covers the whole photograph. Site addresses come from the frame seed, film dimensions, layer and cell coordinates. The app requests only the sites around the camera. It reuses the same exposure and density calculation for the 3D view and the print. An optical view depicts the simulated objects. The scan includes aperture, printing and scanner effects. Morphology and depth remain estimated. See [Strata science](STRATA_SCIENCE.md) and [the aperture study](APERTURE_STUDY.md).

## Zooming into the print

| Previous browser view | Updated browser view |
| --- | --- |
| [![Enlarged overview of the Hamburg waterfront](gallery/zoom-before.png)](gallery/zoom-before.png) | [![New grain detail around the windows on the same building](gallery/zoom-after.png)](gallery/zoom-after.png) |

Both are 700 × 510 display pixels from the same saved [Hamburg photograph](gallery/harbor-source.jpg) on Arc 640T. Two presses of **+** give 3.24× fit. These are center crops from the print canvas in Edge at 393 × 852 CSS pixels and 3× device scale. The earlier view used [0010528](https://github.com/AhanBhatt/Silvercellar/tree/0010528).

The [viewer](../web/ui/print.js) compares the overview's film aperture to the resolution needed on screen. It requests a new region with a margin for panning and refines it after the gesture. At wide scales, the worker integrates camera samples in linear light before development. Close views use the full camera grid. Exposure, film coordinates and the grain seed stay fixed. On dense screens the 3D handoff begins earlier.

Fast gestures can briefly look soft while the next region develops, especially on the WebAssembly fallback. **1:1** still aligns the print to the source grid. **Original** has no simulated grain. Zoom cannot restore detail absent from the camera file.

The [zoom test](../web/tests/zoom.cjs) pinches to 1.35× and 2.7× fit on Aura 640T and Portrait 400. Each film must paint its own 1:1 tile exactly in the sampled window, restore Fit exactly and agree with a crop of its full print at matching pitch. The stripe contrast check uses Portrait 400. Aura’s 34 µm diffusion attenuates the 60 µm stripes.

<a id="compare-on-a-phone"></a>

## Comparing photos on a phone or computer

The same button changes its label after each press. You can also press **C** to cycle through the three views.

1. **Split** puts your print on the left (A) and the original on the right (B). Drag the divider across the photograph. Double-click the handle to center it, or focus it and use the arrow keys, Home or End.
2. **Compare** shows both photos side by side. Choose **Fit** to see the full frames if you’ve zoomed in.
3. **Default view** returns to your developed photo on A. The app remembers B and the divider position for the next split.

| Start with the original | Tap **Original** beside B and choose Silver 400 |
| --- | --- |
| [![Chrome 640T on the left and the original on the right](gallery/compare-original.png)](gallery/compare-original.png) | [![Silver 400 selected for B, with Chrome 640T still on A](gallery/compare-film.png)](gallery/compare-film.png) |

Tap either film name to change that side. To bring back the source, tap B’s film name and choose **Original**. The original stays photographic as you zoom. Choose a film on both sides to compare the grains. The two captures above use the bundled [Hansaplatz](gallery.md) photograph in Edge touch emulation.

Swipe vertically over the fitted picture or the controls to scroll the whole page. Pinch to zoom. Once zoomed in, drag the image to navigate, or use **Fit** to resume page scrolling over the print.

To remove a photo, touch and hold its thumbnail in the filmstrip, right-click it, or focus it and press **Shift+F10**. Choose **Delete photo** to discard that frame and its edits. The original file and other versions stay intact.

## Picking a film

The first tile, **Original**, shows the source photo. **Resume** returns to your print with its settings intact. While viewing the original, **Export** offers the full file, including any location metadata. Check it before sharing.

**Aura 640T**, **Chrome 640T**, **Arc 640T** and **[Disposable](STOCKS.md#disposable)** follow Original with Recommended ribbons. Tap **ⓘ** beside the current film for a guide. In the library, press **ⓘ** on desktop or hold a film for about half a second on a phone. With a keyboard, focus a film and press **Shift+F10**. Close the guide to return to the same list and search. A short tap selects a film.

The **Export** panel can stay open. Changing the format or switching between print and negative clears the last file and cancels any pending save. Press **Develop and save** for the new file. **Save again** repeats a download. If your browser cannot encode WebP, choose JPEG or PNG.

**On iPhone and iPad**, choose **Save Image** in the share sheet to add a JPEG or PNG to Photos. If development takes a while or you dismiss the sheet, tap **Save to Photos** to open it with the finished image. If sharing is unavailable, touch and hold the full-resolution preview to save it. **Save to Files** keeps a separate file. Linear TIFF, OpenEXR, project files and ZIP archives still download to Files.

<a id="arc-and-ember-640t"></a>
<a id="arc-and-equinox-640t"></a>

## Arc and Aura 640T

Tap the film name and search for **640T**. Try **Arc 640T** for cobalt shadows and a cyan halo. **Aura 640T** keeps blue light from screens alongside warm highlights, and gives a single lamp in a dark room a copper glow. The scan reads the whole frame, so zooming into a lamp leaves the surrounding color balance intact. Frames and recipes saved as Equinox or Ember open as Aura.

Tap **Split**, choose **Original** beside B and select the second film. Drag the divider across a bright edge to compare the halos. Aura keeps the original framing. A portrait from a 4:3 camera will include more at the sides than a 3:2 print of the same height.

Choosing either film on A immediately after an automatic Lamplight print starts with clean development controls. If you adjusted the print first, the film change keeps those edits. For a bright night-mode capture, try reducing exposure while watching the darkest part of the frame. [How the two films work](STOCKS.md#arc-and-aura-640t)

## Warm light after dark

Turn on **… → Auto-apply Lamplight to warm night photos on import** if you want an automatic night print. The browser remembers this preference locally when storage is available. Look at the edge of a lampshade, the transition from light to shadow on skin and the texture of the wall behind it. **Undo** returns to the standard Aura 640T print in one step. Try **… → Suggest five developments** if the lighting is less pronounced.

The [lighting check](../web/ui/lamplight.js) samples the unedited image for deep shadows, bright areas and amber midtones. It adapts exposure, white balance, paper contrast and falloff around a [16 mm Night 640T recipe](../silvercellar/data/Lamplight.silver). The smaller gate makes optical spread and grain more visible at a given print size. This is an artistic interpretation. The thresholds are estimates. Reopening a saved frame preserves the choice you made. Offline, the standard print remains available if the tungsten film table has yet to download.

For a specific look, use **… → Match a reference**, choose a photograph and tap **Find three recipes**. The matcher checks highlight positions before fitting local color correspondences. When the framing differs, it can compare the tones without assuming that the brightest objects coincide. Inspect all three proofs and tap one to edit it.

## Darkroom tools

- **Invert a negative** starts with an automatic estimate of the film base. Sample clear film in the scan if available and compare dust repair on and off. Save a positive PNG for a plain inversion. Choose **Apply** to send the positive through local edits, the lens and the selected film. The microscope then shows the new simulated exposure. It cannot reconstruct the original crystals in the scan.
- **Process → Lens** offers Helios 44-2, Canon FD, Leica Summicron and Super Takumar. Expand **Focus and optics** and increase **Defocus** to use the estimated subject and ground plane. For precise placement, load a grayscale depth map aligned to the frame. White indicates near, mid-gray indicates focus and black indicates far. The longest side is limited to 768 pixels. The two panes share the map and can use different apertures, focusing distances and lenses. The lens coefficients are estimates.
- **[Calibrate a profile](BROWSER_CALIBRATION.md)** fits a correction to a chosen stock and a matching digital and film pair. A second scene must improve before you can save the profile. A bracket and a cropped 24-patch chart are optional. Download the validation report to keep a record of the fit.
- **Suggest five developments** analyzes the loaded picture. Review each rationale and tap a proof to edit it.
- **Match a reference** fits three editable alternatives, with parameter locks and a residual color adjustment that can be removed. A match is a description of appearance. Exposure, scene content and processing are ambiguous, so the original stock cannot be identified reliably from a print.
- **Local adjustments** offers brush, radial, gradient, luminosity, subject, sky and skin selections. For subjects, tap to select by color and connectivity or choose **Detect subject · U²-Net** to run the model locally. Check **Overlay** and refine the mask. Source corrections act before metering. **Dodge / burn on print** moves the exposure change to the print. Masks stay with the frame.
- **Process** can expose a second photograph onto the same film. Adjust its exposure in stops. Light leaks and pressure marks affect exposure. Scratches and texture alter the finished surface. The frame seed keeps the patterns repeatable.
- **RGB parade and soft proof** shows channel levels and clipping. Choose a local ICC or ICM profile to preview the print through Little CMS. The proof is for display and leaves the saved image unchanged.
- **Development sweep** animates actual rerenders at successive push, exposure, temperature or exhaustion settings. Pause or scrub to compare against the initial setting. A record view reports the mean modeled transmission relative to the base, and its negative base-ten logarithm. This is an effective density across that preview. The steps represent recipes. They have no calibration to elapsed chemical time.
- **Virtual rolls** lets you select and save frames, set individual exposure offsets and balance by lighting group. Compare three recipes on up to twenty frames. **Develop checked** applies the chosen column to every checked frame in the filtered selection. Each frame keeps its seed and undo history.
- **Develop the roll** exports the selection using a common recipe or individual settings. Large exports are split into ZIP parts. Keep the tab active while exporting. The browser may request permission to save multiple files.
- **Record view** captures only the film panes, with no microphone, screen permission or other tabs. **Stop recording** saves a silent MP4 or WebM when the browser has a compatible encoder. The recording ends at two minutes or approximately 128 MiB. Orientation and output dimensions are set at the start. A still remains available without video encoding.
- **Save recipe** writes a portable .silver look. The receiving frame keeps its own seed. Unsupported desktop settings are reported during import. A .cube LUT carries pointwise color response. Optical effects, grain, masks and other spatial effects need the film engine.

### Saving the photograph

The ordinary print formats are JPEG, PNG and WebP. For further editing, choose 16-bit sRGB PNG or TIFF, or linear 32-bit float TIFF or OpenEXR with sRGB primaries. Supported [RAW, high-bit-depth and HDR files](../web/raw/README.md) go into the renderer as linear floating-point data. Ordinary browser image decoding may still deliver 8-bit pixels. A full-size float export needs considerably more working memory than a JPEG.

**External editor** opens a flattened 16-bit RGB TIFF copy. Export the developed TIFF, keep the accompanying private `.silverframe` for revisions and import the TIFF back into the host. Supported installed web apps can receive files through the system file picker. Direct plug-in execution and automatic replacement inside another application require the [native integration](EDITORS.md).

## Develop video

Select **Motion** in the top bar or press **V**. Choose **Northern lights** or **Three exposures** to try it out. You can also open a local video directly with **Open**. **Grade**, **Source** and **Output** take you to film controls, input transfer and metering, and export settings. Drag the thumbnail timeline to find a cut. Press **Add key** to vary development over time. Save a `.scmotion` project to keep those choices and retain the source clip to reopen it.

Press the film name in **Grade** to search the library. New clips start on **16mm · Eastman 7247**. The ten recommended [camera rolls](STOCKS.md#motion-camera-rolls) include four Super 8 choices. **Output → Frame rate** preserves source timing by default. A lower rate keeps the clip length and audio timing. [Follow the 18 fps example](TUTORIALS.md#develop-a-super-8-home-movie).

Use **Split** to see the original on the left and developed film on the right. Each frame is decoded once and both sides share the same timestamp. To save the comparison, select **Output → Export split video**. The [illustrated Motion guide](TUTORIALS.md#develop-a-video-in-motion) includes an example and a downloadable result.

Playback is silent. Pause and choose **Zoom** or **Strata** to inspect the full-resolution developed frame. The inspector uses the frame’s grade, metering and grain seed. **Back** closes the inspector, and **Play** continues playback.

Motion downloads the FFmpeg runtime on first use (about 32 MB). Decoding, audio and file assembly run locally on the CPU. Film development has its own WebGPU worker. It retries with smaller tiles after a GPU failure and can finish on the CPU. For a standard developed frame, the GPU also applies the Rec. 709, PQ or HLG output transfer before readback. Split exports combine both halves in linear light before applying the transfer on the CPU.

On desktop, open the processor indicator inside **Motion** to see the current stage. The GPU and CPU counts track completed film renders in this run. Repeated frames within a batch and frames restored from checkpoints have separate counts. The photo editor reports its own workers.

New clips default to **H.264 · Prefer hardware** for Rec. 709 MP4 when supported. This requests [hardware acceleration through WebCodecs](https://www.w3.org/TR/webcodecs/#hardware-acceleration). The browser chooses the encoder. Motion falls back to standard H.264 if the option is unavailable or the first batch fails to encode. Saved projects retain their encoder when available.

Standard H.264, 10-bit HEVC and ProRes 422 HQ use software encoding and support checkpoints. Hardware-preferred encoding disables checkpoints so a resumed job cannot mix incompatible encoder settings. The Windows app also offers NVENC. The [video test](../web/tests/motion.cjs) checks timing, sound, color tags, recovery and CPU fallback. The [browser encoding test](../web/tests/motion-avc.cjs) checks the resulting H.264 stream on generated footage.

For phones, Motion processes smaller batches at the source resolution. A seekable stream feeds RGB frames directly to the encoder. Motion periodically replaces the FFmpeg WebAssembly instance while retaining the compiled module. The [WebKit regression test](../web/tests/motion-memory.cjs) exercises a 426-frame MOV and checks the decoded result. For long jobs, turn on **Keep export checkpoints on this device** before exporting and keep the tab open.

To pause and resume, select a software encoder and enable checkpoints. This stores the project and finished segments in the browser until export or removal. Keep the tab active and enough storage available. Long or very high-resolution clips can exceed browser limits.

## What leaves your device?

Visiting the page requests app files, demo images and film tables from GitHub Pages. Silvercellar reads the file you choose into the browser. The app sends no photograph, filename or edit history to GitHub. In the system share sheet, you choose whether to send a copy to another app. Your own photo library or download folder may have cloud sync enabled.

**Remove GPS metadata** starts checked for developed stills and queued exports. Unchecking it retains latitude and longitude when standard EXIF coordinates are readable and the output supports them. EXR omits GPS. Original copies and saved frames contain the source file, including any embedded location.

A [browser test](../web/tests/local-files.cjs) loads the app in Edge with a fresh phone viewport, then imports a generated PNG and saves a developed print. It disconnects the browser, reloads, imports a second PNG and exports again. The test checks both saved files and rejects unexpected web requests during these steps. On [the deployed app](https://ahanbhatt.github.io/Silvercellar/) it observed only reads of static resources. It covers this workflow in a clean browser. It cannot check device backups, extensions or the behavior of apps chosen in the share sheet.

## Reopening work and working offline

By default the browser holds photo edits in the tab. **Save frame with original** writes one .silverframe file with the source, both developments, masks, scan inversion settings, depth map, second exposure, comparison layout, active pane, divider position, grain seed and camera. Reopen it with **Open**. Keep it private if the source or its metadata is sensitive. For sharing a look alone, choose **Save recipe**.

**… → Local catalog** lets this browser remember photos, versions, edits and jobs in IndexedDB. Anyone with access to the same browser profile may be able to reopen them. Use the catalog controls to erase saved copies. Back up important work separately before clearing site data.

Use **Open folder** to import a shoot. **Light table** lets you review versions and save named rolls. **Development queue** keeps the settings in effect when you added a job. You can pause, reorder and retry. With the catalog enabled, reopen the page after an interruption to resume pending work. Select a destination folder where supported or download results individually or as a ZIP. Reauthorize folder access after reopening.

The first online visit loads the app, both demos and their film tables. Further films load on demand. Allow the first visit to complete, then use **… → Offline library** to fetch all films. Private browsing, storage limits, cleared site data or browser eviction can remove these files. Reopen online to refresh them. A shared device can retain the downloaded library. The app cache excludes imported image data, projects and exports.

Silvercellar checks for updates when you open it online. You can also choose **… → Check for updates**. The [service worker](../web/sw.js) verifies the new app files before switching versions. An untouched demo can refresh automatically on startup. If you're editing, choose **Later** to finish, then save your work and reload. An interrupted update leaves the last complete release available offline. Keep your site data intact. Clearing it can erase your local catalog and Motion checkpoints.

## Hardware and feature limits

On desktop the fan icon at the top reflects the **photo development workers**. Green means a hardware WebGPU adapter is in use. Red means no hardware connection. Amber means the two panes use different backends. Hover, click or focus the icon for adapter details, any failure reason and **Retry GPU**. Retrying preserves the photo and its edits. A software WebGPU adapter is identified separately from CPU WebAssembly.

The panel separates the adapter description from the vendor and architecture. Some browsers [leave the WebGPU description empty](https://developer.mozilla.org/en-US/docs/Web/API/GPUAdapterInfo). In that case, opening the panel can show a separate **WebGL reports** entry for the same vendor. WebGL and WebGPU can select different GPUs on a computer with multiple adapters. The extra check runs locally and does not change how photographs are processed.

Silvercellar tries high-performance, browser-default, low-power and compatibility [adapter requests](https://developer.mozilla.org/en-US/docs/Web/API/GPU/requestAdapter). The browser controls which hardware it exposes. If Brave reports no device, check graphics acceleration and the WebGPU entry in `brave://gpu`. Save your work before restarting. The site cannot enable Vulkan, change driver settings or bypass a browser block. See the [Chromium WebGPU troubleshooting guide](https://developer.chrome.com/docs/web-platform/webgpu/troubleshooting-tips).

WebAssembly can render and export locally on the CPU with a smaller interactive preview. Strata uses WebGL 2 when available and otherwise renders the same site records in software. Lens processing can fall back independently, including above 13 megapixels on mobile or 34 megapixels on larger devices. Available memory, decoder support and canvas limits vary. On a constrained device, start with one frame and close Compare. Opening the same file as a new exposure creates a new seed. Reopen its saved frame for an exact revisit.

## Evidence

| Experiment | Observed result | Scope |
| --- | --- | --- |
| [WebGPU](../validation/browser-gpu.json) and [WebAssembly](../validation/browser-wasm.json) vs native | All 56 RGB8 windows matched. 16,630 site identities and states agreed per backend. | 20 × 14 windows on a synthetic 384 × 272 chart. No assertion of whole-image equality on arbitrary devices. |
| [Extended GPU](../web/engine/tests/gpu.json) and [CPU](../web/engine/tests/cpu.json) comparisons | Maximum absolute linear errors of 0.00001821 and 0.00000114 | 30,579 sampled channel values across eleven cases. |
| [Projection](../web/scope/tests/README.md) | [Per-mode differences](../web/scope/tests/results.json) | Same 8,526 sites supplied to Qt OpenGL and WebGL 2, including the reduced-precision path. |
| [Camera decoding](../web/tests/raw.json) | Peak difference of one 8-bit code, p99 of zero on each file | 990,735 sampled channels on five RAWs, compared with native display conversion. |
| [Browser compatibility](../web/tests/engines.json) | Import, edit, 3D, PNG and cached reload passed in the tested Firefox and WebKit builds | Headless Windows runs. The server refused requests during offline checks. |

### Optics, scans and precision

- The [lens checks](../web/optics/tests/cpu.cjs) compared 10 optical settings at 207 × 145 and 1117 × 101 on WebGPU and WebAssembly. Each of the 40 synthetic comparisons agreed with the desktop optics stage to within one 8-bit code. This checks agreement with the desktop implementation. The test cannot establish the accuracy of a lens prescription.
- The [scan checks](../web/tests/invert.cjs) compared automatic inversion without dust repair against Windows on 658,323 synthetic channel values. All matched. The dust detector uses neighboring pixel ranks. Different interpolation inside a repaired area can produce different results.
- The [precision checks](../web/tests/precision.cjs) decoded downloads with OpenImageIO. TIFF and EXR preserved the input float bits on the numeric fixtures. The PNG codes matched the sRGB transfer formula and differed from the desktop writer by at most one 16-bit step. The browser also exported a developed 1440 × 960 photograph in all three formats.
- The [calibration experiment](BROWSER_CALIBRATION.md) used synthetic scans. Its independent second scene tests whether the fitter can recover a known change. It supplies no real-film accuracy claim.

### Public deployment

The [Equinox deployment](https://github.com/AhanBhatt/Silvercellar/actions/runs/50547717712) passed the [film picker](../web/tests/film-guide.cjs), [phone comparison](../web/tests/phone.cjs), [640T comparison](../web/tests/tungsten.cjs) and [export checks](../web/tests/export-switch.cjs) in Edge against GitHub Pages. The picker also passed in WebKit with the WebAssembly fallback. The film tested as Equinox is now called Aura. The recipe key remains `ember`.

The [56-film build](https://github.com/AhanBhatt/Silvercellar/actions/runs/50544974696) at [1f51a53](https://github.com/AhanBhatt/Silvercellar/tree/1f51a53) passed the [film guide](../web/tests/film-guide.cjs), [same-dialog export](../web/tests/export-switch.cjs) and [phone comparison](../web/tests/phone.cjs) checks on GitHub Pages in Edge. After Ember gained ambient compensation, the [wedge test](../web/tests/tungsten.cjs) measured a mean blue minus red of +48.21 for Arc and −15.84 for Ember on WebGPU, +48.20 and −15.84 on WebAssembly (8-bit sRGB codes). The WebKit tests use simulated holds and sharing. Physical iPhone testing is still open.

The [55-film build](https://github.com/AhanBhatt/Silvercellar/actions/runs/50533837989) at [0cfdc77](https://github.com/AhanBhatt/Silvercellar/tree/0cfdc77) passed the [640T comparison](../web/tests/tungsten.cjs) in Edge with a 390 × 844 touch viewport. Each backend exported both films, saved the pair and reproduced its own PNG files byte for byte after a reload. On the synthetic wedge, the preview's mean blue minus red was +48.22 for Arc and −49.88 for Ember with WebGPU, +48.22 and −49.95 with WebAssembly (8-bit sRGB codes). This checks the direction of the color shifts. It does not measure fidelity to another camera or test an iPhone.

The [phone update](https://github.com/AhanBhatt/Silvercellar/actions/runs/50530165236) at [8aad7a8](https://github.com/AhanBhatt/Silvercellar/tree/8aad7a8) passed the [comparison](../web/tests/phone.cjs), [Lamplight](../web/tests/lamplight.cjs) and [reference lighting](../web/tests/match-light.cjs) tests on the live site with both WebGPU and WebAssembly. Edge touch emulation covered widths of 320, 375, 390 and 430 CSS pixels in portrait and 844 in landscape. The comparison test scrolls over the fitted photograph and controls, changes each side independently, moves the divider, checks the selected export and reopens a saved frame. Synthetic lighting tests exercise warm and cool targets, displaced highlights, missing film data and undo. They test behavior without ranking the appearance of a print.

The [histogram update](https://github.com/AhanBhatt/Silvercellar/actions/runs/50530738812) at [26f3c58](https://github.com/AhanBhatt/Silvercellar/tree/26f3c58) passed the live negative inversion tests on desktop and touch layouts. These check that undo restores the settled histogram and reopening a saved negative reproduces the exported PNG.

The [post-release editor](https://github.com/AhanBhatt/Silvercellar/actions/runs/50526673166) at [6996851](https://github.com/AhanBhatt/Silvercellar/tree/6996851) passed live Edge checks of photo and microscope editing, offline library, recording and RAW import. The WebGPU and forced WebAssembly runs exercised all four lenses, inferred and imported depth, undo, redo, saved comparisons, high-precision exports and calibration. The saved-frame check also opened older files without active-pane metadata. These checks used a Windows computer, including its touch emulation.

The [next deployment](https://github.com/AhanBhatt/Silvercellar/actions/runs/50527382726) added regression scripts and the comparison reports. All 31 deployed browser source files checked against [66c4adb](https://github.com/AhanBhatt/Silvercellar/tree/66c4adb) matched after normalizing line endings and substituting the build reference. That comparison covered JavaScript modules, styles, HTML, manifests and shaders. It excluded the generated service worker, compiled modules and data.

The [Pages build](https://github.com/AhanBhatt/Silvercellar/actions/runs/50523226781) ran from [f9de274](https://github.com/AhanBhatt/Silvercellar/tree/f9de274). The deployed app passed the [WebGPU](../web/tests/pages-gpu.json) and [forced CPU](../web/tests/pages-cpu.json) import, exposure, touch or wheel zoom, coordinate, paired-view, PNG and offline-reload checks. The [full library check](../web/tests/pages-library.json) cached 51 compressed tables (162.3 MiB), disabled networking, reloaded and verified all 53 profiles before entering Strata on Pan F Plus. A 4256 × 2858 Sony ARW was opened, developed, inspected in Strata and saved at source size with the touch layout offline. Exported video was decoded and checked for changing imagery in both panes. The [frame test](../web/tests/frame.cjs) reloaded a masked comparison at the saved location, with identical viewport screenshots.

### Four corners of one exposure

These are the rendered panes after zooming by touch into four parts of the same 35 mm simulation. The scale bars span 0.5 µm. The labels give the navigator coordinates in millimetres from the top left. The grain shapes are modeled. The [test](../web/tests/anchors.cjs) writes new captures under `.cache/browser-anchors`. A fresh import receives a new grain seed.

| Upper left · 3.620, 2.382 | Upper right · 32.380, 2.382 | Lower left · 3.620, 21.618 | Lower right · 32.380, 21.618 |
| --- | --- | --- | --- |
| [![Upper left microscope view](gallery/pinch-nw.png)](gallery/pinch-nw.png) | [![Upper right microscope view](gallery/pinch-ne.png)](gallery/pinch-ne.png) | [![Lower left microscope view](gallery/pinch-sw.png)](gallery/pinch-sw.png) | [![Lower right microscope view](gallery/pinch-se.png)](gallery/pinch-se.png) |

The [anchor test](../web/tests/anchors.cjs) starts from the entire Urban Street photograph. It targets points 10% in from each corner on 8 mm, 35 mm, 6 × 6 and 8 × 10 gates. Mouse wheels and emulated two-finger pinches produced [32 transitions](pages-anchors.json) into 3D. All showed the same coordinates and pitch after switching to Photo and back. The largest difference between the predicted viewport center and the navigator reading was 0.454 µm per axis. The readout rounds to the nearest micrometre. This checks the camera math and the displayed coordinates, without measuring physical touch accuracy.

### Comparison with film scans

In the [three-scene Gold 200 study](REAL_FILM.md), the full recipe reduced mean color error in three of six transfers compared with exposure alone. The respective averages were 11.98 and 12.06 ΔE₀₀. The small sample and sensitivity to scan inversion leave the advantage uncertain.

### Timing boundary

Headless Edge on the Windows system described in [performance](performance.md) developed a synthetic 6000 × 4000 input with Portrait 400 and alternating ±0.1 EV. [Warm WebGPU medians](../web/engine/tests/gpu.json) were 16.10 ms at 1200 × 800, 22.35 ms at 1600 × 1067 and 287.30 ms at 6000 × 4000. Each preview used twenty samples, full size used five. These observations run from decoded RGBA to readback. They exclude file I/O, display, startup and encoding.

The [orbit test](../web/tests/navigation.json) logged instanced draw submissions on all 180 timed animation callbacks at each of two viewport sizes. The measured rate was 60 submissions per second with p95 intervals of 17 ms in both. It uses one Windows GPU even for the small layout. It excludes scanout, mobile thermals and the time to enter a new region.

### Full photographs and interaction

The [full-file comparison](../web/tests/exports-220.json) sent two included photographs through the live editor, using three recipes. For each, a saved frame supplied the original bytes and exact settings to the Windows reader, CUDA engine and 16-bit PNG writer. We rounded those exported code values to 8-bit sRGB before comparison. Repeating the native path with the browser's decoded input stored as a PNG gave the same error statistics. These are distribution comparisons, separate from comparisons against film.

| Photograph | Recipe | RGB channels | Mean absolute difference in 8-bit codes | Channels above one code | Maximum |
| --- | --- | ---: | ---: | ---: | ---: |
| Hansaplatz | Portrait 400 | 6,480,000 | 0.00110 | 1 | 2 |
| Urban Street 02 | Daylight 50D | 4,147,200 | 0.00086 | 0 | 1 |
| Hansaplatz | Silver 400 | 6,480,000 | 0.00101 | 87 | 2 |

All 17,107,200 values were checked. The [optimized browser build](../web/tests/exports-local.json) reproduced these error counts. This test covers sRGB, default processing and two scenes. Other color spaces, masks and RAW pipelines may differ more.

The historical [lens export comparison](pages-optics.json) used four lens presets at the default aperture with manual defocus off. That browser build returned the lens result to 8-bit sRGB before exposing the emulsion. Windows passed linear floats. The resulting prints differed more than the standard recipes. See the [linear input tests](../web/tests/linear-input.cjs) for the current pipeline.

| Lens | Photograph and recipe | Mean absolute difference in 8-bit codes | 99th percentile | Maximum |
| --- | --- | ---: | ---: | ---: |
| Helios 44-2 | Hansaplatz · Portrait 400 | 0.2753 | 1 | 3 |
| Canon FD | Urban Street · Daylight 50D | 0.2884 | 1 | 2 |
| Leica Summicron | Hansaplatz · Silver 400 | 0.1475 | 1 | 5 |
| Super Takumar | Urban Street · Daylight 50D | 0.2888 | 1 | 2 |

Across 21,254,400 RGB values, 54,946 differed by more than one code. This comparison measures two implementations of the same simulation. Measurements from actual specimens of these lenses would be needed to assess optical fidelity.

After the Windows package was built, the Pages editor gained a larger camera buffer for high-memory desktop adapters and a shorter queue for slider edits. It coalesces input while the current render completes. Export tiles keep their original limits. The [first deployment](../web/tests/ui-latency-220.json) and [updated local build](../web/tests/ui-latency-local.json) ran with the same 1440 × 920 Edge layout on the Windows benchmark system. The site and default film were already cached. Networking was disabled during the timed actions.

| Input | Earlier median edit | Updated median edit | Updated first preview | Updated JPEG download |
| --- | ---: | ---: | ---: | ---: |
| 12 MP | 83.3 ms | 66.7 ms | 197.5 ms | 827.5 ms |
| 24 MP | 83.2 ms | 66.7 ms | 280.3 ms | 1,103.1 ms |
| 48 MP | 233.5 ms | 66.7 ms | 443.8 ms | 1,956.0 ms |

Each new context opened one JPEG enlargement of Hansaplatz and made twelve alternating exposure edits. Open and edit times include waiting for the progress indicator to clear and two subsequent animation callbacks. The export includes the button click, processing, encoding and saving the download. Each open and export was timed once. These boundaries are broader than the kernel test and differ from the Qt paint test. They do not measure the physical display. The sub-33 ms interaction target remains open.

A separate smoke test of the [new export writers](../web/tests/precision.cjs) timed a single download of each format for a 1440 × 960 Urban Street print. In Edge on the benchmark computer, elapsed times from click to download event were 710 ms for PNG16, 513 ms for float TIFF and 510 ms for OpenEXR with WebGPU. Forced WebAssembly took 14,988 ms, 14,462 ms and 14,323 ms respectively. The runs overlapped other tests and exclude the final write to disk. They show why the CPU fallback can feel slow. They do not predict mobile latency.

Under [90 continuous input events](../web/tests/drag.json) in about 1.5 seconds with a 48 MP source, the editor submitted 43 previews and drew the final setting within 67.5 ms of the last change. The preview arrays were byte-identical on reset and replay. Browser rescaling on reset changed 66 displayed channel values by one level.

The [live rerun](pages-220.json) after [deployment](https://github.com/AhanBhatt/Silvercellar/actions/runs/50525042474) reproduced the same full-photo error counts. At 48 MP it delivered 62 previews during the drag, with 50.4 ms from the last event to its draw. The median edit remained 66.7 ms. Open and JPEG observations varied more. At 24 MP, opening took 300.3 ms and saving took 1,225.4 ms. At 48 MP, opening took 674.1 ms and saving took 2,284.3 ms. These runs exceeded the requested preview and export targets. The difference between runs is a reason to repeat the measurements on the intended device.

Use these commands after building the site and setting NODE_PATH as below. Set SITE to the public project URL or the loopback URL with its trailing slash. The export comparison uses the desktop CUDA renderer. The drag check needs the 48 MP file generated by the latency test.

~~~powershell
$env:SITE = 'http://127.0.0.1:7142/'
node web/tests/checkfiles.cjs
.venv/Scripts/python.exe web/tests/checkfiles.py
node web/tests/checkfiles.cjs --optics
.venv/Scripts/python.exe web/tests/checkfiles.py --optics
.venv/Scripts/python.exe web/tests/ui-latency.py
node web/tests/drag.cjs
~~~

## Reproduce

Use the desktop Python environment for the native oracle, [WASI SDK 35](https://github.com/WebAssembly/wasi-sdk/releases/tag/wasi-sdk-35), a recent Node.js, playwright-core and Edge. The [Pages workflow](../.github/workflows/pages.yml) pins the Linux SDK archive and shows the standalone build. The RAW build fetches and checks its upstream source at build time. The deployed site includes source, notices and a link to the build commit.

~~~powershell
$env:WASI_SDK_PATH = 'C:\tools\wasi-sdk-35.0-x86_64-windows'
.venv/Scripts/python.exe scripts/build_web.py
.venv/Scripts/python.exe -m http.server 7142 --bind 127.0.0.1 --directory build/site
~~~

Run the following from a second terminal in the repository. Use the default loopback origin for the native oracle and local browser fixtures. The app, recording and frame tests also accept SITE pointing to the deployed project URL including the trailing slash.

~~~powershell
npm install --prefix .cache/web-qa playwright-core@1.66.1
$env:NODE_PATH=(Resolve-Path .cache/web-qa/node_modules).Path
$env:SITE='http://127.0.0.1:7142/'
node web/tests/adapter.cjs
node web/tests/studio.cjs
node web/tests/catalog.cjs
node web/tests/exchange.cjs
node web/tests/roll.cjs
node web/tests/gps.cjs
node web/tests/linear-input.cjs
node web/tests/linear-formats.cjs
node web/tests/motion.cjs
node web/tests/motion-films.cjs
node web/tests/motion-rate.cjs
.venv/Scripts/python.exe web/tests/reference.py
node web/tests/parity.cjs
node web/tests/parity.cjs --gpu
.venv/Scripts/python.exe web/engine/tests/reference.py
node web/engine/tests/validate.cjs --timing
node web/engine/tests/validate.cjs --cpu
node web/tests/app.cjs
node web/tests/app.cjs --cpu
node web/tests/frame.cjs
node web/tests/compare.cjs
node web/tests/original.cjs
node web/tests/original.cjs --webkit
node web/tests/remove-frame.cjs
node web/tests/phone.cjs
node web/tests/phone.cjs --cpu
node web/tests/zoom.cjs
node web/tests/zoom.cjs --cpu
node web/tests/strata-zoom.cjs
node web/tests/strata-zoom.cjs --cpu
node web/tests/film-guide.cjs
node web/tests/film-guide.cjs --webkit --cpu
node web/tests/export-switch.cjs
node web/tests/export-switch.cjs --fallback
node web/tests/export-switch.cjs --webkit --cpu
node web/tests/iphone-export.cjs
node web/tests/iphone-export.cjs --webkit --cpu
node web/tests/tungsten.cjs
node web/tests/tungsten.cjs --cpu
node web/tests/aura-mixed.cjs
node web/tests/aura-mixed.cjs --cpu
node web/tests/aura-mixed.cjs --webkit
node web/tests/lamplight.cjs
node web/tests/lamplight.cjs --cpu
node web/tests/match-light.cjs
node web/tests/match-light.cjs --cpu
node web/tests/anchors.cjs
node web/tests/optics.cjs
node web/tests/optics.cjs --cpu
node web/optics/tests/cpu.cjs
node web/optics/tests/cpu.cjs --wide
node web/optics/tests/cpu.cjs --gpu
node web/optics/tests/cpu.cjs --gpu --wide
node web/tests/precision.cjs
node web/tests/precision.cjs --cpu
node web/tests/calibrate.cjs
node web/tests/calibrate.cjs --cpu
node web/tests/invert.cjs --native
node web/tests/invert.cjs --touch
node web/tests/local-files.cjs
node web/tests/library.cjs
node web/tests/navigation.cjs
node web/tests/record.cjs
node web/tests/tools.cjs --deep
node web/tests/masks.cjs
node web/tests/development.cjs
node .cache/web-qa/node_modules/playwright-core/cli.js install firefox webkit
node web/tests/engines.cjs
node web/tests/tour.cjs
.venv/Scripts/python.exe web/tests/tour.py
~~~

The last two commands record the real compositor and encode the walkthrough in docs/gallery. The three phone-layout images are touch-print.png, touch-grains.png and touch-pair.png from .cache/browser-gpu after the WebGPU app test. The phone comparison test saves original.png and silver.png under .cache/phone-compare/gpu for the two divider captures. The [RAW tests](../web/raw/README.md) use additional licensed camera files. The [microscope tests](../web/scope/tests/README.md) require a native OpenGL context.

