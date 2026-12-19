# OpenCL on Windows

Automatic rendering tries CUDA, then an OpenCL GPU and then CPU. The [OpenCL module](../silvercellar/opencl.py) loads the Windows system OpenCL loader by name with the System32 search flag. A GPU driver exposing OpenCL 1.2 with a working compiler is required for this path. No SDK, Python compute package or network access is required at runtime. A failed build or missing loader leaves CPU rendering available. The [Khronos API definitions](https://github.com/KhronosGroup/OpenCL-Headers/blob/main/CL/cl.h) specify the native functions used by the bridge.

For a particular adapter, set these variables before launch. The adapter selection is a case-insensitive substring. Omit it to use the first GPU whose driver can build the kernels.

```powershell
$env:SILVERCELLAR_BACKEND = 'opencl'
$env:SILVERCELLAR_OPENCL_DEVICE = 'AMD'
& "$env:LOCALAPPDATA\Programs\Silvercellar\Silvercellar.exe"
```

Set `SILVERCELLAR_BACKEND` to `cpu` to skip GPU initialization, or `auto` for normal discovery. Preferences allow CPU fallback. The engine's explicit `backend="opencl"` argument makes a validation render fail on a driver error. `silvercellar.opencl.devices()`, `name()` and `diagnostic()` expose the adapter list, selected device and last failure, respectively.

## Implementation

The [kernel builder](../scripts/bake_opencl.py) extracts the pixel stages from [the shared CPU and CUDA renderer](../silvercellar/physical/renderer.cu). Run it after changing any of those stages. The shipped app contains a pre-generated OpenCL C string. The driver compiles it once per process. One in-order queue and an exclusive lease protect shared kernels, scratch buffers, immutable profile tables and cached development results across worker threads. On memory failure, the engine can retry smaller tiles. Floating point contraction is disabled. Coordinates use double precision on drivers exposing `cl_khr_fp64`. The single-precision compatibility path can differ near pixel or grain boundaries and has no separate hardware validation here.

## Checks

```powershell
.venv/Scripts/python -m pytest -q tests/test_opencl.py
.venv/Scripts/python -m validation.opencl
```

The [recorded hardware run](../validation/opencl.json) compares both print and scan outputs, including their paired negatives, on all 53 films with a seeded synthetic image. The maximum absolute difference from CPU was 0.00000251 in linear RGB on the RTX 5070 Laptop GPU and 0.00000322 on AMD Radeon Graphics. The separate tests cover tiled output, individual layers, grain, status densities, cropping, competing edits and CPU override. These checks measure implementation agreement.

The benchmark then renders a 4,242 × 2,828 frame three times on each device using stock 5219. Warm runs took 0.13–0.16 seconds on the NVIDIA GPU and 0.39–0.44 seconds on the integrated AMD GPU on this laptop. These timings include host transfers, tiling and development. They exclude file I/O, initial driver compilation, extra lens effects and UI work.
