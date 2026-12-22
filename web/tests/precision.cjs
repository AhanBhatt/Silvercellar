// SPDX-License-Identifier: GPL-3.0-only
// After scripts/build_web.py, serve build/site on loopback port 7142.
// Set SITE for a different URL, PYTHON for another Silvercellar interpreter.
// Node 22+, playwright-core, Edge and the desktop imaging dependencies.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright-core');
const root=path.resolve(__dirname,'../..');
const work=path.join(root,'.cache/precision-test');
const cpu=process.argv.includes('--cpu');
const url=process.env.SITE || 'http://127.0.0.1:7142/';
const python=process.env.PYTHON || path.join(root,'.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python');
const formats=[['png16','png','image/png'],['tiff16','tiff','image/tiff'],['tiff32','tif','image/tiff'],['exr','exr','image/x-exr']];
const cases=[[1,1],[31,37],[1021,677],[17,8091]];

async function numeric(){
  const {encodePrecision}=await import(pathToFileURL(path.join(root,'web/ui/precision.js')));
  const test={width:1,height:1,data:new Float32Array(3)};
  await assert.rejects(encodePrecision(test,'other'),TypeError);
  for(const change of [{width:0},{width:1.5},{height:2},{data:new Uint8Array(3)}])
    await assert.rejects(encodePrecision({...test,...change},'png16'),RangeError);
  for (const [kind] of formats) {
    await assert.rejects(encodePrecision(test,kind,{cancel:()=>true}),{name:'AbortError'});
    await assert.rejects(encodePrecision({...test,data:Float32Array.of(0,NaN,2)},kind),/finite/);
  }
  for(const [width,height] of cases) {
    const n=width*height*3;
    const owner=new Float32Array(n+13);
    const data=owner.subarray(7,n+7); // non-zero byteOffset must survive slicing
    for(let i=0;i<n;i++) data[i]=((i*17193)%1048579-20000)/920000;
    data.set([-.35,.0031308,1.625]);
    if(n>100) data.set([0,-0,1,1.000001,.0031307,.0031309,.18,.5,.999999],3);
    const file=path.join(work,'numeric-'+width);
    fs.writeFileSync(file+'.f32',data);
    for(const [kind,ext,mime] of formats) {
      const progress=[];
      const image=await encodePrecision({width,height,data},kind,{progress:v=>progress.push(v)});
      assert.equal(image.type,mime);
      assert.equal(progress.at(-1),1);
      assert.ok(progress.every((v,i)=>v>0&&(!i||v>progress[i-1])));
      fs.writeFileSync(file+'.'+ext,Buffer.from(await image.arrayBuffer()));
    }
    assert.deepEqual(Buffer.from(data.buffer,data.byteOffset,data.byteLength),fs.readFileSync(file+'.f32'));
  }
}

async function gui(){
  const browser=await chromium.launch({channel:process.env.BROWSER || 'msedge'});
  const page=await browser.newPage({viewport:{width:1300,height:840}});
  const errors=[],times={};
  page.on('pageerror',err=>errors.push(err.message));
  page.on('request',r=>{
    if (r.method()!=='GET'||(/^https?:/.test(r.url())&&!r.url().startsWith(url))) errors.push(r.url());
  });
  page.setDefaultTimeout(90000);
  const ready=()=>page.waitForFunction(()=>!document.querySelector('#export').disabled&&document.querySelector('#progress').hidden);
  try {
    await page.goto(url+(cpu?'?cpu':''),{waitUntil:'domcontentloaded'});
    await ready();
    const backend=await page.locator('#device').textContent();
    assert.equal(backend,cpu?'WebAssembly':'WebGPU');
    await page.locator('#file').setInputFiles(path.join(root,'build/site/demos/day.jpg'));
    await page.waitForFunction(()=>document.querySelector('#filename').textContent.includes('day'));
    await ready();
    await page.locator('#track-exposure').evaluate(n=>{n.value='0.55';n.dispatchEvent(new Event('input'));});
    await ready();
    const [width,height]=(await page.locator('#dimensions').textContent()).split(' × ').map(Number);
    assert.ok(width>0&&height>0);
    for(const [kind,ext] of formats) {
      await page.locator('#export').click();
      await page.locator('#content select').first().selectOption(kind);
      if(kind==='png16') await page.screenshot({path:path.join(work,'export.png')});
      const start=Date.now();
      const [file]=await Promise.all([
        page.waitForEvent('download',{timeout:180000}),
        page.locator('#content button.primary').click()
      ]);
      assert.ok(file.suggestedFilename().toLowerCase().endsWith('.'+(kind==='tiff16'?'tif':ext)));
      await file.saveAs(path.join(work,'photo.'+ext));
      times[kind]=Date.now()-start;
      await page.locator('#close').click();
    }
    assert.deepEqual(errors,[]);
    console.log({backend,width,height,click_to_download_ms:times});
    return [width,height];
  } catch(e) {
    console.error(errors,await page.locator('#content').innerText());
    throw e;
  } finally {await browser.close();}
}

