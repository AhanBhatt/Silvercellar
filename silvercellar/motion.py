"""Motion workspace. All demux, seek, rendering and mux work runs off the GUI thread."""

from bisect import bisect_right
from dataclasses import replace
from pathlib import Path
import json
import threading
import time

from PySide6.QtCore import Qt, QTimer, QPointF, QStandardPaths, QSaveFile, QIODevice
from PySide6.QtGui import QPainter, QColor, QPen, QImage, QPolygonF
from PySide6.QtWidgets import (
    QDialog,
    QFileDialog,
    QWidget,
    QComboBox,
    QScrollArea,
    QCheckBox,
    QProgressBar,
    QSizePolicy,
)
from .theme import box, label, button, icon, rule, Track, StockPicker, GOLD
from . import motion_films
from .workers import bitmap, Lane, Interrupted
from .motion_color import CURVES, REC709, PQ, HLG, develop
from . import video

ADJUSTMENTS = [
    ("exposure", "Exposure", -5, 5, 0),
    ("wb", "White balance", -1, 1, 0),
    ("push", "Push / pull", -3, 3, 0),
    ("halation", "Halation", 0, 3, 1),
    ("grain", "Grain", 0, 3, 1),
    ("contrast", "Scan contrast", 0.4, 1.8, 1),
    ("balance", "Print balance", -1, 1, 0),
]
VIDEO_FILTER = (
    "Video or motion project ("
    + " ".join("*" + ext for ext in video.INPUTS)
    + " *.scmotion)"
)


def clock(seconds):
    n = round(seconds * 1000)
    return f"{n//60000:02}:{n//1000%60:02}.{n%1000:03}"


def _movie(emit, stop, clip, line, index, original):
    start = None
    frames = clip.frames(index)
    try:
        for n, frame in enumerate(frames, index):
            if stop.is_set():
                return
            t = clip.seconds(n) - clip.seconds(index)
            if start and t < time.perf_counter() - start - 0.065 and n + 1 < len(clip):
                continue
            scene = video._decode(frame, clip.curve, 800)
            view = (
                scene
                if original
                else develop(scene, line.at(n), n, clip.exposure(n, line), preview=800)
            )
            image = bitmap(view)
            if start is None:
                start = time.perf_counter()
            if stop.wait(max(0, start + t - time.perf_counter())):
                return
            emit("frame", (n, image))
    finally:
        frames.close()
    emit("end", None)


def _index(emit, stop, path, curve):
    def cancel():
        if stop.is_set():
            raise Interrupted()

    clip = video.analyze(path, curve, lambda a, b: emit("progress", (a, b)), cancel)
    emit("clip", clip)


def _export(emit, stop, clip, line, target, pause):
    def cancel():
        if stop.is_set() or pause.is_set():
            raise Interrupted()

    try:
        result = video.export(
            clip, line, target, lambda a, b: emit("progress", (a, b)), cancel
        )
        emit("saved", result)
    except Interrupted:
        emit("paused", None)


class Screen(QWidget):
    def __init__(self):
        super().__init__()
        self.image = QImage()
        self.setMinimumSize(320, 180)
        self.setSizePolicy(QSizePolicy.Expanding, QSizePolicy.Expanding)

    def paintEvent(self, event):
        p = QPainter(self)
        p.fillRect(self.rect(), QColor("#101113"))
        if self.image.isNull():
            p.setPen(QColor("#aaa9a8"))
            p.drawText(self.rect(), Qt.AlignCenter, "Drop a video here or open a clip")
            return
        p.setRenderHint(QPainter.SmoothPixmapTransform)
        size = self.image.size().scaled(self.size(), Qt.KeepAspectRatio)
        rect = self.rect()
        rect.setSize(size)
        rect.moveCenter(self.rect().center())
        p.drawImage(rect, self.image)


