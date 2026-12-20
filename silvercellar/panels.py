"""Controls and non-destructive roll views."""
from dataclasses import replace
from pathlib import Path
from PySide6.QtCore import Qt, Signal, QSize, QRectF
from PySide6.QtGui import QColor, QPainter, QPen, QPixmap
from PySide6.QtWidgets import (QWidget, QScrollArea, QSizePolicy, QMenu, QInputDialog, QFrame,
    QListWidget, QListWidgetItem, QListView, QStyledItemDelegate, QAbstractItemView, QGridLayout)
from .theme import box, label, rule, button, icon, StockPicker, Segments, Track, font, GOLD, TEXT, DIM
from .viewer import fit
from .model import Settings, STOCKS, GATES
from .stocks import DEFAULT_STOCK

PARAMS = [
    ('exposure', 'Exposure', -4, 4, '{:+.2f} EV', 'Adjust the metered film exposure'),
    ('wb', 'White balance', -1, 1, '{:+.2f}', 'Cooler on the left, warmer on the right'),
    ('push', 'Push / pull', -2, 2, '{:+.2f}', 'Approximate development in stops, independent of camera exposure'),
    ('halation', 'Halation', 0, 2, '{:.0%}', 'Light scattered back from the film base'),
    ('grain', 'Grain', 0, 2, '{:.0%}', 'Developed grain strength at physical film scale'),
    ('contrast', 'Scan contrast', .5, 1.5, '{:.0%}', 'Apply contrast after development'),
    ('balance', 'Print balance', -1, 1, '{:+.2f}', 'Adjust the final color balance'),
]

