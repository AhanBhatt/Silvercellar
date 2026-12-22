"""The darkroom palette and reusable controls."""
from functools import lru_cache
import re
from PySide6.QtCore import Qt, QSize, QRectF, QPointF, Signal
from PySide6.QtGui import (QIcon, QPixmap, QPainter, QColor, QFont, QFontMetrics,
                            QPen, QLinearGradient, QPolygonF)
from PySide6.QtSvg import QSvgRenderer
from PySide6.QtWidgets import (QWidget, QLabel, QPushButton, QHBoxLayout, QVBoxLayout,
                               QSlider, QSizePolicy, QDialog, QGridLayout, QLineEdit, QScrollArea)
from .film_guide import GUIDE
from .model import DATA, STOCKS
from .stocks import STOCK_COLORS
from . import stocks

GOLD = "#ffb463"
TEXT = "#ebebeb"
DIM = "#aaa9a8"

STYLE = """
QWidget { background: transparent; color: #e4e3e1; font: 13px "Segoe UI"; outline: none; }
QMainWindow,QDialog { background: #141516; }
QToolTip { background:#323337; color:#f8f7f5; padding:5px; border:1px solid #515151; }
QWidget#header { background:#1c1d1f; border-bottom:1px solid #323335; }
QWidget#strip { background:#191a1c; border-top:1px solid #303133; }
QWidget#rail { background:#1e1f21; border-left:1px solid #343538; }
QWidget#bar { background:#191a1b; border-bottom:1px solid #27282a; }
QWidget#section { background:#343537; }
QWidget#pill { background:#121315; border-radius:8px; }
QLabel#kicker { font:bold 10px "Segoe UI"; color:#aaa9a9; letter-spacing:1.6px; }
QLabel#dim { font-size:12px; color:#acacac; }
QLabel#number { font:12px "Consolas"; color:#d7d5d2; }
QLabel#warn { color:#ffb463; font-weight:600; }
QLabel#title { font:600 17px "Segoe UI"; }
QPushButton { border:1px solid transparent; padding:6px 9px; border-radius:6px; color:#c2c2c4; font-weight:500; }
QPushButton:hover { background:#323335; color:white; }
QPushButton:checked { background:#3d3329; color:#ffc17d; }
QPushButton:pressed { background:#454649; }
QPushButton:focus { border:1px solid #956237; }
QPushButton:disabled { color:#646567; }
QPushButton#primary { background:#ffb463; color:#241b13; font-weight:700; padding:8px 15px; }
QPushButton#primary:hover { background:#ffca86; }
QPushButton#primary:pressed { background:#e99748; }
QPushButton#primary:disabled { background:#615449; color:#beb4a9; }
QPushButton#rim { border:1px solid #424346; color:#e2e1e0; }
QPushButton#choice { padding:5px 8px; font-size:12px; }
QPushButton#choice:checked { background:#38393d; color:#fff; }
QPushButton#icon { padding:4px; }
QPushButton#stock { background:#2a2b2d; border:1px solid #404144; border-radius:8px; font:600 16px "Segoe UI"; color:#e4e3e1; }
QPushButton#stock:hover { border-color:#b28253; background:#303134; }
QPushButton#stock:checked { border-color:#ffb463; background:#332c26; }
QPushButton#stock:focus { border-color:#ffcf9a; }
QPushButton::menu-indicator { width:0; }
QMenu { background:#27282a; border:1px solid #424348; padding:5px; }
QMenu::item { padding:7px 26px 7px 14px; border-radius:4px; }
QMenu::item:selected { background:#45403a; color:#ffbc75; }
QMenu::separator { height:1px; background:#414245; margin:4px; }
QScrollArea,QListWidget { border:0; }
QScrollBar { background:transparent; height:8px; width:8px; }
QScrollBar::handle { background:#494a4d; min-height:28px; min-width:24px; border-radius:4px; }
QScrollBar::add-line,QScrollBar::sub-line { width:0; height:0; }
QScrollBar::add-page,QScrollBar::sub-page { background:none; }
QLineEdit,QComboBox { background:#292a2d; padding:8px; border:1px solid #464748; border-radius:5px; }
QComboBox QAbstractItemView { background:#303133; selection-background-color:#68503a; }
QCheckBox { spacing:9px; }
QCheckBox::indicator { width:13px; height:13px; border:1px solid #797a7b; background:#222326; border-radius:3px; }
QCheckBox::indicator:checked { background:#ffb463; border-color:#ffb463; image:url("CHECKMARK"); }
QCheckBox::indicator:hover { border-color:#ffb463; }
QSpinBox,QDoubleSpinBox { background:#292a2d; padding:3px; border:1px solid #464748; border-radius:4px; }
QTableWidget { background:#191a1b; gridline-color:#323335; border:1px solid #343537; selection-background-color:#524232; }
QHeaderView::section { background:#242528; color:#c2c3c6; padding:5px; border:1px solid #323335; }
QProgressBar { background:#373738; border-radius:2px; border:none; height:4px; }
QProgressBar::chunk { background:#ffb463; border-radius:2px; }
""".replace("CHECKMARK",(DATA / "icons/check.svg").as_posix())

