"""Interactive proofing, reference matching and personal profile calibration."""
from __future__ import annotations

from pathlib import Path

from PySide6.QtCore import Qt, QRect, Signal
from PySide6.QtGui import QColor, QPainter, QPen, QImage
from PySide6.QtWidgets import (
    QAbstractButton, QCheckBox, QDialog, QDoubleSpinBox, QFileDialog, QGridLayout,
    QHeaderView, QLineEdit, QPlainTextEdit, QProgressBar, QSizePolicy,
    QStackedWidget, QTableWidget, QTableWidgetItem, QWidget,
)

from . import advisor, advisor_profile, engine, imaging
from .model import STOCKS
from .theme import GOLD, Segments, box, button, font, label, rule
from .workers import Interrupted, Lane, bitmap


MODES = ("suggest", "match", "profile")
PHOTOS = "Photographs (" + " ".join("*" + s for s in sorted(imaging.EXTENSIONS)) + ")"


def _work(emit, stop, path, settings, mode, target, locked, pairs, auto):
    def progress(value):
        if stop.is_set():
            raise Interrupted()
        emit("progress", round(100*value))

    progress(0)
    if mode == "profile":
        fit = advisor_profile.calibrate(pairs, settings, progress, auto_base=auto)
        emit("fit", fit)
        return
    image = imaging.read(path, max_side=1100)
    progress(.04)
    if mode == "match":
        reference = imaging.read(target, max_side=1100)
        emit("reference", bitmap(reference))
        choices = advisor.match(image, reference, settings, lambda t: progress(.09+.74*t), locked=locked)
        summary = "Choose a recipe to edit. Confidence estimates how closely the preview matches this reference."
    else:
        scene = advisor.analyze(image, path)
        choices = advisor.suggest(image, settings, path, scene=scene)
        summary = scene.summary
    if settings.invert:
        summary = "Negative inversion uses scanner and print controls. It bypasses stock, grain and development."
    emit("summary", summary)
    ev = engine.meter(image)
    for idx, choice in enumerate(choices):
        progress((.83 if mode == "match" else .1) + (.17 if mode == "match" else .9)*idx/len(choices))
        rendered = engine.render(image, choice.settings, meter_ev=ev, max_size=800)
        emit("proof", (choice, bitmap(rendered)))
    emit("ready", None)


class Proof(QAbstractButton):
    """A real preview with its own aspect ratio, caption and keyboard focus."""

    def __init__(self, small=False):
        super().__init__()
        self.image = QImage()
        self.caption = ""
        self.setSizePolicy(QSizePolicy.Expanding, QSizePolicy.Expanding)
        self.setMinimumSize(110, 74 if small else 142)
        if small:
            self.setFixedHeight(102)
            self.setCursor(Qt.PointingHandCursor)
            self.setCheckable(True)
        else:
            self.setFocusPolicy(Qt.NoFocus)

    def load(self, image=None, text=""):
        self.image = image or QImage()
        self.caption = text
        self.setAccessibleName(text)
        self.update()

    def paintEvent(self, event):
        painter = QPainter(self)
        painter.setRenderHint(QPainter.Antialiasing)
        painter.setRenderHint(QPainter.SmoothPixmapTransform)
        active = self.isChecked() or self.hasFocus()
        color = GOLD if active else "#79726b" if self.underMouse() else "#333538"
        painter.setPen(QPen(QColor(color), 1.6 if active else 1))
        painter.setBrush(QColor("#111213"))
        painter.drawRoundedRect(self.rect().adjusted(1, 1, -1, -1), 8, 8)
        content = self.rect().adjusted(6, 6, -6, -24 if self.caption else -6)
        if not self.image.isNull():
            size = self.image.size().scaled(content.size(), Qt.KeepAspectRatio)
            dest = QRect(content.topLeft(), size)
            dest.moveCenter(content.center())
            painter.drawImage(dest, self.image)
        if self.caption:
            painter.setFont(font(12, 600))
            painter.setPen(QColor(GOLD if active else "#dcdbd7"))
            text = painter.fontMetrics().elidedText(self.caption, Qt.ElideRight, self.width()-12)
            rect = QRect(6, self.height()-24, self.width()-12, 19) if not self.image.isNull() else self.rect()
            painter.drawText(rect, Qt.AlignCenter, text)