class Ruler(Track):
    cuts = ()
    keys = ()

    def __init__(self):
        super().__init__(0, 1, 0)
        self.setFixedHeight(36)
        self.setAccessibleName("Timeline")
        self.setSingleStep(1)

    def paintEvent(self, e):
        super().paintEvent(e)
        p = QPainter(self)
        p.setRenderHint(QPainter.Antialiasing)
        for n in self.cuts:
            x = 7 + (self.width() - 14) * n / self.maximum()
            p.setPen(QPen(QColor("#989493"), 1))
            p.drawLine(QPointF(x, 23), QPointF(x, 31))
        p.setBrush(QColor(GOLD))
        p.setPen(Qt.NoPen)
        for n in self.keys:
            x = 7 + (self.width() - 14) * n / self.maximum()
            p.drawPolygon(
                QPolygonF(
                    [QPointF(x, 0), QPointF(x + 4, 4), QPointF(x, 8), QPointF(x - 4, 4)]
                )
            )


class MotionDialog(QDialog):
    def __init__(self, parent=None, settings=None, path=None):
        super().__init__(parent)
        self.setWindowTitle("Motion  ·  Silvercellar")
        self.setWindowFlag(Qt.WindowMaximizeButtonHint)
        self.resize(1170, 788)
        self.setAcceptDrops(True)
        self.clip = None
        self.initial_grade = motion_films.motion_grade(settings) if settings else None
        self.line = video.Timeline(self.initial_grade or motion_films.initial())
        self.number = 0
        self.block = False
        self.playing = False
        self.task = ""
        self.next_export = None
        self.pause = threading.Event()
        self.lane = Lane(self.receive, "motion")
        self.timer = QTimer(self, interval=65, singleShot=True)
        self.timer.timeout.connect(self.preview)
        self.checkpoint = (
            Path(QStandardPaths.writableLocation(QStandardPaths.AppLocalDataLocation))
            / "motion-export.json"
        )
        shell = box(self, True, gap=0)
        top = QWidget()
        top.setObjectName("header")
        row = box(top, margin=(18, 11, 16, 11), gap=12)
        row.addWidget(label("Motion", "title"))
        self.title = label("", "dim")
        self.title.setSizePolicy(QSizePolicy.Ignored, QSizePolicy.Preferred)
        row.addWidget(self.title, 1)
        self.open_btn = button("Open clip", "folder-open", self.choose, style="rim")
        self.project_btn = button("Save project", "save", self.save_project)
        self.resume_btn = button("Resume", "play", self.resume, style="rim")
        self.export_btn = button(
            "Export video", "download", self.save_movie, style="primary"
        )
        self.stop_btn = button("Pause", "pause", self.stop, style="rim")
        for item in (
            self.open_btn,
            self.project_btn,
            self.resume_btn,
            self.export_btn,
            self.stop_btn,
        ):
            item.setAutoDefault(False)
            row.addWidget(item)
        shell.addWidget(top)
        body = box(gap=0)
        shell.addLayout(body, 1)
        left = box(vertical=True, gap=0)
        body.addLayout(left, 1)
        self.screen = Screen()
        left.addWidget(self.screen, 1)
        self.transport = QWidget()
        self.transport.setObjectName("strip")
        bottom = box(self.transport, True, margin=(18, 8, 18, 14))
        self.ruler = Ruler()
        self.ruler.valueChanged.connect(self.seek)
        bottom.addWidget(self.ruler)
        controls = box(gap=4)
        self.play_btn = button(
            "", "play", self.toggle_play, "Play muted preview  ·  Space"
        )
        self.time = label("", "number")
        self.time.setMinimumWidth(166)
        self.original = button("Original", "eye", self.preview, toggle=True)
        self.key_btn = button("Add key", "plus", self.toggle_key, style="rim")
        for item in [
            button("", "chevron-left", lambda: self.jump(False), "Previous shot"),
            self.play_btn,
            button("", "chevron-right", lambda: self.jump(True), "Next shot"),
            self.time,
        ]:
            controls.addWidget(item)
        controls.addStretch()
        controls.addWidget(self.original)
        controls.addWidget(self.key_btn)
        bottom.addLayout(controls)
        details = box()
        self.shot = label("", "dim")
        self.key_info = label("", "dim")
        details.addWidget(self.shot)
        details.addStretch()
        details.addWidget(self.key_info)
        bottom.addLayout(details)
        left.addWidget(self.transport)
        self.panel = QScrollArea()
        self.panel.setWidgetResizable(True)
        self.panel.setHorizontalScrollBarPolicy(Qt.ScrollBarAlwaysOff)
        self.panel.setFixedWidth(303)
        inner = QWidget()
        inner.setObjectName("rail")
        self.panel.setWidget(inner)
        rail = box(inner, True, margin=(17, 16, 17, 20), gap=8)
        body.addWidget(self.panel)

        def combo(caption, options, action):
            rail.addWidget(label(caption, "kicker"))
            menu = QComboBox()
            menu.addItems(options)
            menu.currentIndexChanged.connect(action)
            menu.setAccessibleName(caption)
            rail.addWidget(menu)
            return menu

        self.stock = StockPicker(films=motion_films)
        rail.addWidget(self.stock)
        self.stock.picked.connect(lambda value: self.edit(**motion_films.grade(value)))
        self.stock.originalPicked.connect(self.show_original)
        self.original.toggled.connect(self.sync)
        self.curve = combo(
            "INPUT", ("Auto · use clip metadata",) + CURVES, self.input_changed
        )
        self.meter = combo("EXPOSURE METER", video.METERING, self.update_options)
        rail.addWidget(rule())
        self.tracks = {}
        for field, caption, lo, hi, default in ADJUSTMENTS:
            line = box()
            track = Track(lo, hi, default)
            track.setAccessibleName(caption)
            value = label("", "number")
            line.addWidget(label(caption))
            line.addStretch()
            line.addWidget(value)
            self.tracks[field] = track, value
            track.valueChanged.connect(lambda v, f=field: self.edit(**{f: v / 100}))
            rail.addLayout(line)
            rail.addWidget(track)
        self.paper = QCheckBox("Simulate paper print")
        self.paper.toggled.connect(lambda state: self.edit(paper=state))
        rail.addWidget(self.paper)
        rail.addWidget(rule())
        self.codec = combo("ENCODER", video.CODECS, self.update_options)
        self.codec.setToolTip(
            "NVIDIA options use hardware encoding when supported. "
            "The first three encoders run on the CPU."
        )
        self.output = combo(
            "OUTPUT", tuple(CURVES[i] for i in (REC709, PQ, HLG)), self.update_options
        )
        self.fps = combo("OUTPUT FPS", (), self.update_options)
        self.fps.setToolTip(
            "Source keeps the clip’s original timing. Lower frame rates sample "
            "fewer images without changing playback speed or sound."
        )
        self.audio = QCheckBox("Include source audio")
        self.audio.setChecked(True)
        self.audio.toggled.connect(self.update_options)
        rail.addWidget(self.audio)
        rail.addStretch()
        footer = box(margin=(18, 10, 18, 10))
        self.status = label(
            "Preview is silent. Export includes source audio when available.", "dim"
        )
        self.status.setWordWrap(True)
        self.progress = QProgressBar()
        self.progress.setTextVisible(False)
        self.progress.setFixedWidth(180)
        footer.addWidget(self.status, 1)
        footer.addWidget(self.progress)
        shell.addLayout(footer)
        self.set_task("")
        if path:
            QTimer.singleShot(0, lambda: self.open_path(path))

    def set_task(self, task):
        self.task = task
        loaded = self.clip is not None and not task
        self.panel.setEnabled(loaded)
        self.transport.setEnabled(loaded)
        self.open_btn.setEnabled(not task)
        self.resume_btn.setVisible(self.checkpoint.is_file() and not task)
        self.project_btn.setEnabled(loaded)
        self.export_btn.setEnabled(loaded)
        self.progress.setVisible(bool(task))
        self.progress.setRange(0, 0)
        self.stop_btn.setVisible(bool(task))
        self.stop_btn.setText("Pause export" if task == "export" else "Cancel")
        self.started = time.perf_counter()

    def choose(self):
        path, _ = QFileDialog.getOpenFileName(
            self, "Open footage or project", "", VIDEO_FILTER
        )
        if path:
            self.open_path(path)

    def open_path(self, path, resume=False):
        if self.task:
            return
        self.pause_playback()
        self.number = 0
        self.next_export = None
        try:
            path = video.local_path(path)
            if path.suffix.lower() == ".scmotion" or resume:
                project = json.loads(path.read_text(encoding="utf-8"))
                line = video.Timeline.deserialize(project["timeline"])
                number = int(project["frame"])
                path = video.local_path(project["path"])
                if resume:
                    self.next_export = (video.local_path(project["destination"]), project["digest"])
                self.line, self.number = line, number
            else:
                self.line = video.Timeline(self.initial_grade or motion_films.initial())
            self.original.setChecked(False)
            self.index(path)
        except Exception as e:
            self.status.setText(str(e))

    def index(self, path):
        self.clip = None
        self.timer.stop()
        self.screen.image = QImage()
        self.screen.update()
        self.title.setText(path.name[:48])
        self.set_task("index")
        self.status.setText("Reading frames and detecting shots…")
        self.lane.submit(_index, path, self.line.input_curve)

    def input_changed(self, i):
        if self.block or not self.clip:
            return
        self.pause_playback()
        self.line = replace(self.line, input_curve=i - 1)
        self.index(self.clip.path)

    def update_options(self, *_):
        if self.block:
            return
        self.pause_playback()
        if self.output.currentIndex() and self.codec.currentIndex() in video.EIGHT_BIT:
            self.block = True
            if self.sender() == self.codec:
                self.output.setCurrentIndex(0)
            else:
                self.codec.setCurrentIndex(self.codec.currentIndex() + 1)
            self.block = False
        self.line = replace(
            self.line,
            codec=self.codec.currentIndex(),
            meter=self.meter.currentIndex(),
            audio=self.audio.isChecked(),
            output_curve=(REC709, PQ, HLG)[self.output.currentIndex()],
            output_fps=self.fps.currentData(),
        )
        self.sync()
        self.timer.start()

    def show_original(self):
        if not self.original.isChecked():
            self.original.click()

    def edit(self, **changes):
        if self.block or not self.clip:
            return
        self.pause_playback()
        self.original.setChecked(False)
        if self.line.keys:
            self.line = self.line.key(
                self.number, replace(self.line.at(self.number), **changes)
            )
        else:
            self.line = replace(self.line, base=replace(self.line.base, **changes))
        self.sync()
        self.timer.start()

    def toggle_key(self):
        if not self.clip:
            return
        self.pause_playback()
        enabled = self.number in dict(self.line.keys)
        self.line = self.line.key(
            self.number, None if enabled else self.line.at(self.number)
        )
        self.sync()
        self.preview()

    def sync(self):
        if not self.clip:
            return
        self.block = True
        try:
            n = self.number
            s = self.line.at(n)
            self.ruler.keys = tuple(i for i, _ in self.line.keys)
            self.ruler.cuts = self.clip.cuts
            self.ruler.setValue(n)
            self.ruler.update()
            self.stock.stock = None if self.original.isChecked() else motion_films.selected(s)
            self.stock.update()
            self.curve.setCurrentIndex(self.line.input_curve + 1)
            self.codec.setCurrentIndex(self.line.codec)
            self.output.setCurrentIndex((REC709, PQ, HLG).index(self.line.output_curve))
            self.audio.setChecked(self.line.audio)
            self.audio.setEnabled(bool(self.clip.audio))
            self.meter.setCurrentIndex(self.line.meter)
            self.paper.setChecked(s.paper)
            for field, (track, label_value) in self.tracks.items():
                v = getattr(s, field)
                track.setValue(round(v * 100))
                label_value.setText(f"{v:+.2f}")
            self.time.setText(
                f"{clock(self.clip.seconds(n))}   ·   {n+1} / {len(self.clip)}"
            )
            self.key_btn.setText("Remove key" if n in self.ruler.keys else "Add key")
            self.key_btn.setIcon(icon("minus" if n in self.ruler.keys else "plus"))
            self.shot.setText(
                f"Shot {bisect_right(self.clip.cuts,n)} of {len(self.clip.cuts)}   ·   Meter {self.clip.exposure(n,self.line):+.2f} EV"
            )
            self.key_info.setText(
                f"{len(self.line.keys)} keys  ·  Auto-key on"
                if self.line.keys
                else "Edits apply to the whole clip"
            )
        finally:
            self.block = False

    def jump(self, forward):
        possible = (
            [n for n in self.clip.cuts if n > self.number]
            if forward
            else [n for n in self.clip.cuts if n < self.number]
        )
        if possible:
            self.seek(possible[0 if forward else -1])

    def seek(self, n):
        if self.block or not self.clip or self.task:
            return
        self.pause_playback()
        self.lane.stop()
        self.number = min(len(self.clip) - 1, max(0, n))
        self.sync()
        self.timer.start(25)

    def preview(self):
        if not self.clip or self.task:
            return
        self.pause_playback()

        def sample(emit, stop, clip, line, n, original):
            emit("frame", (n, bitmap(clip.sample(n, line, original=original))))

        self.lane.submit(
            sample, self.clip, self.line, self.number, self.original.isChecked()
        )

    def pause_playback(self):
        if self.playing:
            self.lane.stop()
            self.play_btn.setIcon(icon("play"))
            self.playing = False

    def toggle_play(self):
        if not self.clip or self.task:
            return
        if self.playing:
            self.pause_playback()
            return
        self.timer.stop()
        self.playing = True
        self.play_btn.setIcon(icon("pause"))
        n = 0 if self.number == len(self.clip) - 1 else self.number
        self.lane.submit(_movie, self.clip, self.line, n, self.original.isChecked())

    def record(self, path, destination=None):
        data = dict(
            path=str(self.clip.path),
            digest=self.clip.digest,
            frame=self.number,
            timeline=self.line.serialize(),
            destination=str(destination or ""),
        )
        path.parent.mkdir(parents=True, exist_ok=True)
        f = QSaveFile(str(path))
        payload = json.dumps(data, indent=2).encode("utf-8")
        if (
            not f.open(QIODevice.WriteOnly)
            or f.write(payload) != len(payload)
            or not f.commit()
        ):
            raise OSError(f.errorString())

    def save_project(self):
        self.pause_playback()
        path, _ = QFileDialog.getSaveFileName(
            self,
            "Save motion project",
            str(self.clip.path.with_suffix(".scmotion")),
            "Silvercellar motion (*.scmotion)",
        )
        if path:
            try:
                target = Path(path).with_suffix(".scmotion")
                self.record(target)
                self.status.setText(f"Saved {target.name}")
            except OSError as e:
                self.status.setText(str(e))

    def resume(self):
        self.open_path(self.checkpoint, True)

    def save_movie(self):
        self.pause_playback()
        ext = self.line.extension
        path, _ = QFileDialog.getSaveFileName(
            self,
            "Export video",
            str(self.clip.path.with_name(self.clip.path.stem + " - Developed" + ext)),
            f"Developed video (*{ext})",
        )
        if path:
            self.start_job(Path(path).with_suffix(ext))

    def start_job(self, target):
        try:
            self.record(self.checkpoint, target)
        except OSError as e:
            self.status.setText(str(e))
            return
        self.timer.stop()
        self.pause.clear()
        self.set_task("export")
        self.status.setText("Verifying source and checkpoints…")
        self.lane.submit(_export, self.clip, self.line, target, self.pause)

    def stop(self):
        if self.task == "export":
            self.pause.set()
            self.status.setText("Pausing at a safe point…")
        elif self.task == "index":
            self.lane.stop()
            self.set_task("")
            self.status.setText("Indexing cancelled.")

    def receive(self, message):
        ticket, topic, value = message
        if ticket != self.lane.ticket:
            return
        if topic == "clip":
            try:
                video.validate_rate(self.line.output_fps, value)
            except ValueError as exc:
                self.next_export = None
                self.set_task("")
                self.status.setText(str(exc))
                return
            self.clip = value
            self.set_task("")
            self.block = True
            self.ruler.setRange(0, max(1, len(value) - 1))
            self.fps.clear()
            self.fps.addItem(f"Source · {round(value.source_fps, 3):g} fps", 0)
            for rate in video.OUTPUT_RATES:
                if rate < value.source_fps or rate == self.line.output_fps:
                    self.fps.addItem(f"{round(rate, 3):g} fps", rate)
                    if rate == self.line.output_fps:
                        self.fps.setCurrentIndex(self.fps.count() - 1)
            self.block = False
            self.title.setText(
                f"{value.path.name[:26]}  ·  {value.size[0]} × {value.size[1]}  ·  {round(value.source_fps, 3):g} fps"
            )
            self.status.setText(
                f"{CURVES[value.curve]}    ·    {clock(value.seconds(len(value)))}    ·    {value.audio.upper() or 'No audio'}    ·    Silent preview"
            )
            self.number = min(len(value) - 1, max(0, self.number))
            self.sync()
            if self.next_export:
                target, digest = self.next_export
                self.next_export = None
                if digest == value.digest:
                    self.start_job(target)
                    return
                self.status.setText("Clip changed. Re-export to create a new job.")
            self.preview()
        elif topic == "frame":
            self.number, self.screen.image = value
            self.sync()
            self.screen.update()
        elif topic == "progress":
            n, total = value
            self.progress.setRange(0, total)
            self.progress.setValue(n)
            if total:
                eta = (
                    (time.perf_counter() - self.started) * max(0, total - n) / max(n, 1)
                )
                verb = "Developing" if self.task == "export" else "Indexing"
                self.status.setText(
                    f"{verb}   ·   {n} / {total}   ·   {eta:.0f} s remaining"
                )
        elif topic == "end":
            self.pause_playback()
        elif topic == "saved":
            try:
                self.checkpoint.unlink(missing_ok=True)
            except OSError:
                pass
            self.set_task("")
            self.status.setText(f"Saved {value}")
        elif topic == "paused":
            self.set_task("")
            self.status.setText(
                "Paused. Resume to continue from the last complete checkpoint."
            )
        elif topic == "error":
            self.pause_playback()
            self.set_task("")
            self.status.setText(value[:250])

    def keyPressEvent(self, event):
        if event.key() == Qt.Key_Space:
            self.toggle_play()
        elif event.key() in (Qt.Key_Left, Qt.Key_Right):
            self.seek(self.number + (1 if event.key() == Qt.Key_Right else -1))
        else:
            super().keyPressEvent(event)

    def dragEnterEvent(self, event):
        if event.mimeData().hasUrls() and not self.task:
            event.acceptProposedAction()

    def dropEvent(self, event):
        if event.mimeData().hasUrls():
            path = event.mimeData().urls()[0].toLocalFile()
            if path:
                self.open_path(path)

    def done(self, code):
        self.timer.stop()
        self.lane.close()
        super().done(code)
