"""Strata, Silvercellar's in-process emulsion microscope."""
from dataclasses import replace
import math

import numpy as np
from PySide6.QtCore import Qt, QTimer, QSignalBlocker
from PySide6.QtWidgets import QWidget, QScrollArea, QComboBox, QDoubleSpinBox, QMenu, QSizePolicy

from .model import Settings, STOCKS
from .strata_gl import LIGHT_ANGLE
from .strata_space import Camera
from .strata_view import Stage, Navigator
from .theme import box, button, label, rule, Segments, Track

MODES = ("photo","grains","section","light")
GUIDE = "Drag to orbit   ·   Shift to pan   ·   Alt to roll   ·   Scroll to zoom   ·   Click a grain to inspect"


class Recipe(QWidget):
    """A edits the actual negative. B stays independent of the edit history."""
    def __init__(self,scope,index):
        super().__init__()
        self.scope = scope
        self.index = index
        layout = box(self,vertical=True,gap=5)
        head = box(gap=6)
        head.addWidget(label("AB"[index],"warn"))
        self.stocks = QComboBox()
        self.stocks.setAccessibleName("Film " + "AB"[index])
        self.stocks.addItems(STOCKS)
        self.stocks.setMinimumWidth(0)
        self.stocks.setSizeAdjustPolicy(QComboBox.AdjustToMinimumContentsLengthWithIcon)
        self.stocks.setStyleSheet("QComboBox { padding:5px; }")
        self.stocks.activated.connect(self.change)
        head.addWidget(self.stocks,1)
        if index:
            head.addWidget(button("","bookmark",self.presets,"Copy A or load a saved recipe into B"))
        layout.addLayout(head)
        controls = box(gap=5)
        self.knobs = []
        for name,limit,hint in (("EV",4,"Exposure in stops"),("Push",2,"Push / pull in stops")):
            controls.addWidget(label(name,"dim"))
            spin = QDoubleSpinBox()
            spin.setRange(-limit,limit)
            spin.setSingleStep(.25)
            spin.setToolTip(hint)
            spin.setAccessibleName(hint + " " + "AB"[index])
            spin.setKeyboardTracking(False)
            spin.valueChanged.connect(self.change)
            controls.addWidget(spin,1)
            self.knobs.append(spin)
        layout.addLayout(controls)

    def load(self,settings):
        self.stocks.setCurrentIndex(settings.stock)
        for spin,value in zip(self.knobs,(settings.exposure,settings.push)):
            with QSignalBlocker(spin):
                spin.setValue(value)

    def change(self,*_):
        s = self.scope.other if self.index else self.scope.host.settings
        if s:
            s = replace(s,stock=self.stocks.currentIndex(),exposure=self.knobs[0].value(),
                        push=self.knobs[1].value())
            if self.index:
                self.scope.reference(s)
            else:
                self.scope.host.change(s)

    def presets(self):
        host = self.scope.host
        menu = QMenu(self)
        menu.addAction("Copy current development",lambda:self.scope.reference(host.settings))
        recipes = host.catalog.recipes()
        if recipes:
            menu.addSeparator()
        for name,value in recipes.items():
            menu.addAction(name,lambda checked=False,v=value:self.scope.reference(Settings.load(v)))
        menu.exec(self.mapToGlobal(self.rect().bottomLeft()))