@lru_cache(maxsize=128)
def icon(name, tint="#c2c3c6"):
    svg = (DATA / "icons" / (name+".svg")).read_bytes().replace(b"currentColor", tint.encode())
    pm = QPixmap(64,64)
    pm.fill(Qt.transparent)
    p = QPainter(pm)
    QSvgRenderer(svg).render(p)
    p.end()
    return QIcon(pm)

def font(size, weight=500, mono=False):
    f = QFont("Consolas" if mono else "Segoe UI")
    f.setPixelSize(size)
    f.setWeight(QFont.Weight(weight))
    return f

def box(widget=None, vertical=False, margin=0, gap=6):
    layout = (QVBoxLayout if vertical else QHBoxLayout)(widget)
    layout.setContentsMargins(*((margin,)*4 if isinstance(margin,int) else margin))
    layout.setSpacing(gap)
    return layout

def label(text="", name=""):
    w = QLabel(text)
    w.setTextFormat(Qt.PlainText)
    w.setObjectName(name)
    return w

def button(text="", glyph="", action=None, tip="", style="", toggle=False):
    b = QPushButton((" " if text and glyph else "") + text)
    b.setCursor(Qt.PointingHandCursor)
    b.setObjectName(style or ("icon" if not text else ""))
    b.setCheckable(toggle)
    if glyph:
        b.setIcon(icon(glyph, "#281d11" if style=="primary" else "#cccccf"))
        b.setIconSize(QSize(16,16))
    if not text:
        b.setFixedSize(30,30)
    if tip:
        b.setToolTip(tip)
        b.setAccessibleName(tip)
    if action:
        b.clicked.connect(lambda checked=False: action())
    return b

def rule():
    w = QWidget()
    w.setObjectName("section")
    w.setFixedHeight(1)
    return w

class Segments(QWidget):
    selected = Signal(int)
    def __init__(self, names, glyphs=None):
        super().__init__()
        self.setObjectName("pill")
        self.setSizePolicy(QSizePolicy.Preferred,QSizePolicy.Fixed)
        self.setAttribute(Qt.WA_StyledBackground)
        layout = box(self,margin=3,gap=2)
        self.buttons = []
        for i,name in enumerate(names):
            b = button(name, glyphs[i] if glyphs else "", lambda i=i: self.pick(i), style="choice",toggle=True)
            b.setSizePolicy(QSizePolicy.Expanding, QSizePolicy.Fixed)
            layout.addWidget(b)
            self.buttons.append(b)
        self.select(0)

    def pick(self, index):
        self.select(index)
        self.selected.emit(index)

    def select(self, index):
        for i,b in enumerate(self.buttons):
            b.setChecked(i == index)

