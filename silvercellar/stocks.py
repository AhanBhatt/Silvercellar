"""Stable, append-only catalog IDs. Positions 0–5 are the original SQLite IDs."""
from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class Stock:
    key: str
    name: str
    brand: str
    category: str
    process: str
    iso: int
    description: str
    evidence: str
    color: str
    native: int
    spacing: float
    source: str
    exposure: float = 0.  # additional EV at the camera
    halation: float = 1.  # relative to the native coating model
    discontinued: bool = False

    @property
    def profile(self):
        if self.source.startswith('shared:'):
            return 'stock-' + self.source[7:]
        if self.source == 'v1':
            return "5219" if self.native in (0, 1, 2, 7, 8) else self.key
        return 'stock-' + self.key

    @property
    def positive(self):
        return self.native == 6

    @property
    def mono(self):
        return self.native == 5


K, F, I, C = 'Kodak', 'Fujifilm', 'Ilford', 'CineStill'
N, M, B, R, X, H, P = 'Color negative', 'Cinema', 'Monochrome', 'Reversal', 'Experimental', 'Historical', 'Instant'
FIT, ART, EST = 'Fitted', 'Artistic', 'Estimated'
GOLD, MINT, RED, ICE, SILVER = '#f4be56', '#6adbaa', '#ec7e72', '#91c4ef', '#d7d6d1'


def film(key, name, brand, kind, process, iso, description, color, native, spacing,
         source, *, evidence=FIT, retired=False, ev=0., halo=1.):
    return Stock(key, name, brand, kind, process, iso, description, evidence,
                 color, native, spacing, source, ev, halo, retired)


