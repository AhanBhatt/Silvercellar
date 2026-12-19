# Desktop latency and memory

All runs used the default Night 640T recipe with grain, on Windows 11 with a GeForce RTX 5070 Laptop GPU and 31.1 GiB of usable system RAM. Each input is a quality 95, 4:4:4 JPEG enlargement of the same [photograph](../silvercellar/data/demos/Hansaplatz.jpg). Each size starts in a fresh process. This measures an ordinary JPEG workflow with CUDA. RAW demosaicing, custom lenses, local masks, references and video have different costs.

![Input to paint, preview and export times by source size](gallery/timing.png)

| Input | First developed preview | Worker edit | Qt paint median / p95 | Full JPEG | Peak process memory | Peak total GPU memory |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 12 MP | 135.6 ms | 34.9 ms | 32.6 / 34.9 ms | 334 ms | 837 MiB | 2412 MiB |
| 24 MP | 188.5 ms | 32.9 ms | 32.9 / 35.9 ms | 576 ms | 1293 MiB | 2414 MiB |
| 48 MP | 241.1 ms | 32.2 ms | 34.3 / 38.4 ms | 1211 ms | 2218 MiB | 2433 MiB |

Preview times end when the worker emits the first color-managed positive at 1600 × 1067. This includes decoding and metering. The export reloads the file, develops all pixels and writes a tagged JPEG. These are single observations. GPU memory includes all running applications, starting near 1940 MiB. See the [measurement protocol](measurements.md#preview-and-export-on-windows) and [record](../validation/benchmark.json).

The separate [interaction run](../validation/interaction.json) opens a fresh 1280 × 768 Qt window with a disposable catalog. After the first preview, a Qt test driver moves the exposure track 16 times, waiting for a changed positive bitmap at the end of each paint event. Each pair records time to the viewer update and time to the paint event’s return. The displayed table reports the latter, including event scheduling and the widget paint. The window remains hidden, so display scanout, OS composition and physical input travel are excluded. Timings on the same machine can vary with power mode, temperature and background applications.

These observations include background browser testing on the same machine. The 24 MP and 48 MP median paint times exceeded 33 ms. The [browser measurements](BROWSER.md) use a different timing boundary and cannot be compared directly.

## Reproduce

Use the [development environment](BUILD.md) and run on an otherwise idle machine. Each command overwrites its own records.

```powershell
.venv/Scripts/python.exe -m validation.benchmark
.venv/Scripts/python.exe -m validation.interaction_suite
.venv/Scripts/python.exe -m validation.report
.venv/Scripts/python.exe -m scripts.plates
```

The [comparison with other renderers](comparison.md) uses a smaller image and a different recipe. The [motion report](MOTION.md) measures video separately.
