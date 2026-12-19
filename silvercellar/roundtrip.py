"""Isolated external editor session and reversible host TIFF publication."""
from dataclasses import dataclass, replace
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import tempfile

from PySide6.QtCore import Qt
from PySide6.QtWidgets import QMessageBox, QProgressDialog

from .model import Settings
from .window import Window
from .workers import Interrupted, Lane, export_job


def digest(path):
    with Path(path).open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def check_tiff(path):
    import tifffile

    if path.suffix.lower() not in (".tif", ".tiff"):
        raise ValueError("Send a new 16-bit RGB TIFF copy from your editor.")
    with tifffile.TiffFile(path) as tif:
        page = tif.pages[0]
        if (len(tif.pages) != 1 or page.subifds or 37724 in page.tags or
                page.photometric != 2 or page.samplesperpixel != 3 or
                page.dtype.name != "uint16"):
            raise ValueError("Use a flattened 16-bit RGB TIFF without layers, extra channels or thumbnails.")


def new_file(stage, target):
    # A racing writer must never lose their output. Windows rename is exclusive.
    if os.name == "nt":
        os.rename(stage, target)
    else:
        os.link(stage, target)


def local_file(path):
    if path.is_symlink() or path.is_junction():
        raise ValueError(f"Use a local file, without a link or junction.\n{path}")
    return path


@dataclass(frozen=True)
class Session:
    host: Path
    source: Path
    target: Path
    initial: str
    original: str
    settings: Settings

    @property
    def inplace(self):
        return self.host == self.target

    @property
    def archive(self):
        return local_file(self.target.with_name(self.target.name + ".silvercellar"))

    @classmethod
    def begin(cls, name, destination=None):
        host = local_file(Path(name).absolute()).resolve(strict=True)
        check_tiff(host)
        if destination == "--editor-copy":
            target = host
        else:
            target = (local_file(Path(destination).absolute()).resolve()
                      if destination else host.with_name(host.stem + " - Silvercellar.tif"))
            if target.suffix.lower() not in (".tif", ".tiff") or not target.parent.is_dir():
                raise ValueError("Choose a new TIFF name in an existing folder.")
            if target.exists() or target == host:
                raise FileExistsError(f"Choose an unused output filename.\n{target}")
        initial = digest(host)
        session = cls(host, host, target, initial, initial, Settings.new())
        if session.inplace:
            metadata = local_file(session.archive / f"edit-{initial}.json")
            if metadata.exists():
                recipe = json.loads(metadata.read_text(encoding="utf-8"))
                source_id = recipe["source_sha256"]
                if (recipe["version"] != 1 or recipe["output_sha256"] != initial or
                        not re.fullmatch("[a-f0-9]{64}", source_id)):
                    raise ValueError("The stored development record is invalid.")
                source = local_file(session.archive / f"input-{source_id}.tif")
                if digest(source) != source_id:
                    raise ValueError("The archived source TIFF has been modified.")
                check_tiff(source)
                settings = Settings.load(json.dumps(recipe["settings"]))
                # A sidecar received from someone else cannot direct file reads.
                settings = replace(settings, depth_map="", double_path="")
                session = replace(session, source=source, original=source_id, settings=settings)
        return session

    def verify(self):
        if digest(local_file(self.host)) != self.initial or (
            self.source != self.host and digest(local_file(self.source)) != self.original
        ):
            raise ValueError("The input changed while you were editing. Reopen it in your host.")
        if not self.inplace and self.target.exists():
            raise FileExistsError(f"Another file has appeared at the return path.\n{self.target}")

    def publish(self, emit, stop, settings):
        """Stage the render, recipe and input independently, publish the TIFF last."""
        self.verify()
        with tempfile.TemporaryDirectory(prefix=".sc-", dir=self.target.parent) as folder:
            stage = Path(folder)
            job = dict(path=str(self.source), edits=settings.dump(), kind="tiff16",
                       dest=folder, strip=True)

            def progress(topic, data):
                if topic == "progress":
                    emit(topic, data[0] * .9)

            outcome, output = export_job(progress, stop, job, stop)
            if outcome != "done" or stop.is_set():
                raise Interrupted()
            check_tiff(Path(output))
            result = digest(output)
            self.archive.mkdir(exist_ok=True)
            backup = local_file(self.archive / f"input-{self.original}.tif")
            if not backup.exists():
                copy = stage / "original.tif"
                shutil.copyfile(self.source, copy)
                if digest(copy) != self.original:
                    raise ValueError("The copy did not match the input TIFF.")
                new_file(copy, backup)
            elif digest(backup) != self.original:
                raise ValueError("The archived source TIFF has been modified.")
            emit("progress", .97)
            # Do not persist absolute paths to other, possibly private photos.
            payload = replace(settings, depth_map="", double_path="")
            record = dict(version=1, source_sha256=self.original, output_sha256=result,
                          settings=json.loads(payload.dump()), relink=[
                              key for key in ("depth_map", "double_path") if getattr(settings, key)])
            recipe = stage / "recipe.json"
            recipe.write_text(json.dumps(record, indent=2), encoding="utf-8")
            metadata = local_file(self.archive / f"edit-{result}.json")
            self.verify()
            if stop.is_set():
                raise Interrupted()
            os.replace(recipe, metadata)
            if self.inplace:
                os.replace(output, self.host)
            else:
                new_file(output, self.target)
        emit("returned", str(self.target))


