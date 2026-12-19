# Choosing and fitting a development

Open a photograph. Use **Suggest** above the preview, or right-click a frame and select one of the three development commands. The assistant runs locally. Closing it leaves frame settings untouched. **Save three** explicitly stores recipes even if you close the dialog afterwards.

## Five developments

**Suggest** measures light, metered EV, clipping and the extent of the luminance distribution. It examines warm skin-like color regions, where the strongest edges sit in the composition, and how much high-frequency detail remains near larger edges. It also looks for phone model and software metadata, HDR transfer or gain-map indicators where available, and decoded values above diffuse white. These are clues. A warm wall can resemble skin, hard foliage can resemble digital sharpening, and a tone-mapped picture can lack all identifying metadata. There is no face identification.

The five thumbnails are developments of the current picture. A dark, backlit scene can favor a tungsten negative with a stronger halo, a detailed phone picture can favor a softer print, and dominant central contours can favor a silver print. Select a thumbnail for a larger proof. Choose **Use development** to edit the settings normally. Inspect grain at full resolution before exporting.

## Match a reference

1. Open the image you want to develop, then choose **Match reference**.
2. Check any controls that must keep their current values. For example, set the stock first in the darkroom and lock **Stock** to compare ways of developing the same film. **Paper** includes output mode, grade and print EV. **Development** includes push/pull, bleach bypass and cross-processing. Lock **Color response** to retain an existing fitted correction or prevent the addition of one.
3. Drop the reference image on the dialog or click **Choose reference**. The search begins immediately. After changing locks, click **Find matches** again. Keep a stock, scanner or slider free so three distinct recipes are possible.
4. Compare the reference on the left with each proof on the right. **Save three** keeps all three under separate names. **Use development** applies the selected one. Adjust it as usual. **Clear profile correction** removes just the fitted color residual.

Search renders the source through the film engine. It evaluates stock and paper combinations, explores output modes and scanner responses for the leading candidates, then refines exposure, white balance, print balance, contrast and development. A larger proof adds grain, diffusion and halation refinement. If allowed, a regularized color adjustment fits the difference between corresponding tonal bins and chroma distributions. A tightly aligned reference also permits fitting directly from corresponding pixels. Each candidate retains a correction only if it improves the score. The final three favor distinct stocks when stock is unlocked. Search is bounded and can miss a better combination.

With **Invert source negative** active, the assistant works on scanner and print settings. The film already exists in the input. Stock, grain, development and halation have no effect in this mode.

