"""Run a local single-blind preference or film-identification session."""
from __future__ import annotations

import argparse
from dataclasses import dataclass
from itertools import combinations
import hashlib
import json
from pathlib import Path
import random
import secrets

from PySide6.QtCore import Qt, QRectF
from PySide6.QtGui import QPainter, QColor
from PySide6.QtWidgets import QApplication, QDialog, QWidget, QPlainTextEdit

from silvercellar import engine, imaging
from silvercellar.theme import STYLE, box, button, label
from silvercellar.workers import bitmap
from .advisor_pairs import FRAMES, ROOT


@dataclass(frozen=True)
class Proof:
    name: str
    path: Path


@dataclass(frozen=True)
class Trial:
    scene: str
    sides: tuple[Proof, Proof]
    identify: bool = False


def deck(seed, custom=(), include_gold=False, repeat=1):
    if repeat < 1:
        raise ValueError("At least one repetition is required")
    rng = random.Random(seed)
    cache = Path(".cache")
    if custom:
        photos = [Proof(name, Path(path)) for name, path in custom]
        if len(photos) < 2 or len(set(p.name for p in photos)) != len(photos):
            raise ValueError("Supply at least two proofs with unique renderer names")
    else:
        photos = [Proof("Silvercellar", cache/("comparison-"+engine.device()+".tif")),
                  Proof("spektrafilm", cache/"spektrafilm-portra.tif"),
                  Proof("Negs", cache/"negs-out.tif"),
                  Proof("G’MIC", cache/"gmic-portra.png")]
    trials = [Trial("Custom" if custom else "Hansaplatz", pair) for pair in combinations(photos, 2)]
    if include_gold:
        for number in FRAMES:
            prefix = f"registered-{number}-"
            trials.append(Trial(f"Gold {number}", (
                Proof("Film scan", ROOT/(prefix+"scan.tif")),
                Proof("Silvercellar", ROOT/(prefix+"simulation.tif"))), True))
    output = []
    for trial in trials*repeat:
        sides = tuple(reversed(trial.sides)) if rng.getrandbits(1) else trial.sides
        output.append(Trial(trial.scene, sides, trial.identify))
    rng.shuffle(output)
    return output


def verify(trials):
    """Preflight before observation so an error cannot disclose the next label."""
    info = {}
    for trial in trials:
        for proof in trial.sides:
            if proof.path not in info:
                shape = imaging.read(proof.path).shape
                with proof.path.open("rb") as fp:
                    digest = hashlib.file_digest(fp, "sha256").hexdigest()
                info[proof.path] = (shape, digest)
        a, b = (info[p.path] for p in trial.sides)
        if a[0] != b[0]:
            raise ValueError("Each pair must have the same pixel dimensions")
        if a[1] == b[1]:
            raise ValueError("The same file appears on both sides")
    return {path: digest for path, (_, digest) in info.items()}


class Canvas(QWidget):
    """Both panes always use the same source window and scale."""
    def __init__(self):
        super().__init__()
        self.images = ()
        self.zoom = 1.
        self.center = [.5, .5]
        self.setMinimumSize(520, 220)
        self.setCursor(Qt.OpenHandCursor)
        self.anchor = None

    def reset(self):
        self.zoom = 1.
        self.center = [.5, .5]
        self.update()

    def dimensions(self):
        image = self.images[0]
        scale = min((self.width()/2-12)/image.width(), self.height()/image.height()) * self.zoom
        return image.width()*scale, image.height()*scale

    def paintEvent(self, event):
        if not self.images:
            return
        painter = QPainter(self)
        painter.setRenderHint(QPainter.SmoothPixmapTransform)
        w, h = self.dimensions()
        for i, photo in enumerate(self.images):
            box = QRectF(i*self.width()/2+4, 0, self.width()/2-8, self.height())
            painter.setClipRect(box)
            painter.fillRect(box, QColor("#101112"))
            x = min(max(box.center().x()-self.center[0]*w, box.right()-w), box.left())
            y = min(max(box.center().y()-self.center[1]*h, box.bottom()-h), box.top())
            if w < box.width():
                x = box.center().x()-w/2
            if h < box.height():
                y = box.center().y()-h/2
            painter.drawImage(QRectF(x, y, w, h), photo)
        painter.end()

    def wheelEvent(self, event):
        self.zoom = max(1., min(12., self.zoom*1.24**(event.angleDelta().y()/120)))
        self.update()

    def mousePressEvent(self, event):
        self.anchor = event.position()
        self.setCursor(Qt.ClosedHandCursor)

    def mouseReleaseEvent(self, event):
        self.anchor = None
        self.setCursor(Qt.OpenHandCursor)

    def mouseMoveEvent(self, event):
        if self.anchor is not None and self.images:
            delta = event.position() - self.anchor
            self.anchor = event.position()
            w, h = self.dimensions()
            self.center = [max(0., min(1., self.center[0]-delta.x()/w)),
                           max(0., min(1., self.center[1]-delta.y()/h))]
            self.update()


