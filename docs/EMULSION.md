# The Strata emulsion model

Select a site in **Grains** to see its address, estimated dimensions, exposure and development probability. The **ΔD/px** reading answers a narrower question. How much does this site change the optical density of the source pixel under its center? A positive value makes that record darker on a light table. A negative value means less absorption than the local statistical mean.

[Experimental results](STRATA_SCIENCE.md) · [Film profiles](STOCKS.md) · [Exposure and scanning](ENGINE.md) · [Optics and processing](PROCESS.md)

## One film, two ways to sample it

The [native renderer](../silvercellar/physical/renderer.cu) projects a continuous emulsion through the rectangular aperture of each image pixel. The [microscope](../silvercellar/emulsion.py) opens the same field by address, exposing the position, material and three-dimensional density of each site. The normal projection has a closed form. This lets the renderer integrate through the coating without generating a full frame of three-dimensional geometry.

A site represents an **effective grain or cluster**. Many microscopic arrangements can produce the same sensitometry and granularity. The source photograph supplies image structure. The recipe seed and stock supply a repeatable realization of the emulsion. A negative in **Invert source negative** already contains its own grain. Strata exposes its sampled transmission and returns an empty list of synthetic sites.

| Reading | Meaning and units |
|---|---|
| Cell | Signed column and row within a photosensitive record. Seed, layer and both indices identify the site. The 32-bit hash alone can collide. |
| XYZ | Center in µm. The origin is the upper-left of the cropped film. Depth increases toward the support. Display separation leaves this reading unchanged. |
| Size | Full core-axis lengths in µm. A developed site's diffuse optical support extends beyond the core. |
| log H | Base-10 log of the effective exposure after optical spread, backing return and interlayer inhibition, in the stock table’s relative units. |
| P | Estimated probability of forming the output material, conditioned on depth. On reversal stock this is the probability of retained dye. |
| D | Nonnegative peak contribution of the developed material through its center, in optical density units. An inactive site has zero developed density. |
| ΔD/px | Signed, mean-subtracted contribution to the primary record, integrated over the containing source pixel. |
| T/base | Relative transmission of the full coating through a normal, source-pitch aperture at the query point. The camera, cuts and layer separation have no effect on this measurement. |

**T/base can exceed 100%** near clear film. The engine works in density above a reference base, where a signed fluctuation can give a negative value. The readout describes a ratio to that base. Absolute transmitted radiant power would require base absorption and a calibrated illuminant. The negative lightbox, scanner and positive print each apply additional spectral or viewing transforms.

## How addresses become material

Each square cell of side ℓ has one candidate per effective record. Two bytes of a counter hash give offsets at the centers of 256 subdivisions on each axis. A third controls optical radius in the range 1.03ℓ to 1.89ℓ. The scanner and graphics path use the cell address and subcell offsets to preserve detail far from the origin. Exposure changes keep the spatial realization fixed. Changing the stock's pitch moves cells in physical space.

