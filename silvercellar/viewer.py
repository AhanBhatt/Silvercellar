"""Image coordinates are normalized to the active film gate, independent of screen DPI."""
from PySide6.QtCore import Qt, QSize, QPointF, QRectF, Signal, QVariantAnimation, QEasingCurve, QTimer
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

class Viewer(QWidget):
    changed = Signal()
    def __init__(self):
        super().__init__()
        self.setMinimumSize(220,180)
        self.setMouseTracking(True)
        self.motion=True
        self.grid=False
        self.zoom=1.
        self.center=QPointF(.5,.5)
        self.scope=False
        self.um=1.
        self.pitch=6.
        self.dimensions=(1,1)
        self.layer=-1
        self.split=self.original_held=self.negative_mode=False
        self.divider=.5
        self.drag=None
        self.overview=QRectF()
        self.anim=QVariantAnimation(self)
        self.anim.setDuration(560)
        self.anim.setEasingCurve(QEasingCurve.OutCubic)
        self.anim.setStartValue(0.)
        self.anim.setEndValue(1.)
        self.anim.valueChanged.connect(self.fade)
        self.clear()

    def clear(self):
        self.anim.stop()
        self.original=self.positive=self.negative=self.micro=QImage()
        self.clear_detail()
        self.msg="Developing…"
        self.alpha=1.
        self.zoom=1.
        self.center=QPointF(.5,.5)
        self.darkroom_center=QPointF(.5,.5)
        self.update()

    def set_scope(self,active):
        if active and not self.scope:
            self.darkroom_center=QPointF(self.center)
        elif self.scope and not active:
            self.center=QPointF(self.darkroom_center)
        self.scope=active
        self.update()

    def clear_detail(self):
        self.detail=self.detail_original=self.detail_negative=QImage()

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

    def bounds(self):
        full=QRectF(self.rect()).adjusted(18,14,-18,-14)
        return fit(self.original if not self.original.isNull() else self.positive,full)

    def region(self):
        dpr=self.devicePixelRatioF()
        bw,bh=self.width(),self.height()
        factor=min(dpr, (1350 if self.scope else 2350)/max(bw,bh))
        scale=self.um if self.scope else self.pitch*self.dimensions[0]/max(1,self.bounds().width()*self.zoom)
        return (self.center.x(),self.center.y(),max(2,round(bw*factor)),max(2,round(bh*factor)),scale/factor)

    def update_region(self):
        self.clear_detail()
        self.changed.emit()
        self.update()

    def magnify(self,ratio,point=None):
        if self.scope:
            self.um=min(24,max(.125,self.um/ratio))
        else:
            old=self.zoom
            self.zoom=min(32,max(1.,old*ratio))
            rect=self.bounds()
            if self.zoom==1:
                self.center=QPointF(.5,.5)
            elif point and rect.width()>0:
                d=point-rect.center()
                self.center=QPointF(clamp(self.center.x()+d.x()/rect.width()*(1/old-1/self.zoom)),
                                    clamp(self.center.y()+d.y()/rect.height()*(1/old-1/self.zoom)))
        self.update_region()

    def reset(self):
        if self.scope:
            self.um=1.
        else:
            self.zoom=1.
        self.center=QPointF(.5,.5)
        self.update_region()

    def wheelEvent(self,e):
        self.magnify(1.25**(e.angleDelta().y()/120),e.position())

    def mouseDoubleClickEvent(self,e):
        if self.scope:
            self.magnify(2.,e.position())
        elif self.zoom>1.01:
            self.reset()
        else:
            self.magnify(max(2.,self.dimensions[0]/max(1,self.bounds().width())/self.devicePixelRatioF()),e.position())

    def navigate(self,pos):
        r=self.overview
        self.center=QPointF(clamp((pos.x()-r.x())/r.width()),clamp((pos.y()-r.y())/r.height()))
        self.update_region()

    def mousePressEvent(self,e):
        pos=e.position()
        if self.scope and self.overview.contains(pos):
            self.drag="nav"
            self.navigate(pos)
        elif self.split and not self.scope and abs(pos.x()-self.width()*self.divider)<18:
            self.drag="split"
        else:
            self.drag="pan"
            self.start=pos
            self.origin=self.center
            self.setCursor(Qt.ClosedHandCursor)

    def mouseReleaseEvent(self,e):
        self.drag=None
        self.unsetCursor()

    def mouseMoveEvent(self,e):
        pos=e.position()
        if self.drag=="nav":
            self.navigate(pos)
        elif self.drag=="split":
            self.divider=clamp(pos.x()/self.width())
            self.update()
        elif self.drag=="pan" and (self.scope or self.zoom>1.):
            d=pos-self.start
            w,h=self.dimensions
            if self.scope:
                sx,sy=w*self.pitch/self.um,h*self.pitch/self.um
            else:
                r=self.bounds()
                sx,sy=r.width()*self.zoom,r.height()*self.zoom
            self.center=QPointF(clamp(self.origin.x()-d.x()/max(1,sx)),clamp(self.origin.y()-d.y()/max(1,sy)))
            self.update_region()
        elif self.split and not self.scope and abs(pos.x()-self.width()*self.divider)<18:
            self.setCursor(Qt.SplitHCursor)
        else:
            self.setCursor(Qt.OpenHandCursor if self.scope or self.zoom>1 else Qt.ArrowCursor)

    def resizeEvent(self,e):
        super().resizeEvent(e)
        if self.scope or self.zoom>1:
            self.update_region()

    def paintEvent(self,e):
        p=QPainter(self)
        p.fillRect(self.rect(),QColor("#111214"))
        p.setRenderHint(QPainter.SmoothPixmapTransform)
        p.setRenderHint(QPainter.Antialiasing)
        if self.scope:
            self.draw_scope(p)
            return
        if self.original.isNull() and self.positive.isNull():
            p.setFont(font(14))
            p.setPen(QColor(DIM))
            p.drawText(self.rect().adjusted(25,20,-25,-20),Qt.AlignCenter|Qt.TextWordWrap,self.msg)
            return
        r=self.bounds()
        w,h=r.width()*self.zoom,r.height()*self.zoom
        frame=QRectF(r.center().x()-w*self.center.x(),r.center().y()-h*self.center.y(),w,h)
        def draw(preview,detail):
            if detail.isNull():
                p.drawImage(frame,preview)
                return
            p.save()
            p.setClipRect(frame,Qt.IntersectClip)
            p.drawImage(self.rect(),detail)
            p.restore()

        if self.original_held or self.positive.isNull():
            draw(self.original,self.detail_original)
        elif self.negative_mode:
            draw(self.negative,self.detail_negative)
        else:
            if self.alpha<1:
                draw(self.negative,self.detail_negative)
                p.setOpacity(self.alpha)
            draw(self.positive,self.detail)
            p.setOpacity(1.)
        if self.split and not self.original_held:
            x=self.width()*self.divider
            p.save()
            p.setClipRect(QRectF(0,0,x,self.height()))
            draw(self.original,self.detail_original)
            p.restore()
            p.setPen(QPen(QColor("#edeeee"),1.5))
            p.drawLine(QPointF(x,0),QPointF(x,self.height()))
            title(p,QRectF(x-16,self.height()/2-13,32,26),"‹  ›",True)
            title(p,QRectF(20,20,76,25),"Original")
            title(p,QRectF(self.width()-110,20,90,25),"Negative" if self.negative_mode else "Developed",True)
        elif self.original_held or self.negative_mode:
            title(p,QRectF(20,20,86,26),"Original" if self.original_held else "Negative",True)
        if self.grid:
            p.setPen(QPen(QColor("#78ffffff"),1))
            p.drawRect(frame)
            for k in (1/3,2/3):
                p.drawLine(frame.topLeft()+QPointF(w*k,0),frame.bottomLeft()+QPointF(w*k,0))
                p.drawLine(frame.topLeft()+QPointF(0,h*k),frame.topRight()+QPointF(0,h*k))

    def draw_scope(self,p):
        if not self.micro.isNull():
            p.drawImage(self.rect(),self.micro)
        else:
            p.setPen(QColor(DIM))
            p.drawText(self.rect(),Qt.AlignCenter,"Resolving grains…")
        if not self.positive.isNull():
            r=self.overview=fit(self.positive,QRectF(self.width()-198,18,178,125))
            p.fillRect(r.adjusted(-3,-3,3,3),QColor("#e0171718"))
            p.drawImage(r,self.positive)
            x=r.x()+r.width()*self.center.x()
            y=r.y()+r.height()*self.center.y()
            p.setPen(QPen(QColor(GOLD),2))
            w=max(6.,r.width()*self.width()*self.um/(self.dimensions[0]*self.pitch))
            h=max(6.,r.height()*self.height()*self.um/(self.dimensions[1]*self.pitch))
            p.drawRect(QRectF(x-w/2,y-h/2,w,h))
        um=max(v for v in [5,10,20,50,100,200,500,1000,2000,5000] if v<=self.um*150)
        n=um/self.um
        y=self.height()-30
        title(p,QRectF(16,y-20,n+94,38),"")
        p.setPen(QPen(QColor(GOLD),2))
        p.drawLine(30,y,int(30+n),y)
        for x in [30,int(30+n)]:
            p.drawLine(x,y-4,x,y+4)
        p.setPen(QColor(TEXT))
        p.drawText(int(n+40),y+4,f"{um} µm")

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
