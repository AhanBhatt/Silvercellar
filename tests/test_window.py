"""Exercise the real Qt application with a disposable catalog and original files."""
from pathlib import Path
import shutil
import time
import pytest
from PySide6.QtCore import Qt, QMimeData, QUrl, QPoint
from PySide6.QtGui import QColor, QImage, QPainter
from PySide6.QtTest import QTest
from PySide6.QtWidgets import QDialog, QLabel, QMenu, QMessageBox
from silvercellar.__main__ import app
from silvercellar.window import Window, DEMOS
from silvercellar.exports import ExportDialog
from silvercellar.model import Settings
from silvercellar.stocks import CATALOG, DEFAULT_STOCK, HANSAPLATZ_STOCK
from silvercellar.film_guide import GUIDE
from silvercellar.theme import FilmLibrary

@pytest.fixture(scope="module")
def qt():
    return app()

def wait(qt, condition, timeout=60):
    end=time.monotonic()+timeout
    while time.monotonic()<end:
        qt.processEvents()
        if condition():
            return
        time.sleep(.01)
    raise AssertionError("Timed out waiting for Qt worker")

@pytest.fixture()
def window(qt,tmp_path):
    w=Window(tmp_path/"catalog")
    w.setAttribute(Qt.WA_DontShowOnScreen)
    w.queue.setAttribute(Qt.WA_DontShowOnScreen)
    w.resize(1280,768)
    w.show()
    try:
        yield w
    finally:
        w.close()
        qt.processEvents()

def test_film_picker_and_guides(window, qt, monkeypatch):
    dialogs = []
    original_open = QDialog.open

    def hidden_open(dialog):
        dialog.setAttribute(Qt.WA_DontShowOnScreen)
        dialogs.append(dialog)
        original_open(dialog)

    def check_guide(button):
        QTest.mouseClick(button.info, Qt.LeftButton)
        guide = dialogs.pop()
        film = CATALOG[button.stock]
        assert {film.name, *GUIDE[film.key]} <= {w.text() for w in guide.findChildren(QLabel)}
        guide.reject()

    monkeypatch.setattr(QDialog, "open", hidden_open)
    picker = window.rail.picker
    assert Path(window.path) == DEMOS[0]
    assert window.settings.stock == picker.stock == HANSAPLATZ_STOCK == 1
    seed = window.settings.seed
    check_guide(picker)
    picker.click()
    library = dialogs.pop()
    assert isinstance(library, FilmLibrary)
    qt.processEvents()
    original, *cards = library.cards
    assert original.text() == "Original" and not original.recommended and original.info.isHidden()
    assert original.height() == cards[0].height() and abs(original.width()-cards[0].width()) <= 1
    assert [CATALOG[c.stock].name for c in cards if c.recommended] == ["Aura 640T", "Chrome 640T", "Arc 640T", "Disposable"]
    assert all(c.recommended for c in cards[:4])
    assert sorted(c.stock for c in cards) == list(range(len(CATALOG)))
    assert [c.stock for c in cards[4:]] == sorted(c.stock for c in cards[4:])
    assert [c.stock for c in cards if c.isChecked()] == [HANSAPLATZ_STOCK]
    for card in cards:
        check_guide(card)
    assert window.settings.stock == HANSAPLATZ_STOCK and library.isVisible()
    for query in ("Aura 640T", "Equinox 640T", "Ember 640T", "amber"):
        library.search.setText(query)
        assert [c for c in library.cards if c.isVisible()] == [cards[0]]
    library.search.setText("Portrait 400")
    assert [c.stock for c in cards if c.isVisible()] == [4]
    library.search.setText("missing film")
    QTest.keyClick(library.search, Qt.Key_Return)
    assert library.empty.isVisible() and window.settings.stock == HANSAPLATZ_STOCK
    library.search.setText("DISPOSABLE")
    assert [c for c in cards if c.isVisible()] == [cards[3]]
    cards[3].click()
    assert window.settings.stock == picker.stock == cards[3].stock
    check_guide(picker)
    picker.click()
    second = dialogs.pop()
    second.search.setText("Original")
    QTest.keyClick(second.search, Qt.Key_Return)
    assert picker.stock is None and picker.info.isHidden() and window.viewer.original_held
    assert window.settings.stock == cards[3].stock
    picker.click()
    third = dialogs.pop()
    assert [c.stock for c in third.cards if c.isChecked()] == [None]
    third.search.setText("Tungsten 500T")
    QTest.keyClick(third.search, Qt.Key_Return)
    assert not window.viewer.original_held and not picker.info.isHidden()
    assert window.settings.stock == picker.stock == 2
    window.rail.reset()
    assert window.settings == Settings(seed=seed, stock=HANSAPLATZ_STOCK)