The distance combines projected CIELAB quantiles, four tonal color averages, chroma spread, quiet-region texture, edge energy and red spill near highlights. Similar framing adds spatial error. The statistical part is inspired by [Pitié’s distribution-transfer work](https://francois.pitie.net/research/colour-transfer/). Confidence falls with distance and decreases for unrelated scenes or low tonal variation. A score of 70% describes the heuristic strength of a match. It cannot identify the original film with 70% probability. Grain, diffusion and optical bloom are particularly hard to separate in a resized JPEG.

From the project directory, the following also produces three shareable recipes, JSON settings snapshots and JPEG proofs in `.cache/advisor`.

```powershell
.venv\Scripts\python -m scripts.advisor_demo
.venv\Scripts\python -m scripts.advisor_demo --source A.ARW --reference B.tif --lock grain halation
```

## Fit a personal film profile

1. Photograph several scenes on digital and film with fixed framing, light and focus. Include neutrals, saturated colors and a range of subject brightness. Keep an entire separate scene for validation. Scan the negatives as **positive** TIFFs with consistent inversion, illuminant, gain and color processing. A color-managed reproduction of a print also works.
2. Choose **Calibrate film profile**. **Use this frame** pairs the open photograph with one scan. **Add pairs** asks for the sources and then for the scans. Each selection is sorted by filename. Verify the rows before fitting.
3. For a bracket of the open frame, use **Add bracket**. The initial estimate is a one-stop sequence centered on zero in sorted filename order. Edit each **Film offset** to the known EV of that film exposure relative to the metered digital source. Enter +1 for twice the light on film. Every bracket contributes its own prediction to one joint response fit. Unknown offsets cannot be recovered reliably from independently normalized scans.
4. A six-column, four-row color card with a white-to-black neutral row is detected automatically. Checking **Chart** requires detection in both files. Include the complete card edge, avoid glare, and crop closer if the card occupies little of the frame. Patch values are measured from your paired files. No assumed card manufacturer or model is required.
5. Mark an independent scene **Check**. Without an explicit selection the final pair is reserved. One pair allows an internal spatial check only. Reusing the same digital image in both sets produces a bracket check. The fitter catches pixel-identical duplicates, but a recropped frame may pass as independent. Keep different views of the same scene in one set.
6. Let the assistant fit the base stock and controls, or first choose a known stock and uncheck **Fit stock and controls automatically**. Calibration uses a full 35 mm frame to avoid a square crop. Click **Fit profile**. Review the error and overlap report, give the profile a unique name, then choose **Save and apply**. A higher validation error after fitting indicates a poor transfer. Review alignment and offsets before relying on it.
7. Saved profiles use the recipe catalog. Apply a recipe and select **Exchange → Share recipe**. Open the resulting `.silver` file with **Exchange → Load recipe** on the other installation. The fitted color response travels with the settings. Keep the scan source files, bracket log and validation report separately if you need to reproduce the fit. Profile fitting clears local masks, auxiliary image paths, negative inversion and output HDR gain.

### How to interpret the report

Ordinary pairs use ORB feature matches and [RANSAC registration](https://docs.opencv.org/4.x/d1/de0/tutorial_py_feature_homography.html) with both similarity and perspective candidates. Moving subjects, parallax and changing shadows can leave substantial residual errors despite a plausible overall registration. The fitter samples smoother regions inside the overlap. For cards, both files are rectified independently, then the median of each patch center is measured.

With multiple pairs, validation captures are set aside before the automatic base search. The training pair nearest zero EV supplies three matches. The fitter compares these with your current settings across all training exposures and selects the lowest average per-capture color error. One-pair spatial checks share the base search. Grain is disabled for response fitting. Robust regression gives each training pair equal total weight and emphasizes shadow detail within each exposure. It learns a bounded correction to the rendered linear positive. The ten terms include RGB, pairwise geometric means inspired by [root-polynomial color correction](https://pubmed.ncbi.nlm.nih.gov/25769139/), a constant and three luminance terms. This characterization includes the camera, film, processing, scanner and print. It cannot uniquely recover the underlying emulsion.

The report compares mean ΔE76 on check samples before and after that correction, in display-gamut D65 Lab, followed by the corrected 95th percentile. Lower is better. The 95% interval resamples block means from an 8 × 8 spatial grid or individual chart patches 400 times. It estimates variation across the sampled areas. It excludes equipment variation, registration bias and uncertainty across future sessions. The sample mean and unweighted block mean can differ.

### External check

[DhaliwalX’s Gold 200 captures](https://github.com/DhaliwalX/gold200-dataset) are provided under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The reproduction command downloads 555 MB into an ignored local folder. Retain attribution and the same license when redistributing derived images.

```powershell
.venv\Scripts\python -m validation.advisor_pairs --fetch --prepare
.venv\Scripts\python -m validation.advisor_pairs --automatic
```

The script verifies the archive SHA-256, averages matching Bayer sites for each LED, subtracts black, corrects clear-film falloff, normalizes transmission with each frame’s own border and converts it to optical density. It crops, flips and orients the frame. The barn negative sets a common two-decade scale between the 2nd and 99.8th channel percentiles. Each frame receives an exposure adjustment from its own film luminance and a soft shoulder. This is one approximate inversion of real negatives. The digital counterparts are never used to invert the scans.

Training used barn 13 and sunflowers 17. Gladiolus 18 was held out. With the stock fixed to Gold 200, mean ΔE76 fell from 16.72 to 15.81 on frame 18, with a 95th percentile of 38.86. The block mean was 16.20 with a 95% bootstrap interval of 14.85–17.66.

The automatic run selected Gold 200 from the training captures and adjusted its development. The fitted correction reduced held-out mean ΔE76 from 15.16 to 14.82, with a 95th percentile of 37.42. The block mean was 15.30 with an interval of 13.95–16.77. Overlap ranged from 75% to 95% and grayscale correlation from 0.65 to 0.77. The residuals are large. These handheld captures include different framing, motion and depth-dependent parallax. One held-out image offers limited evidence of generalization or stock identification.
