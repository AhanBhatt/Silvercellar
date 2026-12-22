"""Portable, immutable development parameters. Image data stays out of the catalog."""
from dataclasses import asdict, dataclass
from pathlib import Path
import json
import secrets

DATA = Path(__file__).resolve().parent / 'data'
from .stocks import STOCKS, NOTES, DEFAULT_STOCK, HANSAPLATZ_STOCK
DEMOS = [DATA / "demos" / name for name in ("Hansaplatz.jpg", "Urban Street 02.jpg")]
GATES = {"8mm": (4.8,3.5), "16mm": (10.26,7.49), "35mm": (36.,24.),
         "645": (56.,41.5), "6x6": (56.,56.), "6x7": (69.,56.),
         "4x5": (120.,95.), "8x10": (245.,195.),
         # Kodak Film Format Choices, p. 2. Regular Super 8 and full 4-perf.
         "Super 8": (5.79,4.01), "Super 16": (12.42,7.44), "35mm cine": (24.90,18.70)}
SCANNERS = ("Neutral","Noritsu","Frontier","Coolscan","V850","Drum","DSLR")
FORMATS = {"jpeg": "JPEG   ·   sRGB", "png": "PNG   ·   sRGB", "tiff16": "16-bit TIFF   ·   sRGB", "tiff32": "32-bit float TIFF   ·   Linear", "original": "Original   ·   Exact copy", "exr":"OpenEXR   ·   32-bit linear HDR"}

def default_stock(path):
    # Only the bundled sample gets Chrome. User photos can share its filename.
    return HANSAPLATZ_STOCK if Path(path) == DEMOS[0] else DEFAULT_STOCK


@dataclass(frozen=True, slots=True)
class Settings:
    stock: int = 0
    exposure: float = 0.
    wb: float = 0.
    push: float = 0.
    halation: float = 1.
    grain: float = 1.
    contrast: float = 1.
    balance: float = 0.
    format: str = "35mm"
    paper: bool = False
    seed: int = 1
    scanner: str = 'Neutral'
    diffusion: float = 0.
    calibration: tuple = ()
    masks: tuple = ()
    protect_skin: float = 0.
    lens: str = 'None'
    aperture: float = 2.8
    blades: int = 0
    focus_m: float = 3.
    bokeh: float = 0.
    swirl: float = 0.
    softness: float = 0.
    ca: float = 0.
    flare: float = 0.
    ghosts: float = 0.
    vignette: float = 0.
    anamorphic: float = 1.
    distortion: float = 0.
    depth_map: str = ''
    age: float = 0.
    storage_c: float = 20.
    exhaustion: float = 0.
    temperature: float = 0.
    seconds: float = 1.
    cross_process: float = 0.
    bleach: float = 0.
    double_path: str = ''
    double_ev: float = -1.
    flash: float = 0.
    scratches: float = 0.
    pressure: float = 0.
    leaks: float = 0.
    invert: bool = False
    restore: float = 0.
    print_mode: str = 'Standard'
    enlargement: float = 8.
    enlarger_f: float = 8.
    print_ev: float = 0.
    grade: float = 2.
    texture: float = 0.
    hdr_ev: float = 0.
    highlights: float = 0.
    hdr_gain: float = 0.

    def dump(self):
        return json.dumps(asdict(self), sort_keys=True)

    @classmethod
    def new(cls, stock=DEFAULT_STOCK):
        # Only fresh sessions follow the picker. Leave the dataclass defaults
        # intact for legacy settings and stock-neutral engine callers.
        return cls(stock=stock, seed=secrets.randbits(31))

    @classmethod
    def load(cls, value):
        def immutable(v):
            return tuple(map(immutable, v)) if isinstance(v, list) else v
        obj = json.loads(value)
        return cls(**{k: immutable(v) for k, v in obj.items()})
