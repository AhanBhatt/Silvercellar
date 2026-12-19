// Run from the project root. --native checks the desktop density transform.
// --math skips Edge UI. --touch runs a portrait touch viewport.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const defaults={version:1,exposure:0,contrast:1,wb:0,balance:0,restore:0,base:null};
const touch=process.argv.includes('--touch');
const dir=path.resolve('.cache/browser-negative',touch?'touch':'desktop');
fs.mkdirSync(dir,{recursive:true});
const linear=x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
const display=v=>Math.round(255*(v<=.0031308?12.92*v:1.055*v**(1/2.4)-.055));
function frame(width,height,read){
  const data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)data.set([...read(x,y),255],4*(y*width+x));
  return {data,width,height};
}

async function numerical(){
  const {invert,validInversion}=await import('../ui/invert.js');
  assert.ok(validInversion(defaults)&&validInversion(null));
  for(const x of [undefined,{},[],{...defaults,base:[0,1,1]},{...defaults,contrast:Infinity},
     {...defaults,restore:-.1},{...defaults,exposure:NaN},{...defaults,base:[1,.2]},
     {...defaults,base:Array(3)},{...defaults,version:2},{...defaults,wb:'1'}]){
    assert.equal(validInversion(x),false);
  }
  const clear=[.76,.44,.23];
  const wedge=frame(256,17,x=>clear.map(v=>display(v*10**(-1.3*x/255))));
  const out=invert(structuredClone(wedge),defaults);
  for(let x=0;x<256;x++){
    const rgb=out.data.slice(x*4,x*4+3);
    assert.ok(Math.max(...rgb)-Math.min(...rgb)<12,'neutral wedge '+x);
    assert.equal(out.data[4*x+3],255);
    if(x)for(let c=0;c<3;c++)assert.ok(rgb[c]>=out.data[4*(x-1)+c]);
  }
  assert.equal(out.data[0],30);
  assert.ok(out.data[4*255]>248);
  const neg=frame(128,138,()=>[191,110,72]);
  const damaged=structuredClone(neg);
  for(const [x,y] of [[47,63],[53,64],[30,3],[92,125]]){
    const i=4*(x+y*128);damaged.data.set([0,0,0],i);
  }
  assert.notDeepEqual(invert(structuredClone(damaged),defaults),invert(structuredClone(neg),defaults));
  assert.deepEqual(invert(damaged,{...defaults,restore:1}),invert(neg,defaults));
  const source=frame(1137,193,(x,y)=>[x%256,(x*2+y*19)%256,25+((x*7+y*13)%200)]);
  const s={...defaults,contrast:.89,exposure:.23,balance:-.12,wb:.35};
  if(process.argv.includes('--native')){
    fs.writeFileSync(path.join(dir,'source.rgba'),source.data);
    const py=process.env.PYTHON||path.resolve('.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python');
    require('node:child_process').execFileSync(py,['-c',
      'import sys,json,numpy as np;from pathlib import Path\n'+
      'from silvercellar.darkroom import invert\nfrom silvercellar.model import Settings\n'+
      'p=Path(sys.argv[1]);s=json.loads(sys.argv[2])\n'+
      'rgb=np.fromfile(p/"source.rgba",np.uint8).reshape(193,1137,4)[:,:,:3].astype("f")/255\n'+
      'scan=np.where(rgb<=.04045,rgb/12.92,((rgb+.055)/1.055)**2.4)\n'+
      'a=invert(scan,Settings(**{k:s[k] for k in ("contrast","exposure","balance","wb")}))\n'+
      'v=np.clip(a,0,1);display=np.where(v<=.0031308,v*12.92,1.055*v**(1/2.4)-.055)\n'+
      'np.rint(255*display).astype("uint8").tofile(p/"native.rgb")',dir,JSON.stringify(s)]);
    const ref=fs.readFileSync(path.join(dir,'native.rgb'));
    const result=invert(source,s);
    let sum=0,peak=0;
    for(let i=0;i<ref.length;i++){
      const diff=Math.abs(result.data[i+Math.floor(i/3)]-ref[i]);
      sum+=diff;peak=Math.max(peak,diff);
    }
    console.log('Desktop auto inversion',{samples:ref.length,peak,mean:sum/ref.length});
    assert.ok(peak<=1&&sum/ref.length<.001);
  }
  console.log('Validation, monotonicity, neutral wedge, alpha and speck removal passed.');
}

