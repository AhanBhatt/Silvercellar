# Strata  /  A guide to the grain microscope

[Watch the Windows walkthrough](gallery/strata.mp4) · [How a site develops](EMULSION.md) · [Graphics and controls](STRATA_GRAPHICS.md) · [Measurements](STRATA_SCIENCE.md) · [Release tests](STRATA_QA.md)

Open a photograph, choose a film and scroll into any point on the developed print. Keep the pointer on a detail such as a window frame. The print stays under the pointer as individual grains come into view. Drag to turn the film over, or hold Shift and drag to follow the window frame into a shadow. Each part of the photograph has its own modeled emulsion.

Scroll back to the full frame or press **0** to return to the darkroom. For a dedicated inspection, press **M**. This opens at the center on first use. On later visits it recalls the spot and magnification with the viewing angle reset. In this workspace **0** fits the frame and **Esc** returns to the darkroom. Choosing a view, **Compare** or **1:1** during a continuous zoom also keeps the microscope open at full frame.

[![Strata with an individual grain selected in Portrait 400](gallery/strata-inspect.png)](gallery/strata-inspect.png)

## Try the two-minute inspection

1. Open the bundled Hansaplatz photograph. Choose **Portrait 400**, then press **M**. Select **Photo** and **Fit**. Double-click a window or the edge of a lamp. Use the wheel for smaller moves. Drag the navigator to move to a distant part of the frame.
2. Once **Grains** appears, drag to orbit. Click a dye cloud to read its position, estimated size, exposure and development state. Choose **Photo** again. The ring locates the site on the film plane. Photo looks straight through the film and preserves the camera target and magnification.
3. In **Grains**, **Scientific** is the default in the browser and current Windows source. The colors identify the sensitivity records. The pale amber plates mark undeveloped silver-halide sites in the model before fixing. Turn on **Optical** to hide them.
4. Choose **Cross-section**. Widen **Y slice** or adjust **Spread** to separate the records. Move **Near** and **Far** together to examine a thin interval in depth. Press **R** to restore the default scale, orientation and cuts around the current location.
5. Switch to **Light transport**. **Scientific** shows absorption and **Optical** shows transmission. Orbit to increase the path through the coating. The full-film probe always reads along the film normal.
6. Choose **Split**. Pick **Silver 400** for B and try a one-stop push. Drag the divider over the grains, then click **Compare** to put the two views side by side. Hold Shift and drag in either pane. Both follow the same location. Return to **Photo** and **Fit** to see the prints. Exit with **M** or **Esc**.

| Photo | Grains |
| --- | --- |
| [![Full-frame developed photograph](gallery/strata-frame.png)](gallery/strata-frame.png) | [![Optical view of the developed sites](gallery/strata-grains.png)](gallery/strata-grains.png) |
| **Cross-section** | **Light transport** |
| [![Three records in scientific color](gallery/strata-section.png)](gallery/strata-section.png) | [![Light through developed material](gallery/strata-light.png)](gallery/strata-light.png) |

## Navigate

| Action | Control |
| --- | --- |
| Enter or leave Strata | M |
| Return to the darkroom | Esc |
| Fit the full frame | 0 or Fit |
| Zoom at the pointer | Wheel or trackpad |
| Stay in Strata's Photo view while zooming | Shift + wheel |
| Zoom at the center | + or − |
| Move from the overview to a detail | Double-click |
| Pan the photograph | Drag |
| Pan in 3D | Shift-drag, right drag or middle drag |
| Orbit and roll | Drag or Alt-drag |
| Select a site | Click a visible grain |
| Inspect a source pixel | Click in Photo |
| Toggle the export grid at native display scale | 1:1 above the navigator |
| Restore orbit, cuts and magnification here | R or the circular arrow |
| Edit A with the ordinary adjustments | Tab |

The navigator outlines the projected footprint of the camera in A. When the footprint is smaller than the reticle, the reticle marks its location. The scale bar reports film distance per logical screen pixel. Magnification uses the display's logical DPI. For measurements use the bar and the film coordinates, as physical display size varies. The film origin is the upper left of the cropped source. Depth increases toward the support.

At wide angles of view Strata shows an integrated image. As you zoom in, the viewer builds only the tiles near the camera. It blends the print into the selected microscope view over a range of magnifications determined by the spacing of the selected film's sites. The site count includes the surrounding tile margin. A subsample label indicates that only an aligned subset of sites is visible. Light transport switches to the integrated view when the full set would exceed its budget.

Zooming within the grains keeps your viewing angle. The angle resets as soon as you leave Strata or zoom back to the photograph, even if some grains are still fading. Choosing **Photo**, **1:1** or **Fit** also resets it. The next time you zoom in, Grains and Light transport face the film head-on and Cross-section opens edge-on.

The continuous zoom starts from the developed photograph. Return to **Default view**, turn off **Negative** and release the original preview first. For an uninterrupted look at print pixels, choose **Photo** and hold Shift while scrolling past the grain transition. You can always switch directly between **Photo** and **Grains** at the current location.

## Focus through the coating

In **Grains** or **Cross-section**, open **Objective and light**. Rotate **Angle** to move the highlights on individual grains. **Light** changes lamp intensity by up to three stops in either direction. Try **NA** at 0.25, then sweep **Focus** through the layer. Zero focus is the camera target. Positive distances move the focal plane away from the viewer. Set NA to zero to see every layer in focus again, or press **R** to reset the microscope.