CATALOG = (
    film('night', 'Night 640T', 'Silvercellar', X, 'Creative', 640,
         'Reduced anti-halation and a second warm reflection around bright lights.',
         '#f8a458', 0, 0., 'v1', evidence=ART),
    film('chrome', 'Chrome 640T', 'Silvercellar', X, 'Creative', 640,
         'Cool shadows and a steeper scan curve on the night emulsion.',
         '#88bbe0', 1, 0., 'v1', evidence=ART),
    film('5219', 'Tungsten 500T', K, M, 'ECN-2', 500,
         'VISION3 5219 at 3200 K. Standard backing and a long highlight shoulder.',
         '#e88265', 2, 0., 'v1'),
    film('5203', 'Daylight 50D', K, M, 'ECN-2', 50,
         'VISION3 5203 balanced for daylight with fine, low-variance grain.',
         '#f3d368', 3, 0., 'v1'),
    film('portra', 'Portrait 400', K, N, 'C-41', 400,
         'Portra 400 with a Portra Endura paper option.',
         '#edaba5', 4, 0., 'v1'),
    film('hp5', 'Silver 400', I, B, 'ILFOTEC HC', 400,
         'HP5 Plus, developed 6½ min at 20 °C in 1+31 dilution.',
         '#d6d6d4', 5, 0., 'v1'),
    film('portra160', 'Portra 160', K, N, 'C-41', 160,
         'A fine-grained daylight portrait negative with restrained contrast.',
         '#eca884', 4, 2.55, 'KODAK_PORTRA_160'),
    film('portra800', 'Portra 800', K, N, 'C-41', 800,
         'Fast daylight portrait emulsion with a more visible grain structure.',
         '#cb829a', 4, 3.85, 'KODAK_PORTRA_800'),
    film('gold', 'Gold 200', K, N, 'C-41', 200,
         'Daylight consumer negative with warm color and a broad toe.',
         GOLD, 4, 3.05, 'KODAK_GOLD_200'),
    film('ektar', 'Ektar 100', K, N, 'C-41', 100,
         'Low-grain color negative for detailed, saturated daylight scenes.',
         RED, 4, 2.3, 'KODAK_EKTAR_100'),
    film('ultra', 'UltraMax 400', K, N, 'C-41', 400,
         'Faster consumer negative, with distinct red and blue layer responses.',
         ICE, 4, 3.45, 'KODAK_ULTRAMAX_400'),
    film('5213', 'VISION3 200T', K, M, 'ECN-2', 200,
         '5213 tungsten motion-picture negative, balanced to 3200 K.',
         '#ce8ab7', 2, 2.95, 'KODAK_5213'),
    film('5207', 'VISION3 250D', K, M, 'ECN-2', 250,
         '5207 daylight motion-picture negative with broad exposure latitude.',
         '#8cbcda', 2, 3.1, 'KODAK_5207'),
    film('5206', 'Verita 200D', K, M, 'ECN-2', 200,
         '5206 daylight cinema negative with a distinct layer separation.',
         '#8cb3c7', 2, 2.95, 'KODAK_5206'),
    film('c200', 'C200', F, N, 'C-41', 200,
         'Daylight negative with a traditional green-sensitive layer.',
         MINT, 4, 2.9, 'FUJI_C200', retired=True),
    film('400h', 'Pro 400H', F, N, 'C-41', 400,
         'Professional daylight portrait stock with a soft highlight transition.',
         '#9ed0ba', 4, 3.05, 'FUJI_PRO_400H', retired=True),
    film('xtra', 'Superia X-TRA 400', F, N, 'C-41', 400,
         'Fast daylight stock with broad sensitivity in mixed lighting.',
         '#72b187', 4, 3.27, 'FUJI_SUPERIA_XTRA_400', retired=True),
    film('provia', 'Provia 100F', F, R, 'E-6', 100,
         'Daylight transparency with fine grain and near-neutral projection.',
         ICE, 6, 2.6, 'FUJI_PROVIA_100F'),
    film('velvia100', 'Velvia 100', F, R, 'E-6', 100,
         'High-saturation daylight reversal. A narrow exposure range rewards metering.',
         '#c890cb', 6, 2.52, 'sf:fujifilm_velvia_100'),
    film('e100', 'Ektachrome E100', K, R, 'E-6', 100,
         'Daylight transparency with a clean base and a steep descending density curve.',
         '#79aacc', 6, 2.47, 'sf:kodak_ektachrome_100'),
    film('k64', 'Kodachrome 64', K, R, 'K-14', 64,
         'Historical reversal film. Projection is modeled from the developed dyes.',
         '#f17657', 6, 2.65, 'KODACHROME_64', retired=True),
    film('trix', 'Tri-X 400', K, B, 'B&W', 400,
         'Classic panchromatic negative using the six-minute characteristic curve.',
         SILVER, 5, 3.35, 'KODAK_TRI_X_400'),
    film('5222', 'Double-X 5222', K, B, 'B&W', 250,
         'Panchromatic cinema stock rated for daylight, six-minute development.',
         '#bfc7ce', 5, 3.1, 'KODAK_5222'),
    film('vista', 'Vista 100', 'Agfa', N, 'C-41', 100,
         'Early-2000s daylight negative with its own spectral sensitivity and mask.',
         '#f17c5a', 4, 2.76, 'AGFA_VISTA_100', retired=True),
    film('eterna', 'Eterna 500', F, M, 'ECN-2', 500,
         'Tungsten cinema stock designed for subdued contrast in low light.',
         '#77c4bb', 2, 3.5, 'FUJI_ETERNA_500', retired=True),
    film('vivid', 'Eterna Vivid 500', F, M, 'ECN-2', 500,
         'A separate 500T cinema emulsion with a more pronounced color response.',
         '#df95c9', 2, 3.6, 'FUJI_ETERNA_500_VIVID', retired=True),
    film('natura', 'Natura 1600', F, N, 'C-41', 1600,
         'Very fast daylight negative with generous shadow sensitivity.',
         '#95bfe3', 4, 4.12, 'FUJI_NATURA_1600', retired=True),
    film('160c', 'Pro 160C', F, N, 'C-41', 160,
         'The higher contrast member of the professional 160 family.',
         '#74b7b5', 4, 2.7, 'FUJI_PRO_160C', retired=True),
    film('160s', 'Pro 160S', F, N, 'C-41', 160,
         'A softer portrait emulsion with a longer tonal transition.',
         '#a8cabb', 4, 2.6, 'FUJI_PRO_160S', retired=True),
    film('reala', 'Superia Reala 100', F, N, 'C-41', 100,
         'Fine-grain daylight negative from the Reala family.',
         '#72c783', 4, 2.48, 'FUJI_SUPERIA_REALA', retired=True),
    film('5247', 'Eastman 5247', K, H, 'ECN', 16,
         '1950-era masked color negative. Surviving curve data is uncertain.',
         '#dfb973', 2, 3.8, 'KODAK_5247', evidence=EST, retired=True),
    film('5247ii', 'Eastman 5247 II', K, H, 'ECN-2', 100,
         '1974-generation cinema negative reconstructed from vintage charts.',
         '#ce986a', 2, 3.18, 'KODAK_5247_II', retired=True),
    film('5248', 'Eastman 5248', K, H, 'ECN', 25,
         '1952-era cinema negative. Spectral density is an archival estimate.',
         '#e3c58e', 2, 3.72, 'KODAK_5248', evidence=EST, retired=True),
    film('5250', 'Eastman 5250', K, H, 'ECN', 50,
         'Late-1950s motion-picture negative, with uncertain original calibration.',
         '#e7a976', 2, 3.46, 'KODAK_5250', evidence=EST, retired=True),
    film('5277', 'Vision 320T', K, M, 'ECN-2', 320,
         '5277 low-contrast negative balanced for tungsten lighting.',
         '#9bb0df', 2, 3.25, 'KODAK_5277', retired=True),
    film('5293', 'Eastman 5293', K, H, 'ECN-2', 200,
         'An archival interpretation of the tungsten 5293 sensitometric data.',
         '#dca799', 2, 3.21, 'KODAK_5293', evidence=EST, retired=True),
    film('exr', 'EXR 100T 5248', K, H, 'ECN-2', 100,
         '1990-generation EXR tungsten stock, distinct from the earlier 5248.',
         '#f5bc84', 2, 3.02, 'KODAK_EXR_5248', retired=True),
    film('aero', 'Aerocolor IV 2460', K, X, 'Aerial', 125,
         'Aerial negative with specialized red sensitivity. Speed is an exposure index.',
         '#98ccd5', 4, 2.78, 'KODAK_AEROCOLOR'),
    film('vericolor', 'Vericolor III', K, H, 'C-41', 160,
         'Professional portrait negative from the 1980s.',
         '#f0a196', 4, 3.18, 'KODAK_VERICOLOR_III', retired=True),
    film('fp100', 'FP-100C', F, P, 'Peel-apart', 100,
         'A daylight peel-apart color print with reflective highlights.',
         '#a0ceb4', 6, 4.4, 'FUJI_FP100C', retired=True),
    film('instax', 'Instax Color', F, P, 'Integral', 800,
         'Integral instant color print with a short highlight scale.',
         '#96d3cc', 6, 5.3, 'FUJI_INSTAX_COLOR'),
    film('velvia50', 'Velvia 50', F, R, 'E-6', 50,
         'Slow daylight slide film with high chromatic separation.',
         '#df86b3', 6, 2.55, 'FUJI_VELVIA_50'),
    film('infrared', 'Aerochrome III', K, X, 'Infrared', 40,
         '1443 false-color reversal. Infrared reflectance is inferred from visible green.',
         '#ea7290', 6, 3.85, 'KODAK_AEROCHROME_III', evidence=ART, retired=True),
    film('100d', 'Ektachrome 100D', K, M, 'E-6', 100,
         'Daylight motion-picture reversal, modeled as a projected transparency.',
         '#79abda', 6, 2.63, 'KODAK_EKTACHROME_100D'),
    film('spectra', 'Spectra 640', 'Polaroid', P, 'Integral', 640,
         'Spectra integral print, modeled from the 21 °C normal-development chart.',
         '#eabb99', 6, 6.9, 'spectra'),
    film('fp4', 'FP4 Plus', I, B, 'ILFOTEC HC', 125,
         'Fine-grain silver negative, eight minutes at 20 °C in 1+31 dilution.',
         '#b6c2d0', 5, 2.42, 'fp4'),
    film('800t', '800T', C, N, 'C-41', 800,
         'Tungsten stock with prominent highlight halation. Estimated from a cine negative.',
         '#df6749', 2, 3.72, 'proxy:5219', evidence=EST, ev=-.6780719051, halo=15.),
    film('50d', '50D', C, N, 'C-41', 50,
         'Very fine-grain daylight emulation with reduced backing protection.',
         '#f0d667', 2, 2.45, 'proxy:5203', evidence=EST, halo=9.),
    film('400d', '400D', C, N, 'C-41', 400,
         'Daylight negative with a wide usable exposure range and warm highlight spill.',
         '#ec9a62', 2, 3.31, 'proxy:5207', evidence=EST, ev=-.6780719051, halo=11.),
    film('purple', 'LomoChrome Purple', 'Lomography', X, 'C-41', 200,
         'False-color interpretation. Foliage turns violet through altered layer sensitivity.',
         '#c389ef', 4, 3.5, 'proxy:c200', evidence=ART, halo=1.75),
    film('delta100', 'Delta 100', I, B, 'ID-11', 100,
         'Fine-grained silver negative. ID-11 development for 8½ minutes at 20 °C.',
         '#9da4aa', 5, 2.25, 'DELTA100'),
    film('delta400', 'Delta 400', I, B, 'ID-11', 400,
         'Fast panchromatic negative. ID-11 development for 8 minutes at 24 °C.',
         '#d0d2d5', 5, 2.9, 'DELTA400'),
    film('panf', 'Pan F Plus', I, B, 'ILFOTEC HC', 50,
         'Slow, fine-grain silver negative. Four minutes at 20 °C in 1+31 dilution.',
         '#e4e6e9', 5, 2.05, 'PANFPLUS'),
    # New render paths 7 and 8 share the tungsten negative, with different
    # scatter, dye sampling and scan responses. Keep all prior SQLite IDs.
    film('arc', 'Arc 640T', 'Silvercellar', X, 'Creative', 640,
         'Cobalt shadows, cyan light spill and pearl highlights under hard point lights.',
         '#659dff', 7, 4.65, 'v1', evidence=ART),
    film('ember', 'Aura 640T', 'Silvercellar', X, 'Creative', 640,
         'Copper glow around lamps at night, quieter whites and cool shadows in brighter scenes.',
         '#fc833e', 8, 4.05, 'v1', evidence=ART),
    film('disposable', 'Disposable', 'Silvercellar', X, 'Creative', 800,
         'Soft edges, cool daylight, olive shadows and punchy flash-like highlights.',
         '#beda64', 9, 4.35, 'shared:portra800', evidence=ART, ev=.38, halo=1.6),
)

# Aura retains the original 'ember' key so saved recipes keep working.
# Display order is independent of the IDs stored in recipes and catalogs.
RECOMMENDED = ('ember', 'chrome', 'arc', 'disposable')
DEFAULT_STOCK = next(i for i, stock in enumerate(CATALOG) if stock.key == RECOMMENDED[0])
HANSAPLATZ_STOCK = next(i for i, stock in enumerate(CATALOG) if stock.key == 'chrome')

STOCKS = tuple(s.name for s in CATALOG)
NOTES = ('Creative  ·  Tungsten', 'Creative  ·  Cool shadows', '5219  ·  ECN-2',
         '5203  ·  ECN-2', 'Portra  ·  C-41', 'HP5 Plus  ·  B&W') + tuple(
             f'{s.brand}  ·  {s.process}' for s in CATALOG[6:])
PROFILES = tuple(s.profile for s in CATALOG)
STOCK_COLORS = tuple(s.color for s in CATALOG)