def test_original_keeps_development_and_export_preference(window,qt,tmp_path):
    w=window
    wait(qt, lambda: not w.viewer.positive.isNull())
    w.rail.apply(exposure=.5, stock=54)
    saved=w.settings
    w.negative.click()
    w.split.click()
    w.rail.picker.originalPicked.emit()
    assert w.viewer.comparison=="single" and not w.viewer.negative_mode
    assert w.viewer.original_held and w.settings==saved
    assert w.catalog.frame(w.key)["edits"]==saved.dump()
    w.catalog.set("format",1)
    dlg=ExportDialog(w)
    assert dlg.code=="original" and "GPS" in dlg.note.text()
    dlg.path.setText(str(tmp_path))
    dlg.submit()
    assert w.catalog.get("format")==1
    w.split.click()
    assert w.viewer.comparison=="split" and not w.viewer.original_held
    assert w.rail.picker.stock==saved.stock and w.settings==saved
    w.rail.picker.originalPicked.emit()
    w.rail.apply(stock=saved.stock)
    assert not w.viewer.original_held and w.settings==saved
    w.history(-1)
    assert w.settings.exposure==0


def test_drop_paste_and_edit(window,qt,tmp_path):
    w=window
    root=tmp_path/"pictures"
    root.mkdir()
    path=root/"Example 你好.jpg"
    shutil.copyfile(DEMOS[1],path)
    mime=QMimeData()
    mime.setUrls([QUrl.fromLocalFile(str(root))])
    w.paste(mime)
    assert Path(w.path)==path
    assert w.settings.stock == w.rail.picker.stock == DEFAULT_STOCK == 54
    w.rail.apply(stock=HANSAPLATZ_STOCK)
    w.rail.reset()
    assert w.settings.stock == w.rail.picker.stock == DEFAULT_STOCK
    wait(qt,lambda:not w.viewer.positive.isNull())
    seed=w.settings.seed
    assert w.roll.count()==3
    w.rail.gate.buttons[1].click()
    wait(qt,lambda:not w.debounce.isActive() and not w.loading)
    assert w.settings.format=="6x6" and w.viewer.positive.width()==w.viewer.positive.height()>0
    w.negative.click()
    assert w.viewer.negative_mode and not w.viewer.negative.isNull()
    w.split.click()
    assert w.viewer.comparison=="split"
    w.viewer.magnify(2)
    wait(qt,lambda:not w.viewer.detail.isNull())
    t=w.rail.tracks["exposure"]
    QTest.mouseClick(t,Qt.LeftButton,pos=QPoint(int(.65*t.width()),7))
    assert w.settings.exposure>0
    w.history(-1)
    assert w.settings.exposure==0
    w.history(1)
    assert w.settings.exposure>0
    w.duplicate()
    assert w.settings.seed==seed and w.catalog.frame(w.key)['version']==2
    mime=QMimeData()
    mime.setImageData(QImage(str(DEMOS[1])).scaledToWidth(240))
    w.paste(mime)
    assert Path(w.path).is_file() and Path(w.path).suffix==".png"
    assert path.read_bytes()==DEMOS[1].read_bytes()
    w.roll.setCurrentRow(0)
    assert Path(w.path)==DEMOS[0]

def test_sheets_and_microscope(window,qt):
    w=window
    w.nav.buttons[1].click()
    wait(qt,lambda:len(w.comparison.tiles)==6)
    assert w.comparison.names == tuple(stock.name for stock in CATALOG[:6])
    assert w.comparison.names[w.comparison.active] == "Chrome 640T"
    w.sheet_page(-1)
    wait(qt,lambda:len(w.comparison.tiles)==6)
    assert w.comparison.names == tuple(stock.name for stock in CATALOG[-6:])
    w.apply_tile(3)
    assert w.settings.stock==53
    w.nav.buttons[2].click()
    wait(qt,lambda:len(w.comparison.tiles)==5)
    w.apply_tile(1)
    assert w.settings.exposure==-1
    w.scope.click()
    pane=w.strata.panes[0]
    wait(qt,lambda:pane.batch is not None)
    assert len(pane.batch)>0
    w.strata.layers.buttons[2].click()
    assert pane.layer==1
    pitch=w.strata.camera.pitch
    w.plus.click()
    assert w.strata.camera.pitch==pitch/1.4
    w.nav.buttons[3].click()
    assert len(w.table.cards)==4
    w.choose_from_table(w.key,True)
    assert w.viewer.comparison=="split" and w.mode==0
    w.panel.click()
    assert not w.rail.isVisible()


