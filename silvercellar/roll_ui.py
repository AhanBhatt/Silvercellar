"""Select, meter and proof a named subset of catalog versions."""
from pathlib import Path
from dataclasses import replace
from PySide6.QtCore import Qt,QRectF
from PySide6.QtGui import QPixmap,QPainter,QColor
from PySide6.QtWidgets import (QDialog, QComboBox, QTableWidget, QTableWidgetItem,
    QWidget, QCheckBox, QInputDialog, QHeaderView, QDoubleSpinBox, QMessageBox, QSplitter)
from .theme import box, button, label
from . import rolls
from .workers import Lane,bitmap
from .model import Settings,STOCKS


def meter_task(emit,stop,rows):
    readings,errors=rolls.analyze(rows,lambda i,n:emit('progress',f"Metering {i} / {n}"),stop.is_set)
    emit('metered',(readings,errors))


def proof_task(emit,stop,rows,plans):
    rolls.compare(rows,plans,lambda i,j,a:emit("tile",(i,j,bitmap(a))),stop.is_set)
    emit('progress',f"Compared {len(rows)} photographs  ·  Select a column to apply")


class ProofSheet(QWidget):
    """All twenty triptychs fit at once, with aligned A, B and C columns."""
    def __init__(self,parent):
        super().__init__(parent)
        self.tiles={}
        self.rows=0

    def paintEvent(self,event):
        import math
        from .viewer import fit
        if not self.rows:return
        p=QPainter(self)
        p.setRenderHint(QPainter.SmoothPixmapTransform)
        cols=min(self.rows,3 if self.rows>10 else 2)
        rows=math.ceil(self.rows/cols)
        ww,hh=self.width()/cols,self.height()/rows
        tw=(ww-42)/3
        for i in range(self.rows):
            x,y=i%cols*ww,i//cols*hh
            p.fillRect(QRectF(x,y,ww-4,hh-4),QColor('#1c1d1f'))
            p.setPen(QColor('#ffb463'))
            p.drawText(QRectF(x,y,29,hh-4),Qt.AlignCenter,str(i+1))
            for j in range(3):
                rect=QRectF(x+30+tw*j,y+4,tw-3,hh-12)
                image=self.tiles.get((i,j))
                if image:p.drawImage(fit(image,rect),image)