class Strata(QWidget):
    def __init__(self,host):
        super().__init__()
        self.host = host
        self.camera = Camera()
        self.key = self.other = None
        self.saved = host.catalog.get("strata",{})
        self.bookmarks = host.catalog.get("strata_positions",{})
        if "key" in self.saved:
            self.bookmarks.setdefault(str(self.saved["key"]),self.saved)
        self.active = 0
        self.sample = None
        self.through = False
        self.comparison = "single"
        self.scientific = True
        self.layer = -1
        self.separation,self.near,self.far,self.section = 0.,0.,1.,6.
        self.angle,self.lamp,self.aperture,self.focus = LIGHT_ANGLE,0.,0.,0.
        self.distance = 0.
        self.tween = QTimer(self,interval=10)
        self.tween.setTimerType(Qt.PreciseTimer)
        self.tween.timeout.connect(self.advance)
        self.resize_later = QTimer(self,singleShot=True)
        self.resize_later.timeout.connect(self.resized)
        self.redraw = QTimer(self,singleShot=True)
        self.redraw.timeout.connect(self.update_nav)
        root = box(self,gap=0)
        canvas = box(vertical=True,gap=2)
        self.stage = Stage(self)
        self.panes = self.stage.panes
        canvas.addWidget(self.stage,1)
        self.guide = label(GUIDE,"dim")
        self.guide.setFixedHeight(28)
        self.guide.setMinimumWidth(0)
        self.guide.setAlignment(Qt.AlignCenter)
        self.guide.setSizePolicy(QSizePolicy.Ignored,QSizePolicy.Fixed)
        canvas.addWidget(self.guide)
        root.addLayout(canvas,1)
        rail = self.inspector = QWidget()
        rail.setObjectName("rail")
        rail.setAttribute(Qt.WA_StyledBackground)
        rail.setFixedWidth(298)
        body = box(rail,vertical=True,gap=0)
        root.addWidget(rail)
        heading = box(margin=(16,8,12,6))
        heading.addWidget(label("Strata","title"))
        heading.addWidget(label("EMULSION","kicker"),1)
        self.actual = button("1:1",action=self.native_view,style="choice",toggle=True,
                             tip="Photo at one export pixel per display pixel. Click again to return.")
        heading.addWidget(self.actual)
        heading.addWidget(button("","rotate-ccw",self.reset,"Reset camera and cuts  ·  R"))
        body.addLayout(heading)
        scroller = self.scroller = QScrollArea()
        scroller.setHorizontalScrollBarPolicy(Qt.ScrollBarAlwaysOff)
        scroller.setWidgetResizable(True)
        inside = QWidget()
        scroller.setWidget(inside)
        body.addWidget(scroller,1)
        layout = box(inside,vertical=True,margin=(15,0,14,12),gap=9)
        self.nav = Navigator(self)
        layout.addWidget(self.nav)
        self.position = label("","number")
        self.position.setAlignment(Qt.AlignCenter)
        self.position.setToolTip("Source pixel and film distance per logical display pixel. Magnification uses logical screen DPI.")
        layout.addWidget(self.position)
        self.appearance = Segments(["Optical","Scientific"])
        self.appearance.select(int(self.scientific))
        self.appearance.selected.connect(self.appear)
        self.appearance.setToolTip("Scientific identifies sensitivity records and shows pre-fix halide sites. In Light transport it maps absorbed light.")
        layout.addWidget(self.appearance)
        self.layers = Segments(["All","Red","Green","Blue"])
        self.layers.selected.connect(self.isolate)
        self.layers.setToolTip("Photosensitive record. Monochrome has a single silver layer.")
        layout.addWidget(self.layers)
        self.reading = label("","number")
        self.reading.setStyleSheet("QLabel {background:#141517; padding:8px; border-radius:5px;}")
        self.reading.setWordWrap(True)
        self.reading.setTextInteractionFlags(Qt.TextSelectableByMouse)
        self.reading.hide()
        layout.addWidget(self.reading)
        self.cuts = QWidget()
        cuts = box(self.cuts,vertical=True,gap=6)
        self.objective = button("Objective and light", "aperture",toggle=True,style="choice",
                                tip="View-only illumination and focus. No effect on the developed photograph.")
        self.optics = QWidget()
        controls = box(self.optics,vertical=True,gap=6)
        self.optics.hide()
        self.objective.toggled.connect(self.optics.setVisible)
        self.tracks = {}
        for key,name,low,high,val in (("separation","Spread",0,20,0),
                                     ("near","Near",0,1,0),("far","Far",0,1,1),
                                     ("section","Y slice",.2,48,6),
                                     ("angle","Angle",0.,360.,LIGHT_ANGLE),
                                     ("lamp","Light",-3.,3.,0.),
                                     ("aperture","NA",0.,.6,0.),
                                     ("focus","Focus",-15.,15.,0.)):
            row = QWidget()
            line = box(row,gap=5)
            title = label(name,"dim")
            title.setFixedWidth(44)
            line.addWidget(title)
            track = Track(low,high,val)
            track.setAccessibleName(name)
            track.valueChanged.connect(lambda value,k=key:self.cut(k,value/100))
            line.addWidget(track,1)
            value = label("","number")
            value.setFixedWidth(64)
            value.setAlignment(Qt.AlignRight|Qt.AlignVCenter)
            line.addWidget(value)
            self.tracks[key] = track,value,row
            (controls if key in ("angle","lamp","aperture","focus") else cuts).addWidget(row)
        self.tracks["separation"][0].setToolTip("Extra space between sensitivity records for display only")
        self.tracks["near"][0].setToolTip("Clip from incident surface. A and B share fractional depth.")
        self.tracks["far"][0].setToolTip("Clip from the support side. Depth readouts refer to A.")
        self.tracks["angle"][0].setToolTip("Rotate the microscope lamp in the viewing plane")
        self.tracks["lamp"][0].setToolTip("Illumination in stops. Film exposure remains unchanged.")
        self.tracks["aperture"][0].setToolTip("Numerical aperture. Zero keeps all layers in focus.")
        self.tracks["focus"][0].setToolTip("Distance from the camera target along the viewing direction")
        cuts.addWidget(self.objective)
        cuts.addWidget(self.optics)
        layout.addWidget(self.cuts)
        layout.addWidget(rule())
        self.recipes = [Recipe(self,i) for i in range(2)]
        for editor in self.recipes:
            layout.addWidget(editor)
        self.recipes[1].hide()
        self.device = label("","dim")
        self.device.setWordWrap(True)
        self.device.setMaximumWidth(256)
        layout.addWidget(self.device)
        layout.addStretch()

    def start(self,key,through=False):
        if self.key != key:
            self.end()
            self.camera = Camera()
            self.key = key
            self.other = None
            self.saved = self.bookmarks.get(str(key),{})
            if self.saved.get("key")==key and key is not None:
                # Older bookmarks include a tilt. Only restore the film location
                # and magnification, never an earlier inspection's orbit.
                self.camera.reset_angles(face_on=True)
                self.camera.xy = np.array(self.saved["xy"],float)
                self.camera.pitch = self.saved["pitch"]
                self.camera.fitted = self.saved["fit"]
                self.camera.mode = self.saved["mode"]
                self.camera.native_from = self.saved.get("native_from")
        # Match the darkroom's image area exactly when the wheel takes
        # the user inside the film. No screen-space shift at the handoff.
        self.through = through
        self.guide.setVisible(not through)
        self.inspector.setFixedWidth(self.host.rail.width() if through else 298)
        self.inspector.setVisible(not through or self.host.old_rail)
        if through:
            v = self.host.viewer
            if self.comparing:
                self.host.set_comparison("single",self)
            self.reset()
            self.camera.mode = "grains"
            self.camera.rotations["grains"] = np.eye(3)
            self.camera.xy[:] = v.center.toTuple()
            self.camera.pitch = v.screen_pitch()
        self.host.modes.select(MODES.index(self.camera.mode))
        self.recipes[0].load(self.host.settings)

    def from_viewer(self,viewer,developer):
        self.bind(developer.source,self.host.settings,developer.ev,viewer.positive)
        if viewer.detail_region is not None:
            self.panes[0].detail = viewer.detail_region,-1,viewer.detail

    def end(self,closing=False):
        self.cancel_zoom()
        self.active = 0
        self.resize_later.stop()
        self.redraw.stop()
        cam = self.camera
        # Closing Strata can bypass the zoom transition. Clear the live
        # camera before persisting either bookmark or reopening this frame.
        cam.reset_angles(face_on=True)
        if self.key is not None:
            self.saved = dict(key=self.key,xy=cam.xy.tolist(),pitch=cam.pitch,depth=cam.depth,
                              fit=cam.fitted,angles={k:v.tolist() for k,v in cam.rotations.items()},
                              mode=cam.mode,native_from=cam.native_from)
            # Keep v2.1.0's last-frame slot for compatibility and use a
            # separate bounded history for returning to earlier negatives.
            self.host.catalog.set("strata",self.saved)
            address = str(self.key)
            self.bookmarks.pop(address,None)
            self.bookmarks[address] = self.saved
            while len(self.bookmarks)>32:
                del self.bookmarks[next(iter(self.bookmarks))]
            self.host.catalog.set("strata_positions",self.bookmarks)
        for pane in self.panes:
            pane.clear(closing)
        self.reading.hide()

    def bind(self,image,settings,ev,overview):
        self.recipes[0].load(settings)
        self.panes[0].bind(image,settings,ev,overview)
        if self.comparing:
            self.reference(self.other)
        self.resized()

    @property
    def comparing(self):
        return self.comparison!="single"

    def compare(self,mode):
        self.comparison = mode
        if self.comparing:
            self.through = False
            self.inspector.show()
        elif self.active==1:
            self.active = 0
            self.reading.hide()
        self.stage.arrange()
        self.recipes[1].setVisible(self.comparing)
        if self.comparing:
            self.reference(self.other)
        else:
            self.panes[1].clear()
            self.update_pair()
        self.resized()

    def reference(self,s):
        f = self.panes[0].field
        if f is None:
            return
        if s is None:
            s = replace(f.settings,stock=3 if f.settings.stock!=3 else 0)
        self.other = replace(s,seed=f.settings.seed,format=f.settings.format)
        self.recipes[1].load(self.other)
        self.panes[1].bind(f.image,self.other,f.meter_ev)
        self.update_pair()
        self.refresh()

    def set_mode(self,i):
        self.cancel_zoom()
        self.through = False
        self.inspector.show()
        self.camera.mode = MODES[i]
        if i==3 or self.panes[self.active].selection is None:
            for v in self.panes:
                v.deselect()
            self.reading.hide()
        self.refresh()

    def appear(self,i):
        self.scientific = bool(i)
        for v in self.panes:
            if v.selected>=0 and not i and v.batch[v.selected]["state"]==0:
                v.deselect()
                self.reading.hide()
        self.refresh()

    def isolate(self,i):
        self.layer = i-1
        for v in self.panes:
            if i and v.selected_id and v.selected_id[0]!=i-1:
                v.deselect()
                self.reading.hide()
        self.refresh()

    def cut(self,key,value):
        if key=="near" and value>self.far:
            self.tracks["far"][0].setValue(round(value*100))
        if key=="far" and value<self.near:
            self.tracks["near"][0].setValue(round(value*100))
        setattr(self,key,value)
        self.show_cut(key)
        self.refresh()

    def show_cut(self,key):
        value = getattr(self,key)
        if key=="aperture":
            self.tracks["focus"][2].setEnabled(value>0.)
        if key in ("near","far"):
            f = self.panes[0].field
            if not f:
                return
            value *= f.thickness
        unit = {"angle":"°","lamp":" EV","aperture":""}.get(key," µm")
        self.tracks[key][1].setText(f"{value:.1f}°" if key=="angle" else f"{value:.2f}{unit}")

    def native_view(self):
        # Pixel sampling is independent of the inspection orientation and
        # of the display's logical scale. Do not round the camera target.
        pane = self.panes[0]
        cam = self.camera
        self.cancel_zoom()
        self.through = False
        if pane.field is None:
            self.actual.setChecked(False)
            return
        if cam.native_from is None:
            if self.panes[self.active].selection is None:
                self.reading.hide()
            cam.native_from = [cam.mode,cam.pitch,cam.fitted]
            cam.mode,cam.fitted = "photo",False
        else:
            cam.mode,cam.pitch,fitted = cam.native_from
            cam.fitted = fitted and np.all(cam.xy==.5).item()
            cam.native_from = None
        self.host.modes.select(MODES.index(cam.mode))
        self.resized()

    def reset(self):
        self.cancel_zoom()
        self.camera.native_from = None
        self.camera.reset_angles()
        for pane in self.panes:
            pane.deselect()
        self.reading.hide()
        self.camera.pitch = .085
        self.camera.fitted = False
        for track,_,_ in self.tracks.values():
            with QSignalBlocker(track):
                track.setValue(track.default)
        self.separation,self.near,self.far,self.section = 0.,0.,1.,6.
        self.angle,self.lamp,self.aperture,self.focus = LIGHT_ANGLE,0.,0.,0.
        self.layers.pick(0)

    def fit(self):
        view = self.panes[0]
        if view.field:
            self.cancel_zoom()
            self.camera.fit(view.field,view.width(),view.height())
            self.refresh()

    def resized(self):
        if self.camera.fitted:
            self.fit()
        else:
            self.refresh()

    def magnify(self,factor,pane=None,x=0.,y=0.,smooth=False,*,follow=False):
        pane = pane or self.panes[0]
        if pane.field is None:
            return
        if smooth and self.host.viewer.motion:
            self.distance = float(np.clip(self.distance+math.log(factor),-6,6))
            self.anchor = pane,x,y
            self.follow = follow
            if not self.tween.isActive():
                self.tween.start()
            return
        cam = self.camera
        follow = follow and cam.mode=="photo" and factor>1 and self.integrated()
        cam.zoom(factor,pane.field,pane.width(),pane.height(),x,y,
                 np.eye(3) if pane.print_dominates else None)
        if self.through and cam.fitted:
            self.host.fit_view()
            return
        if follow and not self.integrated() and not pane.field.settings.invert:
            cam.mode = "grains"
            self.host.modes.select(1)
        self.refresh()

    def cancel_zoom(self):
        self.tween.stop()
        self.distance = 0.

    def advance(self):
        delta = self.distance
        if abs(delta)<.012:
            self.cancel_zoom()
        else:
            delta *= .34
            self.distance -= delta
        self.magnify(math.exp(delta),*self.anchor,follow=self.follow)

    def integrated(self):
        # Use the same transition for A and B. Never approximate optical
        # transmission by dropping attenuating sites at the coarser LOD.
        for v in self.panes:
            f = v.field
            if f is None or f.settings.invert:
                continue
            if self.camera.pitch>=f.cell*.135:
                return True
            if self.camera.mode=="light":
                from .strata_space import plan
                if plan(f,self.camera.center(f),self.camera.pitch,v.width(),v.height()).stride>1:
                    return True
        return False

    def grain_opacity(self):
        """Smoothly resolve sites over the same span for linked views."""
        if self.camera.mode!="grains":
            return 1.
        cell = min((v.field.cell for v in self.panes
                    if v.field and not v.field.settings.invert),default=1.)
        x = max(0.,min(1.,(.135-self.camera.pitch/cell)/.08))
        return x*x*(3.-2.*x)

    def refresh(self):
        native = self.camera.native_from is not None
        if native and self.panes[0].field:
            self.camera.pitch = self.panes[0].field.pitch*self.panes[0].devicePixelRatioF()
        # Zoom, Photo and 1:1 all leave the volume. Keep the chosen spot and
        # magnification, but end the shared orbit once neither pane needs it.
        if self.panes[0].field and all(v.print_dominates for v in self.panes):
            self.camera.reset_angles(face_on=True)
        self.actual.setChecked(native)
        for v in self.panes:
            v.refresh()
        if not self.redraw.isActive():
            self.redraw.start(22)

    def update_nav(self):
        view = self.panes[0]
        f = view.field
        if not f:
            return
        cam = self.camera
        self.nav.update()
        x,y,z = cam.center(f)
        column = min(round(f.width/f.pitch)-1,int(x/f.pitch))
        row = min(round(f.height/f.pitch)-1,int(y/f.pitch))
        self.position.setText(f"px  {column}, {row}    ·    {cam.pitch:.3g} µm/px")
        self.position.setToolTip(f"Film center   {x:.3f}, {y:.3f}, {z:.3f} µm\nMagnification uses logical screen DPI.")
        self.guide.setText(("Drag to pan   ·   Click for RGB   ·   Double-click to resolve   ·   Scroll to zoom" if view.print_dominates
                            else GUIDE if view.width()>560 or self.comparing else "Drag to orbit  ·  Shift to pan  ·  Scroll to zoom"))
        self.device.setText(view.surface.backend if view.surface and not view.flat else
                            "Negative scan  ·  no synthetic grains" if f.settings.invert else "Integrated aperture")
        volume = any(v.field and not v.flat for v in self.panes)
        color = any(v.field and v.field.layers>1 and not v.field.settings.invert for v in self.panes)
        self.appearance.setVisible(volume)
        self.layers.setVisible(color)
        self.cuts.setVisible(volume)
        self.objective.setVisible(cam.mode!="light")
        self.optics.setVisible(self.objective.isChecked() and cam.mode!="light")
        self.tracks["section"][2].setVisible(cam.mode=="section")
        self.tracks["separation"][2].setVisible(color)
        for key in self.tracks:
            self.show_cut(key)

    def update_pair(self):
        if self.sample is None or self.reading.isHidden():
            return
        index,pixel,text = self.sample
        if self.active!=index:
            return
        self.reading.setText(text)
        if self.comparing and self.panes[1-index].field is not None:
            self.panes[1-index].compare_pixel(pixel)

    def receive_pair(self,pane,pixel,rgb):
        if not self.comparing or self.reading.isHidden() or self.sample is None:
            return
        index,expected,text = self.sample
        if self.active==index and pane.index!=index and pixel==expected:
            self.reading.setText(text+"\n"+"AB"[pane.index]+" RGB  "+"  ".join(f"{v:.4f}" for v in rgb))

    def measure(self,pane,info,ray):
        if pane.index!=self.active:
            return
        self.sample = None
        if not ray:
            self.reading.hide()
            return
        head = "AB"[pane.index]
        lines = []
        if info and "state" in info:
            material = ("AgX · pre-fix","Metallic Ag","Dye cloud")[info["state"]]
            layer = "Silver" if pane.field.layers==1 else ("Red","Green","Blue")[info["layer"]]
            lines = [f"{head}   {material}   /   {layer}",
                     f"Cell  {info['cell_x']} · {info['cell_y']}",
                     f"XY  {info['x']:.2f}  {info['y']:.2f} µm",
                     f"Depth {info['z']:.3f} µm",
                     "Size  "+" × ".join(f"{2*info[k]:.2f}" for k in ("rx","ry","rz"))+" µm",
                     f"log H {info['exposure']:+.3f}   P {info['probability']:.1%}",
                     f"D {info['density']:.4f}   ΔD/px {info['pixel_delta']:+.5f}"]
        elif info:
            lines.append(f"{head}   Pixel  {info['pixel_x']}, {info['pixel_y']}")
        else:
            lines.append(f"{head}   Center ray   /   full film")
        if not info or "state" not in info:
            lines.append("D   "+"  ".join(f"{v:.3f}" for v in ray["density"]))
        lines.append("T/base  "+" ".join(f"{v:.1%}" for v in ray["transmission"]))
        if "positive" in ray:
            lines.append(head+" RGB  "+"  ".join(f"{v:.4f}" for v in ray["positive"]))
        self.reading.setText("\n".join(lines))
        tip = ("Full axes in µm. D is the central density contribution. ΔD/px is the signed grain increment over the source pixel.\n"
               "T/base is RGB transmission relative to the film base, along the film normal before display cuts.\n"
               "The full-film probe uses a source-pixel aperture. Transmission above 100% can occur in the fitted model.\n"
               "The volume shows only developed material. The probe includes smooth density and grain fluctuations.")
        if info:
            tip += "\nRGB is the developed linear float value before the monitor transform."
        if info and "state" in info:
            tip += (f"\nFrame seed {pane.field.settings.seed}   ·   Pixel {info['pixel_x']}, {info['pixel_y']}"
                    "\nΔD (RGB)  "+"  ".join(f"{d:+.6f}" for d in info["pixel_delta_rgb"]))
        self.reading.setToolTip(tip)
        self.reading.show()
        if info:
            self.sample = pane.index,(info["pixel_x"],info["pixel_y"]),self.reading.text()
            self.update_pair()
        self.scroller.ensureWidgetVisible(self.reading)

