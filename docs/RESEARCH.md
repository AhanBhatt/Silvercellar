# How to judge a film simulation

## Audit before changes

The six menu entries at 1e256d1 share four sets of fitted curves. Two looks modify a 5219 base. Raw exposure, scatter, inhibitor diffusion, developed dyes, grain integration and transmission are distinct stages. A scan has a different transfer function from a print. These distinctions need to survive preset exchange, video, matching and new viewing transforms.

A Qt worker keeps the most recent decoded source and one resized preview. A slider event restarts an 85 ms timer. Continuous motion can starve previews. Every native tile allocates a workspace and uploads immutable spectral and viewing tables. Full negative and positive views share a pass. A six-item limit is duplicated in the picker, worker, sheet and renderer. Catalog edits are versioned JSON, which permits additive fields with stable stock indices. Existing tests cover RAW decoding, color management, tile identity, independent job states and the microscope. Physical validation is strongest for neutral response and MTF of the two cinema negatives. A calibrated model agreeing with its own reference cannot establish accuracy on new scenes.

## Comparison notebook

These are observations from published material and issue discussions. Product descriptions and individual comments do not establish measured superiority.

| Approach | Evidence and trade-off | Test or design response |
| --- | --- | --- |
| [spektrafilm](https://github.com/andreavolpato/spektrafilm) | Inspectable spectral chain with separate film, paper, scanning and spatial effects. Reproducing the numerical experiment requires the exact package, profiles, illuminants and toggles. | Pin a reference and measure transfers and end-to-end timing separately. |
| [Spectral Film LUT](https://github.com/JanLohse/spectral_film_lut) | Publishes digitized response data and useful global transforms. A pointwise RGB LUT cannot represent neighbors or random grain. | Keep texture and lens stages out of exchange LUTs. |
| [Negs](https://getnegs.com/) | Quick browser access and native acceleration. A [Windows user praised responsiveness](https://discuss.pixls.us/t/spektrafilm-can-now-run-in-the-browser/61820). The author also reports memory pressure on very large mobile imports, and describes [reference export memory trade-offs](https://discuss.pixls.us/t/negs-native-and-gpu-accelerated-spektrafilm-on-macos-windows-and-linux/61485). These conditions differ from Windows desktop operation. | Measure time to first image, edits, working set and GPU memory independently. |
| [Dehancer](https://www.dehancer.com/) | Extensive host support and log transforms. [Colorists](https://www.reddit.com/r/colorists/comments/1hcxvnl/) praise grain control and disagree on value for money. | Make texture inspectable at physical scale, preserve a local, repeatable render and document every host contract. |
| [FilmMatch](https://www.film-match.com/) | Matched charts, separated print measurements and unseen test scenes. Its published pairs cover particular cameras and illuminants. [Discussion](https://www.reddit.com/r/cinematography/comments/1xxom1v/is_film_match_20_a_good_film_emulation_tool/) illustrates disagreement over what a match can establish. | Keep held-out pairs independent, distinguish stylistic similarity from identification of the negative and label confidence. |
| [Filmbox](https://videovillage.co/images/filmbox/features/Filmbox%20User%20Guide.pdf) | Distinguishes the input camera and output viewing transform. Incorrect host color management can compound transfer functions. | Specify working primaries and transfer at the file and host boundaries. |

## Physical references and data

- [Emulating Emulsion](https://musicofmusix.github.io/siggraphposters25) fits a compact positive-film model to 3,168 patch pairs. A fit to one process is not evidence for an unrelated stock.
- [Newson et al.](https://www.ipol.im/pub/art/2017/192/) model microscopic grain as a spatial process. Silvercellar integrates compact clouds across a pixel footprint. Validate variance and power at equal physical sampling.
- [Kodak 5219](https://www.kodak.com/content/products-brochures/motion-picture/KODAK-VISION3-5219-7219-technical-information.pdf) and [ILFORD reciprocity](https://www.ilfordphoto.com/wp/wp-content/uploads/2024/05/Reciprocity-Failure-Compensation-v2.pdf) constrain different stages. The latter reports an exponent of 1.31 for HP5 Plus. [Source manifest](../validation/datasheets.json)
- [Colour](https://github.com/colour-science/colour) supplies standard observers and color difference calculations. [raw.pixls.us](https://raw.pixls.us/) and [Poly Haven](https://polyhaven.com/) supply licensed input files. See the [individual records](../scripts/photos.json).
- [Geometric bokeh](https://www.jcad.cn/en/article/id/709eb2a0-9b00-4953-8a5f-e314a9e51c90) depends on pupil visibility and focus distance. A photograph alone cannot recover occluded background radiance or the actual optical prescription.
