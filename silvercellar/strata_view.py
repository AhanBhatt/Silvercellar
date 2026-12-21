"""One physical viewport. Workers exchange immutable batches with the GUI thread."""
from __future__ import annotations

import math
import numpy as np
from PySide6.QtCore import QEvent, Qt, QTimer, QRectF, QPointF, QVariantAnimation
from PySide6.QtGui import QImage, QPainter, QPen, QColor, QPolygonF, QRegion
from PySide6.QtWidgets import QWidget

from .emulsion import Field
from .strata_space import TileCache, plan, ruler
from .theme import GOLD, TEXT, DIM, font, STOCK_COLORS, STOCKS
from .viewer import Divider
from .workers import Lane, bitmap


def _render(emit, stop, field, region, layer):
    from .workers import Interrupted
    def check(*_):
        if stop.is_set():
            raise Interrupted()
    image = field.region(region, layer=layer, progress=check,
                         max_size=1600 if region is None else None)
    check()
    emit("image", (region, layer, bitmap(image)))


def _tiles(emit, stop, cache, field, job):
    batch = cache.gather(field, job, stop)
    if batch is not None:
        emit("batch", (job, batch))


def _probe(emit, stop, field, row, x, y, pixel=None):
    info = field.inspect(row) if row is not None else None
    if pixel is not None:
        info = dict(pixel_x=pixel[0],pixel_y=pixel[1])
    if info:
        # Match the containing export pixel used for the displayed ΔD.
        x,y = ((info[k]+.5)*field.pitch for k in ("pixel_x","pixel_y"))
    if not stop.is_set():
        emit("probe", (info, field.ray(x, y,views=info is not None)))


def _companion(emit, stop, field, pixel):
    # A stock can change the spacing of sites but the export grid is shared.
    x,y = ((v+.5)*field.pitch for v in pixel)
    if not stop.is_set():
        emit("companion", (pixel,field.ray(x,y)["positive"]))


def _reprobe(emit, stop, field, address, x, y):
    # Refresh the same site after an exposure / development edit. This also
    # works while a selected address lies outside the current tile batch.
    layer,i,j = address
    r = field.cell
    rows = field.tile(x-r,y-r,x+r,y+r)
    hit = rows[(rows["layer"]==layer)&(rows["cell_x"]==i)&(rows["cell_y"]==j)]
    if len(hit) and not stop.is_set():
        _probe(emit,stop,field,hit[0],x,y)


def _point(rect, xy):
    return QPointF(rect.left()+rect.width()*xy[0], rect.top()+rect.height()*xy[1])


class Navigator(QWidget):
    """The image bounds exclude the letterbox. The reticle has no size meaning."""
    def __init__(self, scope):
        super().__init__()
        self.scope = scope
        self.setFixedHeight(142)
        self.setCursor(Qt.CrossCursor)
        self.setToolTip("Click or drag to inspect any position on the film")

    def bounds(self):
        f = self.scope.panes[0].field
        if f is None:
            return QRectF()
        s = min((self.width()-4)/f.width, (self.height()-4)/f.height)
        rect = QRectF(0, 0, f.width*s, f.height*s)
        rect.moveCenter(QRectF(self.rect()).center())
        return rect

    def paintEvent(self, _):
        pane = self.scope.panes[0]
        cam = self.scope.camera
        if pane.field is None:
            return
        p = QPainter(self)
        p.fillRect(self.rect(), QColor("#111214"))
        r = self.bounds()
        p.setRenderHints(QPainter.Antialiasing | QPainter.SmoothPixmapTransform)
        p.drawImage(r, pane.overview)
        pts = cam.footprint(pane.field, pane.width(), pane.height(),
                            self.scope.separation, self.scope.section, pane.flat,
                            (self.scope.near,self.scope.far),pane.layer)
        poly = QPolygonF([_point(r, xy) for xy in pts])
        center = _point(r, cam.xy)
        p.setClipRect(r.adjusted(-1,-1,1,1))
        for width, color in [(3.5,"#89101010"), (1.4,GOLD)]:
            p.setPen(QPen(QColor(color), width))
            if not poly.isEmpty():
                p.drawPolygon(poly)
            if poly.boundingRect().width()<18 or poly.boundingRect().height()<18:
                p.drawEllipse(center, 6, 6)
                for v in (QPointF(1,0), QPointF(0,1)):
                    for d in (-1,1):
                        p.drawLine(center+v*(4*d), center+v*(11*d))
        p.end()

    def jump(self, pos):
        r = self.bounds()
        if not r.isEmpty():
            cam = self.scope.camera
            cam.xy = np.clip([(pos.x()-r.left())/r.width(), (pos.y()-r.top())/r.height()],0.,1.)
            cam.fitted = False
            self.scope.cancel_zoom()
            self.scope.refresh()

    def mousePressEvent(self, e):
        if self.bounds().contains(e.position()):
            self.jump(e.position())

    def mouseMoveEvent(self, e):
        if e.buttons() & Qt.LeftButton:
            self.jump(e.position())