class RollDialog(QDialog):
    def __init__(self,parent):
        super().__init__(parent)
        self.setWindowTitle("Virtual rolls")
        self.resize(1170,720)
        self.catalog=parent.catalog
        self.rows=self.catalog.frames()
        self.worker=Lane(self.receive,"roll")
        self.finished.connect(lambda _:self.worker.close())
        self.readings={}
        self.errors={}
        self.choices=[parent.settings]
        self.names=["Current development"]
        for name,dump in self.catalog.recipes().items():
            self.choices.append(Settings.load(dump))
            self.names.append(name)
        for index in (4,3,5,0,1,2):
            self.choices.append(replace(Settings(),stock=index))
            self.names.append(STOCKS[index])
        main=box(self,True,16,10)
        bar=box()
        self.roll=QComboBox()
        self.roll.addItems(["All frames",*self.catalog.get("rolls",{})])
        self.roll.currentIndexChanged.connect(self.select_roll)
        bar.addWidget(self.roll)
        bar.addWidget(button("Save selection…",action=self.save))
        self.group=QComboBox()
        self.group.addItem("All lighting")
        self.group.currentIndexChanged.connect(self.filter)
        bar.addWidget(self.group)
        for text,on in (("All",True),("None",False)):
            bar.addWidget(button(text,action=lambda value=on:self.mark(value)))
        bar.addStretch()
        bar.addWidget(button("Match reference…",action=self.reference,style="rim"))
        main.addLayout(bar)
        self.list=QTableWidget(len(self.rows),4)
        self.list.setHorizontalHeaderLabels(["Frame","Light","Review","± EV"])
        self.list.horizontalHeader().setSectionResizeMode(0,QHeaderView.Stretch)
        self.list.setColumnWidth(1,145)
        self.list.setColumnWidth(2,70)
        self.list.setColumnWidth(3,87)
        self.list.verticalHeader().hide()
        for i,row in enumerate(self.rows):
            name=QTableWidgetItem(Path(row['path']).name+"   V"+str(row['version']))
            name.setFlags(Qt.ItemIsEnabled|Qt.ItemIsUserCheckable)
            name.setToolTip(row['path'])
            name.setCheckState(Qt.Checked)
            self.list.setItem(i,0,name)
            ev=QDoubleSpinBox()
            ev.setRange(-4,4)
            ev.setSingleStep(.1)
            self.list.setCellWidget(i,3,ev)
        self.proofs=QTableWidget(0,3)
        self.proofs.horizontalHeader().setSectionResizeMode(QHeaderView.Stretch)
        self.proofs.setEditTriggers(QTableWidget.NoEditTriggers)
        self.proofs.cellClicked.connect(lambda i,j:self.which.setCurrentIndex(j))
        self.proofs.setHorizontalHeaderLabels(["A","B","C"])
        self.proofs.verticalHeader().setDefaultSectionSize(126)
        self.sheet=ProofSheet(self)
        self.split=split=QSplitter()
        split.addWidget(self.list)
        split.addWidget(self.proofs)
        split.setSizes([465,655])
        main.addWidget(split,1)
        main.addWidget(self.sheet,1)
        self.sheet.hide()
        row=box()
        self.selectors=[]
        for i,k in enumerate("ABC"):
            row.addWidget(label(k,"kicker"))
            c=QComboBox()
            c.addItems(self.names)
            c.setCurrentIndex(i)
            self.selectors.append(c)
            row.addWidget(c,1)
        self.auto=QCheckBox("Balance by group")
        self.auto.setChecked(True)
        row.addWidget(self.auto)
        self.compare=button("Compare 20",action=self.proof,style="rim")
        self.compare.setEnabled(False)
        row.addWidget(self.compare)
        self.fit_button=button("Fit all",action=self.fit_all,toggle=True,tip="Show triptychs in A / B / C order")
        self.fit_button.setEnabled(False)
        row.addWidget(self.fit_button)
        main.addLayout(row)
        bar=box()
        self.status=label("Reading light…","dim")
        self.status.setWordWrap(True)
        bar.addWidget(self.status,1)
        self.which=QComboBox()
        self.which.addItems(["Use A","Use B","Use C"])
        bar.addWidget(self.which)
        bar.addWidget(button("Cancel",action=self.reject))
        self.go=button("Develop checked",action=self.apply,style="primary")
        self.go.setEnabled(False)
        bar.addWidget(self.go)
        main.addLayout(bar)
        self.worker.submit(meter_task,self.rows)

    def mark(self,value):
        for i in range(len(self.rows)):
            if not self.list.isRowHidden(i):
                self.list.item(i,0).setCheckState(Qt.Checked if value else Qt.Unchecked)

    def select_roll(self,*_):
        rolls_map=self.catalog.get("rolls",{})
        selected=set(rolls_map.get(self.roll.currentText(),[]))
        for i,r in enumerate(self.rows):
            ok=not self.roll.currentIndex() or r["id"] in selected
            self.list.item(i,0).setCheckState(Qt.Checked if ok else Qt.Unchecked)
        self.filter()

    def filter(self,*_):
        group=self.group.currentText()
        for i,r in enumerate(self.rows):
            info=self.readings.get(r['id'])
            self.list.setRowHidden(i,bool(self.group.currentIndex()) and (not info or info.group!=group))

    def selected(self):
        return [r for i,r in enumerate(self.rows) if not self.list.isRowHidden(i) and
                self.list.item(i,0).checkState()==Qt.Checked]

    def save(self):
        name,ok=QInputDialog.getText(self,"Save virtual roll","Roll name")
        name=name.strip()
        if ok and name and name!="All frames" and self.selected():
            if self.roll.findText(name)>=0:
                if QMessageBox.question(self,"Replace roll?",name)!=QMessageBox.Yes: return
            else: self.roll.addItem(name)
            rolls.save_roll(self.catalog,name,[r['id'] for r in self.selected()])
            self.roll.setCurrentText(name)

    def reference(self):
        from .advisor_ui import AdvisorDialog
        parent=self.parent()
        dlg=AdvisorDialog(self,parent.path,parent.settings,"match")
        if dlg.exec():
            if dlg.profile_name:
                self.catalog.save(dlg.profile_name,dlg.settings)
            self.choices.append(dlg.settings)
            for c in self.selectors:
                c.addItem(dlg.profile_name or f"Reference · {STOCKS[dlg.settings.stock]}")
            self.selectors[self.which.currentIndex()].setCurrentIndex(len(self.choices)-1)
        dlg.deleteLater()

    def receive(self,event):
        ticket,topic,data=event
        if ticket!=self.worker.ticket: return
        if topic in ("error","progress"):
            self.status.setText(data)
        if topic=="metered":
            self.readings,self.errors=data
            self.group.addItems(sorted({r.group for r in self.readings.values()}))
            _,flagged=rolls.batch(self.readings,self.choices[0],self.rows)
            for i,r in enumerate(self.rows):
                key=r['id']
                self.list.setItem(i,1,QTableWidgetItem(self.readings[key].group if key in self.readings else "Unavailable"))
                self.list.setItem(i,2,QTableWidgetItem("Outlier" if key in flagged else ""))
                for j in (1,2): self.list.item(i,j).setFlags(Qt.ItemIsEnabled)
                if key in self.errors:
                    self.list.item(i,1).setToolTip(self.errors[key])
                    self.list.item(i,0).setCheckState(Qt.Unchecked)
            self.compare.setEnabled(True)
            self.go.setEnabled(True)
            self.status.setText(f"{len(self.readings)} frames  ·  {len(flagged)} outliers  ·  {len(self.errors)} unavailable")
        if topic=="tile":
            i,j,im=data
            self.sheet.tiles[i,j]=im
            self.sheet.update()
            cell=label()
            cell.setToolTip(self.proofs.verticalHeaderItem(i).toolTip())
            cell.setAlignment(Qt.AlignCenter)
            cell.setPixmap(QPixmap.fromImage(im).scaled(max(64,self.proofs.columnWidth(j)-4),120,
                                                        Qt.KeepAspectRatio,Qt.SmoothTransformation))
            self.proofs.setCellWidget(i,j,cell)

    def plan(self,rows,index):
        selected=self.choices[self.selectors[index].currentIndex()]
        edits={r['id']:self.list.cellWidget(i,3).value() for i,r in enumerate(self.rows)}
        return rolls.batch(self.readings,selected,rows,self.auto.isChecked(),edits)[0]

    def fit_all(self):
        full=self.fit_button.isChecked()
        self.split.setVisible(not full)
        self.sheet.setVisible(full)
        self.fit_button.setText("Review" if full else "Fit all")

    def proof(self):
        rows=[r for r in self.selected() if r['id'] in self.readings][:20]
        self.sheet.tiles={}
        self.sheet.rows=len(rows)
        self.fit_button.setEnabled(bool(rows))
        self.fit_button.setChecked(len(rows)>6)
        self.fit_all()
        self.proofs.clearContents()
        self.proofs.setRowCount(len(rows))
        for i,row in enumerate(rows):
            self.proofs.setVerticalHeaderItem(i,QTableWidgetItem(str(i+1)))
            self.proofs.verticalHeaderItem(i).setToolTip(row['path'])
        self.status.setText("Developing comparison…")
        self.worker.submit(proof_task,rows,[self.plan(rows,i) for i in range(3)])

    def apply(self):
        changes=self.plan(self.selected(),self.which.currentIndex())
        if not changes:
            self.status.setText("Check one or more available frames.")
            return
        self.keys=set(changes)
        rolls.apply_batch(self.catalog,changes)
        self.accept()