class Study(QDialog):
    def __init__(self, trials, seed, output):
        super().__init__()
        self.setWindowTitle("Silvercellar   ·   Blind comparison")
        self.setStyleSheet(STYLE)
        self.digests = verify(trials)
        self.trials, self.seed, self.output = trials, seed, output
        self.answers = []
        self.resize(1100, 612)
        self.setMinimumSize(700, 430)
        layout = box(self, True, 18, 10)
        row = box()
        self.title, self.counter = label("", "title"), label("", "dim")
        row.addWidget(self.title)
        row.addStretch()
        row.addWidget(self.counter)
        layout.addLayout(row)
        self.panels = QWidget()
        scene = box(self.panels, True)
        heads = box()
        for side in ("A", "B"):
            place = label(side, "warn")
            place.setAlignment(Qt.AlignCenter)
            heads.addWidget(place, 1)
        scene.addLayout(heads)
        self.canvas = Canvas()
        scene.addWidget(self.canvas, 1)
        tools = box()
        tools.addWidget(label("Wheel to zoom both views. Drag to move.", "dim"))
        tools.addStretch()
        tools.addWidget(button("Fit views", action=self.canvas.reset, style="rim"))
        for side in ("A", "Tie", "B"):
            vote = button("Choose "+side if side != "Tie" else "Unsure / tie",
                          action=lambda s=side: self.record(s), style="rim")
            vote.setAutoDefault(False)
            tools.addWidget(vote)
        scene.addLayout(tools)
        layout.addWidget(self.panels, 1)
        self.results = QPlainTextEdit()
        self.results.setReadOnly(True)
        self.results.hide()
        layout.addWidget(self.results, 1)
        self.next_trial()

    def next_trial(self):
        index = len(self.answers)
        trial = self.trials[index]
        self.title.setText("Which is the film scan?" if trial.identify else "Which development do you prefer?")
        self.counter.setText(f"Trial {index+1} of {len(self.trials)}")
        self.canvas.images = tuple(bitmap(imaging.read(p.path)) for p in trial.sides)
        self.canvas.reset()

    def record(self, vote):
        if len(self.answers) == len(self.trials):
            return
        trial = self.trials[len(self.answers)]
        answer = dict(scene=trial.scene, task="identify" if trial.identify else "preference", vote=vote)
        for side, proof in zip(("A", "B"), trial.sides):
            answer[side] = dict(name=proof.name, sha256=self.digests[proof.path])
        answer["choice"] = None if vote == "Tie" else answer[vote]["name"]
        self.answers.append(answer)
        if len(self.answers) < len(self.trials):
            self.next_trial()
            return
        self.panels.hide()
        self.results.show()
        self.title.setText("Session complete")
        report = json.dumps(dict(seed=self.seed, trials=self.answers), indent=2, ensure_ascii=False)
        self.results.setPlainText(report)
        try:
            self.output.parent.mkdir(parents=True, exist_ok=True)
            with self.output.open("x", encoding="utf-8") as fp:
                fp.write(report+"\n")
            self.counter.setText(f"Saved to {self.output.name}")
        except OSError:
            self.counter.setText("Could not write file. Copy your results below.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, help="Replay a previous randomization")
    parser.add_argument("--repeat", type=int, default=1)
    parser.add_argument("--proof", nargs=2, action="append", metavar=("LABEL", "IMAGE"))
    parser.add_argument("--gold", action="store_true", help="Add registered Gold 200 identification tasks")
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    seed = args.seed if args.seed is not None else secrets.randbits(63)
    trials = deck(seed, args.proof, args.gold, args.repeat)
    output = args.out or Path(".cache/blind")/f"session-{seed}.json"
    if output.exists():
        parser.error("Choose an unused output file with --out")
    app = QApplication([])
    study = Study(trials, seed, output)
    study.show()
    app.exec()


if __name__ == "__main__":
    main()
