"""Image coordinates are normalized to the active film gate, independent of screen DPI."""
import math

from PySide6.QtCore import Qt, QPointF, QRectF, Signal, QVariantAnimation, QEasingCurve, QTimer
from PySide6.QtGui import QColor, QPainter, QPen, QImage
from PySide6.QtWidgets import QWidget
from .theme import GOLD, DIM, TEXT, font

def fit(image, bounds):
    size = image.size().scaled(bounds.size().toSize(), Qt.KeepAspectRatio)
    rect = QRectF(0,0,size.width(),size.height())
    rect.moveCenter(bounds.center())
    return rect

def title(p, rect, text, active=False):
    p.setPen(Qt.NoPen)
    p.setBrush(QColor("#df17181a"))
    p.drawRoundedRect(rect,5,5)
    p.setPen(QColor(GOLD if active else TEXT))
    p.setFont(font(12,600))
    p.drawText(rect,Qt.AlignCenter,text)

def clamp(x):
    return min(1., max(0.,x))

class Divider(QWidget):
    """Draggable wipe handle shared by the darkroom and microscope."""
    moved = Signal()

    def __init__(self,parent):
        super().__init__(parent)
        self.fraction=.5
        self.offset=0.
        self.setCursor(Qt.SplitHCursor)
        self.setAccessibleName("Comparison divider")
        self.setToolTip("Drag to compare · Double-click to center")
        self.hide()

    def position(self):
        return round(self.fraction*self.parent().width())

    def place(self):
        self.setGeometry(self.position()-18,0,36,self.parent().height())

    def move_to(self,fraction):
        self.fraction=clamp(fraction)
        self.place()
        self.moved.emit()

    def mousePressEvent(self,e):
        # Claim the drag before the photograph can start panning.
        self.offset=e.position().x()-self.width()/2
        e.accept()

    def mouseMoveEvent(self,e):
        if e.buttons() & Qt.LeftButton:
            x=self.mapToParent(e.position()).x()-self.offset
            self.move_to(x/max(1,self.parent().width()))

    def mouseDoubleClickEvent(self,e):
        self.move_to(.5)

    def paintEvent(self,e):
        p=QPainter(self)
        p.setRenderHint(QPainter.Antialiasing)
        p.setPen(QPen(QColor("#edeeee"),1.5))
        p.drawLine(18,0,18,self.height())
        title(p,QRectF(2,self.height()/2-13,32,26),"‹  ›",True)