function check(dimensions){
  const script=String.raw`
from pathlib import Path
import json,sys
import numpy as np
import OpenImageIO as oiio
from silvercellar import imaging

root = Path(sys.argv[1])
cases, dimensions = json.loads(sys.argv[2])
print('OpenImageIO',oiio.VERSION_STRING)

def check(base,w,h,original=None):
    rgb=None
    for ext in ('tif','exr','png','tiff'):
        path=base.with_suffix('.'+ext)
        src=oiio.ImageInput.open(str(path))
        if not src:
            raise IOError(oiio.geterror())
        try:
            spec=src.spec()
            assert (spec.width,spec.height,spec.nchannels)==(w,h,3)
            assert tuple(spec.channelnames)==('R','G','B')
            dtype=oiio.UINT16 if ext in ('png','tiff') else oiio.FLOAT
            assert spec.format==dtype
            if ext=='exr':
                np.testing.assert_allclose(spec.getattribute('chromaticities'),
                                           (*imaging.PRIMARIES[1],*imaging.D65),atol=1e-7)
            else:
                embedded=bytes(spec.getattribute('ICCProfile'))
                assert embedded==(imaging.SRGB if ext in ('png','tiff') else imaging.LINEAR)
            data=src.read_image(dtype)
            assert data is not None,src.geterror()
        finally:
            src.close()
        if ext=='tif':
            rgb=data
            if original is not None:
                np.testing.assert_array_equal(rgb.view('u4'),original.view('u4'))
            else:
                assert np.isfinite(rgb).all() and rgb.std()>.01
        elif ext=='exr':
            np.testing.assert_array_equal(data.view('u4'),rgb.view('u4'))
        else:
            v=rgb.astype('d').clip(0,1)
            exact=np.floor(.5+65535*np.where(v<=.0031308,12.92*v,1.055*v**(1/2.4)-.055))
            np.testing.assert_array_equal(data,exact)
            err=abs(data.astype('i4')-imaging._integer(rgb,np.uint16))
            assert err.max()<=1
            print(base.name,w,h,'float bits preserved, exact',ext,'codes, desktop peak',err.max())
    if original is None:
        assert np.unique(data).size>256
        from PIL import Image
        preview=Image.fromarray(imaging.display(rgb))
        preview.thumbnail((640,640))
        preview.save(root/'preview.png')

for w,h in cases:
    base=root/f'numeric-{w}'
    check(base,w,h,np.fromfile(base.with_suffix('.f32'),dtype='<f4').reshape(h,w,3))
check(root/'photo',*dimensions)
`;
  execFileSync(python,['-c',script,work,JSON.stringify([cases,dimensions])],{cwd:root,stdio:'inherit'});
}

(async()=>{
  fs.mkdirSync(work,{recursive:true});
  await numeric();
  check(await gui());
})().catch(error=>{console.error(error);process.exitCode=1;});
