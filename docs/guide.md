# Silvercellar darkroom guide

[First photograph](#develop-your-first-photograph) · [Film](#choose-film-and-exposure) · [Versions](#keep-an-alternative) · [Assistant](#try-a-suggestion-or-match-a-reference) · [Rolls](#develop-a-virtual-roll) · [Studio](#open-the-studio-controls) · [Export](#export-and-check-the-queue) · [Shortcuts](#keyboard-shortcuts) · [Backup](#keep-your-work-safe)

## Develop your first photograph

For touch controls and the online edition, see [Silvercellar in a browser](BROWSER.md). On Windows, scroll over any detail in the developed print to enter [Strata](STRATA.md). Scroll back to fit the photograph or use **0**. **M** still opens a dedicated microscope session.

On Windows 11 x64, check the download’s SHA-256 against the trusted release record. Run **Silvercellar-2.2.0-Setup-x64.exe** for your account, or extract the entire portable ZIP and open **Silvercellar.exe**. Keep the adjacent `_internal` folder. Both editions work offline and include the renderer. Silvercellar tries CUDA, then [OpenCL](OPENCL.md), then the CPU.

1. Drop a photograph into the window, click **Open** or paste from the clipboard. To try the darkroom first, choose a sample in the bottom strip. You can restore the samples through **Silvercellar → Open sample photographs**.
2. Click the canister under **Film stock** on the right and choose a film. A new frame starts on **Night 640T**. Development happens automatically.
3. Hold **Space** to see the original. Release it and adjust **Exposure**. Check the output dimensions below the photograph.
4. Click **Export**. The initial settings write a full-size sRGB JPEG to **Pictures → Silvercellar**. Check the destination each time as the dialog remembers choices. **Queue** shows progress and the saved path. The **Save** button in the adjustments panel stores a recipe.

![Darkroom with the film controls on the right and roll along the bottom](gallery/develop.png)

Click **Silvercellar** at top left or **…** at top right for the main menu. **Reduce motion** initially follows Windows animation preferences.

Drop multiple files or a folder to fill the strip. Folder import includes subfolders. Inputs include JPEG, PNG, TIFF, HEIC/HEIF, OpenEXR, Radiance HDR and supported camera RAW and DNG files. RAW decoding depends on the camera and compression. The tested Apple ProRAW example was an iPhone 12 Pro linear DNG. Apple’s local processing is outside the model. See [input coverage](io.md).

## Choose film and exposure

**Contact sheet** holds the meter reading constant across six films at a time. Page with the chevrons and click a tile to use it. The browser and current Windows source open new photographs on Aura 640T. Select the canister for the [56-film library](STOCKS.md) with 42 fitted profiles, seven estimates and seven artistic interpretations. Use the information button for shooting suggestions. On a phone, hold a film in the list. The 2.2.0 Windows packages contain the earlier 53 films. RGB photographs cannot recover clipped highlights or uniquely determine the original spectrum.

| Key | Film | Try it for |
| --- | --- | --- |
| 1 | Night 640T | Warm halos around lamps, a creative take on 5219 |
| 2 | Chrome 640T | Cooler shadows and deeper blacks |
| 3 | Tungsten 500T | VISION3 5219 under 3200 K lighting |
| 4 | Daylight 50D | Fine-grained daylight scenes on VISION3 5203 |
| 5 | Portrait 400 | Portra 400 and an Endura paper print |
| 6 | Silver 400 | Monochrome with HP5 Plus in ILFOTEC HC |

**Test strip** sets exposure to −2, −1, 0, +1 or +2 EV relative to the meter. Picking +1 doubles the metered signal regardless of the previous slider setting. Hover over the readout below the image to see the meter correction and film scale.

- Move **White balance** left for cooler tones or right for warmer tones. **Push / pull** changes the modeled development separately from exposure.
- **Halation** controls reflected light around bright areas. **Grain** scales density variation. Compare **Negative scan** and **Paper print**, then refine **Scan contrast** and **Print balance**. Negative scan produces a finished positive.
- **35 mm** fits the entire image in a 36 × 24 mm gate, rotated for portraits. **6 × 6** crops the center square to fill 56 × 56 mm. **More** offers gates from 8 mm through 8 × 10. A larger gate makes grain look finer at the same display size.
- Double-click a slider to restore its default. Reset returns to Night 640T and keeps the same grain pattern seed.

### Check detail

Use the wheel to zoom, drag to pan and double-click to switch between detail and fit. Choose **Split** and drag the divider across the original and your print. Click **Compare** for two side-by-side views, then **Default view** to return to your print. Press **B** to cycle through the same views. **Negative** shows modeled film transmission. Reversal film already carries a positive image. These viewing aids and the grid stay out of the export.

![Microscope showing film grain, the locator and a physical scale](gallery/microscope.png)

Open [Strata](STRATA.md) with **M**. Use **Photo** to choose a detail, then switch to **Grains**. Drag to orbit and Shift-drag to pan. Click a visible site to inspect it. Press **1:1** in the inspector to see its source pixel at display resolution. Press it again to return. **Cross-section** slices the coating and **Light transport** shows how much light developed sites remove. **Compare** links two developments at the same position. Use **0** for the whole frame and **R** to reset the camera at the current location.

## Keep an alternative

**New copy** makes an independent version with the same settings and grain seed. In **Light table**, click a version to edit it or choose the original for a split comparison. Undo and redo persist for up to 80 edits per version. Right-click a thumbnail and choose **Remove from roll** to remove the catalog version while retaining the source file.

**Save** names a recipe. Apply it from **Recipes** on another photograph to keep that frame’s own seed. In the main menu, **Exchange → Share recipe…** writes a `.silver` file without the seed, second-frame path or depth-map path. Reconnect those images on the receiving machine after **Load recipe…**. **Export 3D LUT…** writes a 33³ sRGB `.cube` for a fixed meter reading. Use a rendered image for grain, halation, masks and scene-dependent processing.

## Try a suggestion or match a reference

- **Suggest** renders five options locally. Click a preview, then **Use development**.
- In **Match reference…**, lock any settings you want to keep before choosing or dropping a reference. Use **Find matches** after changing the locks. Compare the three previews. Confidence estimates visual similarity and cannot identify the original stock. **Save three** adds recipes immediately, even if you close the dialog.
- **Calibrate film profile…** fits a personal correction from digital originals paired with positive scans or prints of the same scenes. Check filename order when adding pairs. Set **Film offset** for bracketed exposures. Keep an independent pair for **Check**, then **Fit profile** and review validation before **Save and apply**. Use **Clear profile correction** to remove the fitted adjustment. See the [assistant and calibration guide](advisor.md).

## Develop a virtual roll

Open **Virtual rolls…** from the main menu or right-click a thumbnail. Make copies first if you want to keep the previous developments side by side.

1. All available versions start checked, including samples. Click **None** before selecting a smaller set. **All** and **None** affect visible rows. A lighting filter excludes hidden rows from saving, comparing and developing. Clear it with **All lighting** before **Save selection…** if the roll should span several groups. The saved name becomes an export choice.
2. Inspect outliers and set individual **± EV** offsets. **Balance by group** nudges exposure and warmth toward each lighting group’s median. The median includes all readable catalog versions in that lighting group, including unchecked photos and samples. Turn it off to keep recipe values plus your offsets.
3. Assign recipes, the current development or starting stocks to **A**, **B** and **C**. **Match reference…** fills the selected column. **Compare 20** previews the first twenty available checked versions in view. Switch between **Fit all** and **Review**. Rebuild the comparison after changing recipes, offsets or selection.
4. In **Review**, click a proof to select its column. **Fit all** opens automatically above six rows and displays the proofs without selecting them. Check **Use A**, **Use B** or **Use C** before applying. **Develop checked** replaces settings on **every visible, checked, available version**, including those beyond the first twenty. Frame seeds stay intact. Undo is per version. Export separately when ready.

![Virtual roll comparing three treatments across checked frames](gallery/roll.png)

## Open the studio controls

Choose **Optics**, **Process**, **Print** or **Local** on the right. Review the preview and choose **Apply** to keep changes or **Cancel** to discard them. **Reset section** clears the current section, including masks on the Local tab.

**Optics.** Choose a lens before adjusting aperture. Increase **Defocus** to explore blur, then adjust focus distance, blades or swirl. A **Depth map** uses white for near objects and linear 0.5 for the focus plane. Without one, the app estimates subject and ground depth.

**Chemistry.** Experiment with film age, storage temperature, developer exhaustion and bath temperature change. **Exposure · s** simulates reciprocity loss on long exposures. Use the main Exposure slider for brightness. For double exposures, pick a **Second frame** and reduce **Second · EV** until the first frame shows through.

**Print & scan** lets you compare **Photographic paper** (Portra Endura) and **Cinema print** (Kodak 2383) on color negatives. Try grade, magnification, paper surface and scanner presets. **Neutral** skips scanner styling. The main scan and paper switches return Output to **Standard**. For bright scenes, adjust **Input HDR · EV** and **Compress highs** before setting **Output headroom · EV** for a floating-point export. Lens, chemical and scanner effects include [approximations](PROCESS.md).

For an existing negative scan, enable **Invert source negative**. This bypasses virtual film exposure, grain and halation. Crop excess borders before import if the inversion looks uneven. Inspect fine detail with **Dust repair** on and off.

### Darken a sky and proof the result

1. Open **Local**, choose **Sky**, set exposure to −0.5 EV and click **Add**. Inspect the orange **Show selection** overlay. Drag on the image to draw a brush, gradient or radial mask if you prefer manual placement.
2. To work on the positive, enable **Dodge / burn on print**. Positive EV lightens and negative EV darkens. Click **Update** after any changes to the selected mask. Inspect edges, then clear **Show selection**.
3. Check **Histogram** or **RGB parade**. **Clipping** marks channels at or below zero in blue and at or above one in red. Values above one may still be useful in a floating-point file.
4. Select **Soft proof…** and choose an ICC or ICM profile. Toggle back with **Clear proof**. Proofing affects this dialog’s preview only. The histogram and parade use pre-proof sRGB display values. Clipping warnings follow the soft proof when it is enabled. Clear the proof to check the rendered preview before the proof transform. Export keeps its own color encoding. Click **Apply** to keep your local edits.

![Local adjustment with a sky selection on the studio preview](gallery/sky.png)

## Export and check the queue

Choose the current version, every version of this photograph, all imports excluding demos, the entire roll or a named virtual roll.

| Format | Output |
| --- | --- |
| JPEG | 8-bit sRGB for sharing |
| PNG or integer TIFF | 16-bit sRGB |
| Floating TIFF | 32-bit linear RGB with highlight headroom |
| OpenEXR | 32-bit linear HDR with sRGB primaries, no GPS |
| Original | Exact source copy, including GPS and other metadata |

**Remove GPS metadata** starts enabled. Choose a floating-point format to retain extended highlights. Existing filenames receive numbered suffixes. **Queue** records settings at submission, so later edits leave queued jobs unchanged. Pause, resume, cancel, retry or choose **Develop first** to prioritize a job. After interruption, the current photograph starts again and completed files remain in place.

For moving images, choose **Develop video… → Open clip**, set transfer and metering, choose a stock and use **Add key** to change the look over time. Save a `.scmotion` project before **Export video**. See [motion workflows](MOTION.md) and [external editor sessions](EDITORS.md).

## Keyboard shortcuts

| Action | Keys |
| --- | --- |
| Open photographs, open folder, paste | Ctrl+O, Ctrl+Shift+O, Ctrl+V |
| Previous or next frame outside the adjustment panel | Left, Right |
| First six films | 1–6 |
| Original, negative, cycle comparison views | Hold Space, N, B |
| Strata, grid, adjustment panel | M, G, Tab |
| Fit frame, restore Strata camera | 0, R |
| Zoom in, zoom out, reset view | + or =, −, 0 |
| New copy, undo, redo | Ctrl+D, Ctrl+Z, Ctrl+Y or Ctrl+Shift+Z |
| Export, queue | Ctrl+E, Ctrl+J |
| Return to darkroom, shortcut help | Esc, F1 |

## Keep your work safe

Even the portable edition stores its catalog in `%LOCALAPPDATA%\Silvercellar`. Paste that path into File Explorer. Version 2 uses `darkroom-v2.sqlite` and leaves the original version 1 database separate. Pasted pixels live in `Pasted` as PNG files.

Close Silvercellar before backing up this folder. Back up your photographs, depth maps and second frames separately. Keep those files in place because the catalog references their paths. Uninstalling preserves the catalog and exports.

Update checks start disabled. **Updates and rollback…** supports a trusted offline release folder and optional GitHub releases. See [update checks, installation and rollback](UPDATES.md) before switching versions.
