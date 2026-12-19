# Portra 400 with a Portra Endura print

[Raw timings and checksums](../validation/negs.json) · [Driver](../validation/negs.py) · [Negs release](https://github.com/noahhaasis/negs/releases/tag/v0.21.0)

The Windows portable build of Negs includes a command-line rendering engine. This benchmark calls that executable, without driving the graphical editor. It uses the shipped film and paper data. Silvercellar runs its production Python entry point and native CUDA backend on the same Windows system. Neither program's desktop interaction latency can be inferred from this test.

| 1800 × 1200 linear pipeline | First timed call | Seven subsequent runs, median |
| --- | ---: | ---: |
| Negs 0.21.0, WGPU | 77 ms | 38 ms |
| Silvercellar, CUDA | 107.83 ms | 20.00 ms |

Both read the same Hansaplatz 16-bit sRGB PNG, disable automatic metering and use 36 mm across the long axis. The two Portra 400 negatives are developed through Endura with spatial effects. Keep grain enabled. Each implementation uses its own calibration, diffusion and random sequence. Negs reports integer pipeline time, Silvercellar uses the host wall clock around render through the returned array. The first call includes different initialization work. Existing driver caches are retained. Decode, TIFF writes and ΔE computation are outside those timers. The system contains a GeForce RTX 5070 Laptop GPU and integrated Radeon graphics. The Negs log identifies WGPU and does not state the adapter. These numbers describe this one workload.

Between the resulting 16-bit sRGB TIFFs, mean CIEDE2000 is **2.11** and p95 is **3.94**. That measures their disagreement, including grain. Neither is a ground truth. This experiment cannot rank physical accuracy.

To reproduce, run `.venv/Scripts/python.exe -m validation.negs --fetch` once. This obtains and verifies the released archive in .cache. Run again without the flag for offline work. The program writes the two outputs under .cache and regenerates the JSON. Do not redistribute the comparison executable from the Silvercellar distribution.
