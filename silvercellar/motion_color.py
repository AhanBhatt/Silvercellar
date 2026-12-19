"""Scene transforms shared between the timeline, video exporter and OpenFX."""

from dataclasses import replace
from functools import lru_cache
import numpy as np

from . import engine

CURVES = (
    "Rec. 709",
    "Linear 709",
    "sRGB",
    "PQ / Rec. 2020",
    "HLG / Rec. 2020",
    "S-Log3 / S-Gamut3.Cine",
    "LogC3 / ARRI Wide Gamut 3",
)
REC709, LINEAR, SRGB, PQ, HLG, SLOG, LOGC = range(7)
# D65 NPM conversions, calculated with Colour's matrix_RGB_to_RGB.
BT2020 = [
    [1.660491, -0.587641, -0.07285],
    [-0.12455, 1.1328999, -0.0083499],
    [-0.01815076, -0.1005789, 1.11872966],
]
PRIMARIES = {
    PQ: BT2020,
    HLG: BT2020,
    SLOG: [
        [1.62676484, -0.5400688, -0.08685275],
        [-0.17834392, 1.41787974, -0.23943667],
        [-0.0444001, -0.19592374, 1.24039828],
    ],
    LOGC: [
        [1.61734195, -0.53721545, -0.08028311],
        [-0.07040252, 1.33455233, -0.26405072],
        [-0.02106408, -0.22695949, 1.24809828],
    ],
}


def matrix(rgb, curve, inverse=False):
    if curve not in PRIMARIES:
        return rgb
    m = np.array(PRIMARIES[curve], dtype=np.float32)
    if inverse:
        m = np.linalg.inv(m)
    return rgb @ m.T


def decode(x, curve):
    """Decode normalized RGB code values into the unbounded linear working space."""
    if curve == REC709:
        x = np.where(
            x < 0.081, x / 4.5, np.maximum(0, (x + 0.099) / 1.099) ** (1 / 0.45)
        )
    elif curve == SRGB:
        x = np.where(x <= 0.04045, x / 12.92, np.maximum(0, (x + 0.055) / 1.055) ** 2.4)
    elif curve == PQ:
        p = np.clip(x, 0, 1) ** (32 / 2523)
        x = (10000 / 203) * (
            np.maximum(0, p - 3424 / 4096) / (2413 / 128 - 2392 / 128 * p)
        ) ** (16384 / 2610)
    elif curve == HLG:
        x = (
            np.where(
                x <= 0.5, 4 * x * x, np.exp((x - 0.55991073) / 0.17883277) + 0.28466892
            )
            / 3.17955
        )
    elif curve == SLOG:
        u = x * 1023
        x = np.where(
            u >= 171.2102946929,
            0.19 * 10 ** ((u - 420) / 261.5) - 0.01,
            (u - 95) * 0.01125 / (171.2102946929 - 95),
        )
    elif curve == LOGC:
        x = np.where(
            x > 0.1496582,
            (10 ** ((x - 0.385537) / 0.24719) - 0.052272) / 5.555556,
            (x - 0.092809) / 5.367655,
        )
    elif curve != LINEAR:
        raise ValueError("Unknown transfer curve")
    return matrix(x, curve)


@lru_cache(maxsize=8)
def _lut(curve):
    # Input video conversion uses the entire 16-bit code axis.
    # Only scalar transfer is cached. Matrix conversion follows the lookup.
    y = np.linspace(0, 1, 65536, dtype=np.float64)
    values = decode(y[:, None] * np.ones(3), curve)
    return matrix(values, curve, True)[:, 0].astype(np.float32)


def linearize(code, curve):
    return matrix(_lut(curve)[code], curve)


def encode(rgb, curve):
    x = matrix(rgb, curve, True)
    p = np.maximum(x, 0)
    if curve == REC709:
        return np.where(x < 0.018, x * 4.5, 1.099 * p**0.45 - 0.099)
    if curve == SRGB:
        return np.where(x <= 0.0031308, x * 12.92, 1.055 * p ** (1 / 2.4) - 0.055)
    if curve == PQ:
        y = (p * (203 / 10000)) ** (2610 / 16384)
        return ((3424 / 4096 + (2413 / 128) * y) / (1 + (2392 / 128) * y)) ** (
            2523 / 32
        )
    if curve == HLG:
        y = p * 3.17955
        return np.where(
            y <= 1,
            np.sqrt(y) * 0.5,
            0.17883277 * np.log(np.maximum(1e-10, y - 0.28466892)) + 0.55991073,
        )
    if curve == SLOG:
        return (
            np.where(
                x >= 0.01125,
                420 + 261.5 * np.log10((p + 0.01) / 0.19),
                95 + x * (171.2102946929 - 95) / 0.01125,
            )
            / 1023
        )
    if curve == LOGC:
        return np.where(
            x > 0.010591,
            0.24719 * np.log10(5.555556 * p + 0.052272) + 0.385537,
            5.367655 * x + 0.092809,
        )
    if curve == LINEAR:
        return x
    raise ValueError("Unknown transfer curve")


def frame_seed(seed, number):
    """One independent, addressable physical piece of film per exposed frame."""
    x = (int(seed) + 0x9E3779B9 * int(number)) & 0xFFFFFFFF
    x = ((x ^ (x >> 16)) * 0x7FEB352D) & 0xFFFFFFFF
    x = ((x ^ (x >> 15)) * 0x846CA68B) & 0xFFFFFFFF
    return x ^ (x >> 16)


def develop(
    rgb, settings, number, meter_ev=0.0, *, backend="auto", preview=None, progress=None
):
    settings = replace(settings, seed=frame_seed(settings.seed, number), format="35mm")
    return engine.render(
        rgb,
        settings,
        meter_ev=meter_ev,
        backend=backend,
        max_size=preview,
        progress=progress,
    )