class Adjustments(QScrollArea):
    changed=Signal(object,bool)
    history=Signal(int)
    advanced=Signal(int)
    def __init__(self,catalog):
        super().__init__()
        self.catalog=catalog
        self.default_stock=DEFAULT_STOCK
        self.active=Settings(stock=DEFAULT_STOCK)
        self.setWidgetResizable(True)
        self.setFixedWidth(288)
        self.setHorizontalScrollBarPolicy(Qt.ScrollBarAlwaysOff)
        body=QWidget()
        body.setObjectName("rail")
        self.setWidget(body)
        self.body=box(body,True,(18,13,18,16),8)
        top=box(gap=2)
        top.addWidget(label("Film stock","title"))
        top.addStretch()
        for glyph,delta,title in [("undo-2",-1,"Undo  ·  Ctrl+Z"),("redo-2",1,"Redo  ·  Ctrl+Y")]:
            top.addWidget(button("",glyph,lambda d=delta:self.history.emit(d),title))
        top.addWidget(button("","rotate-ccw", self.reset, "Reset adjustments"))
        self.body.addLayout(top)
        self.picker=StockPicker()
        self.picker.picked.connect(lambda i:self.apply(stock=i))
        self.body.addWidget(self.picker)
        self.gate=Segments(["35 mm", "6 × 6", "More"])
        self.gate.setToolTip("Full frame  ·  Center square crop")
        self.gate.selected.connect(self.set_format)
        self.body.addWidget(self.gate)
        self.tracks={}
        self.readouts={}
        for i,(key,name,low,high,fmt,hint) in enumerate(PARAMS):
            if i in (0,2,5):
                self.body.addSpacing(3)
                self.body.addWidget(rule())
                self.body.addWidget(label({0:"EXPOSURE",2:"DEVELOPMENT",5:"SCAN & PRINT"}[i],"kicker"))
            if i==5:
                self.paper=Segments(["Negative scan","Paper print"])
                self.paper.selected.connect(lambda i:self.apply(paper=bool(i),print_mode="Standard"))
                self.body.addWidget(self.paper)
            group=box(vertical=True,gap=1)
            row=box()
            row.addWidget(label(name))
            row.addStretch()
            self.readouts[key]=label("","number")
            row.addWidget(self.readouts[key])
            group.addLayout(row)
            control=self.tracks[key]=Track(low,high,getattr(Settings(),key))
            control.setToolTip(hint+"  ·  Double-click to reset")
            control.setAccessibleName(name)
            control.valueChanged.connect(lambda n,k=key:self.move_slider(k,n))
            control.committed.connect(lambda:self.changed.emit(self.active,True))
            group.addWidget(control)
            self.body.addLayout(group)
        self.body.addSpacing(4)
        self.body.addWidget(rule())
        end=box()
        end.addWidget(button("Recipes","bookmark",self.recipes,style="rim"),1)
        end.addWidget(button("Save","bookmark-plus",self.save,style="rim"),1)
        self.body.addLayout(end)
        tools=box()
        for name,i in (("Optics",0),("Process",1),("Print",2),("Local",3)):
            b=button(name,action=lambda k=i:self.advanced.emit(k),style="choice")
            b.setStyleSheet("padding: 4px 2px")
            tools.addWidget(b,1)
        self.body.addLayout(tools)
        self.body.addStretch()
        self.load(self.active)

    def set_format(self,i):
        if i<2:
            return self.apply(format=("35mm","6x6")[i])
        m=QMenu(self)
        for name,(w,h) in GATES.items():
            m.addAction(f"{name}   ·   {w:g} × {h:g} mm",lambda k=name:self.apply(format=k))
        m.exec(self.cursor().pos())
        # Dismissing the menu must not reset an Original preview.
        self.gate.select({"35mm":0,"6x6":1}.get(self.active.format,2))
        m.deleteLater()

    def load(self,s):
        self.active=s
        self.picker.stock=s.stock
        i={"35mm":0,"6x6":1}.get(s.format,2)
        self.gate.buttons[2].setText("More" if i<2 else s.format)
        self.gate.select(i)
        self.paper.select(int(s.paper if s.print_mode=="Standard" else s.print_mode!="Slide projection"))
        for key,_,_,_,fmt,_ in PARAMS:
            t=self.tracks[key]
            t.blockSignals(True)
            t.setValue(round(getattr(s,key)*100))
            t.blockSignals(False)
            self.readouts[key].setText(fmt.format(getattr(s,key)))

    def move_slider(self,key,n):
        self.active=replace(self.active,**{key:n/100})
        fmt=next(item[4] for item in PARAMS if item[0]==key)
        self.readouts[key].setText(fmt.format(n/100))
        self.changed.emit(self.active,False)

    def apply(self,**edits):
        self.changed.emit(replace(self.active,**edits),True)

    def reset(self):
        self.changed.emit(Settings(stock=self.default_stock,seed=self.active.seed),True)

    def save(self):
        name,ok=QInputDialog.getText(self,"Save recipe","Recipe name")
        if ok and name.strip():
            self.catalog.save(name.strip()[:80],self.active)

    def recipes(self):
        recipes=self.catalog.recipes()
        m=QMenu(self)
        for name,dump in recipes.items():
            m.addAction(name,lambda s=dump:self.changed.emit(replace(Settings.load(s),seed=self.active.seed),True))
        if recipes:
            m.addSeparator()
            remove=m.addMenu("Remove recipe")
            for name in recipes:
                remove.addAction(name,lambda n=name:self.catalog.save(n,None))
        else:
            m.addAction("Save your first recipe…",self.save)
        m.exec(self.cursor().pos())
        m.deleteLater()

class FrameDelegate(QStyledItemDelegate):
    def __init__(self, parent, cache):
        super().__init__(parent)
        self.cache=cache

    def paint(self,p,option,item):
        key,version,stock=item.data(Qt.UserRole)
        selected=self.parent().currentIndex()==item
        r=QRectF(option.rect).adjusted(5,5,-5,-4)
        p.save()
        p.setRenderHint(QPainter.SmoothPixmapTransform)
        p.setRenderHint(QPainter.Antialiasing)
        p.setPen(Qt.NoPen)
        p.setBrush(QColor("#0f1012"))
        pic=r.adjusted(1,1,-1,-19)
        p.drawRoundedRect(pic,4,4)
        im=self.cache.get(key)
        if im:
            p.drawImage(fit(im,pic.adjusted(2,2,-2,-2)),im)
        p.setPen(QPen(QColor(GOLD if selected else "#444548"),2 if selected else 1))
        p.setBrush(Qt.NoBrush)
        p.drawRoundedRect(pic,4,4)
        p.setFont(font(11,500))
        p.setPen(QColor(GOLD if selected else DIM))
        caption=STOCKS[stock]+(f"  ·  {version}" if version>1 else "")
        p.drawText(QRectF(r.x()-4,r.bottom()-17,r.width()+8,17),Qt.AlignCenter,caption)
        p.restore()

