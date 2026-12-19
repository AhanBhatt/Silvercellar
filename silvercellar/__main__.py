from pathlib import Path
import os
import sys

from PySide6.QtCore import QStandardPaths, QLockFile
from PySide6.QtWidgets import QApplication, QMessageBox

from silvercellar.theme import STYLE
from silvercellar.window import Window

def app():
    qt=QApplication.instance() or QApplication(sys.argv[:1])
    qt.setApplicationName("Silvercellar")
    qt.setStyle("Fusion")
    qt.setStyleSheet(STYLE)
    return qt

def main():
    if len(sys.argv)==4 and sys.argv[1]=="--ofx-bridge":
        from silvercellar.ofx_bridge import serve
        return serve(sys.argv[2],int(sys.argv[3]))
    qt=app()
    if len(sys.argv)>2 and sys.argv[1]=="--roundtrip":
        from silvercellar.roundtrip import run
        return run(qt,sys.argv[2:])
    if len(sys.argv)==3 and sys.argv[1]=="--self-test":
        from silvercellar.smoke import smoke
        return smoke(qt,Path(sys.argv[2]))
    root=Path(QStandardPaths.writableLocation(QStandardPaths.AppLocalDataLocation))
    root.mkdir(parents=True,exist_ok=True)
    lock=QLockFile(str(root/"catalog.lock"))
    lock.setStaleLockTime(0)
    if not lock.tryLock(200):
        QMessageBox.information(None,"Silvercellar","Silvercellar is already using this catalog.")
        return 1
    w=Window(root,sys.argv[1:])
    screen=qt.primaryScreen().availableGeometry()
    if screen.width()<1500 or screen.height()<960:
        w.showMaximized()
    else:
        w.show()
    return qt.exec()

if __name__=="__main__":
    sys.exit(main())
