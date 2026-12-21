"""Silvercellar's main darkroom window."""
from dataclasses import replace
import math
from pathlib import Path
from uuid import uuid4
import os

from PySide6.QtCore import Qt, QSize, QTimer, QEvent
from PySide6.QtGui import QIcon, QImage, QShortcut, QKeySequence, QAction, QPixmap
from PySide6.QtWidgets import (QWidget, QMainWindow, QApplication, QMenu, QFileDialog,
    QMessageBox, QStackedWidget, QSizePolicy, QDialog, QAbstractButton, QCheckBox)

from . import __version__
from .catalog import Catalog
from .exports import ExportDialog, Queue
from .model import DATA, DEMOS, Settings, STOCKS, default_stock
from .panels import Adjustments, Roll, LightTable
from .theme import button, box, label, icon, Segments, GOLD
from .viewer import Viewer, Comparison
from .workers import Lane, Developer, sheet_offset, thumbnail

MODES=["Darkroom","Contact sheet","Test strip","Light table"]

def reduced_motion():
    if os.name=="nt":
        import ctypes
        value=ctypes.c_int()
        if ctypes.windll.user32.SystemParametersInfoW(0x1042,0,ctypes.byref(value),0):
            return not value.value
    return False

class Window(QMainWindow):
    def __init__(self,root,paths=()):
        super().__init__()
        self.setWindowTitle("Silvercellar")
        self.setWindowIcon(QIcon(str(DATA / "Silvercellar.ico")))
        self.setAcceptDrops(True)
        self.resize(1420,910)
        self.setMinimumSize(960,600)
        self.key=None
        self.mode=0
        self.settings=Settings()
        self.catalog=Catalog(root)
        self.thumbs={}
        self.originals={}
        self.pending=set()
        self.render=Lane(self.receive,"preview")
        self.thumbnails=Lane(self.receive_thumb,"thumbs")
        self.developer=Developer()
        self.debounce=QTimer(self)
        self.debounce.setSingleShot(True)
        self.debounce.timeout.connect(self.request)
        self.viewport_timer=QTimer(self)
        self.viewport_timer.setSingleShot(True)
        self.viewport_timer.timeout.connect(self.detail)
        self.loading=False
        self.closed=False
        self.queue=Queue(self)
        # Load the device while Qt constructs the controls and decodes the file.
        from . import engine
        self.thumbnails.pool.submit(engine.device)
        self.create_ui()
        self.queue.changed.connect(lambda text:self.jobs.setText(" "+text))
        self.shortcuts()
        self.restore(paths)
        from .updates import setup_updates
        setup_updates(self)
        QApplication.instance().installEventFilter(self)

    def create_ui(self):
        root=QWidget()
        self.setCentralWidget(root)
        base=box(root,True,gap=0)
        header=QWidget()
        header.setObjectName("header")
        header.setFixedHeight(64)
        line=box(header,margin=(18,0,16,0),gap=8)
        self.brand=button("Silvercellar",action=self.menu,tip="Menu, shortcuts and About")
        self.brand.setIcon(self.windowIcon())
        self.brand.setIconSize(QSize(30,30))
        self.brand.setText(" Silvercellar")
        self.brand.setStyleSheet("font:600 18px 'Segoe UI';padding:3px 6px 3px 0px; color:#efeeec;")
        line.addWidget(self.brand)
        self.open_button=button("Open","folder-open",self.open_files,"Open photographs  ·  Ctrl+O","rim")
        line.addWidget(self.open_button)
        self.folder=button("","folder-plus",self.open_folder,"Add a folder  ·  Ctrl+Shift+O")
        line.addWidget(self.folder)
        line.addStretch()
        self.nav=Segments(MODES,["aperture","grid-2x2","panels-top-left","images"])
        self.nav.selected.connect(self.switch)
        line.addWidget(self.nav)
        line.addStretch()
        self.jobs=button("Queue","list-ordered",self.show_jobs,"Development queue  ·  Ctrl+J")
        line.addWidget(self.jobs)
        self.export=button("Export","download",self.export_dialog,"Export  ·  Ctrl+E","primary")
        line.addWidget(self.export)
        line.addWidget(button("","ellipsis",self.menu,"More options and help"))
        base.addWidget(header)
        center=box(gap=0)
        workspace=box(vertical=True,gap=0)
        bar=QWidget()
        bar.setObjectName("bar")
        bar.setFixedHeight(48)
        tools=box(bar,margin=(14,0,10,0),gap=4)
        self.negative=button("Negative","film",self.update_view,"Show the developed negative  ·  N",toggle=True)
        self.split=button("Split","columns-2",self.cycle_comparison,"Split with a draggable divider  ·  B",toggle=True)
        self.scope=button("Microscope","microscope",self.scope_mode,
                          "Open Strata  ·  M   or   zoom into the developed photograph",toggle=True)
        self.suggest=button("Suggest",action=lambda:self.advise("suggest"),tip="Five developments for this frame")
        self.strata=None
        self.modes=Segments(["Photo","Grains","Cross-section","Light transport"])
        self.modes.selected.connect(lambda i:self.strata.set_mode(i))
        self.dual=button("Split","columns-2",self.cycle_comparison,"Split with a draggable divider  ·  B",toggle=True)
        self.hint=label("","dim")
        self.previous_sheet=button("‹", action=lambda:self.sheet_page(-1),tip="Previous six stocks")
        self.next_sheet=button("›", action=lambda:self.sheet_page(1),tip="Next six stocks")
        self.grid=button("","grid-3x3",self.update_view,"Preview the output crop  ·  G",toggle=True)
        self.fit=button("Fit",action=self.fit_view,tip="Fit photograph  ·  0")
        self.minus=button("","minus",lambda:self.magnify(1/1.4),"Zoom out")
        self.plus=button("","plus",lambda:self.magnify(1.4),"Zoom in")
        self.panel=button("","panel-right",self.collapse,"Toggle adjustments  ·  Tab",toggle=True)
        self.panel.setChecked(True)
        for item in [self.negative,self.split,self.scope,self.suggest,self.modes,self.dual,self.previous_sheet,self.hint,self.next_sheet]:
            tools.addWidget(item)
        tools.addStretch()
        for item in [self.grid,self.minus,self.fit,self.plus,self.panel]:
            tools.addWidget(item)
        workspace.addWidget(bar)
        self.stack=QStackedWidget()
        self.viewer=Viewer()
        self.viewer.enter_film=self.enter_film
        self.viewer.motion=not self.catalog.get("reduced",reduced_motion())
        self.viewer.changed.connect(self.viewport_changed)
        self.comparison=Comparison()
        self.comparison.picked.connect(self.apply_tile)
        self.table=LightTable()
        self.table.chosen.connect(self.choose_from_table)
        for view in (self.viewer,self.comparison,self.table):
            self.stack.addWidget(view)
        workspace.addWidget(self.stack,1)
        bottom=box(margin=(19,0,16,7),gap=12)
        self.filename=label("","dim")
        self.filename.setSizePolicy(QSizePolicy.Ignored,QSizePolicy.Preferred)
        self.info=label("","number")
        self.status=label("","warn")
        self.status.setMaximumWidth(260)
        bottom.addWidget(self.filename,1)
        bottom.addWidget(self.status)
        bottom.addWidget(self.info)
        workspace.addLayout(bottom)
        center.addLayout(workspace,1)
        self.rail=Adjustments(self.catalog)
        self.rail.picker.originalPicked.connect(self.show_original)
        self.rail.changed.connect(self.change)
        self.rail.history.connect(self.history)
        self.rail.advanced.connect(self.studio)
        center.addWidget(self.rail)
        base.addLayout(center,1)
        tray=QWidget()
        tray.setObjectName("strip")
        strip=box(tray,margin=(17,3,14,4),gap=12)
        opener=button("","plus",self.open_files,"Drop files here, open or paste  ·  Ctrl+V",style="rim")
        opener.setFixedSize(68,68)
        opener.setIconSize(QSize(22,22))
        strip.addWidget(opener)
        self.roll=Roll(self.thumbs)
        self.roll.setAccessibleName("Photographs and versions")
        self.roll.currentItemChanged.connect(self.roll_changed)
        self.roll.customContextMenuRequested.connect(self.context)
        strip.addWidget(self.roll,1)
        right=box(vertical=True,gap=4)
        self.count=label("","dim")
        self.count.setAlignment(Qt.AlignCenter)
        right.addWidget(self.count)
        right.addWidget(button("New copy","copy",self.duplicate,"Create virtual copy  ·  Ctrl+D","rim"))
        strip.addLayout(right)
        base.addWidget(tray)

    def restore(self,paths):
        db=self.catalog
        if not db.frames():
            for file in DEMOS:
                db.add(file)
        # A portable directory may have been moved since the previous session.
        with db.db:
            for f in db.frames():
                p=Path(f["path"])
                for demo in DEMOS:
                    if p!=demo and p.parts[-4:]==demo.parts[-4:] and not p.exists():
                        db.db.execute("UPDATE OR IGNORE frames SET path=? WHERE id=?",(str(demo),f["id"]))
        if paths and self.import_files(paths):
            return
        saved=db.get("last")
        self.select(saved if db.frame(saved) else db.frames()[0]['id'],True)

    def open_files(self):
        from .imaging import EXTENSIONS
        formats=" ".join("*"+s for s in sorted(EXTENSIONS))
        paths,_=QFileDialog.getOpenFileNames(self,"Open photographs","","Photographs ("+formats+");;All files (*)")
        if paths:
            self.import_files(paths)

    def open_folder(self):
        path=QFileDialog.getExistingDirectory(self,"Open a folder")
        if path:
            self.import_files([path])

    def import_files(self,paths):
        from .imaging import EXTENSIONS
        accepted=[]
        rejected=[]
        for path in map(Path,paths):
            try:
                if path.is_dir():
                    accepted.extend(sorted(p for p in path.rglob("*") if p.is_file() and p.suffix.lower() in EXTENSIONS))
                elif path.is_file() and path.suffix.lower() in EXTENSIONS:
                    accepted.append(path)
                else:
                    rejected.append(path.name)
            except OSError as e:
                rejected.append(str(e))
        if accepted:
            ids=[self.catalog.add(p) for p in accepted]
            self.select(ids[0],True)
        if rejected or not accepted:
            msg="Unsupported or unavailable files\n"+"\n".join(rejected[:8]) if rejected else "No supported photographs found."
            QMessageBox.information(self,"Open photographs",msg)
        return bool(accepted)

    def dragEnterEvent(self,e):
        if e.mimeData().hasUrls() or e.mimeData().hasImage():
            e.acceptProposedAction()

    def dropEvent(self,e):
        self.paste(e.mimeData())
        e.acceptProposedAction()

    def paste(self,mime=None):
        if mime is None:
            mime=QApplication.clipboard().mimeData()
        if mime and mime.hasUrls():
            return self.import_files([u.toLocalFile() for u in mime.urls() if u.isLocalFile()])
        if mime and mime.hasImage():
            p=self.catalog.root/"Pasted"/f"Clipboard {uuid4().hex[:10]}.png"
            p.parent.mkdir(exist_ok=True)
            if mime.imageData().save(str(p),"PNG"):
                return self.import_files([p])
        QMessageBox.information(self,"Paste","Copy an image or local file first.")

    def select(self,key,rebuild=False):
        self.commit()
        self.ensure_thumbnail()
        f=self.catalog.frame(key)
        if not f:
            return
        self.key=key
        self.catalog.set("last",key)
        self.path=f['path']
        self.settings=Settings.load(f['edits'])
        self.rail.default_stock=default_stock(self.path)
        self.rail.load(self.settings)
        if rebuild:
            frames=self.catalog.frames()
            self.roll.populate(frames,key)
            # The selected photograph is already being opened at full size.
            # Its uncropped previews can fill both thumbnails without another
            # full decode on the thumbnail thread.
            self.schedule_thumbs([row for row in frames
                                  if row['id'] != key or self.settings.format == '6x6'])
        sample="Sample    ·    " if Path(self.path) in DEMOS else ""
        self.filename.setText(sample+Path(self.path).name+f"    ·    V{f['version']}"+
                              ("      Drop a photo or folder anywhere" if sample else ""))
        self.filename.setToolTip(self.path)
        self.info.clear()
        self.count.setText(f"{self.roll.currentRow()+1}   /   {self.roll.count()}")
        self.viewer.clear()
        self.grid.setChecked(self.settings.format=="6x6")
        self.viewer.reveal(False)
        self.negative.setChecked(False)
        self.update_view()
        self.switch(0 if rebuild or self.mode==3 else self.mode)

    def choose_from_table(self,key,original):
        self.select(key,True)
        if original:
            self.set_comparison("split",self.viewer)

    def roll_changed(self,item,_):
        if item:
            self.select(item.data(Qt.UserRole)[0])

    def schedule_thumbs(self,frames):
        for f in frames:
            k=f['id']
            if (k not in self.originals or k not in self.thumbs) and k not in self.pending:
                self.pending.add(k)
                self.thumbnails.submit(thumbnail,k,f['path'],f['edits'],latest=False)

    def ensure_thumbnail(self):
        # Leaving the darkroom can cancel the render that normally fills the roll.
        if self.key is not None and self.key not in self.thumbs and self.key not in self.pending:
            self.schedule_thumbs([self.catalog.frame(self.key)])

    def receive_thumb(self,event):
        _,topic,data=event
        if self.closed:
            return
        if topic=="badthumb":
            key,reason=data
            self.pending.discard(key)
            for i in range(self.roll.count()):
                item=self.roll.item(i)
                if item.data(Qt.UserRole)[0]==key:
                    item.setToolTip(reason)
            return
        if topic!="thumb":
            return
        key,edits,im=data
        f=self.catalog.frame(key)
        if not f:
            self.pending.discard(key)
            return
        if edits is None:
            self.originals[key]=im
        else:
            self.pending.discard(key)
            if key in self.thumbs:
                return
            if f['edits']!=edits:
                self.schedule_thumbs([f])
                return
            self.thumbs[key]=im
        self.roll.viewport().update()
        self.table.fill(key,edits is None,im)

    def duplicate(self):
        self.commit()
        self.select(self.catalog.add(self.path,self.settings),True)

    def context(self,pos):
        item=self.roll.itemAt(pos)
        if not item:
            return
        self.roll.setCurrentItem(item)
        m=QMenu(self)
        m.addAction("Suggest developments…",lambda:self.advise("suggest"))
        m.addAction("Match reference…",lambda:self.advise("match"))
        m.addAction("Virtual rolls…",self.batch_roll)
        m.addSeparator()
        m.addAction("New virtual copy",self.duplicate)
        m.addAction("Export…",self.export_dialog)
        m.addSeparator()
        m.addAction("Remove from roll",self.remove_frame)
        m.exec(self.roll.mapToGlobal(pos))
        m.deleteLater()

    def remove_frame(self):
        if QMessageBox.question(self,"Remove this version?","Its edits will be removed from the roll. The original file will stay on disk.")!=QMessageBox.Yes:
            return
        self.catalog.remove(self.key)
        self.thumbs.pop(self.key,None)
        self.originals.pop(self.key,None)
        self.key=None
        frames=self.catalog.frames()
        self.select(frames[max(0,self.roll.currentRow()-1)]['id'] if frames else self.catalog.add(DEMOS[0]),True)

    def commit(self):
        if self.key is not None:
            self.catalog.edit(self.key,self.settings)

    @property
    def original_selected(self):
        return self.rail.picker.stock is None

    def show_original(self):
        # Original is a view of the source. Leave the recipe and undo history intact.
        if self.mode!=0:
            self.switch(0)
        self.set_comparison("single",self.viewer)
        self.negative.setChecked(False)
        self.update_view()
        self.rail.picker.stock=None
        self.viewer.reveal(True)

    def leave_original(self):
        if self.original_selected:
            self.rail.picker.stock=self.settings.stock
            self.viewer.reveal(False)

    def change(self,settings,commit=True):
        self.leave_original()
        old=self.settings
        self.settings=settings
        if settings.stock!=old.stock:
            self.sheet_anchor=settings.stock//6*6
        if commit:
            self.commit()
            self.render.stop()
            self.thumbs.pop(self.key,None)
            if self.mode in (1,2,4):
                self.ensure_thumbnail()
            self.rail.load(settings)
            self.roll.setdata(self.roll.currentItem(),self.catalog.frame(self.key))
        if settings.format!=old.format:
            self.viewer.clear()
            self.viewer.grid=settings.format=="6x6"
            self.grid.setChecked(self.viewer.grid)
        if self.mode==3:
            self.switch(0)
        else:
            # Coalesce pointer events to the next available render. Restarting
            # on each move would starve the renderer during continuous drags.
            self.adjusting = not commit
            if commit or not self.debounce.isActive():
                self.debounce.start(0)

    def history(self,direction):
        self.change(self.catalog.edit(self.key,direction=direction))

    def magnify(self,factor):
        if self.mode==4:
            self.strata.magnify(factor,follow=True)
        else:
            self.viewer.magnify(factor)

    def enter_film(self,factor,offset):
        # The image, meter reading and monitor-managed overview belong to
        # the current development. Reuse them instead of decoding again.
        v=self.viewer
        if (self.mode!=0 or self.closed or self.loading or self.debounce.isActive()
                or self.developer.source is None or self.settings.invert):
            return False
        tail=v.distance
        self.switch(4,through=True)
        s=self.strata
        s.magnify(factor,None,offset.x(),offset.y())
        if tail:
            s.magnify(math.exp(tail),None,offset.x(),offset.y(),smooth=True)
        return True

    def fit_view(self):
        if self.mode==4 and not self.strata.through:
            self.strata.fit()
        else:
            self.viewer.reset()
            if self.mode==4:
                # Wheel entry goes straight back to the darkroom on Fit.
                self.strata.camera.reset_angles(face_on=True)
                self.switch(0)

    def switch(self,mode,*,through=False):
        self.viewer.cancel_zoom()
        if mode!=0:
            self.leave_original()
        # Space may be released in another workspace, outside the darkroom.
        if mode!=0 and self.viewer.original_held:
            self.viewer.reveal(False)
        if self.mode==4 and mode!=4:
            self.strata.end()
            self.panel.setChecked(self.old_rail)
        if mode==4:
            if self.strata is None:
                from .strata import Strata
                self.strata=Strata(self)
                self.stack.addWidget(self.strata)
            if self.mode!=4:
                self.old_rail=self.panel.isChecked()
                self.panel.setChecked(False)
            self.strata.start(self.key,through)
        self.mode=mode
        self.sheet_anchor=self.settings.stock//6*6
        self.adjusting=False
        if mode!=0:
            self.ensure_thumbnail()
        self.debounce.stop()
        self.viewport_timer.stop()
        self.render.stop()
        self.scope.setChecked(mode==4)
        self.scope.setText(" Close Strata" if mode==4 else " Microscope")
        self.nav.select(mode if mode<4 else 0)
        for ctl in (self.negative,self.split,self.grid,self.suggest):
            ctl.setVisible(mode==0)
        for ctl in (self.scope,self.fit,self.plus,self.minus):
            ctl.setVisible(mode in (0,4))
        self.modes.setVisible(mode==4)
        self.dual.setVisible(mode==4)
        self.panel.setVisible(mode!=3)
        self.hint.setVisible(mode in (1,2,3))
        self.previous_sheet.setVisible(mode==1)
        self.next_sheet.setVisible(mode==1)
        self.hint.setText({1:"Locked exposure    ·    Select a stock",2:"One-stop increments    ·    Select an exposure",3:"Originals and virtual copies"}.get(mode,""))
        self.collapse()
        self.stack.setCurrentWidget(self.strata if mode==4 else self.table if mode==3 else self.comparison if mode in (1,2) else self.viewer)
        self.loading=False
        self.update_zoom()
        if through:
            self.strata.from_viewer(self.viewer,self.developer)
            return
        self.request()

    def request(self):
        if self.closed:
            return
        if self.mode == 0 and getattr(self, "adjusting", False) and self.loading:
            # Let the running frame reach the screen instead of interrupting it.
            self.debounce.start(2)
            return
        self.status.clear()
        self.status.setToolTip("")
        if self.mode==3:
            self.table.populate(self.catalog.frames(),self.key,self.thumbs,self.originals)
            return
        if self.mode in (1,2):
            start=sheet_offset(self.sheet_anchor)
            if self.mode==1:
                self.hint.setText(f"Stocks   {start+1}–{min(start+6,len(STOCKS))}  /  {len(STOCKS)}")
            names=STOCKS[start:start+6] if self.mode==1 else ["−2 EV","−1 EV","0 EV","+1 EV","+2 EV"]
            self.comparison.setup(names,self.settings.stock-start if self.mode==1 else self.settings.exposure+2)
        self.loading=True
        # During a drag the active positive keeps full resolution, color
        # management and grain. Regenerate both sides on release or on demand.
        self.developer.positive_only = bool(self.mode == 0 and self.adjusting
                                           and not self.viewer.negative_mode
                                           and not self.viewer.negative.isNull())
        self.viewer.clear_detail()
        if not self.adjusting:
            self.status.setText("Developing…")
        mode=6 if self.mode==4 else self.mode
        preview_settings=replace(self.settings,stock=self.sheet_anchor) if mode==1 else self.settings
        self.render.submit(self.developer.process,self.path,preview_settings,mode,1600 if mode in (0,6) else 640)

    def receive(self,event):
        ticket,topic,data=event
        if ticket!=self.render.ticket or self.closed:
            return
        v=self.viewer
        if topic=="meta":
            w,h,pitch,ev,device=data
            v.dimensions=(w,h)
            v.pitch=pitch
            gate="6 × 6  ·  Center crop" if self.settings.format=="6x6" else self.settings.format
            self.info.setText(f"{w} × {h}    ·    {gate}    ·    {device.upper()}")
            self.info.setToolTip(f"Meter correction {ev:+.2f} EV    ·    {pitch:.2f} µm per source pixel")
        elif topic=="error":
            self.status.setText("Could not develop")
            self.status.setToolTip(data)
            v.clear()
            v.msg=data
            self.loading=False
            self.stack.setCurrentWidget(v)
        elif topic=="original":
            if v.original is not data:
                v.original=data
                if self.settings.format != "6x6" and self.key not in self.originals:
                    self.originals[self.key]=data.scaled(540,540,Qt.KeepAspectRatio,Qt.SmoothTransformation)
                v.update()
        elif topic=="negative":
            v.negative=data
            v.update()
        elif topic=="tile":
            i,im=data
            self.comparison.tiles[i]=im
            self.comparison.update()
        elif topic in ("positive","ready","overview"):
            self.loading=False
            self.status.clear()
            if topic=="positive":
                v.develop(data)
                if not self.adjusting:
                    self.thumbs[self.key]=data.scaled(440,440,Qt.KeepAspectRatio,Qt.SmoothTransformation)
                    self.roll.viewport().update()
                if v.zoom>1.:
                    self.viewport_timer.start(25)
            if topic=="overview":
                self.stack.setCurrentWidget(self.strata)
                self.strata.bind(self.developer.source,self.settings,self.developer.ev,data)
        elif topic=="detail":
            if data[0]==v.region():
                v.detail_region,v.detail,v.detail_original,v.detail_negative=data
                v.update()
                self.status.clear()

    def sheet_page(self,delta):
        # Page by the original six-slot anchors, even if the last page overlaps.
        self.sheet_anchor=((self.sheet_anchor//6+delta)%((len(STOCKS)+5)//6))*6
        self.request()

    def apply_tile(self,index):
        self.change(replace(self.settings,stock=sheet_offset(self.sheet_anchor)+index) if self.mode==1 else replace(self.settings,exposure=index-2))
        self.switch(0)

    def cycle_comparison(self):
        if self.mode in (0,4):
            view=self.strata if self.mode==4 else self.viewer
            self.set_comparison({"single":"split","split":"compare","compare":"single"}[view.comparison],view)

    def set_comparison(self,mode,view):
        if view is self.viewer:
            self.leave_original()
        view.compare(mode)
        ctl=self.dual if view is self.strata else self.split
        label,tip={"single":("Split","Split with a draggable divider"),
                   "split":("Compare","Compare side by side"),
                   "compare":("Default view","Return to the default view")}[mode]
        ctl.setText(" "+label)
        ctl.setAccessibleName(label)
        ctl.setToolTip(tip+"  ·  B")
        ctl.setChecked(mode!="single")

    def update_view(self):
        self.viewer.negative_mode=self.negative.isChecked()
        if self.viewer.negative_mode:
            self.leave_original()
        self.viewer.grid=self.grid.isChecked()
        if self.viewer.negative_mode and self.developer.positive_only:
            self.developer.positive_only=False
            self.debounce.start(0)
        self.viewer.update()

    def viewport_changed(self):
        self.update_zoom()
        self.viewport_timer.start(45)

    def update_zoom(self):
        v=self.viewer
        self.fit.setText("Fit" if self.mode==4 or v.zoom==1 else f"{v.zoom:.1f}×")

    def detail(self):
        if self.loading or self.closed or self.mode!=0:
            return
        v=self.viewer
        if v.zoom>1 and not v.original.isNull():
            self.render.submit(self.developer.process,self.path,self.settings,5,1600,v.region())

    def scope_mode(self):
        self.switch(0 if self.mode==4 else 4)

    def collapse(self):
        if self.mode==4 and self.panel.isChecked():
            self.strata.inspector.show()
        self.rail.setVisible(self.mode!=3 and self.panel.isChecked())

    def show_jobs(self):
        self.queue.show()
        self.queue.raise_()
        self.queue.activateWindow()

    def export_dialog(self):
        self.commit()
        dlg=ExportDialog(self)
        if dlg.exec()==QDialog.Accepted:
            self.queue.pump()
            self.show_jobs()
        dlg.deleteLater()

    def studio(self,page=0):
        from .studio import Studio
        dlg=Studio(self,self.path,self.settings,page)
        if dlg.exec():
            self.change(dlg.settings)
        dlg.deleteLater()

    def video(self):
        from .motion import MotionDialog
        dlg=MotionDialog(parent=self,settings=self.settings,path=None)
        dlg.exec()
        dlg.deleteLater()

    def batch_roll(self):
        from .roll_ui import RollDialog
        self.commit()
        dlg=RollDialog(self)
        if dlg.exec():
            for k in dlg.keys:
                self.thumbs.pop(k,None)
            # select() commits the displayed version before switching.
            self.settings=Settings.load(self.catalog.frame(self.key)['edits'])
            self.select(self.key,True)
        dlg.deleteLater()

    def advise(self, mode):
        from .advisor_ui import AdvisorDialog
        dlg=AdvisorDialog(self,self.path,self.settings,mode)
        if dlg.exec():
            if dlg.profile_name:
                self.catalog.save(dlg.profile_name,dlg.settings)
            self.change(dlg.settings)
        dlg.deleteLater()

    def menu(self):
        m=QMenu(self)
        m.addAction("Open photographs…\tCtrl+O",self.open_files)
        m.addAction("Open folder…\tCtrl+Shift+O",self.open_folder)
        m.addAction("Paste photograph\tCtrl+V",lambda:self.paste())
        m.addAction("Open sample photographs",lambda:self.import_files(DEMOS))
        m.addSeparator()
        m.addAction("Suggest developments…",lambda:self.advise("suggest"))
        m.addAction("Match reference…",lambda:self.advise("match"))
        m.addAction("Virtual rolls…",self.batch_roll)
        m.addAction("Develop video…",self.video)
        m.addSeparator()
        for i,title in enumerate(("Vintage optics…","Chemistry & film age…","Print, invert & scan…","Masks & scopes…")):
            m.addAction(title,lambda p=i:self.studio(p))
        m.addAction("Calibrate film profile…",lambda:self.advise("profile"))
        if self.settings.calibration:
            m.addAction("Clear profile correction",lambda:self.change(replace(self.settings,calibration=())))
        m.addSeparator()
        m.addAction("New virtual copy\tCtrl+D",self.duplicate)
        m.addAction("Remove version…",self.remove_frame)
        from .exchange import exchange
        exchange_menu=m.addMenu("Exchange")
        for operation,title in (("import","Load recipe…"),("save","Share recipe…"),("cube","Export 3D LUT…")):
            exchange_menu.addAction(title,lambda k=operation:exchange(self,k))
        reduced=m.addAction("Reduce motion")
        reduced.setCheckable(True)
        reduced.setChecked(not self.viewer.motion)
        reduced.toggled.connect(self.motion)
        m.addSeparator()
        m.addAction("Keyboard shortcuts\tF1",self.help)
        from .updates import check_updates
        m.addAction("Updates and rollback…",lambda:check_updates(self))
        m.addAction("About Silvercellar",self.about)
        m.exec(self.cursor().pos())
        m.deleteLater()

    def motion(self,flag):
        self.catalog.set("reduced",flag)
        self.viewer.motion=not flag

    def about(self):
        QMessageBox.about(self,"About Silvercellar",
            f"Silvercellar {__version__}   ·   Offline film darkroom\n\n"
            "Built with spektrafilm by Andrea Volpato. Silvercellar adapts its profiles and scanning transforms under CC BY-SA 4.0.\n"
            "https://github.com/andreavolpato/spektrafilm\n\n"
            "Code under GPLv3. Icons by Lucide. Sample photography from Poly Haven (CC0).\n\n"
            "Film simulations estimate spectra and development from RGB. Night and Chrome are creative variants.")

    def help(self):
        QMessageBox.information(self,"Keyboard shortcuts",
            "Open photo    Ctrl+O          Folder    Ctrl+Shift+O\nPaste    Ctrl+V          New copy    Ctrl+D\n"
            "Export    Ctrl+E          Queue    Ctrl+J\nUndo    Ctrl+Z          Redo    Ctrl+Y\n\n"
            "Select film    1–6          Previous / next    ← / →\nOriginal    Hold Space          Split / Compare / Default view    B\n"
            "Negative    N          Crop grid    G\nMicroscope    M          Adjustments    Tab\n"
            "Zoom into grains    Scroll or + / −          Fit    0\nPan    Drag          Darkroom    Esc\n\n"
            "Double-click a slider to reset it. \nStrata    Drag to orbit · Alt to roll · Shift to pan · R to reset\nClick a grain to inspect it. Double-click a spot on the photo to zoom in.")

    def shortcuts(self):
        actions={"Ctrl+O":self.open_files,"Ctrl+Shift+O":self.open_folder,"Ctrl+V":self.paste,
                 "Ctrl+D":self.duplicate,"Ctrl+E":self.export_dialog,"Ctrl+J":self.show_jobs,
                 "Ctrl+Z":lambda:self.history(-1),"Ctrl+Y":lambda:self.history(1),
                 "Ctrl+Shift+Z":lambda:self.history(1),"F1":self.help,"M":self.scope_mode,
                 "G":self.grid.click,"B":self.cycle_comparison,"N":self.negative.click,
                 "Esc":lambda:self.switch(0),"0":self.fit_view,
                 "R":lambda:self.strata.reset() if self.mode==4 else None,
                 "+":self.plus.click,"=":self.plus.click,"-":self.minus.click}
        for i in range(6):
            actions[str(i+1)]=lambda i=i:self.rail.apply(stock=i)
        for key,fn in actions.items():
            sh=QShortcut(QKeySequence(key),self)
            sh.activated.connect(fn)

    def eventFilter(self,obj,e):
        if e.type()==QEvent.WindowDeactivate and obj is self and not self.original_selected:
            self.viewer.reveal(False)
        if e.type() in (QEvent.KeyPress,QEvent.KeyRelease) and QApplication.activeWindow() is self and not QApplication.activePopupWidget():
            if e.key()==Qt.Key_Space and self.mode==0:
                if not e.isAutoRepeat() and not self.original_selected:
                    self.viewer.reveal(e.type()==QEvent.KeyPress)
                return True
            if e.type()==QEvent.KeyPress:
                if e.key()==Qt.Key_Tab:
                    self.panel.click()
                    return True
                if e.key() in (Qt.Key_Left,Qt.Key_Right) and not self.rail.isAncestorOf(self.focusWidget()) and self.mode!=4:
                    self.roll.setCurrentRow(max(0,min(self.roll.count()-1,self.roll.currentRow()+(1 if e.key()==Qt.Key_Right else -1))))
                    return True
        return super().eventFilter(obj,e)

    def resizeEvent(self,e):
        super().resizeEvent(e)
        self.folder.setVisible(self.width()>1110)
        for i,b in enumerate(self.nav.buttons):
            b.setIconSize(QSize(16,16) if self.width()>1110 else QSize(0,0))
        if self.mode==3:
            self.debounce.start(180)

    def closeEvent(self,e):
        self.closed=True
        self.commit()
        self.debounce.stop()
        self.viewport_timer.stop()
        QApplication.instance().removeEventFilter(self)
        self.queue.shutdown()
        if self.strata:
            self.strata.end(closing=True)
        self.render.close()
        self.thumbnails.close()
        from .updates import install_on_quit
        install_on_quit(self)
        self.catalog.db.close()
        super().closeEvent(e)
