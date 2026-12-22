// SPDX-License-Identifier: GPL-3.0-only
// Native vs browser parity. Generate each test input locally, in a temp directory.
const {chromium}=require('playwright-core');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const site=process.env.SITE||'http://127.0.0.1:7142/';
const python=process.env.PYTHON||(process.platform==='win32'?'.venv/Scripts/python.exe':'.venv/bin/python');
const fixtureCode=[
  'import base64, json, tempfile',
  'from pathlib import Path',
  'import pillow_heif as ph, numpy as np, imagecodecs, tifffile, OpenImageIO as oiio',
  'from silvercellar import imaging',
  'from PIL import Image',
  'with tempfile.TemporaryDirectory() as tmp:',
  '    base=Path(tmp)',
  '    a=np.arange(3*96*128,dtype="uint16").reshape(96,128,3)*2',
  '    for mode in [16,18,13]:',
  '        f=ph.from_bytes("RGB;16",(128,96),a.tobytes())',
  '        f.save(base/f"fixture{mode}.heic",quality=96,save_nclx_profile=True,',
  '               color_primaries=9,transfer_characteristics=mode,matrix_coefficients=9,full_range_flag=1)',
  '    low=(a>>8).astype(np.uint8)',
  '    for ext in ["jpg","png"]:',
  '        Image.fromarray(low).save(base/f"linear.{ext}",icc_profile=imaging.LINEAR,quality=98)',
  '    ph.from_bytes("RGB",(128,96),low.tobytes()).save(base/"tagged.heic",quality=96,icc_profile=imaging.SRGB)',
  '    for mode in ["lzw","deflate"]:',
  '        tifffile.imwrite(base/f"compressed-{mode}.tiff",a,predictor=True,compression=mode,rowsperstrip=12)',
  '    tifffile.imwrite(base/"rot.tiff",a,extratags=[(274,3,1,6)])',
  '    (base/"ramp.png").write_bytes(imagecodecs.png_encode(a))',
  '    for suffix in ["exr","hdr"]:',
  '        dst=base/f"ramp.{suffix}"',
  '        out=oiio.ImageOutput.create(str(dst))',
  '        out.open(str(dst),oiio.ImageSpec(128,96,3,oiio.FLOAT))',
  '        out.write_image(a.astype("f")/15000)',
  '        out.close()',
  '    enc=lambda raw:base64.b64encode(raw).decode()',
  '    print(json.dumps([dict(name=t.name,file=enc(t.read_bytes()),',
  '        samples=enc(imaging.read(t).astype("<f4").tobytes())) for t in base.iterdir()]))'
].join('\n');
async function checkFixture({name,file,samples}){
  const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
  const {decodeRaster}=await import('./raw/raster.js');
  const {catalog}=await import('./engine/profile.js');
  const {Renderer}=await import('./ui/client.js');
  const input=new File([bytes(file)],name);
  const im=await decodeRaster(input),ref=new Float32Array(bytes(samples).buffer);
  const errors=im.linear.map((s,i)=>Math.abs(s-ref[i])).sort();
  const scale=Math.max(1,...ref);
  const stats={peak:errors.at(-1)/scale,p99:errors[Math.floor(.99*errors.length)]/scale};
  if(name.endsWith('16.heic')||name.endsWith('jpg')){
    const renderer=new Renderer();
    try{
      const settings={...(await catalog()).defaults,grain:0,exposure:-1};
      const options={linear:true,maxSize:64,meterEV:0};
      const a=await renderer.run(input,settings,options),b=await renderer.run(im,settings,options);
      if(a.data.some((s,i)=>Math.abs(s-b.data[i])>1e-6))throw new Error(name+' lost precision in worker');
    }finally{renderer.close();}
  }
  return stats;
}
(async()=>{
  const fixtures=JSON.parse(execFileSync(python,['-c',fixtureCode],{maxBuffer:8*1024*1024}));
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
  try{
    const page=await browser.newPage();
    await page.goto(site+'?nosw&cpu');
    for(const f of fixtures){
      const stats=await page.evaluate(checkFixture,f);
      console.log(f.name,stats);
      const lossy=/\.(heic|jpg)$/.test(f.name);
      assert(stats.peak<(lossy ? .03 : .00001)&&stats.p99<(lossy ? .01 : .00001),f.name);
    }
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
