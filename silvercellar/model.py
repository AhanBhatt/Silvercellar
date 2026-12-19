"""Portable, immutable development parameters. Image data stays out of the catalog."""
from dataclasses import asdict, dataclass
from pathlib import Path
import json
import secrets

DATA = Path(__file__).resolve().parent / 'data'
STOCKS = ("Night 640T", "Chrome 640T", "Tungsten 500T", "Daylight 50D", "Portrait 400", "Silver 400")
NOTES = ("Creative  ·  Tungsten", "Creative  ·  Cool shadows", "5219  ·  ECN-2", "5203  ·  ECN-2", "Portra  ·  C-41", "HP5 Plus  ·  B&W")
FORMATS = {"jpeg": "JPEG   ·   sRGB", "png": "PNG   ·   sRGB", "tiff16": "16-bit TIFF   ·   sRGB", "tiff32": "32-bit float TIFF   ·   Linear", "original": "Original   ·   Exact copy"}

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

    def dump(self):
        return json.dumps(asdict(self), sort_keys=True)

    @classmethod
    def new(cls):
        return cls(seed=secrets.randbits(31))

    @classmethod
    def load(cls, value):
        return cls(**json.loads(value))
