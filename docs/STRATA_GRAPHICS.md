# Looking inside the emulsion

Press **M** on a photograph. Grains shows individual sites. Cross-section cuts through them. Light transport follows a ray through the developed material. Photo returns to the image produced by the film and scanner pipeline.

## Reading the colors

| Material | Optical view | Scientific view | Light transport |
| --- | --- | --- | --- |
| Inactive silver halide | Hidden after fixing | Amber plate at the precursor site | No extinction |
| Developed monochrome silver | Dark, reflective cluster | Pale blue-white | All three channels |
| Red-sensitive record | Cyan dye | Red | Red channel |
| Green-sensitive record | Magenta dye | Green | Green channel |
| Blue-sensitive record | Yellow dye | Blue | Blue channel |

A gold outline identifies a selected core on the GPU. A warm tint identifies the selection in Light transport. Clear the selection before sampling a viewport screenshot. The linear RGB inspector reads the underlying film calculation and excludes the highlight. In Light transport, Scientific displays the fraction removed from each channel. The amber halide sites stay hidden in both transmission views.

[Kodak's ECN-2 process guide, pp. 5–6](https://www.kodak.com/content/products-brochures/Film/Processing-KODAK-Motion-Picture-Films-Module-7.pdf#page=5) explains the dye records, bleaching and fixing. Strata uses representative geometry. The three color records each occupy a 6 µm band in the model. A conventional black-and-white emulsion has one band. A real coating can have several sublayers per record.

## From a photograph to one grain

The [emulsion field](../silvercellar/emulsion.py) supplies immutable records to the viewport. Each record carries position, orientation, semiaxes, development state, optical density and the support radius of the density profile. The persistent address consists of the frame seed, layer and two cell indices. An array index is valid only for the current batch.

In film coordinates, x grows rightwards, y downwards and z into the base. The orthographic camera rotates the three axes together. At maximum zoom on sheet film, rounding an absolute coordinate to 32 bits can move a site by several screen pixels. The GPU subtracts the camera's integer cell coordinates first, then adds the small fractional displacements stored in the site's hash. The CPU reconstructs the same offsets. At fractional Windows display scales, Qt rounds each physical window dimension separately. Both renderers use those device extents while the camera keeps the same film coordinates.

The navigator outlines the local volume sampled by the camera. At a grazing angle, a ray can leave this volume through either side of the film plane. Rendering and picking clip that ray to the outline, so extra sites in a cached tile cannot obscure the inspected area. A cloud straddling this boundary contributes only along the segment inside it.

Near and Far clip physical depth. Cross-section adds a second pair of planes along film y. Both can cut through a site. Spread offsets the records for viewing and leaves the physical depth and the photograph unchanged. Picking casts a ray through these same planes, chooses the nearest intersected site and returns its row to the inspector. A change in tile coverage resolves the selection by its persistent address.

## Two views of the same site

**Grains and Cross-section** show estimated core shapes. An inactive precursor is a thin hexagonal prism. A developed core uses a central ellipsoid and nine overlapping lobes, fixed in the site's own coordinate system. One grain remains one selectable object. The ray intersects each lobe before the renderer shades the envelope between its first and last visible surfaces. The nominal semiaxes set the scale. Lobes can extend beyond them.

An oblique key light reveals facets on the silver and plate surfaces. The dye shader estimates pigment shading from path length and site density. Local texture, material colors, surface reflectance, contact shadows and the shape of each lobe are visualization choices. They have no effect on the exported photograph. The visualization cannot establish a particular manufacturer's microscopic crystal shapes.

**Light transport** integrates the larger, nonnegative density profile for the same developed sites. For the normalized offsets u and v in the film plane, define P(t) = max(0, 1 − t²). At normal incidence an unclipped site's density contribution is

```
D(u, v) = Dpeak × P(u) × P(v)
```

The [volume model](../silvercellar/emulsion.py) distributes this contribution in depth around a warped center zᶜ with local half-thickness h. With w = (z − zᶜ)/h, the unit-area depth factor is 0.75 × P(w)/h. Clipping a normally incident ray uses the difference between the two values of its cumulative integral

```
F(w) = 0.5 + 0.75 w − 0.25 w³     with w clamped to [−1, 1]
```

An oblique ray intersects the compact support and evaluates the same profile at 24 evenly spaced interval midpoints. This numerical approximation can miss a very thin grazing intersection. Picking refines the first positive interval by bisection. The display adds optical densities per channel, converts the sum into T = 10⁻ᴰ and encodes T or 1 − T in sRGB.

The display assumes a white incident field and idealized channel absorption. It isolates the positive contribution of visible developed sites. The scanner also uses the stock's smooth response, signed grain deviations, interlayer coupling and aperture integration. For a photograph's actual sampled density and output, use the inspector and Photo. The [scientific checks](STRATA_SCIENCE.md) explain this distinction, the role of scattering and the limits of the measurements.

## Rendering and memory

- The [camera and tile cache](../silvercellar/strata_space.py) request a padded region around the viewport. Coarse views use an aligned subset of the same addresses. A subsampled view omits sites and should be excluded from density measurements.
- The [native surface](../silvercellar/strata_gl.py) requests desktop OpenGL 3.3 through Qt. An immutable batch is uploaded once. Camera changes update uniforms. Each instance projects a conservative rectangle. The [shaders](../silvercellar/strata_gl_shader.py) reject hidden records and intersect the 3D surfaces or the absorbing volume inside the rectangle.
- For transparent core views, Strata adapts [McGuire and Bavoil's weighted blended transparency](https://jcgt.org/published/0002/02/09/). Optical depth accumulates additively. A depth-weighted average approximates the color of overlapping surfaces. Neighboring depth samples add contact shadows. This approximation can soften the order of several overlapping opaque bodies. Light transport bypasses this shading pass.
- Two RGBA16F accumulation images use 16 bytes per pixel in total. The cap of 8 million pixels limits that pair to about 122 MiB per pane. Qt's own framebuffer, driver allocations, the instance buffer and the photograph use separate memory.
- Qt's offscreen and minimal platforms use the [software renderer](../silvercellar/strata_gl_cpu.py). Set `SILVERCELLAR_STRATA=cpu` to force it on a desktop. It uses the same site geometry and transport equations with simpler lighting. A shared two-thread pool runs at most one raster per pane. The latest camera state supersedes queued poses. Changing the visible sites, selection, material mode, layer or clipping planes also discards any late image from the old view. The software path estimates covered samples to reduce the resolution during motion and refines the image when motion settles. Explicit capture waits for the latest refined pose.

## Reproducing the checks

Run these commands in PowerShell from the repository root on a Windows desktop with the development environment installed.

```powershell
.venv\Scripts\python.exe -m pytest -q tests/test_strata_gl.py tests/test_strata_space.py
$env:QT_SCALE_FACTOR = '1.5'
.venv\Scripts\python.exe -m pytest -q tests/test_strata_gl.py
Remove-Item Env:QT_SCALE_FACTOR
```

The tests compare framebuffer values with analytic transmission and a finely sampled reference integral. They also check oblique silhouettes, depth ordering, clipped plate corners, deterministic revisits, subcell positioning on a large gate, CPU request coalescing and cancellation. A machine without desktop OpenGL skips the native cases. A graphics test checks the renderer against the specified model. Physical film comparisons require independent measurements.
