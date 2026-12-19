"""Share version-independent presets and export a pointwise display-referred look."""
from dataclasses import replace,asdict
import json
import math
from pathlib import Path

import numpy as np

from . import engine, imaging, masks
from .darkroom import PRINTS
from .model import Settings, SCANNERS, GATES
from .optics import LENSES
from .stocks import CATALOG


def save_recipe(path,s):
    # Never include filenames or depend on machine-local image resources.
    edits=asdict(replace(s,seed=0,depth_map='',double_path=''))
    content={"silvercellar":2,"film":CATALOG[s.stock].key,"settings":edits}
    Path(path).write_text(json.dumps(content,ensure_ascii=False,indent=2,allow_nan=False),encoding="utf-8")


def number(x,lo,hi):
    return type(x) in (int,float) and math.isfinite(x) and lo<=x<=hi


def validate(s):
    from .studio import CONTROLS
    if type(s.stock)!=int or s.stock not in range(len(CATALOG)) or s.format not in GATES:
        raise ValueError("Unknown film stock or format")
    if type(s.paper)!=bool or s.depth_map or s.double_path:
        raise ValueError("External paths are not allowed in a shared recipe")
    for k,lo,hi in (('exposure',-4,4),('wb',-1,1),('push',-2,2),('halation',0,2),
                    ('grain',0,2),('contrast',.5,1.5),('balance',-1,1)):
        if not number(getattr(s,k),lo,hi): raise ValueError("Invalid "+k)
    for controls in CONTROLS:
        for key,_,allowed,*args in controls:
            value=getattr(s,key)
            if isinstance(allowed,tuple): valid=value in allowed
            elif allowed is bool: valid=type(value)==bool
            elif allowed is None: valid=value==""
            else: valid=number(value,allowed,args[0])
            if not valid: raise ValueError("Invalid "+key)
    if type(s.blades) is not int: raise ValueError("Invalid aperture")
    if len(s.calibration) not in (0,30) or not all(number(x,-16,16) for x in s.calibration):
        raise ValueError("Invalid profile correction")
    if len(s.masks)>500: raise ValueError("Too many local adjustments")
    for m in s.masks:
        if not (isinstance(m,tuple) and len(m) in (7,8) and m[0] in masks.KINDS
                and 1<=len(m[1])<=100000
                and all(len(pt)==2 and all(number(x,0,1) for x in pt) for pt in m[1])
                and number(m[2],.001,1) and number(m[3],0,1) and number(m[4],-4,4)
                and number(m[5],-1,1) and all(type(x)==bool for x in m[6:])):
            raise ValueError("Invalid mask")
    return s


def load_recipe(path,seed):
    path=Path(path)
    if path.stat().st_size>16_000_000: raise ValueError("Recipe exceeds 16 MB")
    try:
        data=json.loads(path.read_text(encoding='utf-8-sig'))
        if 'silvercellar' in data:
            if data['silvercellar']!=2: raise ValueError("Unsupported recipe version")
            idx=[film.key for film in CATALOG].index(data['film'])
            data=dict(data["settings"],stock=idx)
        return validate(replace(Settings.load(json.dumps(data)),seed=seed))
    except (KeyError,IndexError,AttributeError,TypeError,OverflowError,RecursionError) as exc:
        raise ValueError("Malformed Silvercellar recipe") from exc


def export_cube(path,s,side=33):
    if s.invert:
        raise ValueError("An adaptive negative inversion cannot be stored in a LUT.")
    if side not in (17,33,65): raise ValueError("Unsupported cube size")
    # Keep only global parameters. Each grid position is an independent color.
    clean=replace(s,grain=0.,halation=0.,diffusion=0.,lens="None",bokeh=0.,swirl=0.,
        softness=0.,ca=0.,vignette=0.,flare=0.,ghosts=0.,anamorphic=1.,distortion=0.,
        masks=(),protect_skin=0.,scratches=0.,leaks=0.,pressure=0.,texture=0.,restore=0.,
        depth_map='',double_path='',scanner='Neutral',print_mode='Standard',
        paper=(s.paper if s.print_mode=='Standard' else s.print_mode!='Slide projection'))
    v=np.linspace(0,1,side,dtype='f')
    b,g,r=np.meshgrid(v,v,v,indexing='ij')
    signal=np.stack([r,g,b],-1).reshape(side*side,side,3)
    linear=np.where(signal<=.04045,signal/12.92,((signal+.055)/1.055)**2.4)
    output=engine.render(linear,replace(clean,format='35mm'),meter_ev=0.,pixel_um=50000.)
    output=np.clip(output,0,1)
    display=np.where(output<=.0031308,output*12.92,1.055*output**(1/2.4)-.055)
    with Path(path).open('w',encoding='ascii',newline='\n') as stream:
        stream.write(f'TITLE "Silvercellar {CATALOG[s.stock].key} sRGB"\n')
        stream.write(f'LUT_3D_SIZE {side}\nDOMAIN_MIN 0 0 0\nDOMAIN_MAX 1 1 1\n')
        np.savetxt(stream,display.reshape(-1,3),fmt="%.8f")


def exchange(window,operation):
    from PySide6.QtWidgets import QFileDialog,QMessageBox
    default=CATALOG[window.settings.stock].key
    try:
        if operation=="import":
            path=QFileDialog.getOpenFileName(window,"Load recipe","","Silvercellar (*.silver *.json)")[0]
            if path: window.change(load_recipe(path,window.settings.seed))
        elif operation=="save":
            path=QFileDialog.getSaveFileName(window,"Share recipe without local file paths",
                                              default+".silver","Silvercellar (*.silver)")[0]
            if path: save_recipe(path,window.settings)
        else:
            path=QFileDialog.getSaveFileName(window,"Export sRGB color only · fixed meter, no spatial or scanner effects",
                                              default+".cube","3D LUT (*.cube)")[0]
            if path: export_cube(path,window.settings)
    except (OSError,ValueError,RuntimeError) as e:
        QMessageBox.warning(window,"Recipe exchange",str(e))