class _FilmButton(QPushButton):
    """One film, with an independent guide action in both the rail and library."""
    def __init__(self, stock, *, in_library=False, films=stocks):
        super().__init__()
        self.films = films
        self.setObjectName("stock")
        self.in_library = in_library
        self.setFixedHeight(80 if self.in_library else 70)
        self.setSizePolicy(QSizePolicy.Expanding, QSizePolicy.Fixed)
        self.setCursor(Qt.PointingHandCursor)
        self.info = button(glyph="info", action=self.show_info)
        self.info.setParent(self)
        self.stock = stock
        self.setCheckable(in_library)

    @property
    def stock(self):
        return self._stock

    @stock.setter
    def stock(self, i):
        if hasattr(self, "_stock") and self._stock == i:
            return
        self._stock = i
        self.info.setHidden(i is None)
        self.setText("Original" if i is None else "")
        if i is None:
            self.recommended = False
            self.setAccessibleName("Original")
            self.setToolTip("")
            return
        record = self.films.CATALOG[i]
        self.title = record.name if self.in_library else self.films.STOCKS[i]
        self.recommended = self.in_library and record.key in self.films.RECOMMENDED
        self.setAccessibleName(f"Select {record.name}" + (", recommended" if self.recommended else ""))
        shortcut = f"  ·  Shortcut {i+1}" if i < 6 and self.films is stocks else ""
        self.setToolTip(f"{record.name}  ·  {record.evidence}{shortcut}\n{record.description}")
        self.info.setToolTip(f"About {record.name}")
        self.info.setAccessibleName(self.info.toolTip())
        self.position_info()
        self.update()

    def resizeEvent(self, event):
        super().resizeEvent(event)
        self.position_info()

    def position_info(self):
        if self.stock is None:
            return
        self.title_font = font(16,600)
        limit = self.width() - (40 if self.in_library else 62)
        # Keep the button close to the name while reserving room for the chevron.
        for size in (16,15,14,13):
            self.title_font.setPixelSize(size)
            end = 65 + QFontMetrics(self.title_font).horizontalAdvance(self.title)
            if end <= limit:
                break
        if self.in_library:
            self.info.move(limit,25)
        else:
            self.info.move(min(end, limit),10)

    def show_info(self):
        record = self.films.CATALOG[self.stock]
        dialog = QDialog(self.window())
        dialog.setWindowTitle("Film guide")
        dialog.setAttribute(Qt.WA_DeleteOnClose)
        dialog.setFixedWidth(394)
        body = box(dialog, True, 20, 9)
        body.addWidget(label(record.name, "title"))
        body.addWidget(label(f"{record.brand}  ·  ISO {record.iso}  ·  {record.process}  ·  {record.evidence}", "dim"))
        body.addWidget(rule())
        if self.films is not stocks:
            description = label(record.description)
            description.setWordWrap(True)
            body.addWidget(description)
        guide = GUIDE if self.films is stocks else self.films.GUIDE
        for heading, text in zip(("When to use it", "Development tip"), guide[record.key]):
            body.addWidget(label(heading, "warn"))
            paragraph = label(text)
            paragraph.setWordWrap(True)
            body.addWidget(paragraph)
        body.addWidget(button("Close", action=dialog.accept, style="rim"), 0, Qt.AlignRight)
        dialog.open()

    def paintEvent(self,e):
        super().paintEvent(e)
        if self.stock is None:
            return
        p=QPainter(self)
        p.setRenderHint(QPainter.Antialiasing)
        i=self.stock
        if self.recommended:
            p.setPen(Qt.NoPen)
            p.setBrush(QColor(GOLD))
            p.drawPolygon(QPolygonF([QPointF(x,y) for x,y in ((62,0),(169,0),(163,9),(169,18),(62,18))]))
            p.setFont(font(10,700))
            p.setPen(QColor("#251b12"))
            p.drawText(QRectF(62,0,101,18),Qt.AlignCenter,"RECOMMENDED")
        p.translate(0,(self.height()-70)//2)
        record = self.films.CATALOG[i]
        c=QColor(record.color)
        p.setPen(Qt.NoPen)
        p.setBrush(QColor("#101112"))
        p.drawRoundedRect(15,12,33,46,4,4)
        p.drawRoundedRect(23,9,17,5,2,2)
        p.setBrush(c)
        p.drawRoundedRect(16,16,31,38,2,2)
        p.fillRect(16,24,31,15,QColor("#191a1b"))
        p.setFont(font(11,700,True))
        p.setPen(c)
        p.drawText(QRectF(16,23,31,16),Qt.AlignCenter,str(record.iso))
        for x in range(19,45,4):
            p.fillRect(x,44,1+(x%3==0),6,QColor("#262420"))
        grad=QLinearGradient(16,0,47,0)
        for x,v in [(0,"#92000000"),(.24,"#30ffffff"),(.55,"#01000000"),(1,"#92000000")]:
            grad.setColorAt(x,QColor(v))
        p.fillRect(16,16,31,38,grad)
        if self.recommended:
            p.translate(0,6)
        p.setFont(self.title_font)
        p.setPen(QColor(TEXT))
        p.drawText(62,31,p.fontMetrics().elidedText(self.title,Qt.ElideRight,self.info.x()-64))
        p.setFont(font(12))
        p.setPen(QColor(DIM))
        if self.in_library:
            note = f"{record.brand}  ·  {record.process}  ·  {record.evidence}"
            p.drawText(62,50,p.fontMetrics().elidedText(note,Qt.ElideRight,self.info.x()-64))
        else:
            p.drawText(62,50,p.fontMetrics().elidedText(self.films.NOTES[i],Qt.ElideRight,self.width()-96))
            icon("chevron-down").paint(p,self.width()-30,27,16,16)


class FilmLibrary(QDialog):
    picked = Signal(int)
    originalPicked = Signal()

    def __init__(self, parent, current, *, films=stocks):
        super().__init__(parent)
        self.setWindowTitle("Film library")
        self.setAttribute(Qt.WA_DeleteOnClose)
        self.setMinimumWidth(612)
        self.resize(700, 560)
        body = box(self, True, 16, 10)
        self.search = QLineEdit()
        self.search.setPlaceholderText("Search films by name, maker or process")
        self.search.setAccessibleName("Search films")
        self.search.setClearButtonEnabled(True)
        body.addWidget(self.search)
        self.scroll = QScrollArea()
        self.scroll.setWidgetResizable(True)
        contents = QWidget()
        self.grid = QGridLayout(contents)
        self.grid.setContentsMargins(0,0,6,0)
        self.grid.setSpacing(8)
        self.grid.setAlignment(Qt.AlignTop)
        self.grid.setColumnStretch(0,1)
        self.grid.setColumnStretch(1,1)
        self.scroll.setWidget(contents)
        body.addWidget(self.scroll)
        self.empty = label("No matching films", "dim")
        self.empty.setAlignment(Qt.AlignCenter)
        body.addWidget(self.empty, 1)
        # Only sort the presentation. Saved recipes and the 1–6 shortcuts use catalog IDs.
        rank = {key: n for n, key in enumerate(films.RECOMMENDED)}
        order = sorted(range(len(films.CATALOG)), key=lambda i: rank.get(films.CATALOG[i].key, len(rank)))
        self.cards = []
        for i in [None, *order]:
            card = _FilmButton(i, in_library=True, films=films)
            card.setChecked(i == current)
            card.clicked.connect(lambda checked=False, i=i: self.choose(i))
            self.cards.append(card)
        self.search.textChanged.connect(self.filter_films)
        self.search.returnPressed.connect(self.choose_first)
        self.filter_films("")

    def choose_first(self):
        if self.grid.count():
            self.choose(self.grid.itemAt(0).widget().stock)

    def filter_films(self, query):
        while self.grid.count():
            self.grid.takeAt(0)
        query = query.strip().casefold()
        query = re.sub(r"\bsuper[\s-]*(8|16)\b", r"super \1", query)
        terms = re.sub(r"(\d)\s+mm\b", r"\1mm", query).split()
        for card in self.cards:
            if card.stock is None:
                match = query in card.text().casefold()
            else:
                film = card.films.CATALOG[card.stock]
                aliases = " Equinox 640T Ember 640T Amber 640T" if film.key == "ember" else ""
                text = f"{film.name} {film.brand} {film.process} {film.iso} {film.category} {film.key}{aliases}".casefold()
                match = all(term in text for term in terms)
            if match:
                self.grid.addWidget(card, *divmod(self.grid.count(), 2))
            card.setVisible(match)
        self.scroll.setVisible(self.grid.count() > 0)
        self.empty.setVisible(self.grid.count() == 0)
        self.scroll.verticalScrollBar().setValue(0)

    def choose(self, stock):
        self.accept()
        if stock is None:
            self.originalPicked.emit()
        else:
            self.picked.emit(stock)


class StockPicker(_FilmButton):
    picked = Signal(int)
    originalPicked = Signal()

    def __init__(self, *, films=stocks):
        super().__init__(films.DEFAULT_STOCK, films=films)
        self.clicked.connect(self.popup)

    def popup(self):
        library = FilmLibrary(self.window(), self.stock, films=self.films)
        library.picked.connect(self.picked)
        library.originalPicked.connect(self.originalPicked)
        library.open()

class Track(QSlider):
    committed = Signal()
    def __init__(self, low, high, default):
        super().__init__(Qt.Horizontal)
        self.setRange(round(low*100),round(high*100))
        self.default=round(default*100)
        self.setValue(self.default)
        self.setFixedHeight(17)
        self.setSingleStep(5)
        self.setPageStep(20)
        self.setCursor(Qt.PointingHandCursor)
        self.setMouseTracking(True)

    def paintEvent(self,e):
        p=QPainter(self)
        p.setRenderHint(QPainter.Antialiasing)
        x=lambda v: 7+(self.width()-14)*(v-self.minimum())/(self.maximum()-self.minimum())
        y=self.height()/2
        a,b=x(self.default),x(self.value())
        p.setPen(QPen(QColor("#4c4d50"),2))
        p.drawLine(QPointF(7,y),QPointF(self.width()-7,y))
        p.setPen(QPen(QColor("#908d89"),1))
        p.drawLine(QPointF(a,y-3),QPointF(a,y+3))
        p.setPen(QPen(QColor(GOLD),2))
        p.drawLine(QPointF(a,y),QPointF(b,y))
        p.setPen(QPen(QColor("#131415"),1))
        p.setBrush(QColor(GOLD if self.underMouse() or b!=a else "#dedddc"))
        r=6 if self.underMouse() else 5
        p.drawEllipse(QPointF(b,y),r,r)

    def place(self,e):
        self.setValue(round(self.minimum()+(self.maximum()-self.minimum())*(e.position().x()-7)/max(1,self.width()-14)))

    def mousePressEvent(self,e):
        self.setSliderDown(True)
        self.place(e)

    def mouseMoveEvent(self,e):
        if self.isSliderDown():
            self.place(e)

    def mouseReleaseEvent(self,e):
        self.setSliderDown(False)
        self.committed.emit()

    def mouseDoubleClickEvent(self,e):
        self.setValue(self.default)
        self.committed.emit()

    def wheelEvent(self,e):
        e.ignore()

    def keyReleaseEvent(self,e):
        super().keyReleaseEvent(e)
        self.committed.emit()
