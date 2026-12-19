SILVERCELLAR   /   External editors and motion
Windows x64   •   Version 2.0.0

Leave these files inside the Silvercellar installation or extracted portable folder.
All processing runs locally. External applications must be installed separately.


LIGHTROOM CLASSIC

Choose File > Plug-in Manager > Add. Select Silvercellar.lrplugin in this folder.
Select a photograph in Library. Use Library > Plug-in Extras > Develop in Silvercellar.
Lightroom renders a 16-bit TIFF with its adjustments. Use Return to host in the
darkroom to stack the developed TIFF above the original. If import fails, look for
the new TIFF in the photo's folder and import it manually.

For multiple photos, set up Silvercellar Editor.exe under Preferences > External
Editing with TIFF, sRGB, 16 bits and no compression. Use Edit a Copy with Lightroom
Adjustments. The external editor works through the TIFF copies in sequence.


CAPTURE ONE

Use Image > Edit With. Send a new 16-bit RGB TIFF copy with its ICC profile
embedded, no layers, alpha channels or thumbnail. Select Silvercellar Editor.exe
in this folder. Return to host updates the dedicated copy that Capture One manages.
Use a fresh copy for each new variant. Avoid Open With on source photographs.


PHOTOSHOP

Open a saved RGB document at 8 or 16 bits per channel. Choose File > Scripts >
Browse and select Silvercellar.jsx in this folder. The script sends a flattened
copy of the visible image. Return to host adds a new raster layer to the document.
The other layers remain intact. The developed 16-bit TIFF stays beside the
document. Save your layered document separately when ready.

For the Lightroom plug-in and Photoshop script, use local paths without percent
signs or exclamation marks to avoid Windows command expansion.


RETURNING AND REVISITING

Return to host (Ctrl+E) renders a 16-bit sRGB TIFF. Closing without returning
cancels. In the external editor, confirm replacement only for a separate TIFF copy
created by the host. The original input and edit settings are saved in an adjacent
folder ending in .silvercellar. Keep it with the developed TIFF. The original
input may include location metadata. Leave room for at least two additional TIFFs.

Open a Silvercellar derivative using Silvercellar Editor.exe to retrieve its initial
TIFF and recipe. If the derivative has been changed externally, Silvercellar starts
with those changed pixels. Relink any depth maps or double-exposure images.


DAVINCI RESOLVE   /   OPENFX

Close Resolve. Open 64-bit PowerShell as administrator using the account that
runs Resolve. Navigate to the folder containing Silvercellar.exe, one level
above this folder. Install with the following command.

powershell -NoProfile -ExecutionPolicy Bypass -File .\Install-OFX.ps1

Relaunch Resolve, look for Silvercellar under Effects and apply it to a node.
Match Input and output to the signal at the node. Host controls support keyframes.
The filter uses a private local Silvercellar process. Leave the application in
place. If you move the portable folder, run the installation command again.

Before removing Silvercellar, close Resolve and remove the optional plug-in.

powershell -NoProfile -ExecutionPolicy Bypass -File .\Install-OFX.ps1 -Uninstall


MOTION   /   STANDALONE VIDEO

Open Motion in Silvercellar. Drop a progressive clip. Select input transfer,
film and exposure metering. Use the chevrons for cuts and the arrow keys for
frames. Space plays a silent preview. Add key enables keyframes at the playhead.
Save project keeps a .scmotion file alongside the separate source.

Scroll down to Encoder and Output. H.264 exports 8-bit SDR. HEVC and ProRes
support 10-bit PQ or HLG. NVIDIA encoders require compatible hardware and
drivers. The desktop preview is SDR. The first audio stream is included unless
disabled. Use Pause export and Resume to continue from a verified segment.

The release source archive contains docs/EDITORS.md, docs/MOTION.md and
ofx/README.md. Local tests used a native OpenFX host harness, editor simulators,
real TIFFs and synthetic videos. In-application checks with commercial hosts
are still needed. Try a short clip or duplicate photograph before client work.

