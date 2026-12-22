"""Build unmodified, lossless browser copies of the native response tables.

Run with the project Python from any directory. No profile is rebaked or
refitted here. All response buffers use little-endian IEEE-754 float32.
"""
from __future__ import annotations
import argparse
import ast
from dataclasses import asdict
import gzip
import hashlib
import json
from pathlib import Path
import sys

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from silvercellar.model import Settings, GATES, SCANNERS, DATA
from silvercellar.stocks import CATALOG, HANSAPLATZ_STOCK, RECOMMENDED
from silvercellar.film_guide import GUIDE
from silvercellar.motion_films import ROLLS

def _constants(module, keys):
    """Read the desktop viewing constants without importing OpenCV for CI."""
    source = ROOT / "silvercellar" / f"{module}.py"
    syntax = ast.parse(source.read_text(encoding="utf-8"))
    constants = {node.targets[0].id: ast.literal_eval(node.value)
                 for node in syntax.body if isinstance(node, ast.Assign)
                 and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name)
                 and node.targets[0].id in keys}
    return tuple(constants[name] for name in keys)


DEVICES, = _constants("scan", ("DEVICES",))
RECIPROCITY, PRINTS = _constants("darkroom", ("RECIPROCITY", "PRINTS"))


def pack_profile(stock):
    with np.load(DATA / "profiles" / (stock.profile + ".npz"), allow_pickle=False) as data:
        parts = {"params": np.concatenate([data[k].ravel() for k in ("scatter", "matrix", "mid", "gamma")])}
        for name in ("raw", "curves", "pre", "sigma", "status", "paper", "neg"):
            parts[name] = data[name]
        if stock.positive:
            parts["view"] = data["view"]
    other = DATA / "enlarger" / (stock.profile + ".npz")
    if other.is_file() and not (stock.positive or stock.mono):
        with np.load(other, allow_pickle=False) as data:
            parts["other"] = data["paper"]
    size = 1 if stock.mono else 53**3 * 3
    lengths = {"params": 25, "raw": 201**2 * 3, "curves": 4203, "pre": 4203, "sigma": 4203}
    tables = {}
    content = bytearray()
    for name, table in parts.items():
        array = np.ascontiguousarray(table, dtype="<f4")
        if len(array.flat) != lengths.get(name, size) or not np.isfinite(array).all():
            raise ValueError(f"Invalid {stock.profile} profile table {name}")
        tables[name] = [len(content)//4, array.size]
        content.extend(array.tobytes())
    return bytes(content), tables


def build(out):
    target = out / "profiles"
    target.mkdir(parents=True, exist_ok=True)
    records, profiles = [], {}
    for stock in CATALOG:
        cell = float(np.float32(stock.spacing or {3: 2.45, 4: 3., 5: 2.6}.get(stock.native, 3.65)))
        records.append(dict(asdict(stock), profile=stock.profile, positive=stock.positive, mono=stock.mono,
                            guide=GUIDE[stock.key], cell=cell, reciprocity=RECIPROCITY.get(stock.key, 1.20)))
        if stock.profile in profiles:
            continue
        data, tables = pack_profile(stock)
        sha = hashlib.sha256(data).hexdigest()
        name = f"{stock.profile}-{sha[:16]}.bin.gz"
        path = target / name
        if not path.exists() or gzip.decompress(path.read_bytes()) != data:
            path.write_bytes(gzip.compress(data, compresslevel=3, mtime=0))
        profiles[stock.profile] = dict(file=name, sha256=sha, tables=tables,
                                       size=len(data), compressed=path.stat().st_size)
    catalog = dict(stocks=records, recommended=RECOMMENDED, gates=GATES, defaults=asdict(Settings()), scanners=SCANNERS,
                   motionRolls=[asdict(roll) for roll in ROLLS],
                   sampleStocks=dict(hansaplatz=HANSAPLATZ_STOCK, urbanStreet=3),
                   devices=DEVICES, prints=PRINTS, profiles=profiles,
                   lamplight=json.loads((DATA/"Lamplight.silver").read_text(encoding="utf-8")))
    (target / "catalog.json").write_text(json.dumps(catalog, ensure_ascii=False, separators=(",", ":")),
                                         encoding="utf-8", newline="\n")
    return catalog


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=ROOT / "build" / "site",
                        help="site root containing the profiles/ directory")
    c = build(parser.parse_args().out)
    print(len(c["stocks"]), "stock settings,", len(c["profiles"]), "response tables,",
          sum(p["compressed"] for p in c["profiles"].values()), "compressed bytes")