def test_split_compare_and_return_to_developed(window,qt):
    w=window
    v=w.viewer
    v.motion=False
    wait(qt,lambda:not w.loading and not v.positive.isNull())

    # Distinguish a clipped image from two complete photographs by giving
    # each half of each image a different color.
    def bands(left,right):
        image=QImage(300,200,QImage.Format_RGB888)
        image.fill(QColor(left))
        painter=QPainter(image)
        painter.fillRect(150,0,150,200,QColor(right))
        painter.end()
        return image

    def check(*colors):
        image=v.grab().toImage()
        for i,color in enumerate(colors):
            x=round(image.width()*(i+.5)/len(colors))
            assert image.pixelColor(x,image.height()//2)==QColor(color)

    v.original=bands("red","green")
    v.develop(bands("blue","yellow"))
    assert w.split.text().strip()=="Split"
    check("blue","yellow")
    w.split.click()
    assert w.split.text().strip()=="Compare" and v.divider.isVisible()
    check("red","yellow")
    origin=v.divider.rect().center()
    QTest.mousePress(v.divider,Qt.LeftButton,pos=origin)
    QTest.mouseMove(v.divider,origin+QPoint(v.width()//3,0))
    QTest.mouseRelease(v.divider,Qt.LeftButton,pos=origin)
    assert .82<v.divider.fraction<.85
    check("red","green")
    w.split.click()
    assert w.split.text().strip()=="Default view" and not v.divider.isVisible()
    check("red","green","blue","yellow")
    v.magnify(2,v.bounds().center()+QPoint(v.width()-v.pane_width(),0))
    assert v.center.toTuple()==(.5,.5)
    w.split.click()
    assert w.split.text().strip()=="Split" and v.zoom==2
    check("blue","yellow")
    w.rail.picker.originalPicked.emit()
    check("red","green")
    w.rail.picker.picked.emit(w.settings.stock)
    check("blue","yellow")


def test_roll_context_removes_only_selected_version(window,qt,tmp_path,monkeypatch):
    w=window
    path=tmp_path/"test.jpg"
    shutil.copyfile(DEMOS[1],path)
    w.import_files([path])
    key=w.key
    w.duplicate()
    copy=w.key
    wait(qt,lambda:not w.pending and not w.loading)

    class RemoveMenu(QMenu):
        def exec(self,_):
            next(action for action in self.actions() if action.text()=="Remove from roll").trigger()

    monkeypatch.setattr("silvercellar.window.QMenu",RemoveMenu)
    target=w.roll.visualItemRect(w.roll.item(2)).center()
    for answer in (QMessageBox.No,QMessageBox.Yes):
        monkeypatch.setattr(QMessageBox,"question",lambda *_:answer)
        w.roll.customContextMenuRequested.emit(target)
        assert (w.catalog.frame(key) is None)==(answer==QMessageBox.Yes)
        assert w.catalog.frame(copy) and path.read_bytes()==DEMOS[1].read_bytes()


def test_export_dialog_and_priority(window,qt,tmp_path):
    w=window
    q=w.queue
    q.pause()
    d=ExportDialog(w)
    d.scope.setCurrentIndex(3)
    d.kind.setCurrentIndex(4)
    d.path.setText(str(tmp_path))
    d.submit()
    q.pump()
    assert q.paused and q.current is None
    jobs=w.catalog.jobs()
    first,last=jobs[0]['id'],jobs[-1]['id']
    q.action(last,"priority")
    q.action(first,"cancelled")
    q.pause()
    assert q.current==last
    wait(qt,lambda:q.current is None)
    states={j['id']:j['state'] for j in w.catalog.jobs()}
    assert states=={first:'cancelled',last:'done'}
    assert (tmp_path/DEMOS[-1].name).read_bytes()==DEMOS[-1].read_bytes()
    q.action(first,"queued")
    wait(qt,lambda:q.current is None)
    assert all(j["state"]=="done" for j in w.catalog.jobs())

def test_bad_file_can_be_replaced(window,qt,tmp_path):
    bad=tmp_path/"bad.jpg"
    bad.write_bytes(b"not an image")
    window.import_files([bad])
    wait(qt,lambda:not window.loading)
    assert bad.name in window.viewer.msg
    window.import_files([DEMOS[0]])
    wait(qt,lambda:not window.viewer.positive.isNull())
    assert window.status.text()==""