async function ui(){
  const {chromium}=require('playwright-core');
  const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL||'msedge'});
  const page=await browser.newPage({viewport:touch?{width:390,height:844}:{width:1280,height:900},
    hasTouch:touch,isMobile:touch});
  const url=new URL(process.env.SITE||'http://127.0.0.1:7142/');
  url.searchParams.set('nosw','1');
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const dialog=page.locator('#sheet');
  const press=el=>touch?el.tap():el.click();
  const click=name=>press(dialog.getByRole('button',{name,exact:true}));
  const open=async()=>{
    await press(page.locator('#more'));await click('Invert a negative');
    await dialog.locator('canvas[aria-label]').waitFor();
  };
  const shot=async name=>{
    assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth));
    await page.screenshot({path:path.join(dir,name+'.png')});
  };
  const save=async(name,to)=>{
    const [result]=await Promise.all([page.waitForEvent('download'),click(name)]);
    const file=path.join(dir,to);
    await result.saveAs(file);return fs.readFileSync(file);
  };
  const develop=async file=>{
    await press(page.locator('#export'));
    await dialog.getByRole('combobox').first().selectOption('png');
    const bytes=await save('Develop and save',file);
    await press(page.locator('#close'));
    return bytes;
  };
  // The editor syncs its controls immediately and replaces the preview when
  // the worker completes. Check the settled print, including after undo.
  const hist=async()=>{
    await page.waitForFunction(()=>document.querySelector('#progress').hidden&&!document.querySelector('#export').disabled);
    return page.locator('#hist').evaluate(el=>el.toDataURL());
  };
  const equalHist=async s=>assert.ok(await hist()===s,'Expected the exact same histogram after processing');
  try{
    await page.goto(url.href);
    await page.waitForFunction(()=>document.querySelectorAll('#frames button').length===2);
    const input=await page.evaluate(async()=>{
      const img=new Image();img.src='demos/day.jpg';await img.decode();
      const canvas=document.createElement('canvas');
      canvas.width=384;canvas.height=256;
      const ctx=canvas.getContext('2d');
      ctx.drawImage(img,12,12,360,232);
      const pixels=ctx.getImageData(0,0,384,256),d=pixels.data;
      const clear=[.84,.42,.19];
      for(let y=0,i=0;y<256;y++)for(let x=0;x<384;x++,i+=4){
        for(let c=0;c<3;c++){
          const code=d[i+c]/255,signal=code<=.04045?code/12.92:((code+.055)/1.055)**2.4;
          const density=x>=372?1.3:1.3*(1+Math.log2(Math.max(2**-6.3,signal))/6.3);
          const t=clear[c]*10**-density;
          d[i+c]=255*(t<=.0031308?12.92*t:1.055*t**(1/2.4)-.055);
        }
        d[i+3]=255;
      }
      d.set([0,0,0,255],4*(121*384+88));
      ctx.putImageData(pixels,0,0);
      return canvas.toDataURL('image/png').split(',')[1];
    });
    const file=page.locator('#file');
    await file.setInputFiles({name:'negative.png',mimeType:'image/png',buffer:Buffer.from(input,'base64')});
    await page.waitForFunction(()=>document.querySelector('#count').innerText.endsWith('/ 3')&&!document.querySelector('#export').disabled);
    const initial=await hist();
    await open();
    await click('Pick base');
    await shot('scan');
    const area=await dialog.locator('canvas[aria-label]').boundingBox();
    const x=area.x+area.width*.48,y=area.y+area.height*6/256;
    if(touch)await page.touchscreen.tap(x,y);
    else await page.mouse.click(x,y);
    await dialog.getByText(/Sampled RGB/).waitFor();
    await dialog.getByRole('slider',{name:'Dust repair'}).fill('0.75');
    await dialog.getByRole('slider',{name:'Exposure'}).fill('0.25');
    await click('Prepare positive PNG');
    const png=await save('Save positive PNG','positive.png');
    assert.equal(png.readUInt32BE(16),384);assert.equal(png.readUInt32BE(20),256);
    await shot('preview');
    await click('Apply');
    const after=await hist();
    assert.ok(after!==initial,'Applying the inversion should change the histogram');
    await press(page.locator('#undo'));await equalHist(initial);
    await press(page.locator('#redo'));await equalHist(after);
    const print=await develop('developed.png');
    await press(page.locator('#more'));
    const archive=await save('Save frame with original','test.silverframe');
    const frame=JSON.parse(archive.subarray(16,16+archive.readUInt32BE(12)));
    assert.equal(frame.negativeScan.restore,.75);assert.equal(frame.negativeScan.exposure,.25);
    const expected=[.84,.42,.19].map(v=>linear(display(v)/255));
    assert.ok(frame.negativeScan.base.every((x,c)=>Math.abs(x-expected[c])<1e-6));
    if(await dialog.isVisible())await press(page.locator('#close'));
    await press(page.locator('#more'));await click('Local adjustments');await click('Original');
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const same=await page.evaluate(async bytes=>{
      const image=new Image();image.src='data:image/png;base64,'+bytes;await image.decode();
      const c=document.createElement('canvas');c.width=image.width;c.height=image.height;
      const ctx=c.getContext('2d');ctx.drawImage(image,0,0);
      const a=ctx.getImageData(0,0,c.width,c.height).data;
      const b=document.querySelector('#sheet canvas').getContext('2d').getImageData(0,0,c.width,c.height).data;
      return a.every((x,i)=>x===b[i]);
    },png.toString('base64'));
    assert.ok(same,'The positive and pre-mask source should agree');
    await click('Cancel');
    await open();await click('Remove inversion');await equalHist(initial);
    await file.setInputFiles(path.join(dir,'test.silverframe'));
    await page.waitForFunction(()=>document.querySelector('#count').innerText.endsWith('/ 4'));
    await page.waitForFunction(()=>!document.querySelector('#export').disabled);
    const restored=await develop('reopened.png');
    assert.ok(print.equals(restored),'Reopened print must reproduce the same exported PNG');
    const current=await hist();
    await open();await dialog.getByText(/Sampled RGB/).waitFor();
    await click('Auto base');await click('Cancel');await equalHist(current);
    assert.deepEqual(errors,[]);
    console.log('Edge',browser.version(),touch?'touch':'desktop','positive export, sampled base, Apply, Undo, Redo, removal, cancel and archive reopen passed.');
  }catch(e){
    console.log(errors,(await dialog.innerText()).slice(0,500));
    await page.screenshot({path:path.join(dir,'error.png')});throw e;
  }finally{await browser.close();}
}
numerical().then(()=>process.argv.includes('--math')?null:ui()).catch(e=>{console.error(e);process.exitCode=1;});

