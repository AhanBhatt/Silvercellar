from dataclasses import replace
from pathlib import Path
import json
import time
from PySide6.QtCore import Qt
from silvercellar.__main__ import app
from silvercellar import studio,exchange,imaging,engine
from silvercellar.model import Settings,DATA,STOCKS
from silvercellar.stocks import DEFAULT_STOCK
from silvercellar.window import Window
from silvercellar.roll_ui import RollDialog
import numpy as np
import pytest


def wait(qt, condition):
    start=time.monotonic()
    while not condition():
        qt.processEvents()
        time.sleep(.01)
        assert time.monotonic()-start < 45


def test_studio_and_roll(tmp_path):
    qt=app()
    w=Window(tmp_path)
    w.setAttribute(Qt.WA_DontShowOnScreen)
    w.show()
    try:
        dlg=studio.Studio(w,w.path,w.settings)
        dlg.setAttribute(Qt.WA_DontShowOnScreen)
        dlg.show()
        wait(qt,lambda:not dlg.canvas.image.isNull())
        dlg.widgets["lens"].setCurrentIndex(1)
        dlg.widgets["scanner"].setCurrentIndex(3)
        dlg.tabs.pick(3)
        dlg.print_mask.setChecked(True)
        dlg.draw(((.1,.3),(.2,.5)))
        dlg.overlay.setChecked(True)
        dlg.request()
        wait(qt,lambda:dlg.apply_button.isEnabled())
        assert dlg.settings.lens=="Helios 44-2"
        assert dlg.settings.masks[0][-1]
        dlg.accept()
        w.change(dlg.settings)
        assert w.catalog.frame(w.key)['edits']==dlg.settings.dump()
        w.history(-1)
        assert not w.settings.masks
        w.switch(1)
        w.sheet_page(1)
        assert w.comparison.names == STOCKS[:6]
        w.sheet_page(-1)
        assert w.comparison.names == STOCKS[-6:]
        w.sheet_page(2)
        wait(qt,lambda:len(w.comparison.tiles)==6)
        assert w.settings.stock==DEFAULT_STOCK
        w.apply_tile(1)
        assert w.settings.stock==7
        roll=RollDialog(w)
        roll.setAttribute(Qt.WA_DontShowOnScreen)
        roll.show()
        wait(qt,lambda:roll.go.isEnabled())
        roll.proof()
        wait(qt,lambda:roll.proofs.cellWidget(1,2) is not None)
        roll.reject()
    finally:
        w.close()
        qt.processEvents()


def test_share_cube_proof_and_hdr(tmp_path):
    path=tmp_path/"Recipe.silver"
    settings=Settings(stock=3,seed=5,grain=.4)
    exchange.save_recipe(path,settings)
    assert exchange.load_recipe(path,5)==settings
    data=json.loads(path.read_text())
    data["settings"]["double_path"]="private.tiff"
    path.write_text(json.dumps(data))
    with pytest.raises(ValueError): exchange.load_recipe(path,5)
    cube=tmp_path/"stock.cube"
    exchange.export_cube(cube,settings,17)
    table=np.loadtxt(cube,skiprows=4)
    assert table.shape==(17**3,3) and table[16,0]>table[16,2]
    image=imaging.read(DATA/"demos/Urban Street 02.jpg",512)
    icc=tmp_path/"screen.icc"
    icc.write_bytes(imaging.SRGB)
    np.testing.assert_allclose(studio.softproof(image,str(icc)),image,atol=.01)
    exr=tmp_path/"frame.exr"
    rendered=engine.render(image,Settings(hdr_gain=2.),max_size=512)
    assert rendered.max()>1.
    imaging.write(exr,rendered,'exr')
    np.testing.assert_allclose(imaging.read(exr),rendered,atol=2e-6)