class Stage(QWidget):
    """Clip complete, aligned panes without resizing GL surfaces during a wipe."""
    def __init__(self,scope):
        super().__init__()
        self.setMinimumSize(242,120)
        self.scope=scope
        self.panes=[Pane(scope,i,QWidget(self)) for i in range(2)]
        self.divider=Divider(self)
        self.divider.moved.connect(self.arrange)
        self.arrange()

    def resizeEvent(self,event):
        self.arrange()

    def arrange(self):
        split=self.scope.comparison=="split"
        pair=self.scope.comparison=="compare"
        w,h=self.width(),self.height()
        span=w//2-1 if pair else w
        cut=self.divider.position() if split else span
        a,b=self.panes
        a.parent().setGeometry(0,0,cut,h)
        a.setGeometry(0,0,span,h)
        b.parent().setVisible(split or pair)
        if split or pair:
            right=w-span if pair else cut
            b.parent().setGeometry(right,0,w-right,h)
            b.setGeometry(-cut if split else 0,0,span,h)
        self.divider.place()
        self.divider.setVisible(split)


class Overlay(QWidget):
    """Screen-space measurement annotations. No grain is drawn here."""
    def paintEvent(self, _):
        v = self.parent()
        f = v.field
        if f is None:
            return
        cam = v.scope.camera
        p = QPainter(self)
        p.setRenderHint(QPainter.Antialiasing)
        w,h = self.width(),self.height()
        if not v.flat and v.surface and v.surface.isVisible():
            opacity = v.volume_opacity()
            if opacity<1:
                # A child overlay is composited after the opaque OpenGL
                # surface. Both views use precisely the same film window.
                p.save()
                p.setOpacity(1.-opacity)
                v.paint_photo(p)
                p.restore()

        def plate(x,y,width,height):
            p.setPen(QPen(QColor("#39ffffff"),1))
            p.setBrush(QColor(18,19,20,222))
            p.drawRoundedRect(QRectF(x,y,width,height),7,7)

        def line(x,y,s,color=TEXT,size=12,mono=False):
            p.setPen(QColor(color))
            p.setFont(font(size,500 if mono else 600,mono))
            p.drawText(QPointF(x,y),s)

        name = STOCKS[f.settings.stock]
        wipe_right = v.index and v.scope.comparison=="split"
        p.save()
        p.setFont(font(13,600))
        name = p.fontMetrics().elidedText(name, Qt.ElideRight,max(30,w-115))
        if wipe_right:
            p.translate(w-100-p.fontMetrics().horizontalAdvance(name),0)
        plate(16,16,p.fontMetrics().horizontalAdvance(name)+68,33)
        line(28,37,"AB"[v.index],GOLD,13)
        p.setPen(Qt.NoPen)
        p.setBrush(QColor(STOCK_COLORS[f.settings.stock]))
        p.drawEllipse(QPointF(53,32),4,4)
        line(65,37,name,TEXT,13)
        p.restore()
        if v.issue:
            tip = v.issue
        elif f.settings.invert:
            tip = "Inverted scan  ·  emulsion unknown"
        elif cam.native_from is not None and v.flat:
            tip = ("1:1  ·  resolving…" if v.pending else
                   "1:1  ·  record transmission" if v.layer>=0 else "1:1  ·  export pixels")
        elif f.settings.grain==0:
            tip = "Grain off  ·  zero contribution"
        elif v.pending:
            tip = "Resolving…"
        elif v.flat:
            tip = ("Isolated record  ·  transmission" if v.layer>=0 else
                   "Integrated  ·  zoom to resolve" if cam.mode!="photo" else "Developed photograph")
        elif cam.mode=="light":
            tip = "Site absorption only" if v.scope.scientific else "Site transmission only"
        else:
            tip = f"{len(v.batch):,} sites in memory" if v.batch is not None else "Loading"
            fade = v.volume_opacity()
            if fade<1:
                tip = "Resolving…" if not fade else f"Photo to grains  ·  {fade:.0%}"
            elif v.scope.through:
                tip = "Drag to orbit  ·  Shift to pan"
            if v.job and v.job.stride>1:
                tip += f"  ·  {v.job.stride}× subsample"
        p.setFont(font(12,600))
        tip = p.fontMetrics().elidedText(tip, Qt.ElideRight,max(40,w-56))
        tw = p.fontMetrics().horizontalAdvance(tip)+23
        tx = w-tw-16 if wipe_right else 16
        plate(tx,55,tw,26)
        line(tx+11,72,tip,GOLD if v.issue or v.pending else "#d5d4d2")

        length, units = ruler(cam.pitch,min(120,max(28,w-182)))
        mag = 25400./self.logicalDpiX()/cam.pitch
        ratio = f"{mag:.0f}×" if mag>=10 else f"{mag:.1f}×"
        plate(16,h-50,length+140,34)
        y = h-33
        p.setPen(QPen(QColor(GOLD),1.6))
        p.drawLine(QPointF(28,y),QPointF(28+length,y))
        for xx in (28,28+length):
            p.drawLine(QPointF(xx,y-4),QPointF(xx,y+4))
        line(38+length,y+4,units,TEXT,12,True)
        line(94+length,y+4,ratio,DIM,12,True)
        if w>540:
            x,y,z = cam.center(f)
            text = f"{x/1000:.4f}  ×  {y/1000:.4f} mm"
            p.setFont(font(12,500,True))
            tw = p.fontMetrics().horizontalAdvance(text)+24
            plate(w-tw-16,h-50,tw,34)
            line(w-tw-4,h-29,text,TEXT,12,True)
        selection = v.scope.panes[v.scope.active].selection
        if selection is not None and v.print_dominates:
            # The picked site's physical position survives photo / volume switching.
            p.setPen(QPen(QColor(GOLD),1.5))
            p.setBrush(Qt.NoBrush)
            origin = v.frame_rect().topLeft()
            center = origin+QPointF(*(selection/cam.pitch))
            p.drawEllipse(center,8,8)
            step = f.pitch/cam.pitch
            if step>=10:
                # The square is the source-pixel aperture. The ring marks
                # the physical location of the selected grain within it.
                i,j = np.floor(selection/f.pitch)
                p.setPen(QPen(QColor("#c0ffcc89"),1,Qt.DashLine))
                p.drawRect(QRectF(origin.x()+i*step,origin.y()+j*step,step,step))
        if cam.mode=="light" and not v.flat:
            p.setPen(QPen(QColor("#bc121212"),3))
            p.setBrush(Qt.NoBrush)
            p.drawEllipse(QPointF(w/2,h/2),5,5)
            p.setPen(QPen(QColor("#e8ffffff"),1))
            p.drawEllipse(QPointF(w/2,h/2),5,5)
        if cam.mode=="section" and not v.flat and abs(cam.rotation[1,2])>.999999 and w>290:
            # Depth brackets are valid only when looking squarely along Y.
            step = f.thickness/f.layers
            for i in range(f.layers):
                layer = f.layers-1-i
                if v.layer>=0 and layer!=v.layer:
                    continue
                title = "Ag" if f.stock.mono else ("R","G","B")[layer]
                color = "#cccccc" if f.stock.mono else ("#fb8975","#77dfac","#7bb8ff")[layer]
                gap = (1-layer)*v.scope.separation if f.layers>1 else 0.
                top = max(i*step,v.scope.near*f.thickness)
                bottom = min((i+1)*step,v.scope.far*f.thickness)
                a = h*.5+(top+gap-cam.depth*f.thickness)/cam.pitch
                b = h*.5+(bottom+gap-cam.depth*f.thickness)/cam.pitch
                if b-a<9 or a>h-62 or b<56:
                    continue
                a,b = max(56,a),min(h-62,b)
                p.setPen(QPen(QColor(color),1))
                p.drawLine(QPointF(w-20,a+2),QPointF(w-20,b-2))
                for yy in (a+2,b-2):
                    p.drawLine(QPointF(w-26,yy),QPointF(w-20,yy))
                if b-a>=22:
                    plate(w-60,(a+b)/2-11,30,22)
                    line(w-51,(a+b)/2+4,title,color,12,True)
        if not v.flat and v.scope.scientific and cam.mode!="light" and w>545:
            keys = [("AgX","#ffdd99"), ("Ag","#ececec")] if f.stock.mono else [
                ("AgX","#ffdd99"),("R","#fb8975"),("G","#77dfac"),("B","#7bb8ff")]
            if wipe_right:
                p.translate(0,71)
            plate(w-16-47*len(keys),16,47*len(keys),33)
            for i,(title,tint) in enumerate(keys):
                line(w-4-47*(len(keys)-i),37,title,tint)
        p.end()


