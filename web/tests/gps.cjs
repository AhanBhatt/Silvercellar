// SPDX-License-Identifier: GPL-3.0-only
// Same setup as precision.cjs. Uses only synthetic EXIF and a generated red swatch.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {chromium,webkit}=require('playwright-core');
const root=path.resolve(__dirname,'../..');
const dir=path.join(root,'.cache/gps-test');
const safari=process.argv.includes('--webkit');
const url=process.env.SITE || 'http://127.0.0.1:7142/';
const python=process.env.PYTHON || path.join(root,'.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python');
const run=src=>execFileSync(python,['-c',src,dir],{cwd:root,stdio:'inherit'});

(async()=>{
  fs.mkdirSync(dir,{recursive:true});
  run(`
from PIL import Image
import pillow_heif, sys
from pathlib import Path
pillow_heif.register_heif_opener()
exif = Image.Exif()
exif[34853] = {1:'S',2:(1.0,2.0,3.0),3:'E',4:(4.0,5.0,6.0),6:7.0}
exif[270] = 'PRIVATE NOTE'
for ext in ('jpg','png','tif','webp','heic'):
    dest = Path(sys.argv[1])/('original.'+ext)
    Image.new('RGB',(80,96),'red').save(dest,exif=exif.tobytes())
    assert Image.open(dest).getexif().get_ifd(34853)[1]=='S',dest
`);
  const browser=safari?await webkit.launch():await chromium.launch({channel:process.env.BROWSER||'msedge'});
  const page=await browser.newPage({viewport:{width:1300,height:840}});
  page.setDefaultTimeout(30000);
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.on('request',req=>{
    if(req.method()!=='GET'||(/^https?:/.test(req.url())&&!req.url().startsWith(url)))errors.push(req.url());
  });
  const ready=()=>page.waitForFunction(()=>!document.querySelector('#export').disabled&&document.querySelector('#progress').hidden);
  const button=name=>page.locator('#content').getByRole('button',{name,exact:true});
  const save=async(button,filename)=>{
    const [file]=await Promise.all([page.waitForEvent('download'),button.click()]);
    await file.saveAs(path.join(dir,filename));
  };
  const kinds={jpeg:'jpg',png:'png',png16:'png',tiff16:'tif',tiff32:'tif'};
  if(!safari)kinds.webp='webp';
  try{
    await page.goto(url+'?cpu&nosw',{waitUntil:'domcontentloaded'});
    await ready();
    const sources=['jpg','png','tif','webp','heic'];
    const values=await page.evaluate(async data=>{
      const {coordinates,withGPS}=await import('./ui/gps.js');
      const invalid=new Blob(['II*']);
      if(await withGPS(invalid,invalid)!==invalid)throw Error('Malformed EXIF should fail closed.');
      return Promise.all(data.map(async raw=>{
        const result=await coordinates(new Blob([Uint8Array.from(atob(raw),c=>c.charCodeAt(0))]));
        return result?.map(tag=>[tag.ref,...tag.values.map(([n,d])=>n/d)]);
      }));
    },sources.map(ext=>fs.readFileSync(path.join(dir,'original.'+ext),'base64')));
    for(const [i,ext] of sources.entries())assert.deepEqual(values[i],[['S',1,2,3],['E',4,5,6]],ext);
    await page.locator('#file').setInputFiles(path.join(dir,'original.jpg'));
    await page.waitForFunction(()=>document.querySelector('#filename').textContent.includes('original.jpg'));
    await ready();
    await page.click('#export');
    const box=page.getByRole('checkbox',{name:'Remove GPS metadata'});
    const format=page.getByLabel('File format');
    assert.ok(await box.isChecked());
    await save(button('Develop and save'),'stripped.jpg');
    await box.uncheck();
    for(const [kind,ext] of Object.entries(kinds)){
      await format.selectOption(kind);
      await save(button('Develop and save'),kind+'.'+ext);
      assert.match(await page.locator('#content').innerText(),/GPS included/);
    }
    await format.selectOption('exr');assert.ok(await box.isHidden());
    await format.selectOption('jpeg');assert.ok(await box.isChecked());
    await box.uncheck();
    await button('Add to queue').click();
    assert.ok(await box.isChecked());
    await save(button('Save file'),'queued.jpg');
    await button('Add selection').click();
    await save(button('Save file').nth(1),'queued-stripped.jpg');
    assert.deepEqual(errors,[]);
  }catch(error){
    console.error(errors,await page.locator('#content').innerText());throw error;
  }finally{await browser.close();}
  run(`
from PIL import Image
from pathlib import Path
import OpenImageIO as oiio
import sys
folder = Path(sys.argv[1])
for name in `+JSON.stringify(['stripped.jpg','queued.jpg','queued-stripped.jpg',...Object.entries(kinds).map(([k,v])=>k+'.'+v)])+`:
    file = folder/name
    assert b'PRIVATE NOTE' not in file.read_bytes()
    if name=='tiff32.tif':
        image = oiio.ImageInput.open(str(file))
        spec = image.spec()
        assert len(spec.getattribute('ICCProfile'))>0
        assert spec.getattribute('GPS:Latitude')==(1.,2.,3.)
        assert spec.getattribute('GPS:Longitude')==(4.,5.,6.)
        assert spec.format == oiio.FLOAT
        assert image.read_image() is not None
        image.close()
    else:
        image = Image.open(file)
        image.load()
        gps = image.getexif().get_ifd(34853)
        if 'stripped' in name:
            assert not gps, name
        else:
            assert gps[1]=='S' and gps[3]=='E',name
            assert gps[2]==(1.,2.,3.) and gps[4]==(4.,5.,6.), name
            assert set(gps)=={0,1,2,3,4},name
    print(name, 'OK')
`);
})().catch(error=>{console.error(error);process.exitCode=1;});
