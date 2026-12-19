# Silvercellar in a browser

[Open the darkroom](https://ahanbhatt.github.io/Silvercellar/) · [Watch a zoom into Hansaplatz](gallery/browser.mp4) · [Download the Windows app](https://github.com/AhanBhatt/Silvercellar/releases/latest)

The browser edition is a public preview. A phone, tablet or computer downloads the app and film tables from GitHub Pages. The browser develops the picture on that device. GitHub provides [static hosting](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages). It receives ordinary file requests, including the film tables a visitor needs. There is no editing account, remote render service, analytics script or photograph upload.

| Choose a photograph | Pinch into the emulsion | Compare at the same position |
| --- | --- | --- |
| [![Street photograph developed with Daylight 50D](gallery/touch-print.png)](gallery/touch-print.png) | [![Optical view at 0.0378 micrometres per CSS pixel](gallery/touch-grains.png)](gallery/touch-grains.png) | [![Color and monochrome emulsions at a common film position](gallery/touch-pair.png)](gallery/touch-pair.png) |

These are captures of the running app in Edge at 390 × 844 CSS pixels with touch emulation. The source is Urban Street 02 from [the included demo set](gallery.md). They show layout and rendering on a Windows GPU. Testing on physical iOS and Android devices remains open.

## First photograph

1. Use **Open**, drop files or paste a photograph. The first print develops automatically. The stock above the controls opens all 53 films. Double-click a slider or tap its value to restore the default.
2. Scroll or spread two fingers over the detail you want. Between the whole print and the microscope, Silvercellar renders smaller film areas at a finer pitch. On the GPU this starts during the gesture. At high magnification, 3D sites appear around the same point. **Strata** jumps directly in. **Fit** returns to the whole print.
3. Drag to orbit. Shift-drag, two-finger drag or the pan tool translates the film. Use the small full-frame navigator to move to another part of the same exposure. Tap a site to see its layer, development state, exposure, dimensions and density. The RGB reading comes from the corresponding export-grid aperture. The modeled site itself can be much smaller than that aperture.
4. **Auto** crosses between the developed photo and grains. Choose **Photo** to keep the print visible at the current magnification. Return to **Grains** to see the same coordinate. **Cross-section** shows a cut through the layers. **Light transport** requires a full set of sites in the viewport. Zoom closer if instructed. Wide microscope views may show a labeled subsample. The export uses its normal aperture integration.
5. **Compare** synchronizes two views. **A** and **B** determine which recipe you edit. A shared gate keeps the scales aligned. The illuminator, cut planes, focus and record colors change the microscope only. Use **Export** for a full-size JPEG, PNG or WebP, or **… → Save view as PNG** for the current microscope.

The emulsion covers the whole photograph. Site addresses come from the frame seed, film dimensions, layer and cell coordinates. The app requests only the sites around the camera. It reuses the same exposure and density calculation for the 3D view and the print. An optical view depicts the simulated objects. The scan includes aperture, printing and scanner effects. Morphology and depth remain estimated. See [Strata science](STRATA_SCIENCE.md) and [the aperture study](APERTURE_STUDY.md).

## Darkroom tools

- **Suggest five developments** analyzes the loaded picture. Review each rationale and tap a proof to edit it.
- **Match a reference** fits three editable alternatives, with parameter locks and a residual color adjustment that can be removed. A match is a description of appearance. Exposure, scene content and processing are ambiguous, so the original stock cannot be identified reliably from a print.
- **Local adjustments** offers brush, radial, gradient, luminosity, subject, sky and skin selections. Tap the subject or sample a tone, then check **Overlay**. Subject and sky use image edges, color and connectivity. Skin uses chroma. Refine uncertain selections manually. These browser adjustments affect the source before the film gate, meter and emulsion. They stay with the frame, including in exports.
- **Development sweep** animates actual rerenders at successive push, exposure, temperature or exhaustion settings. Pause or scrub to compare against the initial setting. A record view reports the mean modeled transmission relative to the base, and its negative base-ten logarithm. This is an effective density across that preview. The steps represent recipes. They have no calibration to elapsed chemical time.
- **Develop the roll** groups lighting conditions and can apply a common recipe or retain individual settings. Proof three candidate recipes on up to twenty pictures per page. Large exports are split into ZIP parts. Keep the tab active while exporting. The browser may request permission to save multiple files.
- **Record view** captures only the film panes, with no microphone, screen permission or other tabs. **Stop recording** saves a silent MP4 or WebM when the browser has a compatible encoder. The recording ends at two minutes or approximately 128 MiB. Orientation and output dimensions are set at the start. A still remains available without video encoding.
- **Save recipe** writes a portable .silver look. The receiving frame keeps its own seed. Unsupported desktop settings are reported during import. A .cube LUT carries pointwise color response. Optical effects, grain, masks and other spatial effects need the film engine.

## Reopening work and working offline

The browser holds edits in the tab. **Save frame with original** writes one .silverframe file with the original photograph, both developments, masks, grain seed and camera. Reopen it with **Open**. Keep that file private if the source or its metadata is sensitive. History, temporary readings and other frames are excluded. For sharing a look alone, choose **Save recipe**.

The first online visit loads the app, both demos and their film tables. Further films load on demand. Allow the first visit to complete, then use **… → Offline library** to fetch all films. Private browsing, storage limits, cleared site data or browser eviction can remove these files. Reopen online to refresh them. Save edits before closing old tabs to receive an updated app. A shared device can retain the downloaded library. The app cache excludes imported image data, projects and exports.

## Hardware and feature limits

The browser selects [WebGPU](https://developer.mozilla.org/en-US/docs/Web/API/WebGPU_API) when a suitable adapter is available. A local WebAssembly worker can develop and export on the CPU with a smaller interactive preview. Strata needs WebGL 2. The displayed backend identifies film computation. WebGL can be software-emulated by a browser. Support varies with browser, hardware, settings, available memory and power policy. A full-resolution output can exceed a phone's memory or canvas limits. Start with one frame and close Compare on constrained devices.

Use the [Windows app](guide.md) for the full precision of camera files, high-bit-depth and HDR output, ICC soft proofing, commercial editor workflows, movie processing, full optical tools, custom stock calibration, persistent catalogs and the software 3D fallback. The browser works in 8-bit sRGB at its input and output boundaries. [Camera RAW](../web/raw/README.md) is demosaiced locally before conversion to this working input. Unsupported compression, browser image codecs, CPU speed and simultaneous photo size can limit use. Opening the same file as a new exposure creates a new seed. Reopen its saved frame for an exact revisit.

## Evidence

| Experiment | Observed result | Scope |
| --- | --- | --- |
| [WebGPU](../validation/browser-gpu.json) and [WebAssembly](../validation/browser-wasm.json) vs native | All 53 RGB8 windows matched. 16,146 site identities and states agreed per backend. | 20 × 14 windows on a synthetic 384 × 272 chart. No assertion of whole-image equality on arbitrary devices. |
| [Extended GPU](../web/engine/tests/gpu.json) and [CPU](../web/engine/tests/cpu.json) comparisons | Maximum absolute linear errors of 0.00001821 and 0.00000114 | 30,579 sampled channel values across eleven cases. |
| [Projection](../web/scope/tests/README.md) | [Per-mode differences](../web/scope/tests/results.json) | Same 8,526 sites supplied to Qt OpenGL and WebGL 2, including the reduced-precision path. |
| [Camera decoding](../web/tests/raw.json) | Peak difference of one 8-bit code, p99 of zero on each file | 990,735 sampled channels on five RAWs, compared with native display conversion. |
| [Browser compatibility](../web/tests/engines.json) | Import, edit, 3D, PNG and cached reload passed in the tested Firefox and WebKit builds | Headless Windows runs. The server refused requests during offline checks. |

### Public deployment

The [Pages build](https://github.com/AhanBhatt/Silvercellar/actions/runs/50523226781) ran from [f9de274](https://github.com/AhanBhatt/Silvercellar/tree/f9de274). The deployed app passed the [WebGPU](../web/tests/pages-gpu.json) and [forced CPU](../web/tests/pages-cpu.json) import, exposure, touch or wheel zoom, coordinate, paired-view, PNG and offline-reload checks. The [full library check](../web/tests/pages-library.json) cached 51 compressed tables (162.3 MiB), disabled networking, reloaded and verified all 53 profiles before entering Strata on Pan F Plus. A 4256 × 2858 Sony ARW was opened, developed, inspected in Strata and saved at source size with the touch layout offline. Exported video was decoded and checked for changing imagery in both panes. The [frame test](../web/tests/frame.cjs) reloaded a masked comparison at the saved location, with identical viewport screenshots.

For a real-film counterpoint, the [three-scene Gold 200 study](REAL_FILM.md) found that transferring exposure alone did slightly better on average than transferring the fitted recipe. The result also depends on scan inversion.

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

After the Windows package was built, the Pages editor gained a larger camera buffer for high-memory desktop adapters and a shorter queue for slider edits. It coalesces input while the current render completes. Export tiles keep their original limits. The [first deployment](../web/tests/ui-latency-220.json) and [updated local build](../web/tests/ui-latency-local.json) ran with the same 1440 × 920 Edge layout on the Windows benchmark system. The site and default film were already cached. Networking was disabled during the timed actions.

| Input | Earlier median edit | Updated median edit | Updated first preview | Updated JPEG download |
| --- | ---: | ---: | ---: | ---: |
| 12 MP | 83.3 ms | 66.7 ms | 197.5 ms | 827.5 ms |
| 24 MP | 83.2 ms | 66.7 ms | 280.3 ms | 1,103.1 ms |
| 48 MP | 233.5 ms | 66.7 ms | 443.8 ms | 1,956.0 ms |

Each new context opened one JPEG enlargement of Hansaplatz and made twelve alternating exposure edits. Open and edit times include waiting for the progress indicator to clear and two subsequent animation callbacks. The export includes the button click, processing, encoding and saving the download. Each open and export was timed once. These boundaries are broader than the kernel test and differ from the Qt paint test. They do not measure the physical display. The sub-33 ms interaction target remains open.

Under [90 continuous input events](../web/tests/drag.json) in about 1.5 seconds with a 48 MP source, the editor submitted 43 previews and drew the final setting within 67.5 ms of the last change. The preview arrays were byte-identical on reset and replay. Browser rescaling on reset changed 66 displayed channel values by one level.

The [live rerun](pages-220.json) after [deployment](https://github.com/AhanBhatt/Silvercellar/actions/runs/50525042474) reproduced the same full-photo error counts. At 48 MP it delivered 62 previews during the drag, with 50.4 ms from the last event to its draw. The median edit remained 66.7 ms. Open and JPEG observations varied more. At 24 MP, opening took 300.3 ms and saving took 1,225.4 ms. At 48 MP, opening took 674.1 ms and saving took 2,284.3 ms. These runs exceeded the requested preview and export targets. The difference between runs is a reason to repeat the measurements on the intended device.

Use these commands after building the site and setting NODE_PATH as below. Set SITE to the public project URL or the loopback URL with its trailing slash. The export comparison uses the desktop CUDA renderer. The drag check needs the 48 MP file generated by the latency test.

~~~powershell
$env:SITE = 'http://127.0.0.1:7142/'
node web/tests/checkfiles.cjs
.venv/Scripts/python.exe web/tests/checkfiles.py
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
.venv/Scripts/python.exe web/tests/reference.py
node web/tests/parity.cjs
node web/tests/parity.cjs --gpu
.venv/Scripts/python.exe web/engine/tests/reference.py
node web/engine/tests/validate.cjs --timing
node web/engine/tests/validate.cjs --cpu
node web/tests/app.cjs
node web/tests/app.cjs --cpu
node web/tests/frame.cjs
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

The last two commands record the real compositor and encode the walkthrough in docs/gallery. The three phone-layout images are touch-print.png, touch-grains.png and touch-pair.png from .cache/browser-gpu after the WebGPU app test. The [RAW tests](../web/raw/README.md) use additional licensed camera files. The [microscope tests](../web/scope/tests/README.md) require a native OpenGL context.

