"""On-demand darkroom controls. Preview changes remain local until Apply."""
from dataclasses import replace
from pathlib import Path

from PySide6.QtCore import Qt, Signal, QTimer, QPointF, QRectF
from PySide6.QtGui import QColor, QImage, QPainter, QPen, QPixmap
from PySide6.QtWidgets import (QWidget, QDialog, QComboBox, QCheckBox, QDoubleSpinBox,
    QSpinBox, QScrollArea, QFormLayout, QFileDialog, QStackedWidget, QSizePolicy)

from . import imaging, engine, masks
from .model import Settings, SCANNERS
from .theme import box, label, button, Segments, GOLD
from .viewer import fit
from .workers import Lane, bitmap
from .optics import LENSES
from .darkroom import PRINTS

CONTROLS=(
    (("lens","Lens",tuple(LENSES)),("aperture","Aperture  ƒ",1,22,.1),
     ("blades","Blades · 0 auto",0,16,1),("focus_m","Focus · m",.25,100,.25),
     ("depth_map","Depth map",None),("bokeh","Defocus",0,1,.05),("swirl","Swirl",0,1,.05),
     ("anamorphic","Anamorphic",1,2.4,.1),("softness","Softness",0,1,.05),
     ("ca","Lateral CA", -1,1,.05),("vignette","Vignette · EV",-3,3,.1),
     ("flare","Flare",0,1,.05),("ghosts","Ghosts",0,1,.05),("diffusion","Diffusion",0,1,.05),
     ("distortion","Distortion",-.5,.5,.01)),
    (("age","Years expired",0,80,1.),("storage_c","Storage · °C",-20,45,1.),
     ("exhaustion","Exhaustion",0,1,.05),("temperature","Bath Δ°C",-10,10,.25),
     ("seconds","Exposure · s",.01,7200,1.),("cross_process","Cross-process",0,1,.05),
     ("bleach","Bleach bypass",0,1,.05),("flash","Pre-flash",0,1,.05),
     ("double_path","Second frame",None),("double_ev","Second · EV",-6,4,.25),
     ("leaks","Light leaks",0,1,.05),("scratches","Scratches",0,1,.05),
     ("pressure","Pressure marks",0,1,.05)),
    (("invert","Invert source negative",bool),("restore","Dust repair",0,1,.05),
     ("print_mode","Output",PRINTS),("enlargement","Magnification",1,50,.5),
     ("enlarger_f","Enlarger ƒ",2,32,.5),("print_ev","Brightness · EV",-4,4,.1),
     ("grade","Paper grade",0,5,.25),("texture","Paper surface",0,1,.05),
     ("scanner","Scanner",SCANNERS),("hdr_ev","Input HDR · EV",-8,8,.1),
     ("highlights","Compress highs",0,2,.05),("hdr_gain","Output headroom · EV",0,4,.1)),
    (("protect_skin","Protect skin",0,1,.05),)
)
SCANNER_LABELS=("Neutral","Noritsu HS-1800","Fuji Frontier SP-3000","Nikon Coolscan",
                "Epson V850","Drum","DSLR")
NOTES=(
    "Estimated lens characteristics. Set Defocus for depth blur. A linear depth map uses white for near and mid-grey for focus. Without a map the subject and ground plane are estimated.",
    "Estimated process changes. Bath temperature is relative to the film’s standard process. The second frame fills the gate.",
    "Invert bypasses film capture for scanned negatives. Standard follows the main panel. Scanner looks are estimates. Soft proof affects only this preview.",
    "Drag on the image to paint or set the endpoints. For luminosity, horizontal position selects the tone from black to white. Positive print EV dodges. Negative burns."
)