class Pairs(QWidget):
    changed = Signal()

    def __init__(self, path):
        super().__init__()
        self.path = Path(path)
        layout = box(self, True, gap=10)
        hint = label("Pair a digital frame with a positive scan or print of the same scene. "
                     "Keep one separate scene for an independent check.", "dim")
        hint.setWordWrap(True)
        layout.addWidget(hint)
        row = box()
        row.addWidget(button("Use this frame", "image", self.current, style="rim"))
        row.addWidget(button("Add pairs", "images", self.multiple, style="rim"))
        row.addWidget(button("Add bracket", "layers", self.bracket, style="rim"))
        row.addStretch()
        row.addWidget(button("Remove", "minus", self.remove))
        layout.addLayout(row)
        self.table = QTableWidget(0, 5)
        self.table.setHorizontalHeaderLabels(["Digital source", "Film scan / print", "Film offset", "Chart", "Check"])
        self.table.setStyleSheet("""
            QTableWidget { background:#191a1c; border:1px solid #333538; border-radius:6px;
                           selection-background-color:#443526; gridline-color:#303234; }
            QHeaderView::section { background:#242628; color:#bdbdbd; padding:7px; border:0; }
            QDoubleSpinBox { background:#28292b; border:0; padding:4px; }
            QCheckBox::indicator { width:16px; height:16px; }
        """)
        self.table.setSelectionBehavior(QTableWidget.SelectRows)
        self.table.setEditTriggers(QTableWidget.NoEditTriggers)
        self.table.setSelectionMode(QTableWidget.SingleSelection)
        self.table.verticalHeader().hide()
        self.table.verticalHeader().setDefaultSectionSize(36)
        for i, width in enumerate([0, 0, 113, 70, 70]):
            if width:
                self.table.setColumnWidth(i, width)
            else:
                self.table.horizontalHeader().setSectionResizeMode(i, QHeaderView.Stretch)
        layout.addWidget(self.table, 2)
        self.auto = QCheckBox("Fit stock and controls automatically")
        self.auto.setChecked(True)
        self.auto.toggled.connect(self.changed)
        self.auto.setToolTip("Uncheck to fit a color response on top of your current development settings.")
        self.name = QLineEdit()
        self.name.setMaxLength(70)
        self.name.setPlaceholderText("Name your profile")
        row = box()
        row.addWidget(self.auto)
        row.addStretch()
        row.addWidget(label("Profile name", "dim"))
        row.addWidget(self.name, 1)
        layout.addLayout(row)
        self.report = QPlainTextEdit()
        self.report.setReadOnly(True)
        self.report.setMinimumHeight(100)
        self.report.setStyleSheet("background:#191a1c; border:1px solid #333538; border-radius:6px; padding:7px")
        self.clear_report()
        self.changed.connect(self.clear_report)
        layout.addWidget(self.report, 1)

    def clear_report(self):
        self.report.setPlainText(
            "Add pairs in filename order. For a bracket, set the film’s EV relative to the digital source.\n"
            "Chart requires automatic detection of a 6 × 4 target. Leave it off for ordinary photographs.\n"
            "Mark a separate pair as Check, or the final pair will be reserved automatically. "
            "One pair gives only an internal check."
        )

    def add(self, source, scan, ev=0.):
        row = self.table.rowCount()
        self.table.insertRow(row)
        for col, value in enumerate([source, scan]):
            item = QTableWidgetItem(Path(value).name)
            item.setData(Qt.UserRole, str(value))
            item.setToolTip(str(value))
            self.table.setItem(row, col, item)
        offset = QDoubleSpinBox()
        offset.setRange(-8, 8)
        offset.setSingleStep(.5)
        offset.setSuffix(" EV")
        offset.setValue(ev)
        offset.setAccessibleName(f"Pair {row+1} exposure offset")
        offset.valueChanged.connect(self.changed)
        self.table.setCellWidget(row, 2, offset)
        for col, text in [(3, "Require color chart"), (4, "Reserve for validation")]:
            check = QCheckBox()
            check.setToolTip(text)
            check.setAccessibleName(f"Pair {row+1} {text}")
            check.setStyleSheet("padding-left:24px")
            check.toggled.connect(self.changed)
            self.table.setCellWidget(row, col, check)
        self.table.selectRow(row)
        self.changed.emit()

    def current(self):
        scan, _ = QFileDialog.getOpenFileName(self, "Choose a film scan or print", "", PHOTOS)
        if scan:
            self.add(self.path, scan)

    def multiple(self):
        sources, _ = QFileDialog.getOpenFileNames(self, "Choose digital sources in order", "", PHOTOS)
        if sources:
            scans, _ = QFileDialog.getOpenFileNames(self, "Choose the corresponding film scans", "", PHOTOS)
            if len(sources) == len(scans):
                for source, scan in zip(sorted(sources), sorted(scans)):
                    self.add(source, scan)
            elif scans:
                self.report.setPlainText("Choose the same number of digital sources and film scans.")

    def bracket(self):
        scans, _ = QFileDialog.getOpenFileNames(self, "Choose bracketed scans for the current frame", "", PHOTOS)
        for i, scan in enumerate(sorted(scans)):
            self.add(self.path, scan, i-(len(scans)-1)*.5)

    def remove(self):
        row = self.table.currentRow()
        if row >= 0:
            self.table.removeRow(row)
            self.changed.emit()

    def pairs(self):
        t = self.table
        return [advisor_profile.Pair(t.item(i, 0).data(Qt.UserRole), t.item(i, 1).data(Qt.UserRole),
                                     t.cellWidget(i, 2).value(), t.cellWidget(i, 3).isChecked(),
                                     t.cellWidget(i, 4).isChecked()) for i in range(t.rowCount())]