class Editor(Window):
    """Full darkroom UI, isolated catalog and a single, explicit return target."""

    def __init__(self, root, session):
        self.session = session
        self.returned = False
        self.busy = None
        super().__init__(root, [session.source])
        self.sender_lane = Lane(self.feedback, "return-to-host")
        self.setWindowTitle("Silvercellar   ·   " + session.host.name)
        self.setAcceptDrops(False)
        self.export.setText(" Return to host")
        tip = f"Return a 16-bit TIFF  ·  Ctrl+E\n{session.target}"
        self.export.setAccessibleName("Return to host")
        self.export.setToolTip(tip)
        self.open_button.hide()
        self.folder.hide()
        self.jobs.hide()
        self.filename.setText(session.host.name + "   ·   External editor")
        if session.source != session.host:
            self.hint.setText("Restored the original and edits. Relink any depth map or double exposure.")

    def restore(self, paths):
        self.select(self.catalog.add(paths[0], self.session.settings), True)

    def resizeEvent(self, event):
        super().resizeEvent(event)
        self.folder.hide()

    def open_files(self):
        pass

    def open_folder(self):
        pass

    def paste(self, mime=None):
        pass

    def remove_frame(self):
        if len(self.catalog.frames()) > 1:
            super().remove_frame()

    def export_dialog(self):
        if self.busy:
            return
        if Path(self.path) != self.session.source:
            QMessageBox.warning(self, "Return to host", "Select the host photograph first.")
            return
        if self.session.inplace:
            answer = QMessageBox.question(
                self, "Return the editor copy?",
                f"Replace this external editor TIFF?\n\n{self.session.target}\n\n"
                "Continue only if your host created a separate copy. Silvercellar will "
                "keep the unedited TIFF and recipe in the adjacent .silvercellar folder.",
                QMessageBox.Yes | QMessageBox.No, QMessageBox.No)
            if answer != QMessageBox.Yes:
                return
        self.render.stop()
        self.thumbnails.stop()
        self.debounce.stop()
        self.busy = QProgressDialog("Developing 16-bit TIFF…", "", 0, 100, self)
        self.busy.setCancelButton(None)
        self.busy.setWindowTitle("Return to host")
        self.busy.setWindowModality(Qt.WindowModal)
        self.busy.setWindowFlag(Qt.WindowCloseButtonHint, False)
        self.busy.setMinimumDuration(0)
        self.busy.setValue(0)
        self.sender_lane.submit(self.session.publish, self.settings)

    def feedback(self, event):
        _, topic, data = event
        if topic == "progress":
            self.busy.setValue(int(data * 100))
            return
        dialog, self.busy = self.busy, None
        dialog.close()
        dialog.deleteLater()
        if topic == "returned":
            self.returned = True
            self.close()
        else:
            QMessageBox.warning(self, "Return to host", data)

    def closeEvent(self, event):
        if self.busy:
            event.ignore()
            return
        self.sender_lane.close()
        super().closeEvent(event)


def run(qt, args):
    try:
        session = Session.begin(*args)
        with tempfile.TemporaryDirectory(prefix="Silvercellar-") as folder:
            editor = Editor(Path(folder), session)
            editor.showMaximized()
            qt.exec()
            return 0 if editor.returned else 1
    except Exception as exc:
        QMessageBox.warning(None, "Silvercellar   ·   External editor", str(exc))
        return 2