class Canvas(QWidget):
    stroke=Signal(tuple)
    def __init__(self):
        super().__init__()
        self.setMinimumSize(320,260)
        self.image=QImage()
        self.points=[]
        self.local=False

    def paintEvent(self,_):
        p=QPainter(self)
        p.fillRect(self.rect(),QColor('#101113'))
        if self.image.isNull(): return
        rect=fit(self.image,QRectF(self.rect()))
        p.setRenderHint(QPainter.SmoothPixmapTransform)
        p.drawImage(rect,self.image)
        p.setPen(QPen(QColor(GOLD),2))
        if self.points:
            path=[QPointF(rect.x()+x*rect.width(),rect.y()+y*rect.height()) for x,y in self.points]
            p.drawPolyline(path)

    def mousePressEvent(self,e):
        if not self.local or self.image.isNull(): return
        self.points=[]
        self.mouseMoveEvent(e)

    def mouseMoveEvent(self,e):
        if not self.local or self.image.isNull() or not e.buttons() & Qt.LeftButton: return
        r=fit(self.image,QRectF(self.rect()))
        if r.contains(e.position()):
            self.points.append(((e.position().x()-r.x())/r.width(),(e.position().y()-r.y())/r.height()))
            self.update()

    def mouseReleaseEvent(self,e):
        if self.points:
            self.stroke.emit(tuple(self.points))
            self.points=[]
            self.update()


def softproof(data,path):
    from PIL import Image, ImageCms
    import numpy as np
    srgb=ImageCms.createProfile('sRGB')
    profile=ImageCms.getOpenProfile(path)
    transform=ImageCms.buildProofTransform(srgb,srgb,profile,'RGB','RGB',
        renderingIntent=1,proofRenderingIntent=1,flags=ImageCms.Flags.SOFTPROOFING)
    preview=ImageCms.applyTransform(Image.fromarray(imaging.display(data)),transform)
    return imaging._linearize(np.asarray(preview),imaging.SRGB)


def preview(emit,stop,path,s,parade,clip,proof,overlay):
    src=imaging.read(path,960)
    if stop.is_set(): return
    out=engine.render(src,s,max_size=900)
    if stop.is_set(): return
    levels=masks.scope(out,parade)
    if proof: out=softproof(out,proof)
    if clip: out=masks.clipping(out)
    if overlay:
        from .masks import weight
        import cv2
        a=weight(engine.crop(src,s),overlay)
        a=cv2.resize(a,out.shape[1::-1])[...,None]*.48
        out=out*(1-a)+a*[1.,.16,.035]
    heat=QImage(levels.data,384,112,levels.strides[0],QImage.Format_RGB888).copy()
    emit('proof',(bitmap(out),heat))


