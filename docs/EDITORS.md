# Working from another editor

Silvercellar runs locally and opens its complete darkroom in a temporary catalog for each TIFF. Use **Return to host** or Ctrl+E for a developed 16-bit sRGB TIFF. Closing the window discards the session. Your main Silvercellar catalog can remain open. Leave the integrations in the installed folder so they can find Silvercellar.exe.

## Lightroom Classic

1. Choose File → Plug-in Manager → Add. Select the installed folder `integrations\Silvercellar.lrplugin`.
2. Select a photo in Library. Choose Library → Plug-in Extras → Develop in Silvercellar.
3. Lightroom renders the selected photo with its adjustments as a temporary full-resolution sRGB TIFF. Return the scan to import it beside the original, stacked above it. Existing files get a fresh filename. The plug-in requests no resizing, watermark or output sharpening.

The plug-in uses the [Lightroom Classic Lua SDK](https://developer.adobe.com/lightroom-classic/) and works on the active photo. If a catalog write fails after development, import the resulting TIFF from its photo folder.

An alternative for multiple photos is [External Editing](https://helpx.adobe.com/lightroom-classic/help/open-lightroom-photos-external-applications.html). Pick `integrations\Silvercellar Editor.exe` in Preferences → External Editing, set TIFF, 16 bits, sRGB, no compression. Use Photo → Edit In → **Edit a Copy with Lightroom Adjustments**. Avoid Edit Original on any source photograph.

## Capture One

Use [Image → Edit With](https://support.captureone.com/hc/en-us/articles/360002638238-Making-image-adjustments-with-an-external-editor). Select a new 16-bit RGB TIFF copy with its color profile embedded, no thumbnail, layers or extra channels. Choose `integrations\Silvercellar Editor.exe` as the application. Capture One manages that derivative. Confirm the copy's name when returning. Wait for the host to refresh its preview. Avoid Open With on originals. Canceling leaves the host's new, unprocessed copy in place.

## Photoshop

Open a local, saved RGB document in 8 or 16 bits per channel. Choose [File → Scripts → Browse](https://helpx.adobe.com/photoshop/desktop/automate-tasks/automation-settings-and-presets/automate-photoshop-with-scripts.html) and select `integrations\Silvercellar.jsx`. Photoshop sends a flattened duplicate of the visible image, including unsaved edits. Returning adds a new raster layer at the top of the original document. You can mask it, lower its opacity or remove it. The document is never saved automatically. A 16-bit TIFF also stays beside the document, even when the document itself has 8-bit channels. Use matching output dimensions for exact registration. With a square crop, the returned layer may cover only part of the canvas.

The Lightroom and Photoshop scripts wait synchronously for Silvercellar from their respective scripting tasks. Use local paths without percent signs or exclamation marks in these scripts because Windows command processing can expand them. The native editor launcher uses Unicode Windows process calls directly.

## Revisit an edit

Keep the adjacent folder ending in `.tif.silvercellar` with the TIFF. It holds the exact host input under its SHA-256 and an edit record indexed by the developed TIFF's SHA-256. Allow room for the input, developed file and temporary render. This private archive can contain metadata from the input even though the scan omits GPS.

Open **only a Silvercellar derivative** in Silvercellar Editor.exe to revisit its archived original, controls and seed. If the TIFF bytes have changed externally, a new edit starts from those changed pixels. Depth maps and double-exposure files must be linked again. The archive never follows external paths supplied in a recipe. A modified source or invalid backup blocks publication. Only the native external-editor flow replaces a named host copy, after confirmation and a verified backup.

For local automation, `Silvercellar.exe --roundtrip input.tif [output.tif]` starts an interactive session. Output must be new. Omit it for a sibling named “input - Silvercellar.tif”. Exit codes are 0 for a successful return, 1 for cancellation and 2 for an invalid session. The launcher reserves its `--editor-copy` mode for host-generated TIFFs.

## Test coverage

Run these from the checkout with the developer environment active.

```powershell
powershell -ExecutionPolicy Bypass -File scripts/build-editor.ps1
powershell -ExecutionPolicy Bypass -File scripts/test-editor.ps1
python -m pytest tests/test_roundtrip.py
# Optional SDK mocks require Node and a Lua 5.1 runtime
uv pip install --target .cache/bridge-tools lupa==2.9
python validation/editor_hosts.py
```

The Windows process test checks sequential dispatch of two Unicode paths to a local executable stub. The Qt tests use real 16-bit TIFFs, edit settings, publish and reopen two generations, decline replacement, trigger conflicts and reject unsafe formats. The Lua and ExtendScript tests simulate host APIs for successful and canceled returns. Lightroom Classic, Photoshop and Capture One were unavailable for in-application verification. For host acceptance, try each flow on a duplicate document, verify unchanged source bytes and matching layer or stack placement, cancel a second invocation and reopen the derivative with its sidecar.

