"""Background export queue with restartable, immutable jobs."""
from pathlib import Path
from threading import Event
from PySide6.QtCore import Qt, Signal, QTimer, QUrl, QStandardPaths
from PySide6.QtGui import QDesktopServices
from PySide6.QtWidgets import (QWidget, QDialog, QLineEdit, QCheckBox, QComboBox, QFileDialog,
    QScrollArea, QProgressBar, QMessageBox)
from .theme import label,button,box,rule,icon
from .workers import Lane,export_job
from .model import FORMATS,STOCKS,Settings,DATA

class ExportDialog(QDialog):
    def __init__(self,parent):
        super().__init__(parent)
        self.setWindowTitle("Export photographs")
        self.setFixedWidth(480)
        db=parent.catalog
        layout=box(self,True,24,13)
        layout.addWidget(label("Export photographs","title"))
        self.scope=QComboBox()
        self.frames=[db.frame(parent.key)]
        self.groups=[self.frames,[f for f in db.frames() if f['path']==self.frames[0]['path']],
                     [f for f in db.frames() if Path(f['path']).parent!=DATA/"demos"],db.frames()]
        for name,group in zip(["Current version","All versions of this photo","All imports (exclude demos)","Entire roll"],self.groups):
            self.scope.addItem(f"{name}    ·    {len(group)}")
        for name,keys in db.get("rolls",{}).items():
            indices=set(keys)
            members=[row for row in self.groups[3] if row["id"] in indices]
            self.groups.append(members)
            self.scope.addItem(f"Roll   ·   {name}   ({len(members)})")
        layout.addWidget(self.scope)
        layout.addWidget(label("FILE TYPE","kicker"))
        self.kind=QComboBox()
        self.kind.addItems(list(FORMATS.values()))
        self.preview_original=parent.original_selected
        self.kind.setCurrentIndex(list(FORMATS).index("original") if self.preview_original else db.get("format",0))
        layout.addWidget(self.kind)
        self.strip=QCheckBox("Remove GPS metadata")
        self.strip.setChecked(db.get("strip_gps",True))
        layout.addWidget(self.strip)
        layout.addWidget(label("SAVE TO","kicker"))
        row=box()
        default=Path(QStandardPaths.writableLocation(QStandardPaths.PicturesLocation))/"Silvercellar"
        self.path=QLineEdit(db.get("dest",str(default)))
        row.addWidget(self.path)
        row.addWidget(button("","folder-open",self.browse,"Choose export folder"))
        layout.addLayout(row)
        self.note=label("","dim")
        self.note.setWordWrap(True)
        layout.addWidget(self.note)
        self.kind.currentIndexChanged.connect(self.update_note)
        self.update_note()
        row=box()
        row.addStretch()
        row.addWidget(button("Cancel",action=self.reject))
        ok=button("Export","download",self.submit,style="primary")
        ok.setDefault(True)
        row.addWidget(ok)
        layout.addLayout(row)

    def browse(self):
        folder=QFileDialog.getExistingDirectory(self,"Destination", self.path.text())
        if folder:
            self.path.setText(folder)

    def update_note(self):
        self.code=list(FORMATS)[self.kind.currentIndex()]
        self.strip.setVisible(self.code not in ("original","exr"))
        prefix="This format exports the saved development. " if self.preview_original and self.code!="original" else ""
        self.note.setText(prefix+("Exact copies include all original metadata, including GPS." if self.code=="original"
                           else "Scene-linear float RGB with sRGB primaries and no GPS." if self.code=="exr"
                           else "Full resolution at the selected crop. Color profile embedded.")+
                          " Existing files are always preserved.")

    def submit(self):
        group=self.groups[self.scope.currentIndex()]
        dest=Path(self.path.text().strip()).expanduser()
        if not group or not dest.is_absolute():
            QMessageBox.warning(self,"Export","Choose photos and an absolute destination folder.")
            return
        db=self.parent().catalog
        db.set("dest",str(dest))
        if not self.preview_original or self.code!="original":
            db.set("format",self.kind.currentIndex())
        db.set("strip_gps",self.strip.isChecked())
        db.enqueue(group,dest,self.code,self.strip.isChecked())
        self.accept()