class Pane(QWidget):
    def __init__(self, scope, index, parent=None):
        super().__init__(parent)
        self.scope = scope
        self.index = index
        self.setMinimumSize(120,120)
        self.setCursor(Qt.OpenHandCursor)
        self.setFocusPolicy(Qt.ClickFocus)
        self.field = self.surface = self.batch = self.job = None
        self.detail = self.selection = self.selected_id = self.ray_xy = None
        self.selected = -1
        self.overview = QImage()
        self.cache = TileCache()
        self.pending = False
        self.issue = ""
        self.hud = Overlay(self)
        self.hud.setAttribute(Qt.WA_TransparentForMouseEvents)
        self.tiles = Lane(self.receive_tiles, f"volume-{index}")
        self.photo = Lane(self.receive_photo, f"image-{index}")
        self.probe = Lane(self.receive_probe, f"probe-{index}")
        self.wakeup = QTimer(self, singleShot=True)
        self.wakeup.timeout.connect(self.resolve)
        self.reveal = QVariantAnimation(self,duration=155,startValue=0.,endValue=1.)
        self.reveal.valueChanged.connect(lambda _:self.hud.update())
        self.waiting = False
        self.drag = None
        self.requested = self.resolve_key = None

    @property
    def flat(self):
        return (self.field is None or self.field.settings.invert or
                self.scope.camera.mode=="photo" or self.scope.integrated())

    @property
    def print_dominates(self):
        # Switch controls before the last grains disappear. Use the zoom
        # blend alone, independent of the loading animation on new tiles.
        return self.flat or self.scope.grain_opacity()<=.45

    @property
    def layer(self):
        return self.scope.layer if self.field and self.field.layers>1 else -1

    def bind(self, image, settings, ev, overview=None):
        if self.field and self.field.image is image and self.field.settings==settings and self.field.meter_ev==ev:
            return
        old = self.field
        same_grid = (old is not None and old.image is image and old.settings.format==settings.format)
        selected = self.selection if same_grid else None
        address = self.selected_id
        if address is not None and (not same_grid or old.settings.stock!=settings.stock or
                                    old.settings.seed!=settings.seed or settings.invert):
            selected = None
        self.clear()
        self.field = Field(image,settings,meter_ev=ev)
        if self.index==self.scope.active:
            self.scope.reading.hide()
        if selected is not None:
            self.selection,self.selected_id = selected,address
            if address is not None:
                self.probe.submit(_reprobe,self.field,address,*selected)
            else:
                pixel = tuple(np.floor(selected/self.field.pitch).astype(int))
                self.probe.submit(_probe,self.field,None,*selected,pixel)
        if overview is not None:
            self.overview = overview
        else:
            self.photo.submit(_render,self.field,None,-1)
        self.update()

    def clear(self, closing=False):
        self.wakeup.stop()
        self.reveal.stop()
        self.waiting = False
        for lane in (self.tiles,self.photo,self.probe):
            lane.close() if closing else lane.stop()
        self.overview = QImage()
        self.cache = TileCache()
        self.field = self.job = self.batch = self.requested = self.detail = None
        self.selection = self.selected_id = self.ray_xy = None
        self.selected = -1
        self.pending = False
        self.issue = ""
        self.resolve_key = None
        self.drag = None
        if self.surface is not None:
            self.surface.hide()
        self.update()
        self.hud.update()

    def accept(self, lane, event):
        ticket,topic,payload = event
        if ticket != lane.ticket or self.field is None:
            return False
        if topic=="error":
            if lane is self.photo:
                self.resolve_key = None
            if lane is self.probe:
                self.ray_xy = None
            if lane is self.tiles:
                self.requested = None
            self.issue = payload
            self.pending = False
            self.hud.update()
            self.setToolTip(payload)
            return False
        return True

    def receive_photo(self,event):
        if self.accept(self.photo,event):
            region,layer,photo = event[2]
            if region is not None and self.resolve_key!=(region,layer):
                return
            if region is None:
                self.overview = photo
                if self.flat:
                    self.wakeup.start(10)
            else:
                self.detail = region,layer,photo
                if self.flat:
                    self.pending = False
            self.update()
            self.hud.update()

    def receive_tiles(self,event):
        if not self.accept(self.tiles,event):
            return
        self.job,self.batch = event[2]
        self.pending = False
        self.selected = -1
        if self.selected_id is not None:
            g = self.batch
            l,x,y = self.selected_id
            matches = np.flatnonzero((g["layer"]==l)&(g["cell_x"]==x)&(g["cell_y"]==y))
            if len(matches):
                self.selected = int(matches[0])
        self.present()

    def compare_pixel(self,pixel):
        self.probe.submit(_companion,self.field,pixel)

    def receive_probe(self,event):
        if self.accept(self.probe,event):
            if event[1]=="companion":
                self.scope.receive_pair(self,*event[2])
                return
            info,ray = event[2]
            if info is not None or (self.scope.camera.mode=="light" and not self.flat
                                    and self.selection is None):
                self.scope.measure(self,info,ray)

    def refresh(self):
        if self.field is None:
            return
        cam = self.scope.camera
        if cam.mode!="light" or self.selection is not None or self.scope.active!=self.index:
            self.ray_xy = None
        if self.flat:
            self.ray_xy = None
            self.reveal.stop()
            self.waiting = self.scope.host.viewer.motion and self.scope.integrated()
            if cam.mode=="light" and self.scope.active==self.index and self.selection is None:
                self.scope.reading.hide()
            if self.requested is not None:
                self.pending = False
                if self.selection is None and self.index==self.scope.active:
                    self.probe.stop()
                self.tiles.stop()
                self.requested = None
            if self.surface:
                self.surface.hide()
            if cam.native_from is not None:
                _,region = cam.pixel_grid(self.field,self.width(),self.height(),self.devicePixelRatioF())
                self.pending = self.detail is None or self.detail[:2]!=(region,self.layer)
            self.update()
            self.hud.update()
            self.wakeup.start(60)
        else:
            if self.scope.grain_opacity()<1:
                self.wakeup.start(60)
            elif self.resolve_key is not None:
                self.photo.stop()
                self.resolve_key = None
            if self.surface is None:
                from .strata_gl import create_surface
                self.surface = create_surface(self)
                self.surface.painted.connect(self.first_frame)
                self.surface.setAttribute(Qt.WA_TransparentForMouseEvents)
                self.surface.setGeometry(self.rect())
                self.hud.raise_()
            job = plan(self.field,cam.center(self.field),cam.pitch,self.width(),self.height())
            if self.requested!=job:
                self.requested = job
                self.pending = job!=self.job
                if self.pending:
                    self.tiles.submit(_tiles,self.cache,self.field,job)
                else:
                    self.tiles.stop()
            self.present()
            if cam.mode=="light" and self.selection is None and self.scope.active==self.index:
                # The numeric ray is normal to the film. Orbiting changes
                # the 3D projection but leaves this measurement unchanged.
                xy = tuple(cam.xy)
                if xy!=self.ray_xy:
                    self.ray_xy = xy
                    self.probe.stop()
                    self.scope.reading.hide()
                    self.wakeup.start(85)

    def first_frame(self):
        # The first software raster can arrive well after the tile job.
        # Start the time-based ramp only once this surface can be displayed.
        if self.waiting and self.surface.isVisible() and not self.flat:
            self.waiting = False
            if self.scope.camera.mode=="grains" and self.scope.host.viewer.motion:
                self.reveal.start()

    def volume_opacity(self):
        if self.scope.camera.mode!="grains":
            return 1.
        if self.waiting:
            return 0.
        ramp = self.reveal.currentValue() if self.reveal.state()==QVariantAnimation.Running else 1.
        return ramp*self.scope.grain_opacity()

    def present(self):
        if not self.flat and self.batch is not None and (not self.pending or self.surface.isVisible()):
            s,f = self.scope,self.field
            cam = s.camera
            self.surface.present(self.batch,cam.center(f),cam.rotation,cam.pitch,
                mode=cam.mode,scientific=s.scientific,separation=s.separation,
                clip=(s.near*f.thickness,s.far*f.thickness),layer=self.layer,
                selected=self.selected,mono=f.stock.mono,section_um=s.section,cell=f.cell,
                angle=s.angle,lamp=s.lamp,aperture=s.aperture,focus=s.focus)
            self.surface.show()
        elif not self.flat:
            # Pan and zoom remain live while the new emulsion arrives.
            self.update()
        self.hud.update()

    def resolve(self):
        if self.field is None:
            return
        cam,f = self.scope.camera,self.field
        if (self.flat or self.scope.grain_opacity()<1) and not self.overview.isNull():
            if cam.native_from is None and self.layer<0 and cam.pitch>=f.width/self.overview.width():
                self.pending = False
                self.detail = self.resolve_key = None
                self.photo.stop()
                self.update()
                self.hud.update()
            else:
                if cam.native_from is None:
                    region = (*cam.xy,self.width(),self.height(),cam.pitch)
                else:
                    _,region = cam.pixel_grid(f,self.width(),self.height(),self.devicePixelRatioF())
                if self.resolve_key!=(region,self.layer):
                    self.resolve_key = (region,self.layer)
                    if self.flat:
                        self.pending = True
                    self.hud.update()
                    self.photo.submit(_render,f,region,self.layer)
        elif (cam.mode=="light" and not self.flat and self.selection is None
              and self.scope.active==self.index):
            self.probe.submit(_probe,f,None,*cam.center(f)[:2])

    def frame_rect(self):
        cam,f = self.scope.camera,self.field
        w,h = f.width/cam.pitch,f.height/cam.pitch
        if cam.native_from is not None:
            origin,_ = cam.pixel_grid(f,self.width(),self.height(),self.devicePixelRatioF())
            return QRectF(*origin,w,h)
        return QRectF(self.width()/2-w*cam.xy[0],self.height()/2-h*cam.xy[1],w,h)

    def paintEvent(self, _):
        # The volume surface fills this widget. Transparent HUD invalidation
        # can also repaint its parent, so avoid resampling an occluded photo.
        if self.surface is not None and self.surface.isVisible() and not self.flat:
            return
        p = QPainter(self)
        p.fillRect(self.rect(),QColor("#101113"))
        self.paint_photo(p)
        p.end()

    def paint_photo(self,p):
        f = self.field
        if f and not self.overview.isNull():
            cam = self.scope.camera
            frame = self.frame_rect()
            w,h = frame.width(),frame.height()
            p.setRenderHint(QPainter.SmoothPixmapTransform, True)
            p.setClipRect(frame.intersected(QRectF(self.rect())))
            # Only blit the visible overview fragment, even at extreme zoom.
            dst = frame.intersected(QRectF(self.rect()))
            src = QRectF((dst.x()-frame.x())/w*self.overview.width(),
                         (dst.y()-frame.y())/h*self.overview.height(),
                         dst.width()/w*self.overview.width(),dst.height()/h*self.overview.height())
            if self.detail and self.detail[1]==self.layer:
                (x,y,n,m,pitch),_,image = self.detail
                target = QRectF(0,0,n*pitch/cam.pitch,m*pitch/cam.pitch)
                target.moveCenter(_point(frame,(x,y)))
                if cam.native_from is not None and pitch==f.pitch:
                    p.setRenderHint(QPainter.SmoothPixmapTransform, False)
                p.drawImage(target,image)
                # Never apply the blend twice underneath the detailed ROI.
                if target.contains(dst):
                    return
                uncovered = QRegion(self.rect()).subtracted(QRegion(target.toRect()))
                p.setClipRegion(uncovered,Qt.IntersectClip)
            p.drawImage(dst,self.overview,src)

    def event(self,event):
        if event.type()==QEvent.DevicePixelRatioChange and self.field:
            self.scope.resize_later.start(0)
        return super().event(event)

    def resizeEvent(self,e):
        self.hud.setGeometry(self.rect())
        if self.surface:
            self.surface.setGeometry(self.rect())
        if self.field:
            self.scope.resize_later.start(8)

    def mousePressEvent(self,e):
        if self.field is None:
            return
        self.scope.cancel_zoom()
        self.drag = self.last = e.position()
        self.panning = (self.print_dominates or e.button()!=Qt.LeftButton or bool(e.modifiers()&Qt.ShiftModifier))
        self.rolling = bool(e.modifiers() & Qt.AltModifier)
        self.setCursor(Qt.ClosedHandCursor)

    def mouseMoveEvent(self,e):
        if self.drag is None or self.field is None:
            return
        pos = e.position()
        if self.last==self.drag and (pos-self.drag).manhattanLength()<3:
            return
        d = pos-self.last
        self.last = pos
        flat = self.print_dominates
        if self.panning or flat:
            self.scope.camera.pan(d.x(),d.y(),self.field,np.eye(3) if flat else None)
        else:
            self.scope.camera.orbit(d.x(),d.y(),self.rolling)
        self.scope.refresh()

    def mouseReleaseEvent(self,e):
        self.setCursor(Qt.OpenHandCursor)
        if (self.drag is not None and (self.drag-e.position()).manhattanLength()<3 and
                e.button()==Qt.LeftButton and self.field is not None):
            if self.print_dominates:
                self.pick_pixel(e.position())
            elif self.batch is not None:
                self.pick(e.position())
        self.drag = None

    def pick_pixel(self,pos):
        rect,f = self.frame_rect(),self.field
        self.scope.inspector.show()
        self.scope.active = self.index
        for pane in self.scope.panes:
            pane.deselect()
        self.scope.measure(self,None,None)
        if not rect.contains(pos):
            return
        step = f.pitch/self.scope.camera.pitch
        pixel = (min(round(f.width/f.pitch)-1,math.floor((pos.x()-rect.x())/step)),
                 min(round(f.height/f.pitch)-1,math.floor((pos.y()-rect.y())/step)))
        self.selection = (np.array(pixel)+.5)*f.pitch
        self.probe.submit(_probe,f,None,*self.selection,pixel)
        for pane in self.scope.panes:
            pane.hud.update()

    def deselect(self):
        self.selected = -1
        self.selection = self.selected_id = self.ray_xy = None
        self.probe.stop()
        self.present()

    def pick(self,pos):
        i = self.surface.pick(pos.x(),pos.y())
        self.scope.inspector.show()
        self.scope.active = self.index
        for v in self.scope.panes:
            if v is not self:
                v.deselect()
        self.selected = i
        self.selected_id = self.selection = None
        self.wakeup.stop()
        self.probe.stop()
        if 0<=i<len(self.batch):
            row = self.batch[i].copy()
            self.selected_id = tuple(int(row[k]) for k in ("layer","cell_x","cell_y"))
            self.selection = self.field.cell*np.array([c+(((int(row["seed"])>>s)&255)+.5)/256.
                for c,s in zip(self.selected_id[1:],(0,8))])
            self.probe.submit(_probe,self.field,row,*self.selection)
        elif self.scope.camera.mode=="light":
            self.wakeup.start(10)
        self.scope.measure(self,None,None)
        self.present()

    def mouseDoubleClickEvent(self,e):
        self.drag = None
        if self.field:
            d = e.position()-QPointF(self.width()/2,self.height()/2)
            cam = self.scope.camera
            flat = self.print_dominates
            cam.pan(-d.x(),-d.y(),self.field,np.eye(3) if flat else None)
            self.scope.magnify(max(2,cam.pitch/.085) if flat else 2, self,follow=True)

    def wheelEvent(self,e):
        n = e.angleDelta().y()/120. if e.angleDelta().y() else e.pixelDelta().y()/60.
        if self.field and n:
            d = e.position()-QPointF(self.width()/2,self.height()/2)
            rate = math.log(1.25) if self.scope.through else .29
            self.scope.magnify(math.exp(max(-3,min(3,n*rate))),self,d.x(),d.y(),
                               smooth=True,follow=not bool(e.modifiers() & Qt.ShiftModifier))
        e.accept()

