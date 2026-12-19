"""Gold 200 scene-transfer test. From the root run python -m web.tests.holdout."""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import zipfile

import cv2
import numpy as np
from PIL import Image
import rawpy

from silvercellar import imaging
from silvercellar.advisor_profile import register
from validation import advisor_pairs as gold, measure

WORK = Path(".cache/film-transfer")
FRAMES = gold.FRAMES
SCRIPT = Path(__file__)
SITE = Path("build/site")
SIDE = 840


def sha(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def originals():
    """Verify the archive and every unpacked input, including clear-film reference."""
    zip_path = gold.ROOT / "gold.zip"
    if sha(zip_path) != gold.DIGEST:
        raise ValueError("Gold 200 archive does not match the published study input")
    verified = {}
    with zipfile.ZipFile(zip_path) as archive:
        for entry in archive.namelist():
            if entry.endswith(".ARW"):
                rel = Path(*Path(entry).parts[1:])
                path = gold.ROOT / rel
                if not path.resolve().is_relative_to(gold.ROOT.resolve()):
                    raise ValueError("Invalid archive member")
                with archive.open(entry) as stream:
                    signature = hashlib.file_digest(stream, "sha256").hexdigest()
                if sha(path) != signature:
                    raise ValueError(f"Unpacked sample differs from archive: {rel}")
                verified[rel.as_posix()] = signature
    local = {p.relative_to(gold.ROOT).as_posix() for p in gold.ROOT.rglob("*.ARW")}
    if local != set(verified):
        raise ValueError("Ambiguous local captures")
    return verified


def positive(d, low, high):
    light = np.power(10., np.clip((d-high)*2./(high-low), -3., 1.))
    y = light[::4, ::4] @ np.float32([.2126, .7152, .0722])
    gain = .92 / max(.01, np.quantile(y, .995))
    light *= gain
    return imaging.resize(light/(1.+.23*light), SIDE), gain


def prepare():
    """Independent per-frame inversion, so a held-out scan cannot set training levels."""
    files = originals()
    frames, densities = {}, {}
    for number in FRAMES:
        print("Inverting", number, flush=True)
        src = next((gold.ROOT / "digital").glob(f"frame{number}-*.ARW"))
        raw = imaging.read(src, max_side=SIDE)
        d = np.stack([gold.density(number, led) for led in ("red", "green", "blue")], axis=2)
        low, high = np.quantile(d[::4, ::4], [.02, .998], axis=(0, 1)).astype(np.float32)
        if not np.all(high > low):
            raise ValueError("Degenerate density range")
        densities[number] = d
        scan, gain = positive(d, low, high)
        frame = dict(low_D=low, high_D=high, gain=gain)
        for name, image in [("camera", raw), ("scan", scan)]:
            path = WORK / f"{name}-{number}.png"
            Image.fromarray(imaging.display(image)).save(path)
            frame[name + "_sha256"] = sha(path)
        frames[str(number)] = frame
    # Post-hoc sensitivity control. Keep the selected recipe unchanged but
    # impose its training scan's density endpoints on each held-out target.
    for src in FRAMES:
        frame = frames[str(src)]
        anchors = {}
        for dst in FRAMES:
            if dst == src:
                continue
            scan, gain = positive(densities[dst], frame["low_D"], frame["high_D"])
            path = WORK / f"anchor-{src}-{dst}.png"
            Image.fromarray(imaging.display(scan)).save(path)
            anchors[str(dst)] = dict(gain=gain, sha256=sha(path))
        frame["anchors"] = anchors
    metadata = dict(url=gold.URL, sha256=gold.DIGEST, source_sha256=files, inversion=frames)
    (WORK / "inputs.json").write_text(dump(metadata), encoding="utf-8")


def dump(data):
    return json.dumps(data, indent=2, allow_nan=False, default=lambda v: v.tolist()) + "\n"


def read(name):
    return imaging.read(WORK / f"{name}.png")


def errors(a, b, valid):
    """Pixelwise ΔE00 on the registered overlap, plus a coarser sensitivity check."""
    if a.shape != b.shape:
        raise ValueError("Decoder returned the wrong dimensions")
    def differences(x, y):
        d = measure.delta_e(x, y)
        return dict(mean=d.mean(), median=np.median(d), p95=np.quantile(d, .95), count=d.size)
    # Average complete disjoint 24-pixel blocks in linear light. Reject partially
    # supported blocks rather than filling missing overlap with synthetic colors.
    n = 24
    h, w = valid.shape
    def blocks(values):
        return values[:h//n*n, :w//n*n].reshape(h//n, n, w//n, n, -1).mean(axis=(1, 3))
    keep = blocks(valid)[..., 0] == 1
    if not keep.any():
        raise ValueError("Insufficient valid overlap")
    return dict(pixel=differences(a[valid], b[valid]),
                block24=differences(blocks(a)[keep], blocks(b)[keep]))


def evaluate():
    import colour
    inputs = json.loads((WORK / "inputs.json").read_text(encoding="utf-8"))
    recipes = json.loads((WORK / "fits.json").read_text(encoding="utf-8"))
    results, sensitivity = {}, {}
    for dst in FRAMES:
        print("Scoring", dst, flush=True)
        for key in ("camera", "scan"):
            if sha(WORK / f"{key}-{dst}.png") != inputs["inversion"][str(dst)][key + "_sha256"]:
                raise ValueError("Prepared test files changed during the run")
        cv2.setRNGSeed(9345)
        aligned = register(read(f"camera-{dst}"), read(f"scan-{dst}"))
        def score(key):
            return errors(read(f"{key}-{dst}"), aligned.scan, aligned.valid)
        baseline = score("stock")
        trials = {}
        for src in FRAMES:
            trials[str(src)] = dict(in_sample=src == dst,
                                   transferred=score(f"recipe-{src}"),
                                   exposure_only=score(f"exposure-{src}"),
                                   no_residual=score(f"plain-{src}"))
            if src == dst:
                continue
            if sha(WORK / f"anchor-{src}-{dst}.png") != inputs["inversion"][str(src)]["anchors"][str(dst)]["sha256"]:
                raise ValueError("Sensitivity inputs have changed")
            cv2.setRNGSeed(9345)
            try:
                anchor = register(read(f"camera-{dst}"), read(f"anchor-{src}-{dst}"))
            except ValueError as exc:
                sensitivity[f"{src}-{dst}"] = dict(rejected=str(exc))
                continue
            control = dict(correlation=anchor.correlation, overlap=anchor.overlap, inliers=anchor.inliers)
            for method, key in [("baseline", "stock"), ("transferred", f"recipe-{src}")]:
                control[method] = errors(read(f"{key}-{dst}"), anchor.scan, anchor.valid)
            sensitivity[f"{src}-{dst}"] = control
        results[str(dst)] = dict(inliers=aligned.inliers, overlap=aligned.overlap,
                                 correlation=aligned.correlation, baseline=baseline, trials=trials)
    summary = {}
    for scale in ("pixel", "block24"):
        pairs = []
        for dst, row in results.items():
            for src, trial in row["trials"].items():
                pairs.append(dict(fit=src, test=dst, baseline=row["baseline"][scale]["mean"],
                                  no_residual=trial["no_residual"][scale]["mean"],
                                  exposure_only=trial["exposure_only"][scale]["mean"],
                                  transferred=trial["transferred"][scale]["mean"]))
        def summarize(inside):
            subset = [p for p in pairs if (p["fit"] == p["test"]) == inside]
            diffs = np.array([p["transferred"]-p["baseline"] for p in subset])
            return dict(count=len(subset), improved=int((diffs < 0).sum()),
                        baseline=np.mean([p["baseline"] for p in subset]),
                        no_residual=np.mean([p["no_residual"] for p in subset]),
                        exposure_only=np.mean([p["exposure_only"] for p in subset]),
                        transferred=np.mean([p["transferred"] for p in subset]),
                        paired_difference=diffs.mean(), range=[diffs.min(), diffs.max()])
        summary[scale] = dict(training=summarize(True), held_out=summarize(False))
    code = [SCRIPT, SCRIPT.with_suffix(".cjs"), Path(gold.__file__),
            Path("silvercellar/advisor_profile.py"), Path("silvercellar/imaging.py"),
            SITE/"ui/tools.js", SITE/"ui/bitmap.js", *sorted((SITE/"engine").glob("*.js"))]
    source = {p.name if p.is_absolute() else p.as_posix():
              hashlib.sha256(p.read_bytes().replace(b"\r\n", b"\n")).hexdigest() for p in code}
    accepted = [r for r in sensitivity.values() if "rejected" not in r]
    if not accepted:
        raise ValueError("No transfer met the registration quality criterion")
    controls = {name: np.array([item[name]["pixel"]["mean"] for item in accepted])
                for name in ("baseline", "transferred")}
    checks = dict(accepted=len(accepted), rejected=len(sensitivity)-len(accepted),
                  improved=int((controls["transferred"] < controls["baseline"]).sum()),
                  baseline_de00=controls["baseline"].mean(),
                  transferred_de00=controls["transferred"].mean())
    report = dict(method="One training scene, frozen top recipe, two distinct test scenes",
                  python_packages=dict(numpy=np.__version__, colour=colour.__version__, cv2=cv2.__version__,
                                       rawpy=rawpy.__version__, libraw=rawpy.libraw_version),
                  source_sha256=source, inputs=inputs, browser=recipes, summary_de00=summary,
                  by_destination=results, inversion_sensitivity=sensitivity, sensitivity_summary=checks)
    print(dump(summary))
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fetch", action="store_true", help="Acquire 555 MB of CC BY-SA 4.0 ARWs")
    parser.add_argument("--reuse-inputs", action="store_true", help="Keep previously inverted PNGs")
    parser.add_argument("--out", type=Path, default=SCRIPT.with_suffix(".json"))
    parser.add_argument("--verify", action="store_true", help="Check existing results without replacing them")
    args = parser.parse_args()
    WORK.mkdir(exist_ok=True, parents=True)
    if args.fetch:
        gold.fetch()
    if not args.reuse_inputs:
        prepare()
    subprocess.run(["node", str(SCRIPT.with_suffix(".cjs"))], check=True)
    report = evaluate()
    if args.verify:
        old = json.loads(args.out.read_text(encoding="utf-8"))
        if old["inputs"]["source_sha256"] != report["inputs"]["source_sha256"]:
            raise ValueError("Different source photographs")
        for dst, scene in old["by_destination"].items():
            actual = report["by_destination"][dst]
            for src, run in scene["trials"].items():
                for metric in ["transferred", "exposure_only", "no_residual"]:
                    for scale in ["pixel", "block24"]:
                        np.testing.assert_allclose(actual["trials"][src][metric][scale]["mean"],
                                                   run[metric][scale]["mean"], atol=.005, rtol=0)
            np.testing.assert_allclose(actual["baseline"]["pixel"]["mean"],
                                       scene["baseline"]["pixel"]["mean"], atol=.005, rtol=0)
        for key, trial in old["inversion_sensitivity"].items():
            observed = report["inversion_sensitivity"][key]
            if ("rejected" in trial) != ("rejected" in observed):
                raise ValueError("Sensitivity registration changed")
            if "rejected" not in trial:
                for method in ("baseline", "transferred"):
                    np.testing.assert_allclose(observed[method]["pixel"]["mean"],
                                               trial[method]["pixel"]["mean"], atol=.005, rtol=0)
        print("Repeated transfer means match the stored results to 0.005 CIEDE2000")
    else:
        args.out.write_text(dump(report), encoding="utf-8", newline="\n")
