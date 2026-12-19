# Browser microscope checks

The browser and Qt projections start from identical emulsion records. This isolates shader and camera errors from development differences. The [engine parity tests](../../tests/parity.cjs) check development separately. Neither test measures the resemblance to a physical coating.

## Reproduce the projection check

Run from the project root with the desktop Python dependencies, a local OpenGL display, Node.js, `playwright-core` and Microsoft Edge. Set `BROWSER_CHANNEL` to select a different installed Chromium channel.

```powershell
python web/scope/tests/build_shaders.py --check
python web/scope/tests/reference.py
node web/scope/tests/edge.cjs --reference
```

The generator reads the desktop shader constants and adapts the bindings, precision and accumulation logic to GLSL ES 3.00. Run it without `--check` only when updating the checked-in browser shaders.

`reference.py` produces 8,526 records from the center of the bundled Hansaplatz photograph, on Portrait 400 with seed 417. It captures four desktop views at 640 × 360 and 0.085 µm per display pixel. The browser reads the original 32-bit hash words even when those bits represent an invalid floating-point value. It projects the same records through the desktop camera poses, then reads the framebuffer and compares all three channels. Intermediate records and screenshots are local to `.cache/scope-web`.

[Recorded differences](results.json) use 8-bit RGB code values. Each run first tries half-float blending, then forces normalized 8-bit blending. The latter uses a peak-weight pass for visible grain surfaces and multiplies transmittance for light transport. Rounding and saturation can change the appearance of overlapping sites. In each view the test requires fewer than 2% of color channels to differ by more than five codes and a mean absolute error below 0.8 codes for half float or 1.5 for normalized blending. These are software regression limits. Timings printed by the script include readback and cannot establish an interactive frame rate.

Use `--reference --record` to update the report after inspecting the images. Running `node web/scope/tests/edge.cjs` alone needs no Python reference files. It covers known optical densities, overlapping and clipped grains, section thickness, address lookup, orbital rotation, light, focus, large-format precision, fractional portrait display scaling, and context loss and restoration where supported. Set `SCOPE_SOFTWARE=1` to exercise Chromium's software WebGL path. A forced fallback or a mobile viewport on a desktop cannot establish performance on a physical phone.

