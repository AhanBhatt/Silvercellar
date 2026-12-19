"""Synthetic targets and measurement operators in linear light and film coordinates."""

import numpy as np


def solid(value, size):
    return np.full((size, size, 3), value, dtype=np.float32)


def wedge(ev):
    return np.broadcast_to((0.18 * np.exp2(ev))[None, :, None], (1, len(ev), 3)).astype(
        np.float32
    )


def patches(size=24):
    """Eight values per axis. Tile the 512 RGB triples in a 16 by 32 grid."""
    levels = [0.004, 0.018, 0.050, 0.095, 0.180, 0.340, 0.590, 0.920]
    rgb = np.stack(np.meshgrid(*[levels] * 3, indexing="ij"), -1).astype(np.float32)
    return rgb.reshape(16, 32, 3).repeat(size, axis=0).repeat(size, axis=1)


def sine(cycles_mm):
    """A 2 mm strip at 2 µm per sample, modulating ±0.03 stops around grey."""
    phase = np.arange(1000) / 500 * cycles_mm * 2 * np.pi
    values = 0.18 * np.exp2(0.03 * np.cos(phase))
    return np.broadcast_to(values[None, :, None], (16, 1000, 3)).astype(np.float32)


def modulation(density, cycles_mm):
    """First harmonic in the central 1 mm. Integral cycles avoid leakage."""
    signal = density[:, 250:750].mean(axis=0, dtype=np.float64)
    return np.abs(np.fft.rfft(signal, axis=0)[int(cycles_mm)]) * 2 / len(signal)


def point_light():
    """A 10 µm square source on a dark background at 2 µm per sample."""
    image = solid(0.009, 257)
    image[126:131, 126:131] = 18.0
    y, x = np.ogrid[-128:129, -128:129]
    radius = np.hypot(x, y) * 2
    return image, (radius >= 30) & (radius < 60)


def aperture_densities(density):
    """Integrate *transmission* in disjoint 48 µm discs at 1.5 µm per sample.

    Approximate fractional coverage at disc edges by an 8x8 subgrid.
    Input channels already represent the densitometer's spectral response.
    """
    side = 32
    h, w, c = density.shape
    if h % side or w % side or c != 3:
        raise ValueError("Use 32-pixel multiples and three density channels")
    x = (np.arange(side * 8) + 0.5) / 8 - side / 2
    mask = np.hypot(x[None, :], x[:, None]) <= side / 2
    weights = mask.reshape(side, 8, side, 8).mean(axis=(1, 3))
    weights /= weights.sum()
    t = np.power(10.0, -density.astype(np.float64))
    blocks = t.reshape(h // side, side, w // side, side, c)
    return -np.log10(np.einsum("iajbc,ab->ijc", blocks, weights)).reshape(-1, c)