class Viewer(QWidget):
    changed = Signal()
    def __init__(self):
        super().__init__()
        self.setMinimumSize(220,180)
        self.setMouseTracking(True)
        self.motion=True
        self.enter_film=None
        self.glide=QTimer(self,interval=10)
        self.glide.setTimerType(Qt.PreciseTimer)
        self.glide.timeout.connect(self.advance)
        self.grid=False
        self.zoom=1.
        self.center=QPointF(.5,.5)
        self.pitch=6.
        self.dimensions=(1,1)
        self.comparison="single"
        self.original_held=self.negative_mode=False
        self.divider=Divider(self)
        self.divider.moved.connect(self.update)
        self.drag=None
        self.anim=QVariantAnimation(self)
        self.anim.setDuration(560)
        self.anim.setEasingCurve(QEasingCurve.OutCubic)
        self.anim.setStartValue(0.)
        self.anim.setEndValue(1.)
        self.anim.valueChanged.connect(self.fade)
        self.clear()

    def clear(self):
        self.anim.stop()
        self.cancel_zoom()
        self.original=self.positive=self.negative=QImage()
        self.clear_detail()
        self.msg="Developing…"
        self.alpha=1.
        self.zoom=1.
        self.center=QPointF(.5,.5)
        self.update()

    def clear_detail(self):
        self.detail=self.detail_original=self.detail_negative=QImage()
        self.detail_region=None

    def fade(self,x):
        self.alpha=x
        self.update()

    def develop(self,im):
        reveal=self.positive.isNull()
        self.positive=im
        if reveal and self.motion and not self.negative.isNull():
            self.alpha=0.
            self.anim.start()
        else:
            self.alpha=1.
        self.update()

    def compare(self,mode):
        self.cancel_zoom()
        self.comparison=mode
        self.divider.setVisible(mode=="split" and not self.original_held)
        self.update_region()

    def reveal(self,held):
        self.original_held=held
        self.divider.setVisible(self.comparison=="split" and not held)
        self.update()

    def pane_width(self):
        return self.width()//2-1 if self.comparison=="compare" else self.width()

    def bounds(self):
        full=QRectF(0,0,self.pane_width(),self.height()).adjusted(18,14,-18,-14)
        if self.dimensions!=(1,1):
            # The reduced preview can be rounded by a pixel. Stay on the
            # film gate's exact aspect ratio at high zoom.
            w,h=self.dimensions
            s=min(full.width()/w,full.height()/h)
            r=QRectF(0,0,w*s,h*s)
            r.moveCenter(full.center())
            return r
        return fit(self.original if not self.original.isNull() else self.positive,full)

    def screen_pitch(self):
        return self.pitch*self.dimensions[0]/max(1,self.bounds().width()*self.zoom)

    def region(self):
        dpr=self.devicePixelRatioF()
        bw,bh=self.pane_width(),self.height()
        factor=min(dpr, 2350/max(bw,bh))
        scale=self.screen_pitch()
        return (self.center.x(),self.center.y(),max(2,round(bw*factor)),max(2,round(bh*factor)),scale/factor)

    def update_region(self):
        # Keep the last resolved aperture in film coordinates during a
        # gesture. A recipe or frame change explicitly clears this cache.
        if self.zoom==1.:
            self.clear_detail()
        self.changed.emit()
        self.update()

    def magnify(self,ratio,point=None):
        old=self.zoom
        rect=self.bounds()
        # Transfer before the ordinary viewer's 32x cap, or earlier for
        # small gates where a grain can already cover several pixels.
        if (ratio>1 and self.enter_film and not self.negative_mode and self.comparison=="single"
                and not self.original_held and not self.positive.isNull()
                and (old*ratio>=24 or self.screen_pitch()/ratio<=1.5)):
            offset=point-rect.center() if point is not None else QPointF()
            if self.enter_film(ratio,offset):
                return
        self.zoom=min(32,max(1.,old*ratio))
        if self.zoom==1:
            self.center=QPointF(.5,.5)
        elif point and rect.width()>0:
            d=point-rect.center()
            if point.x()>self.pane_width():
                d.setX(d.x()-(self.width()-self.pane_width()))
            self.center=QPointF(clamp(self.center.x()+d.x()/rect.width()*(1/old-1/self.zoom)),
                                clamp(self.center.y()+d.y()/rect.height()*(1/old-1/self.zoom)))
        self.update_region()

    def reset(self):
        self.cancel_zoom()
        self.zoom=1.
        self.center=QPointF(.5,.5)
        self.update_region()

    def wheelEvent(self,e):
        steps=e.angleDelta().y()/120. if e.angleDelta().y() else e.pixelDelta().y()/60.
        if not steps:
            return
        delta=min(3.,max(-3.,math.log(1.25)*steps))
        if not self.motion:
            self.magnify(math.exp(delta),e.position())
            return
        self.distance=min(6.,max(-6.,self.distance+delta))
        self.anchor=e.position()
        if not self.glide.isActive():
            self.glide.start()

    def cancel_zoom(self):
        self.glide.stop()
        self.distance=0.

    def advance(self):
        delta=self.distance
        if abs(delta)<.012:
            self.cancel_zoom()
        else:
            delta*=.34
            self.distance-=delta
        self.magnify(math.exp(delta),self.anchor)

    def mouseDoubleClickEvent(self,e):
        if self.zoom>1.01:
            self.reset()
        else:
            self.magnify(max(2.,self.dimensions[0]/max(1,self.bounds().width())/self.devicePixelRatioF()),e.position())


    def mousePressEvent(self,e):
        self.cancel_zoom()
        pos=e.position()
        self.drag="pan"
        self.start=pos
        self.origin=self.center
        self.setCursor(Qt.ClosedHandCursor)

    def mouseReleaseEvent(self,e):
        self.drag=None
        self.unsetCursor()

    def mouseMoveEvent(self,e):
        pos=e.position()
        if self.drag=="pan" and (self.zoom>1.):
            d=pos-self.start
            r=self.bounds()
            sx,sy=r.width()*self.zoom,r.height()*self.zoom
            self.center=QPointF(clamp(self.origin.x()-d.x()/max(1,sx)),clamp(self.origin.y()-d.y()/max(1,sy)))
            self.update_region()
        else:
            self.setCursor(Qt.OpenHandCursor if self.zoom>1 else Qt.ArrowCursor)

    def resizeEvent(self,e):
        super().resizeEvent(e)
        self.divider.place()
        if self.zoom>1:
            self.update_region()

    def paintEvent(self,e):
        p=QPainter(self)
        p.fillRect(self.rect(),QColor("#111214"))
        p.setRenderHint(QPainter.SmoothPixmapTransform)
        p.setRenderHint(QPainter.Antialiasing)
        if self.original.isNull() and self.positive.isNull():
            p.setFont(font(14))
            p.setPen(QColor(DIM))
            p.drawText(self.rect().adjusted(25,20,-25,-20),Qt.AlignCenter|Qt.TextWordWrap,self.msg)
            return
        if self.comparison=="compare":
            self.paint_pane(p,True)
            p.translate(self.width()-self.pane_width(),0)
        self.paint_pane(p,self.original_held)

    def paint_pane(self,p,original):
        area=QRectF(0,0,self.pane_width(),self.height())
        p.setClipRect(area)
        r=self.bounds()
        w,h=r.width()*self.zoom,r.height()*self.zoom
        frame=QRectF(r.center().x()-w*self.center.x(),r.center().y()-h*self.center.y(),w,h)
        def draw(preview,detail):
            if detail.isNull():
                p.drawImage(frame,preview)
                return
            p.save()
            p.setClipRect(frame,Qt.IntersectClip)
            if self.detail_region is None:
                p.drawImage(area,detail)
            else:
                x,y,n,m,pitch=self.detail_region
                step=pitch/self.screen_pitch()
                target=QRectF(0,0,n*step,m*step)
                target.moveCenter(frame.topLeft()+QPointF(x*w,y*h))
                if not target.contains(frame.intersected(area)):
                    p.drawImage(frame,preview)
                p.drawImage(target,detail)
            p.restore()

        if original or self.positive.isNull():
            draw(self.original,self.detail_original)
        elif self.negative_mode:
            draw(self.negative,self.detail_negative)
        else:
            if self.alpha<1:
                draw(self.negative,self.detail_negative)
                p.setOpacity(self.alpha)
            draw(self.positive,self.detail)
            p.setOpacity(1.)
        if self.comparison=="split" and not original:
            p.save()
            p.setClipRect(QRectF(0,0,self.divider.position(),self.height()))
            draw(self.original,self.detail_original)
            p.restore()
            title(p,QRectF(20,20,76,25),"Original")
            title(p,QRectF(self.width()-110,20,90,25),"Negative" if self.negative_mode else "Developed",True)
        elif original or self.negative_mode or self.comparison=="compare":
            name="Original" if original else "Negative" if self.negative_mode else "Developed"
            title(p,QRectF(20,20,90,26),name,not original)
        if self.grid:
            p.setPen(QPen(QColor("#78ffffff"),1))
            p.drawRect(frame)
            for k in (1/3,2/3):
                p.drawLine(frame.topLeft()+QPointF(w*k,0),frame.bottomLeft()+QPointF(w*k,0))
                p.drawLine(frame.topLeft()+QPointF(0,h*k),frame.topRight()+QPointF(0,h*k))