class Studio(QDialog):
    def __init__(self,parent,path,settings,page=0):
        super().__init__(parent)
        self.path=Path(path)
        self.settings=settings
        self.setWindowTitle("Darkroom controls")
        self.resize(1050,740)
        self.proof=""
        self.worker=Lane(self.receive,"studio")
        self.timer=QTimer(self)
        self.timer.setSingleShot(True)
        self.timer.timeout.connect(self.request)
        self.finished.connect(self.shutdown)
        main=box(self,True,17,12)
        top=box()
        top.addWidget(label("Darkroom","title"))
        top.addStretch()
        self.tabs=Segments(["Optics","Chemistry","Print & scan","Local"])
        top.addWidget(self.tabs)
        main.addLayout(top)
        center=box(gap=15)
        left=box(vertical=True)
        self.canvas=Canvas()
        left.addWidget(self.canvas,1)
        tools=box()
        self.scopes=Segments(["Histogram","RGB parade"])
        self.scopes.selected.connect(self.schedule)
        tools.addWidget(self.scopes)
        self.clip=QCheckBox("Clipping")
        self.clip.toggled.connect(self.schedule)
        tools.addWidget(self.clip)
        tools.addStretch()
        self.proof_button=button("Soft proof…",action=self.choose_proof,style="rim")
        tools.addWidget(self.proof_button)
        left.addLayout(tools)
        self.levels=label()
        self.levels.setFixedHeight(112)
        self.levels.setAlignment(Qt.AlignCenter)
        left.addWidget(self.levels)
        center.addLayout(left,1)
        self.stack=QStackedWidget()
        self.stack.setFixedWidth(348)
        center.addWidget(self.stack)
        main.addLayout(center,1)
        self.widgets={}
        for i,controls in enumerate(CONTROLS):
            scroll=QScrollArea()
            scroll.setWidgetResizable(True)
            body=QWidget()
            panel=box(body,True,(8,4,12,10),9)
            note=label(NOTES[i],"dim")
            note.setWordWrap(True)
            panel.addWidget(note)
            form=QFormLayout()
            form.setVerticalSpacing(8)
            form.setFieldGrowthPolicy(QFormLayout.AllNonFixedFieldsGrow)
            for key,text,values,*range_ in controls:
                current=getattr(settings,key)
                if isinstance(values,tuple):
                    c=QComboBox()
                    c.addItems(SCANNER_LABELS if key=="scanner" else values)
                    c.setCurrentIndex(values.index(current))
                    c.currentIndexChanged.connect(lambda j,k=key,v=values:self.set(k,v[j]))
                elif values is bool:
                    c=QCheckBox()
                    c.setChecked(current)
                    c.toggled.connect(lambda value,k=key:self.set(k,value))
                elif values is None:
                    c=button("Clear file" if current else "Choose file…",action=lambda k=key:self.choose(k),style="rim")
                    c.setToolTip(current)
                else:
                    c=QSpinBox() if key=="blades" else QDoubleSpinBox()
                    c.setRange(values,range_[0])
                    c.setSingleStep(range_[1])
                    c.setValue(current)
                    c.valueChanged.connect(lambda value,k=key:self.set(k,value))
                c.setMinimumHeight(29)
                c.setAccessibleName(text)
                self.widgets[key]=c
                form.addRow(text,c)
            panel.addLayout(form)
            if i==3:self.mask_panel(panel)
            panel.addStretch()
            scroll.setWidget(body)
            self.stack.addWidget(scroll)
        bottom=box()
        self.status=label("Developing…","dim")
        self.status.setWordWrap(True)
        bottom.addWidget(self.status,1)
        bottom.addWidget(button("Reset section",action=self.reset))
        bottom.addWidget(button("Cancel",action=self.reject))
        self.apply_button=button("Apply",action=self.accept,style="primary")
        bottom.addWidget(self.apply_button)
        main.addLayout(bottom)
        self.tabs.selected.connect(self.switch)
        self.tabs.select(page)
        self.switch(page)
        self.request()

    def shutdown(self,*_):
        self.timer.stop()
        self.worker.close()

    def switch(self,i):
        self.stack.setCurrentIndex(i)
        self.canvas.local=i==3
        self.canvas.setCursor(Qt.CrossCursor if i==3 else Qt.ArrowCursor)
        self.schedule()

    def choose_proof(self):
        if self.proof: self.proof=""
        else:
            self.proof=QFileDialog.getOpenFileName(self,"Proofing profile","","Profiles (*.icc *.icm)")[0]
        self.proof_button.setText("Clear proof" if self.proof else "Soft proof…")
        self.proof_button.setToolTip(self.proof)
        self.schedule()

    def choose(self,key):
        path="" if getattr(self.settings,key) else QFileDialog.getOpenFileName(self,"Choose photograph")[0]
        self.set(key,path)
        self.widgets[key].setText("Clear file" if path else "Choose file…")
        self.widgets[key].setToolTip(path)

    def set(self,key,value):
        self.settings=replace(self.settings,**{key:value})
        if key=="lens" and value!="None": self.widgets['aperture'].setValue(LENSES[value][1])
        self.schedule()

    def reset(self):
        i=self.stack.currentIndex()
        for key,_,values,*_ in CONTROLS[i]:
            default=getattr(Settings(),key)
            widget=self.widgets[key]
            if values is None:
                if getattr(self.settings,key): self.choose(key)
            elif values is bool: widget.setChecked(default)
            elif isinstance(values,tuple): widget.setCurrentIndex(values.index(default))
            else: widget.setValue(default)
        if i==3:
            self.set("masks",())
            self.refresh_masks()

    def mask_panel(self,panel):
        self.canvas.stroke.connect(self.draw)
        self.mlist=QComboBox()
        panel.addWidget(self.mlist)
        self.kind=QComboBox()
        self.kind.addItems(masks.KINDS)
        layout=QFormLayout()
        layout.addRow("Mask",self.kind)
        self.local=[]
        for title,lo,hi,value in (("Radius",.005,1,.1),("Feather",0,1,.55),("Exposure · EV",-4,4,.4),
                                   ("Saturation",-1,1,0)):
            spin=QDoubleSpinBox()
            spin.setRange(lo,hi)
            spin.setSingleStep(.05)
            spin.setValue(value)
            layout.addRow(title,spin)
            self.local.append(spin)
        panel.addLayout(layout)
        self.reverse=QCheckBox("Invert mask")
        self.print_mask=QCheckBox("Dodge / burn on print")
        self.overlay=QCheckBox("Show selection")
        self.overlay.toggled.connect(self.schedule)
        for c in (self.reverse,self.print_mask,self.overlay):panel.addWidget(c)
        row=box()
        row.addWidget(button("Add",action=lambda:self.draw(((.5,.5),(.75,.5))),style="rim"))
        row.addWidget(button("Update",action=self.update_mask,style="rim"))
        row.addWidget(button("Remove",action=self.remove_mask))
        panel.addLayout(row)
        self.mlist.currentIndexChanged.connect(self.select_mask)
        self.refresh_masks()

    def mask(self,points):
        return (self.kind.currentText(),points,*(s.value() for s in self.local),
                self.reverse.isChecked(),self.print_mask.isChecked())

    def refresh_masks(self,index=-1):
        self.mlist.blockSignals(True)
        self.mlist.clear()
        for i,m in enumerate(self.settings.masks):
            self.mlist.addItem(f"{i+1}  ·  {m[0]}   {m[4]:+.2f} EV")
        self.mlist.blockSignals(False)
        self.mlist.setCurrentIndex(index if index>=0 else len(self.settings.masks)-1)
        self.select_mask(self.mlist.currentIndex())

    def select_mask(self,i):
        if i<0:return
        m=self.settings.masks[i]
        self.kind.setCurrentText(m[0])
        for c,v in zip(self.local,m[2:6]): c.setValue(v)
        self.reverse.setChecked(m[6])
        self.print_mask.setChecked(len(m)>7 and m[7])
        self.schedule()

    def draw(self,points):
        self.set("masks",self.settings.masks+(self.mask(points),))
        self.refresh_masks()

    def update_mask(self):
        i=self.mlist.currentIndex()
        if i<0:return
        rows=list(self.settings.masks)
        rows[i]=self.mask(rows[i][1])
        self.set("masks",tuple(rows))
        self.refresh_masks(i)

    def remove_mask(self):
        i=self.mlist.currentIndex()
        if i<0:return
        rows=list(self.settings.masks)
        rows.pop(i)
        self.set("masks",tuple(rows))
        self.refresh_masks()

    def schedule(self,*_):
        if hasattr(self,'apply_button'): self.apply_button.setEnabled(False)
        self.timer.start(90)

    def request(self):
        self.timer.stop()
        self.status.setText("Developing…")
        self.apply_button.setEnabled(False)
        overlay=None
        if self.overlay.isChecked() and self.canvas.local and self.settings.masks:
            overlay=self.settings.masks[self.mlist.currentIndex()]
        self.worker.submit(preview,self.path,self.settings,self.scopes.buttons[1].isChecked(),
                           self.clip.isChecked(),self.proof,overlay)

    def receive(self,event):
        ticket,topic,data=event
        if ticket!=self.worker.ticket:return
        if topic=="error":
            self.status.setText(data)
            return
        self.canvas.image,levels=data
        self.canvas.update()
        self.levels.setPixmap(QPixmap.fromImage(levels))
        self.status.setText(("Proof   ·   "+Path(self.proof).name) if self.proof else "Preview   ·   Changes apply to this version")
        self.apply_button.setEnabled(True)