class Roll(QListWidget):
    def __init__(self,cache):
        super().__init__()
        self.setFlow(QListView.LeftToRight)
        self.setWrapping(False)
        self.setHorizontalScrollMode(QAbstractItemView.ScrollPerPixel)
        self.setVerticalScrollBarPolicy(Qt.ScrollBarAlwaysOff)
        self.setFixedHeight(105)
        self.setItemDelegate(FrameDelegate(self,cache))
        self.setCursor(Qt.PointingHandCursor)
        self.setContextMenuPolicy(Qt.CustomContextMenu)

    def wheelEvent(self,e):
        s=self.horizontalScrollBar()
        s.setValue(s.value()-e.angleDelta().y()-e.angleDelta().x())

    def populate(self,frames,current):
        self.blockSignals(True)
        self.clear()
        for f in frames:
            item=QListWidgetItem(self)
            item.setSizeHint(QSize(117,95))
            self.setdata(item,f)
            if f['id']==current:
                self.setCurrentItem(item)
        self.blockSignals(False)
        if self.currentItem():
            self.scrollToItem(self.currentItem())

    def setdata(self,item,f):
        item.setData(Qt.UserRole,(f['id'],f['version'],Settings.load(f['edits']).stock))
        item.setToolTip(f"{f['path']}   ·   Version {f['version']}")

class LightTable(QScrollArea):
    chosen=Signal(int,bool)
    def __init__(self):
        super().__init__()
        self.setWidgetResizable(True)
        self.cards={}

    def populate(self,frames,current,thumbs,originals):
        body=QWidget()
        layout=box(body,True,20,12)
        grouped={}
        self.cards={}
        for f in frames:
            grouped.setdefault(f['path'],[]).append(f)
        cols=max(2,(self.viewport().width()-42)//214)
        for path,versions in grouped.items():
            layout.addWidget(label(Path(path).name+"    ·    "+str(len(versions))+" developed","dim"))
            grid=QGridLayout()
            grid.setSpacing(11)
            for idx,f in enumerate([versions[0]]+versions):
                k=f['id']
                name="Original" if not idx else f"V{f['version']}    {STOCKS[Settings.load(f['edits']).stock]}"
                b=button("",action=lambda k=k,o=not idx:self.chosen.emit(k,o),tip=path,style="rim",toggle=True)
                b.setFixedSize(202,157)
                b.setChecked(k==current and idx!=0)
                v=box(b,True,6,2)
                pic=label()
                pic.setFixedSize(190,119)
                pic.setAlignment(Qt.AlignCenter)
                v.addWidget(pic)
                caption=label(name,"warn" if b.isChecked() else "dim")
                caption.setAlignment(Qt.AlignCenter)
                v.addWidget(caption)
                self.cards[k,not idx]=pic
                self.fill(k,not idx,(originals if not idx else thumbs).get(k))
                grid.addWidget(b,idx//cols,idx%cols)
            grid.setColumnStretch(cols,1)
            layout.addLayout(grid)
            layout.addWidget(rule())
        layout.addStretch()
        self.setWidget(body)

    def fill(self,key,original,image):
        pic=self.cards.get((key,original))
        if pic and image:
            pm=QPixmap.fromImage(image)
            dpi=pic.devicePixelRatioF()
            pm=pm.scaled(pic.size()*dpi,Qt.KeepAspectRatio,Qt.SmoothTransformation)
            pm.setDevicePixelRatio(dpi)
            pic.setPixmap(pm)