class Comparison(QWidget):
    picked=Signal(int)
    def __init__(self):
        super().__init__()
        self.setMinimumSize(240,200)
        self.setMouseTracking(True)
        self.tiles={}
        self.names=[]
        self.regions=[]
        self.active=self.hover=-1

    def setup(self,names,active):
        self.names=names
        self.active=active
        self.tiles={}
        self.update()

    def locate(self,e):
        return next((i for i,r in enumerate(self.regions) if r.contains(e.position())), -1)

    def mouseMoveEvent(self,e):
        self.hover=self.locate(e)
        self.setCursor(Qt.PointingHandCursor if self.hover>=0 else Qt.ArrowCursor)
        self.update()

    def leaveEvent(self,e):
        self.hover=-1
        self.update()

    def mouseReleaseEvent(self,e):
        i=self.locate(e)
        if i>=0:
            self.picked.emit(i)

    def paintEvent(self,e):
        p=QPainter(self)
        p.setRenderHint(QPainter.SmoothPixmapTransform)
        p.setRenderHint(QPainter.Antialiasing)
        self.regions=[]
        w=(self.width()-48)/3
        h=(self.height()-38)/2
        for i,name in enumerate(self.names):
            offset=.5 if len(self.names)==5 and i>=3 else 0
            r=QRectF(14+(i%3+offset)*(w+10),14+(i//3)*(h+10),w,h)
            self.regions.append(r)
            p.setPen(QPen(QColor(GOLD if i==self.active else "#929293" if i==self.hover else "#333436"),1.5))
            p.setBrush(QColor("#1c1d1f"))
            p.drawRoundedRect(r,6,6)
            inner=r.adjusted(6,6,-6,-34)
            if i in self.tiles:
                p.drawImage(fit(self.tiles[i],inner), self.tiles[i])
            else:
                p.setPen(QColor(DIM))
                p.drawText(inner,Qt.AlignCenter,"Developing…")
            p.setPen(QColor(GOLD if i==self.active else TEXT))
            p.setFont(font(13,600))
            p.drawText(QRectF(r.left(),r.bottom()-34,w,32),Qt.AlignCenter,name)