class AdvisorDialog(QDialog):
    """On acceptance, apply settings and store a recipe if profile_name is set."""
    def __init__(self, parent, path, settings, mode="suggest"):
        super().__init__(parent)
        self.setWindowTitle("Development assistant")
        self.setAcceptDrops(True)
        available = self.screen().availableGeometry()
        self.resize(min(962, available.width()-40), min(710, available.height()-62))
        self.setMinimumSize(760, 558)
        self.path = Path(path)
        self.initial = self.settings = settings
        self.reference = None
        self.profile_name = ""
        self.result_profile = None
        self.matches, self.proofs = [], []
        self.worker = Lane(self.receive, "advisor")
        self.finished.connect(self.shutdown)
        layout = box(self, True, (20, 15, 20, 16), 10)
        top = box()
        top.addWidget(label("Development assistant", "title"))
        top.addStretch()
        self.tabs = Segments(["Suggestions", "Match reference", "Personal profile"])
        self.tabs.selected.connect(self.switch)
        top.addWidget(self.tabs)
        layout.addLayout(top)
        layout.addWidget(rule())
        self.stack = QStackedWidget()
        proofs = QWidget()
        proof_layout = box(proofs, True, gap=8)
        self.locks = {}
        self.match_bar = QWidget()
        details = box(self.match_bar, True, gap=6)
        row = box()
        row.addWidget(button("Choose reference", "folder-open", self.choose_target, style="rim"))
        self.filename = label("Drop a reference photograph here.", "dim")
        self.filename.setSizePolicy(QSizePolicy.Ignored, QSizePolicy.Preferred)
        row.addWidget(self.filename, 1)
        row.addWidget(label("CHECK TO LOCK", "kicker"))
        details.addLayout(row)
        options = QGridLayout()
        for idx, (key, title) in enumerate(advisor.LOCKS.items()):
            check = self.locks[key] = QCheckBox(title)
            hints = {"paper": "Keep paper, print mode, grade and print EV.",
                     "push": "Keep push / pull, bleach bypass and cross-processing."}
            check.setToolTip(hints.get(key, f"Keep {title.lower()} at the frame’s current setting."))
            if settings.invert and key in {"stock", "push", "grain", "halation"}:
                check.setChecked(True)
                check.setEnabled(False)
            check.toggled.connect(self.invalidate)
            options.addWidget(check, idx//6, idx%6)
        details.addLayout(options)
        proof_layout.addWidget(self.match_bar)
        self.summary = label("", "dim")
        self.summary.setWordWrap(True)
        proof_layout.addWidget(self.summary)
        previews = box()
        self.target_proof = Proof()
        self.result_proof = Proof()
        previews.addWidget(self.target_proof, 1)
        previews.addWidget(self.result_proof, 1)
        proof_layout.addLayout(previews, 1)
        buttons = box()
        self.cards = []
        for i in range(5):
            card = Proof(True)
            card.clicked.connect(lambda _, index=i: self.choose(index))
            self.cards.append(card)
            buttons.addWidget(card, 1)
        proof_layout.addLayout(buttons)
        self.detail = label()
        self.detail.setWordWrap(True)
        self.detail.setMinimumHeight(36)
        proof_layout.addWidget(self.detail)
        self.stack.addWidget(proofs)
        self.profile = Pairs(path)
        self.profile.changed.connect(self.invalidate)
        self.profile.name.textChanged.connect(self.refresh)
        self.stack.addWidget(self.profile)
        layout.addWidget(self.stack, 1)
        self.progress = QProgressBar()
        self.progress.setTextVisible(False)
        self.progress.setFixedHeight(4)
        layout.addWidget(self.progress)
        bottom = box()
        self.status = label("", "dim")
        self.status.setWordWrap(True)
        bottom.addWidget(self.status, 1)
        self.cancel = button("Close", action=self.reject)
        self.run = button("Find matches", action=self.start, style="rim")
        self.save = button("Save three", "bookmark", self.save_all, style="rim")
        self.apply = button("Use development", "check", self.finish, style="primary")
        for control in (self.cancel, self.run, self.save, self.apply):
            bottom.addWidget(control)
        layout.addLayout(bottom)
        self.apply.setDefault(True)
        self.switch(MODES.index(mode))

    def shutdown(self):
        self.worker.stop()
        self.worker.pool.shutdown(wait=False, cancel_futures=True)

    def switch(self, index):
        self.mode = MODES[index]
        self.tabs.select(index)
        self.stack.setCurrentIndex(int(index == 2))
        self.match_bar.setVisible(index == 1)
        self.target_proof.setVisible(index == 1)
        self.target_proof.load(text="Reference")
        self.save.setVisible(index == 1 and hasattr(self.parent(), "catalog"))
        self.run.setVisible(index != 0)
        self.run.setText("Fit profile" if index == 2 else "Find matches")
        self.apply.setText("Save and apply" if index == 2 else "Use development")
        self.invalidate()
        if index == 0 or (index == 1 and self.reference):
            self.start()

    def invalidate(self):
        self.worker.stop()
        self.busy = False
        self.result_profile = None
        self.matches.clear()
        self.proofs.clear()
        self.status.setText("")
        self.summary.setText("")
        self.detail.setText("")
        self.profile.clear_report()
        self.result_proof.load(text=self.path.name)
        for card in self.cards:
            card.hide()
        self.refresh()

    def refresh(self):
        is_profile = self.mode == "profile"
        self.progress.setVisible(self.busy)
        self.profile.setEnabled(not self.busy)
        self.run.setEnabled(not self.busy and bool(
            self.profile.table.rowCount() if is_profile else self.reference))
        self.save.setEnabled(not self.busy and len(self.matches) == 3)
        self.apply.setEnabled(not self.busy and bool(
            self.result_profile and self.profile.name.text().strip() if is_profile else self.matches))

    def choose_target(self):
        path, _ = QFileDialog.getOpenFileName(self, "Match a reference photograph", "", PHOTOS)
        if path:
            self.set_target(path)

    def set_target(self, path):
        self.reference = Path(path)
        self.filename.setText(self.reference.name)
        self.filename.setToolTip(str(self.reference))
        self.switch(1)

    def dragEnterEvent(self, event):
        if event.mimeData().hasUrls() and any(
            Path(u.toLocalFile()).suffix.lower() in imaging.EXTENSIONS for u in event.mimeData().urls()
        ):
            event.acceptProposedAction()

    def dropEvent(self, event):
        for url in event.mimeData().urls():
            path = Path(url.toLocalFile())
            if path.suffix.lower() in imaging.EXTENSIONS:
                self.set_target(path)
                event.acceptProposedAction()
                break

    def start(self):
        self.invalidate()
        self.busy = True
        self.progress.setValue(0)
        self.status.setText({"suggest": "Reading light and color…", "match": "Matching film and scanner…",
                             "profile": "Registering frames and fitting color…"}[self.mode])
        self.refresh()
        locked = tuple(key for key, control in self.locks.items() if control.isChecked())
        self.worker.submit(_work, self.path, self.initial, self.mode, self.reference, locked,
                           self.profile.pairs(), self.profile.auto.isChecked())

    def receive(self, message):
        ticket, topic, data = message
        if ticket != self.worker.ticket:
            return
        if topic == "progress":
            self.progress.setValue(data)
            return
        if topic == "reference":
            self.target_proof.load(data, "Reference")
        elif topic == "summary":
            self.summary.setText(data)
        elif topic == "proof":
            choice, image = data
            card = self.cards[len(self.matches)]
            self.matches.append(choice)
            self.proofs.append(image)
            card.load(image, choice.title if choice.confidence is None else
                      f"{choice.title}   ·   {choice.confidence:.0%}")
            card.show()
            if len(self.matches) == 1:
                self.choose(0)
        elif topic == "fit":
            self.result_profile = data
            self.settings = data.settings
            self.profile.report.setPlainText(data.summary + "\n" + data.report)
            self.status.setText(f"Base stock   ·   {STOCKS[self.settings.stock]}")
            self.busy = False
        elif topic == "ready":
            self.busy = False
            self.status.setText("Apply a proof to edit all its controls in the darkroom.")
        elif topic == "error":
            self.busy = False
            self.status.setText(str(data))
            self.matches.clear()
            for card in self.cards:
                card.hide()
        self.refresh()

    def choose(self, i):
        if i >= len(self.matches):
            return
        for k, card in enumerate(self.cards):
            card.setChecked(i == k)
        choice = self.matches[i]
        s = self.settings = choice.settings
        self.result_proof.load(self.proofs[i], "Inverted negative" if s.invert else STOCKS[s.stock])
        confidence = f"  ·  {choice.confidence:.0%} confidence" if choice.confidence is not None else ""
        output = s.print_mode if s.print_mode != "Standard" else "Paper" if s.paper else "Negative scan"
        if s.invert:
            self.detail.setText(f"{choice.reason}{confidence}\n{s.exposure:+.2f} EV  ·  {s.scanner}  ·  "
                                f"Print {s.print_ev:+.2f} EV  ·  Grade {s.grade:.2f}  ·  Diffusion {s.diffusion:.0%}")
            return
        self.detail.setText(f"{choice.reason}{confidence}\n"
                            f"{s.exposure:+.2f} EV  ·  Push {s.push:+.2f}  ·  {s.scanner}  ·  "
                            f"{output}  ·  Grain {s.grain:.0%}  ·  "
                            f"Halation {s.halation:.0%}  ·  Diffusion {s.diffusion:.0%}")

    def save_all(self):
        catalog = self.parent().catalog
        used = {name.casefold() for name in catalog.recipes()}
        for i, choice in enumerate(self.matches):
            base = f"{self.reference.stem[:35]} · Match {i+1}"
            name = base
            n = 1
            while name.casefold() in used:
                n += 1
                name = f"{base} ({n})"
            used.add(name.casefold())
            catalog.save(name, choice.settings)
        self.status.setText("Three recipes saved. Choose Recipes in the darkroom to edit one.")
        self.save.setEnabled(False)

    def finish(self):
        if self.mode == "profile":
            name = self.profile.name.text().strip()
            catalog = getattr(self.parent(), "catalog", None)
            if catalog and name.casefold() in {x.casefold() for x in catalog.recipes()}:
                self.status.setText("A recipe already uses this name. Choose a different name.")
                return
            self.profile_name = name
        self.accept()
