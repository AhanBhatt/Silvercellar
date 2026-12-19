"""Reproduce the fit and check sets. Requires PyMuPDF for source extraction only."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from urllib.request import urlopen

import numpy as np
import pymupdf as pdf

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".cache/datasheets"
FIT = ROOT / "silvercellar/data/curves"
CHECK = ROOT / "validation/checks"


def fetch(name, record):
    out = CACHE / f"{name}.pdf"
    for url in [None, record["url"], *record.get("mirrors", [])]:
        try:
            if url:
                with urlopen(url, timeout=35) as response:
                    data = response.read()
            else:
                data = out.read_bytes()
            if hashlib.sha256(data).hexdigest() != record["sha256"]:
                raise ValueError(f"Unexpected content for {name}")
            if url:
                out.write_bytes(data)
            return
        except (OSError, ValueError) as e:
            print(e)
    raise RuntimeError(f"Could not verify {out}")


def save(directory, name, rows, header):
    directory.mkdir(exist_ok=True, parents=True)
    np.savetxt(
        directory / f"{name}.csv",
        rows,
        delimiter=",",
        comments="",
        fmt="%.6f",
        header=header,
    )


def split(name, rows, header="ev,r,g,b"):
    # The renderer only has access to the even-numbered samples.
    save(FIT, name, rows[::2], header)
    save(CHECK, name, rows[1::2], header)


def raster(name, xref):
    with pdf.open(CACHE / f"{name}.pdf") as doc:
        p = pdf.Pixmap(doc, xref)
        return np.frombuffer(p.samples, np.uint8).reshape(p.height, p.width, p.n)[
            :, :, 0
        ]


def vision_density(name, xref, left, right, top, bottom):
    image = raster(name, xref)
    rows = []
    for ev in np.arange(-8, 8.1, 0.5):
        x = round(left + (right - left) * (ev + 8) / 16)
        x = np.clip(x, left + 7, right - 7)
        y, _ = np.where(image[:, x - 4 : x + 5] < 100)
        # Exclude labels, spines and tick marks.
        y = np.sort(y[(y > top + 26) & (y < bottom - 18)])
        if x < left + 0.70 * (right - left):
            y = y[y > top + 119]
        if x < left + 19:
            y = y[y > bottom - 0.32 * (bottom - top)]
        if x > right - 45:
            # Right-hand B/G/R labels are within 10 px of the traces.
            if name == "5219":
                y = y[((y > 150) & (y < 201)) | ((y > 218) & (y < 331)) | (y > 349)]
            else:
                y = y[((y > 123) & (y < 142)) | ((y > 158) & (y < 270)) | (y > 286)]
        groups = np.split(y, np.flatnonzero(np.diff(y) > 8) + 1)
        if len(groups) != 3:
            raise ValueError((name, ev, x, [g.tolist() for g in groups]))
        rows.append(
            [ev, *[(bottom - np.median(g)) * 3 / (bottom - top) for g in groups[::-1]]]
        )
    split(name, np.array(rows))


def ilford():
    image = raster("hp5", 18)
    mask = image < 100
    mask[:, mask.sum(0) > 150] = False
    mask[mask.sum(1) > 200] = False
    rows = []
    # 2.0 relative log H at the mid-grey anchor is a modeling assumption.
    for rel in np.arange(0.05, 4.051, 0.125):
        x = round(8 + 90.5 * rel)
        y, _ = np.where(mask[12:273, x - 3 : x + 4])
        d = (276 - 12 - np.median(y)) / 89.5
        rows.append([(rel - 2) / np.log10(2), d, d, d])
    split("hp5", np.array(rows))
    image = raster("hp5", 55)
    rows = []
    for nm in range(350, 781, 5):
        x = round(72 + 1.15 * (nm - 400))
        y, _ = np.where(image[30:186, x - 1 : x + 2] < 100)
        rows.append([nm, max(0, 186 - 30 - np.median(y)) if 355 <= nm <= 655 else 0])
    data = np.array(rows)
    data[:, 1] /= np.max(data[:, 1])
    save(FIT, "hp5_sensitivity", data, "nm,response")


def portra():
    with pdf.open(CACHE / "portra.pdf") as doc:
        paths = doc[3].get_drawings()

    def interp(idx, x):
        items = paths[idx]["items"]
        coords = [items[0][1]] + [i[2] for i in items]
        xp, yp = np.array(coords).T
        return np.interp(x, xp, yp)

    ev = np.arange(-6.5, 6.51, 0.5)
    x = 81.163 + (ev * np.log10(2) - 1.44 + 4) * (265.612 - 81.163) / 5
    density = [(287.368 - interp(i, x)) / 46.13 for i in (36, 35, 34)]
    split("portra", np.c_[ev, *density])
    freq = np.array([3, 4, 5, 8, 10, 15, 20, 25, 30, 40, 50, 60, 75])
    x = 348.429 + 73.169 * np.log10(freq)
    mtf = [10 ** ((367.118 - interp(i, x)) / 72.094) for i in (117, 116, 115)]
    split("portra_mtf", np.c_[freq, *mtf], "cycles_mm,r,g,b")


def spatial():
    # Hand-resolved crossings. Image y (px) in R, G, B channel order for
    # 3, 4, 5, 8, ... cycles/mm. Calibrate the logarithmic response axis.
    freq = np.array([3, 4, 5, 8, 10, 15, 20, 25, 30, 40, 50, 60, 70])
    for name, y100, decade, trace in [
        (
            "5219",
            140,
            204,
            [
                (136, 137, 139),
                (136, 137, 139),
                (135.5, 136, 139),
                (134, 135, 138),
                (134, 135, 141),
                (134, 137, 150),
                (136, 141, 162),
                (143, 150, 175),
                (152, 160, 189),
                (170, 178, 215),
                (187, 197, 240),
                (201, 214, 261),
                (214, 232, 282),
            ],
        ),
        (
            "5203",
            135.5,
            194,
            [
                (135, 135, 135),
                (136, 136, 136),
                (137, 137, 137),
                (134, 134, 138),
                (134, 134, 140),
                (138, 136, 151),
                (152, 147, 164),
                (167, 160, 177),
                (184, 172, 187),
                (216, 194, 205),
                (250, 221, 221),
                (286, 251, 241),
                (317, 277, 257),
            ],
        ),
    ]:
        mtf = 10 ** ((y100 - np.array(trace)) / decade)
        split(name + "_mtf", np.c_[freq, mtf], "cycles_mm,r,g,b")

    # Relative log exposure 0..5 in .25 increments. Source pixel rows
    # for total densities followed by grain traces at the same abscissa.
    traces = {
        "5219": (
            507,
            60,
            [507, 464, 440, 422, 408, 397, 365, 323.5, 299, 281.5, 267.5, 225.5],
            [
                (475.5, 417.5, 373, 403, 386, 305),
                (475, 417, 372, 403, 384, 305),
                (474.5, 417, 372.5, 402.5, 383.5, 303.5),
                (474, 416, 370.5, 400, 380, 304),
                (471.5, 413.5, 366, 389, 369, 300),
                (464.5, 404.5, 355, 373, 352, 297),
                (449.5, 385.5, 338, 363, 346, 297),
                (428.5, 363, 317, 372, 360, 302.5),
                (409.5, 338.5, 293.5, 384.5, 370, 313),
                (390, 312.5, 270.5, 390, 373.5, 322.5),
                (370, 289, 249, 394.5, 382.5, 325.5),
                (349, 268, 226.5, 397, 386.5, 326),
                (328, 247, 204.5, 394, 383.5, 325),
                (307.5, 224.5, 183, 393.5, 379, 323),
                (287.5, 199, 159.5, 397, 377.5, 323.5),
                (270, 175.5, 139, 397, 380.5, 325.5),
                (252, 153.5, 118, 400, 383, 334.5),
                (236.5, 135, 100, 403.5, 387.5, 342),
                (224, 120.5, 85, 404.5, 391, 348.5),
                (214.5, 110, 73.5, 407, 397, 356.5),
                (208.5, 103, 66, 405, 398, 363.5),
            ],
        ),
        "5203": (
            493,
            51,
            [493, 451, 429, 410, 397, 385, 354, 312, 288, 271, 257, 215],
            [
                (467, 403, 360, 455, 451, 419),
                (467, 402.5, 359.5, 452, 449, 414),
                (467, 402, 359, 443, 443, 401),
                (466.5, 401, 357, 439, 439, 377.5),
                (463.5, 399, 348, 412, 406, 344),
                (453, 388, 330.5, 382, 380, 345.5),
                (433, 364, 314, 386, 386, 359),
                (412.5, 343, 296, 399, 394, 353.5),
                (394, 321, 276, 400, 400, 352),
                (374, 299, 255, 400, 400, 356.5),
                (353, 278, 231.5, 400, 405, 362),
                (334, 256, 208, 400, 405, 365),
                (313, 231.5, 186, 403, 400, 362.5),
                (292, 208, 165.5, 407, 400, 364.5),
                (271.5, 186, 145, 413, 398, 366),
                (251.5, 164, 124, 417.5, 399, 371.5),
                (234, 144.5, 104.5, 423.5, 405, 379),
                (218.5, 127, 88.5, 431.5, 413.5, 384.5),
                (208.5, 116, 78.5, 436.5, 414, 390),
                (202.5, 109, 72, 441, 414.5, 400.5),
                (199, 105.5, 69, 439.5, 422.5, 400.5),
            ],
        ),
    }
    for name, (bottom, top, axis, trace) in traces.items():
        levels = np.array([1, 2, 3, 4, 5, 6, 10, 20, 30, 40, 50, 100]) / 1000
        d = (bottom - np.array(trace)[:, :3]) * 3 / (bottom - top)
        sigma = np.exp(
            np.interp(-np.array(trace)[:, 3:], -np.array(axis), np.log(levels))
        )
        split(name + "_rms", np.c_[d, sigma], "r,g,b,sigma_r,sigma_g,sigma_b")


def generate():
    CACHE.mkdir(parents=True, exist_ok=True)
    for name, record in json.loads(
        Path(__file__).with_name("datasheets.json").read_text()
    ).items():
        fetch(name, record)
    ilford()
    portra()
    vision_density("5219", 9, 85, 652, 102, 668)
    vision_density("5203", 11, 110, 651, 92, 633)
    spatial()


if __name__ == "__main__":
    generate()