These controls affect the inspection image only. They leave site selection, the transmission probe, **Light transport** and the exported photograph unchanged. The focus model approximates a circular objective with a geometric blur radius of `abs(depth − focus) × tan(asin(NA / 1.5))` in micrometres. The refractive index of 1.5 is an estimate. The renderer uses one weighted depth per display sample and limits the radius to 15 logical pixels. It omits diffraction and can soften the boundary where several layers overlap. Use the depth readout and section cuts for measurements.

## Find a grain on the print

[![A dye cloud located on the export grid](gallery/strata-pixel.png)](gallery/strata-pixel.png)

Choose a grain, then press **1:1**. Each source pixel now occupies one physical display pixel, even at 125% or 150% Windows scaling. Wait for **1:1 · export pixels**. Strata aligns the image origin to the display grid while keeping the underlying camera target. Press **1:1** again to return to your previous scale and view. Panning moves the target. Using the wheel leaves 1:1.

In **Photo**, click anywhere on the image to read a pixel. Coordinates start at (0, 0) in the top-left corner. At high magnification, the dashed square outlines the source pixel and the ring marks the selection. **RGB** shows the linear developed value before display conversion, rounded to four decimals. The display image itself includes the monitor transform. Select **All** for a print. An isolated layer displays record transmission while the inspector still reports the full result.

Adjust EV or Push to see the same site's new development state. The position stays fixed while the material can change. Changing the seed, stock or film gate clears a grain selection.

## From exposure to a pixel

```mermaid
flowchart LR
    A[Linear photograph] --> B[Exposure and stock response]
    F[Frame seed and film gate] --> C[Site address and development]
    B --> C
    C --> D[Depth profile]
    C --> E[Core and material]
    D --> G[Aperture integral]
    D --> H[Light transport]
    E --> I[Grains and cross-section]
    G --> J[Print and scan]
    B --> G
    J --> K[Photo and export]
```

## Read a grain

**Optical** colors represent the modeled material. **Scientific** colors represent the light that exposed the record. A red-sensitive site in color film forms cyan dye. Developed conventional black-and-white sites carry metallic silver.

- **Cell** identifies the location in a sensitivity record. The recipe seed, record and cell coordinates form the full address. Saving the recipe with its original frame preserves that realization. Changing stock may change spacing.
- **XY, Depth, Size** use micrometres. Size reports the three full axes of the modeled core. Its optical influence can extend beyond that core.
- **log H** is effective log exposure. **P** estimates the development probability conditional on depth. The actual state comes from the seeded simulation.
- **D** is the selected site's peak column density. **ΔD/px** is its signed fluctuation over the source pixel containing its center, relative to the statistical mean. Hover over the reading for the source pixel and RGB contributions.
- **T/base** gives the full modeled RGB transmission relative to the base. Without a selection, Light transport uses an aperture one source pixel wide at the camera target. With a selection it samples the containing source pixel. This relative quantity can exceed 100% near clear film. The image in Light transport isolates attenuation from the positive developed material. The probe also includes smooth film response, fluctuations and interlayer coupling. Display cuts and separation leave the probe unchanged.

[![Developed density per micrometre in a true-scale section](gallery/strata-density.png)](gallery/strata-density.png)

The chart samples a 48 µm line through the simulated emulsion along the film plane. Vertical distance and horizontal distance use the same scale. The rendered cores in Grains help identify individual sites. The broader density distributions above determine their contribution along a light path.

## Compare two developments

Press **B** to cycle through **Split**, **Compare** and **Default view**. The last step returns to A at the same point in the emulsion.

[![A linked Portrait 400 and Silver 400 view](gallery/strata-compare.png)](gallery/strata-compare.png)

A edits the current catalog version. Undo and redo work as in the darkroom. B is a session-only comparison. Its bookmark menu can copy A or load a saved recipe. The comparison locks film format and seed to A. Exposure, development and stock can differ. The depth window is proportional to coating thickness across the two stocks. Slider distances refer to A. Export always uses the catalog version A. To retain an alternative, create a new copy in the darkroom and apply the recipe there.

[![Linear RGB values for a single pixel in both developments](gallery/strata-paired.png)](gallery/strata-paired.png)

Try **1:1** and click the stonework beside a lamp. A ring marks the location in both panes. The inspector gives you the linear RGB of A and B at the same export pixel. Changing either recipe refreshes the reading. Different stocks can have different site spacing, so a grain address in A need not exist in B.

[View the finished prints](gallery/strata-prints.png) · [Inspect before-fix markers](gallery/strata-scientific.png)

## Reproducibility and limits

The catalog remembers camera target, pitch, mode and orientations for up to 32 recently inspected frames. It can also read the single saved position from version 2.1.0. Reopening the frame reconstructs the field from the original pixels, recipe and seed. No particle cloud is stored. Grain strength zero leaves site addresses available with zero density contribution. Inverted scans have unknown physical grains, so the viewer shows the scan without inventing an emulsion.

The model uses an effective site for a grain or cluster. Depth, dimensions, roughness and some material properties are estimates. Optical shading illustrates the configuration. It is not calibrated to a specific microscope, illuminant or objective. The [scientific report](STRATA_SCIENCE.md) separates numerical consistency, manufacturer chart checks and unmeasured properties.

Strata uses desktop OpenGL 3.3 when available. Set `SILVERCELLAR_STRATA=cpu` before launching to select the software view. This setting is independent of the CUDA, OpenCL or CPU film engine. The software renderer refines a reduced-resolution view when the camera stops. All processing runs locally.
