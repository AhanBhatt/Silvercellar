# Silvercellar OpenFX for Windows x64

The package includes a native filter and a local Silvercellar worker. One worker starts on first render for each filter instance. Frame data moves over a private Windows shared-memory mapping. No temporary images, host Python, Python plug-in or network service are required. The worker uses the same native CPU or CUDA film renderer as the desktop application.

## Install

1. Install Silvercellar or extract the complete portable ZIP. Quit Resolve.
2. Open x64 PowerShell as administrator under the account that runs Resolve. Navigate to the folder containing Silvercellar.exe. Run the first command below. The second command removes the optional plug-in.
3. Start Resolve and search the Effects library for **Silvercellar**. Drag it onto a node. Match **Input and output** to the signal already present at that node. Resolve project settings and preceding transforms can change that signal. Sandwich the effect between colour-space transforms for unsupported working spaces.
4. Set the film stock, exposure, development and scan controls. The host can animate the numeric parameters. Use Mix for a blend in the selected encoding. The grain seed and nearest integer timeline frame determine the emulsion. Auto-metering is off in the plug-in so arbitrary host requests use fixed exposure.

~~~powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\Install-OFX.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File .\Install-OFX.ps1 -Uninstall
~~~

The installer copies the bundle into the system Common Files OFX directory. It registers the application folder under HKCU\Software\Silvercellar for the current account. Rerun installation after moving the portable folder. Uninstall the plug-in before removing Silvercellar. The app's normal uninstaller leaves this separate system-wide bundle alone.

## Build and check

From the project root with the Python environment and CPU engine built, run the following.

~~~powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\build-ofx.ps1 -Test
# With the packaged app and its own bundle available
& '.\build\test-ofx\Silvercellar.exe' (Resolve-Path '.\dist\Silvercellar\Silvercellar.ofx.bundle\Contents\Win64\Silvercellar.ofx')
~~~

The native test host loads the actual DLL, describes both clips and all controls, creates an instance, sends floating-point premultiplied RGBA through the worker with a negative padded row stride and nonzero bounds, and seeks frames 3, 17 and 3. It checks repeatability, grain evolution, alpha, bypass and instance destruction. The first command uses the source worker in the locked Python environment. The second loads the production bundle and launches its adjacent frozen Silvercellar.exe. Both tests passed locally. Resolve was unavailable on the test machine. Host discovery, UI parameter animation, render cancellation and delivery within Resolve still need a real-host check.

The filter requests full-frame float RGB or RGBA in Filter or General context. It accepts a CPU-addressable image from the host, then accelerates development in the worker when CUDA is available. This incurs a full-frame copy in each direction. There is no direct host GPU buffer exchange. One instance serializes requests. Different instances may run concurrently. Host audio stays untouched. For a file-based cut detector, per-shot meter and resumable encoder use Silvercellar's Motion window.

## SDK

The unmodified headers in [include](include) come from [OpenFX 1.5.1](https://github.com/AcademySoftwareFoundation/openfx/tree/ab779510b2655b4d11a7e01e5c521f9aa8c88976/include), under the [BSD 3-Clause licence](include/LICENSE.md). The [source archive](https://codeload.github.com/AcademySoftwareFoundation/openfx/zip/ab779510b2655b4d11a7e01e5c521f9aa8c88976) has SHA-256 683f69323d6faec06871c3d4e1670722fc3d46d8db4c6cf561d4ccbb1b7b630e. The build copies this notice into the bundle. The [host actions reference](https://openfx.readthedocs.io/en/main/Reference/ofxImageEffectActions.html) and [packaging specification](https://openfx.readthedocs.io/en/main/Reference/ofxPackaging.html) define the entry points, callbacks and directory structure.

