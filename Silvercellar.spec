# PyInstaller build recipe. Only collect runtime data and the two renderer libraries.
from pathlib import Path
import os
import sys
from PyInstaller.utils.hooks import collect_dynamic_libs, collect_submodules
base=Path(SPECPATH)
pkg=base/"silvercellar"
site=Path(sys.prefix)/"Lib"/"site-packages"
binaries = [(str(p),"silvercellar/physical") for p in (pkg/"physical").glob("*.dll") if p.stem in {"cpu","cuda"}]
if os.environ.get("SILVERCELLAR_PACKAGE_CPU") == "1":
    binaries = [row for row in binaries if Path(row[0]).stem=="cpu"]
binaries += [(str(p),"OpenImageIO/bin") for p in (site/"OpenImageIO"/"bin").glob("*.dll")]
binaries += [(str(p),".") for p in site.glob("lib*.dll")]
binaries += collect_dynamic_libs("rawpy")
binaries += [(str(p),"av.libs") for p in (site/"av.libs").glob("*.dll")]
datas = [(str(pkg/"data"), "silvercellar/data"),("LICENSE","silvercellar/data/licenses")]
a=Analysis(["silvercellar/__main__.py"],pathex=[str(base)],binaries=binaries,datas=datas,
    hiddenimports=collect_submodules("av")+["imagecodecs._jpeg","imagecodecs._cms","imagecodecs._imcd","imagecodecs._ljpeg","imagecodecs._shared",
        "imagecodecs._shared_cython","OpenImageIO.OpenImageIO","rawpy._rawpy","_pillow_heif","PySide6.QtSvg"],
    excludes=["matplotlib","scipy","tkinter","pytest","IPython","PySide6.QtWebEngineCore","PySide6.QtQml"])
# The program makes no TLS connections. Never package OpenSSL found in unrelated PATH entries.
a.binaries=[row for row in a.binaries if Path(row[0]).name.lower() not in {
    "qopensslbackend.dll","libcrypto-3-x64.dll","libssl-3-x64.dll","opengl32sw.dll"}]
a.binaries=[r for r in a.binaries if "opencv_videoio_ffmpeg" not in r[0].lower()]
a.datas=[r for r in a.datas if "opencv_videoio_ffmpeg" not in r[0].lower()]
pyz=PYZ(a.pure)
exe=EXE(pyz,a.scripts,[],exclude_binaries=True,name="Silvercellar",console=False,
    icon=str(pkg/"data/Silvercellar.ico"),version="scripts/version.txt",upx=False)
coll=COLLECT(exe,a.binaries,a.datas,strip=False,upx=False,name="Silvercellar")