In the direction of incident light the records are blue-sensitive/yellow dye, green-sensitive/magenta dye, then red-sensitive/cyan dye. Array indices follow RGB order, so blue is 2 and red is 0. The nominal thickness is 6 µm per record. Monochrome uses one 6 µm silver record. The [Kodak ECN-2 guide, pages 5–6](https://www.kodak.com/content/products-brochures/Film/Processing-KODAK-Motion-Picture-Films-Module-7.pdf#page=5) describes this color sequence and silver removal. Real products can have more layers, including [Fujifilm Pro 400H's fourth record](https://asset.fujifilm.com/www/uk/files/2019-09/d68b00b13f1b6234629342317be9cf2b/films_pro-400h_datasheet_01.pdf#page=1). Layer count and dimensions are effective estimates.

The native pipeline supplies continuous density B after development. Stock-specific spectral projection, characteristic curves and diffusion precede the site decision. Processing controls affect B or the residual amplitude through the [same recipe path as export](PROCESS.md). The decision uses the source pixel at the **grain center**, even when the aperture crosses a sharp edge. This prevents the site from changing state when a user pans or zooms.

### Sampling depth without changing granularity

The site threshold U is a 24-bit uniform variate from the address. Its initial depth variate V₀ comes from a separate hash byte.

~~~text
p = clamp(0.14 + 0.37 B, 0.12, 0.87)
I = 1 when U < p, otherwise 0
ρ = +0.65 on negatives, −0.65 on positives
a = ρ (1 − 2U)
v = 2 V₀ / (1 + a + √((1 + a)² − 4 a V₀))
Z = record start + 0.6 µm + (4.8 µm) v
~~~

The depth draw inverts the conditional distribution V₀ = v + a v(1 − v). For ideal uniform inputs this gives joint density 1 + ρ(1 − 2U)(1 − 2v). Integrating over U from 0 to p gives the inspector’s conditional probability **P = p + ρ(1 − 2v)p(1 − p)**. Its depth average is p. The scanner therefore needs only U and p to reproduce the exact event I. The correlation is an assumption. It lets depth affect the population of activated sites while preserving the marginal noise law.

Material codes are 0 for inactive precursor, 1 for developed silver and 2 for dye. Inspecting inactive silver halide shows the precursor before fixing. The fixed film has no positive contribution from that crystal. On color stocks the bleach control adjusts retained neutral density. Strata does not track intermediate silver species individually. At zero grain strength sites retain addresses and activation states, with zero optical residual.

## Three-dimensional density

The model distinguishes compact material cores from a diffuse absorption footprint. Tabular precursor diameter follows a bounded approximation to a log-normal distribution, with a major diameter of 0.34–4 µm and thickness of 0.10–0.13 µm. [US 5,500,316, Table 2](https://patents.google.com/patent/US5500316A/en) gives scale information for experimental coatings. Shape distributions for retail stocks, cloud growth, orientations and surface roughness are estimates.

For a site centered at X, Y, Z, let r be the optical radius, h₀ the vertical core semi-axis, θ its orientation and R its roughness. Phase φ is 2π times the low hash byte divided by 256. The following lateral coordinates are local to the footprint. The function [profile](../silvercellar/emulsion.py) evaluates the density per µm.

~~~text
K(t) = max(0, 1 − t²)
u = (x − X) / r                     v = (y − Y) / r
s = u cos θ + v sin θ               t = v cos θ − u sin θ
Zc = Z + 0.20 h₀ R [s + sin(4s + φ) sin(3t)]
h  = h₀ [1 + 0.18 R cos(4t + φ)]
Dvol(x,y,z) = D K(u) K(v) (3 / (4h)) K((z − Zc) / h)
~~~

The axial warp gives a changing center and thickness across the footprint. Integration through all depths gives **D K(u) K(v)** because the axial profile has unit area at every lateral point. Rotation reveals the warp. Under normal projection the footprint is separable and axis-aligned. This approximation trades lateral shape detail for an exact, inexpensive aperture integral.

**Light Transport** accumulates positive developed material in the visible volume. Angle, layer isolation and clips determine the path. The [OpenGL shader](../silvercellar/strata_gl_shader.py) integrates the normal profile analytically and uses finite quadrature for oblique rays. Core shading in **Grains** and **Cross-section** helps distinguish materials and depth. Those display colors and highlights stay out of export. The T/base probe includes the smooth response and signed residual along the film normal. The visible material pass alone omits the smooth background and statistical centering.

## Projecting through a scanner pixel

The primitive for the normalized quadratic is F(t) = ½ + ¾t − ¼t³ with t clamped to [−1, 1]. For the aperture’s lower and upper edges in normalized local coordinates, the intercepted mass is

~~~text
m = [F(u₂) − F(u₁)] [F(v₂) − F(v₁)]
~~~

For a square aperture of pitch b, each layer's normalized residual is

~~~text
n = (45 µm) ℓ / b²  ×  Σsites m (I − p) / √(p(1 − p))
~~~

The 45 µm factor includes an estimated edge correction relative to the square root of a 48 µm test disc's area. The implementation uses a factored polynomial to reduce cancellation at high magnification. Sites outside a boundary may overlap the aperture, with edge-extended exposure. For color record c, form q[c] = 0.96 n[c] + 0.28 n[(c+1) mod 3]. Silver uses q = n. The local RMS table σ and processed grain gain g give the projected layer density

~~~text
Dfilm[c] = B[c] + g σ[c](B[c]) q[c]
g = processed grain strength × (1 + 0.15 × effective push)
T[c] = 10^(−Dfilm[c])
~~~

The receiving aperture supplies B and σ. The center of each contributing site supplies its own p. On a gradient the base is sampled at the aperture center. The scanner averages **density** over a square before conversion to relative transmission. A densitometer averaging transmitted flux through a circular aperture gives a different result. [The measurement report](STRATA_SCIENCE.md) compares these operations and gives the observed differences.

To recover a site's two stored peak amplitudes, use its own source pixel and k = 0.96 for color or 1 for silver.

~~~text
A = k g σ(B) (45 µm) ℓ [3 / (4r)]² / √(p(1 − p))
density = A I
delta   = A (I − p)
~~~

Multiplying either peak by m [4r/(3b)]² gives its primary contribution averaged over that source pixel. The inspector also computes the other affected record's signed change using that record's RMS scale. The positive print mixes channels and passes through nonlinear curves. An individual ΔD/px is additive in the film records, while the final displayed RGB change depends on the rest of the image.

## Check a site locally

After [building the native engine](BUILD.md), run this in the repository's Python environment. It reads a bundled photograph, selects a developed site near the middle and compares the film probe to the isolated-record renderer.

~~~python
import numpy as np
from silvercellar import imaging
from silvercellar.emulsion import Field
from silvercellar.model import DATA, Settings

source = imaging.read(DATA / "demos" / "Hansaplatz.jpg")
film = Field(source, Settings(stock=2, seed=4519))
x, y = film.width/2, film.height/2
sites = film.tile(x-40, y-40, x+40, y+40)
site = film.inspect(sites[np.argmax(sites["density"])])
x = (site["pixel_x"] + .5) * film.pitch
y = (site["pixel_y"] + .5) * film.pitch
ray = film.ray(x, y, views=False)
window = (x/film.width, y/film.height, 1, 1, film.pitch)
layer = film.region(window, layer=site["layer"])
np.testing.assert_allclose(layer[0, 0], ray["transmission"][site["layer"]], atol=2e-6)
print(site["pixel_delta_rgb"], site["transmission_factor"])
~~~

The [emulsion tests](../tests/test_emulsion.py) reconstruct the aperture independently from site records, integrate through depth, check development by depth band, switch devices, evict cache entries and reopen a recipe. [Scientific validation](../validation/strata.py) checks the export queue separately.

## Compare windows against a saved TIFF

At source pitch Strata expands a window by the support of the slide and scanner filters. Each filter handles the actual film boundary. The microscope discards the surrounding samples after processing. Oversized filtered views repeat the last in-frame value beyond that boundary. Paper texture and scratches use the same global pixel indices as a whole-frame print. The protected-skin mask comes from the full source.

The [scanner-window check](../validation/strata_windows.py) exports the bundled Hansaplatz photograph through the queue at 1800 × 1200, reads the linear float32 TIFFs back and compares seven source-pitch windows per scanner. The windows cover all four corners, an interior crop and two views extending outside the frame. Only in-frame pixels enter the comparison. The recipes include source and print masks, skin protection, paper texture and scratches, alternating between photographic paper and slide projection.

Across those 49 windows the [saved CUDA run](../validation/strata_windows.json) found a largest absolute channel difference of **1.20 × 10⁻⁷ linear RGB**, rounded up. This checks consistency with Silvercellar's output for these settings. The scanner looks remain estimates. Run the check in the project environment with an available backend.

~~~powershell
python -m validation.strata_windows --backend cuda --out build/strata-windows.json
~~~

## Precision and limits

- Full-resolution rendering and inspection share the site law. Coarse previews can resample the source and subsample addresses when an aperture spans at least 12 cells. Apertures over 1 mm also use that approximation. Use native pitch and stride one for quantitative comparisons.
- Each tile uses half-open center bounds. Coarser levels select globally aligned subsets. One field keeps at most 24 pairs of 128 × 128 RGB float32 source-density and exposure windows, at most 9 MiB. The decoded image, optional preprocessed image, skin mask, microscope geometry and device buffers use additional memory. No whole-frame array of sites is allocated.
- At display spacing finer than source pitch, a multi-pixel view adds at most 128 surrounding samples per side for slide and scanner filters. At extreme zoom these filters can influence the outer part of the display. Source-pitch measurements and single-ray reads retain full support.
- At large film coordinates the packed float32 position can round into an adjacent pixel. The native site decision still uses this packed position. Tile membership and the inspector use the unrounded physical center. When the receiving pixel differs, the inspector adjusts the site's contribution for the receiving RMS curve. A site beyond the film contributes to the nearest in-frame pixel only through the part of its footprint intersecting that pixel.
- The [calibration chapter](ENGINE.md) describes spectral upsampling, scattering, interlayer inhibition and the density-dependent RMS tables. Published [5219](https://www.kodak.com/content/products-brochures/motion-picture/KODAK-VISION3-5219-7219-technical-information.pdf#page=3), [5203](https://www.kodak.com/content/products-brochures/motion-picture/KODAK-VISION3-50D-5203-7203-technical-information.pdf#page=3) and [HP5 Plus](https://www.ilfordphoto.com/amfile/file/download/file/1903/product/691/#page=5) data constrain different parts of that response. The site geometry and probability law remain uncertain. There are no calibrated confidence intervals for a single site's dimensions or activation.
- [Newson, Faraj, Galerne and Delon](https://www.ipol.im/pub/art/2017/192/) motivate continuous, resolution-independent film grain. Strata uses a stratified, additive optical-density model with analytic projection. The optical spread and inhibition stages model population-level interactions. They cannot resolve multiple photon scattering between individual crystals or infer a unique emulsion from RGB.