class Queue(QDialog):
    changed=Signal(str)
    def __init__(self,parent):
        super().__init__(parent)
        self.setWindowTitle("Development queue")
        self.resize(532,440)
        self.db=parent.catalog
        self.paused=self.db.get("paused",False)
        self.worker=Lane(self.receive,"export")
        self.current=None
        self.closed=False
        self.control=Event()
        self.percent=0
        self.eta=0
        self.interrupt="queued"
        layout=box(self,True,18,12)
        row=box()
        row.addWidget(label("Development queue","title"))
        row.addStretch()
        self.toggle=button("Pause","pause",self.pause,style="rim")
        row.addWidget(self.toggle)
        layout.addLayout(row)
        self.scroll=QScrollArea()
        self.scroll.setWidgetResizable(True)
        layout.addWidget(self.scroll)
        row=box()
        row.addWidget(button("Clear finished",action=self.clear))
        row.addStretch()
        row.addWidget(button("Close",action=self.close,style="rim"))
        layout.addLayout(row)
        QTimer.singleShot(0,self.pump)

    def clear(self):
        self.db.clear()
        self.refresh()

    def showEvent(self,e):
        self.refresh()

    def pause(self):
        self.paused=not self.paused
        self.db.set("paused",self.paused)
        if self.paused and self.current:
            self.control.set()
        self.pump()

    def action(self,key,what):
        if what=="priority":
            self.db.prioritize(key)
            if self.current:
                self.control.set()
        elif self.current==key:
            self.interrupt=what
            self.control.set()
        else:
            self.db.update(key,what)
        self.pump()

    def pump(self):
        if self.closed:
            return
        if not self.paused and not self.current:
            job=self.db.claim()
            if job:
                self.current=job['id']
                self.percent=self.eta=0
                self.control=Event()
                self.interrupt="queued"
                self.worker.submit(export_job,dict(job),self.control)
        self.refresh()

    def receive(self,event):
        ticket,topic,data=event
        if self.current is None or ticket!=self.worker.ticket:
            return
        if topic=="progress":
            self.percent,self.eta=data
            self.changed.emit(f"Export  {self.percent:.0%}")
            if self.isVisible() and hasattr(self,"bar"):
                self.progress()
        else:
            self.db.update(self.current,self.interrupt if topic=="halted" else topic,data or "")
            self.current=None
            self.pump()

    def progress(self):
        self.bar.setValue(round(100*self.percent))
        self.time.setText(f"   {self.percent:.0%}    ·    {self.eta} s left" if self.percent else "   Preparing…")

    def refresh(self):
        jobs=self.db.jobs()
        n=sum(j['state'] in ('running','queued') for j in jobs)
        failed=sum(j['state']=='error' for j in jobs)
        self.changed.emit(("Paused" if self.paused else "Queue")+f"  {n}" if n else f"Failed  {failed}" if failed else "Queue")
        if not self.isVisible():
            return
        self.toggle.setText(" Resume" if self.paused else " Pause")
        self.toggle.setIcon(icon("play" if self.paused else "pause"))
        root=QWidget()
        v=box(root,True,(3,0,12,10),8)
        if not jobs:
            v.addWidget(label("Your exports will appear here.","dim"))
        for j in jobs:
            key,state=j['id'],j['state']
            line=box()
            cap=label(Path(j['path']).name)
            cap.setMaximumWidth(272)
            cap.setToolTip(j['path'])
            line.addWidget(cap)
            line.addStretch()
            line.addWidget(label(state.title(),"warn" if state in ('error','running') else "dim"))
            if state=="queued":
                line.addWidget(button("","arrow-up-to-line",lambda k=key:self.action(k,"priority"),"Develop first"))
            if state in ("queued","running"):
                line.addWidget(button("","x",lambda k=key:self.action(k,"cancelled"),"Cancel export"))
            if state in ("cancelled","error"):
                line.addWidget(button("","rotate-ccw",lambda k=key:self.action(k,"queued"),"Retry"))
            if state=="done":
                line.addWidget(button("","folder-open",lambda d=j['dest']:QDesktopServices.openUrl(QUrl.fromLocalFile(d)),j['result']))
            v.addLayout(line)
            info=box()
            info.addWidget(label(STOCKS[Settings.load(j['edits']).stock]+"   ·   "+j['kind'].upper(),"dim"))
            if state=="running":
                self.time=label("","number")
                self.bar=QProgressBar()
                self.bar.setTextVisible(False)
                self.bar.setFixedHeight(4)
                info.addWidget(self.time)
                self.progress()
            info.addStretch()
            v.addLayout(info)
            if state=="running":
                v.addWidget(self.bar)
            if state in ("error","done"):
                msg=label(j['result'],"dim")
                msg.setWordWrap(True)
                msg.setTextInteractionFlags(Qt.TextSelectableByMouse)
                v.addWidget(msg)
            v.addWidget(rule())
        v.addStretch()
        self.scroll.setWidget(root)

    def shutdown(self):
        self.closed=True
        self.control.set()
        self.worker.close()
        if self.current:
            # The atomic rename may already have succeeded while the result
            # signal was still waiting for the GUI thread. Commit it exactly once.
            future=self.worker.future
            state,result=("halted",None) if future.cancelled() else future.result()
            self.db.update(self.current,self.interrupt if state=="halted" else state,result or "")
            self.current=None
