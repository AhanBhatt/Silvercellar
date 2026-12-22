// SPDX-License-Identifier: GPL-3.0-only
// Run from the repository root with a local site, playwright-core, gifenc
// and the project's Python environment. Optional arguments select chapters.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {chromium}=require('playwright-core');
const {GIFEncoder,quantize,applyPalette}=require('gifenc');
const site=new URL(process.env.SITE||'http://127.0.0.1:7160/');
assert(['localhost','127.0.0.1','[::1]'].includes(site.hostname));
const gallery='docs/gallery/',out=gallery+'tutorials/studio-';
fs.mkdirSync(path.dirname(out),{recursive:true});
const py=process.env.PYTHON||'.venv/'+(process.platform==='win32'?'Scripts/python.exe':'bin/python');

// Keep the exact ICC, scan and negative inputs used in the illustrations.
// scripts/build_web.py already copies both original photos from data/demos.
function practice(name,bytes){
  const dir=out+'practice';
  fs.mkdirSync(dir,{recursive:true});
  const file=path.join(dir,name);
  fs.writeFileSync(file,bytes);
  return file;
}

async function gif(name,frames){
  const encoder=GIFEncoder();
  for(const [png,delay] of frames){
    // Re-encode unmodified screenshots in the capture browser.
    const raw=await page.evaluate(async data=>{
      const img=new Image();img.src='data:image/png;base64,'+data;await img.decode();
      const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;
      const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);
      const pixels=ctx.getImageData(0,0,img.width,img.height).data;
      let bin='';
      for(let i=0;i<pixels.length;i+=16384)bin+=String.fromCharCode(...pixels.subarray(i,i+16384));
      return [img.width,img.height,btoa(bin)];
    },png.toString('base64'));
    const [w,h,b64]=raw,pixels=Uint8Array.from(Buffer.from(b64,'base64'));
    const palette=quantize(pixels,256,{format:'rgb565'});
    const indexed=applyPalette(pixels,palette,'rgb565');
    encoder.writeFrame(indexed,w,h,{palette,delay,repeat:0});
  }
  encoder.finish();fs.writeFileSync(out+name+'.gif',encoder.bytes());
}

let page,sheet;
const ready=async()=>{
  await page.waitForTimeout(200);
  await page.waitForFunction(()=>document.querySelector('#progress').hidden&&!document.querySelector('#export').disabled);
  await page.waitForTimeout(240);
};
async function fresh(){
  await page.goto(site+'?nosw');
  await page.waitForFunction(()=>document.querySelectorAll('#frames button').length===2);
  await ready();
}
const button=name=>sheet.getByRole('button',{name,exact:true});
const press=name=>button(name).click();
async function open(name){
  await page.click('#more');await press(name);
}
async function load(file){
  await page.locator('#file').setInputFiles(file);
  await page.waitForFunction(()=>document.querySelector('#count').innerText.endsWith('/ 3'));
  await ready();
}
async function shot(name,scope=sheet,hover=false){
  if(!hover)await page.mouse.move(5,5);
  await page.waitForTimeout(250);
  const png=await scope.screenshot({animations:'disabled'});
  if(name){
    fs.writeFileSync(out+name+'.jpg',await scope.screenshot({type:'jpeg',quality:91,animations:'disabled'}));
    console.log(name);
  }
  return png;
}
const slider=(name,value)=>sheet.getByRole('slider',{name,exact:true}).fill(String(value));
const kind=name=>sheet.getByLabel('Selection type').selectOption(name);
async function apply(){await press('Apply');await ready();}
async function subject(){
  await fresh();await load(out+'practice/Bison in Snow.jpg');
  const frames=[[await shot('subject-start',page),1600]];
  await open('Local adjustments');await kind('Subject');
  frames.push([await shot('subject-controls',page),1600]);
  await press('Detect subject · U²-Net');
  await sheet.getByText(/U²-Net subject mask/).waitFor();
  frames.push([await shot('subject-overlay',page),2300]);
  await press('Overlay');
  await slider('Exposure',.5);
  frames.push([await shot(null,page),1100]);
  for(const warmth of [.2,.4,.6]){
    await slider('Warmth',warmth);
    frames.push([await shot(warmth===.6?'subject-light':null,page),warmth===.6?1700:420]);
  }
  await apply();
  frames.push([await shot('subject-result',page),2600]);
  await gif('subject',frames);
}
async function proof(){
  await page.setViewportSize({width:1140,height:1030});
  await fresh();await load(gallery+'flowers-source.jpg');
  await open('RGB parade and soft proof');
  const icc=execFileSync(py,['-c',"import sys,imagecodecs as c;sys.stdout.buffer.write(c.cms_profile('rgb',whitepoint=(.3127,.329),primaries=(.408,.335,.31,.42,.265,.24),gamma=2.2))"]);
  const before=await shot('proof-parade');
  await press('Clipping');const clipped=await shot('proof-clipping');
  await press('Clipping');
  await sheet.locator('input[type=file]').setInputFiles(practice('Narrow gamut demo.icc',icc));
  await sheet.getByText(/Proof · Narrow gamut demo/).waitFor();
  const proof=await shot('proof-icc');
  await press('Clipping');const flags=await shot('proof-flags');
  await press('Clipping');await press('Clear proof');
  await gif('proof',[[before,2100],[clipped,1800],[before,1000],[proof,2700],[flags,2000],[proof,1400]]);
  await page.setViewportSize({width:1140,height:880});
}
async function local(){
  await fresh();await load(gallery+'harbor-source.jpg');
  await open('Local adjustments');await kind('Sky');
  await slider('Exposure',-.7);await press('Overlay');
  await shot('sky-overlay');
  await press('Overlay');await shot('sky-preview');
  await apply();await shot('sky-result',page);
  await open('Local adjustments');await press('Add mask');await kind('Radial');
  await sheet.getByLabel('Dodge / burn on print').check();
  await slider('Exposure',.8);await slider('Feather',.85);
  const bounds=await sheet.locator('.local-stage canvas').boundingBox();
  await page.mouse.move(bounds.x+.48*bounds.width,bounds.y+.65*bounds.height);
  await page.mouse.down();
  await page.mouse.move(bounds.x+.74*bounds.width,bounds.y+.65*bounds.height,{steps:10});await page.mouse.up();
  await press('Overlay');await shot('dodge-overlay');
  await apply();await shot('dodge-result',page);
}

async function suggestions(){
  await page.setViewportSize({width:1140,height:1300});
  await fresh();
  await page.click('#more');await shot('tools');await press('Suggest five developments');
  await page.setViewportSize({width:1140,height:880});
  await sheet.getByText('Choose a print to edit its recipe.').waitFor();
  await shot('suggestions');
  const cards=sheet.locator('.proof');
  console.log(await cards.locator('strong').allTextContents());
  await cards.first().click();await ready();await shot('suggestions-result',page);
}

async function match(){
  await page.setViewportSize({width:1140,height:975});
  await fresh();await open('Match a reference');
  await sheet.locator('input[type=file]').setInputFiles(gallery+'night-film.jpg');
  await sheet.getByText(/Choose search depth/).waitFor();
  await sheet.locator('summary').click();
  await sheet.getByRole('checkbox',{name:'Film',exact:true}).check();
  await shot('match-reference');await sheet.locator('summary').click();
  await press('Find three recipes');await button('Save three').waitFor();
  await press('Save three');await sheet.getByText(/Saved three recipes/).waitFor();
  await shot('match-three');await press('Compare across the roll');
  await sheet.getByText(/2 frames compared/).waitFor();
  await sheet.locator('.rollProof').last().scrollIntoViewIfNeeded();await shot('match-roll');
  await sheet.locator('.rollProof').first().click();
  await page.setViewportSize({width:1140,height:880});await ready();await shot('match-result',page);
}

async function download(name){
  const [file]=await Promise.all([page.waitForEvent('download'),press(name)]);
  assert(!await file.failure());return fs.readFileSync(await file.path());
}
async function lut(){
  await fresh();await open('Export a .cube LUT');
  await shot('lut-size');await press('Build LUT');
  await button('Save .cube').waitFor();
  const file=await download('Save .cube');
  assert(file.toString().includes('LUT_3D_SIZE 33'));await shot('lut-result');
}

const png=(name,base64)=>practice(name+'.png',Buffer.from(base64,'base64'));

async function calibration(){
  await page.setViewportSize({width:1140,height:1250});
  await fresh();
  // Synthetic targets from the public test in web/tests/calibrate.cjs.
  const [night,day]=await page.evaluate(async()=>{
    const {Renderer}=await import('./ui/client.js');
    const {catalog}=await import('./engine/profile.js');
    const lib=await catalog(),renderer=new Renderer();
    const calibration=Array(30).fill(0);
    calibration.splice(0,3,.004,.002,.004);calibration[3]=.18;calibration[7]=-.11;calibration[11]=.12;
    const recipe={...lib.defaults,stock:4,seed:417,grain:0,hdr_gain:0,exposure:0,calibration};
    async function scan(name){
      const blob=await (await fetch('demos/'+name+'.jpg')).blob();
      const {data,width,height}=await renderer.run({blob},recipe,{maxSize:512});
      const c=document.createElement('canvas');c.width=width;c.height=height;
      c.getContext('2d').putImageData(new ImageData(data,width,height),0,0);
      return c.toDataURL().split(',')[1];
    }
    try{return [await scan('night'),await scan('day')];}finally{renderer.close();}
  });
  await page.click('#stock');await page.locator('#content button.stock[data-key=portra]').click();await ready();
  await open('Calibrate a profile');
  const upload=(name,file)=>sheet.getByLabel(name,{exact:true}).setInputFiles(file);
  await upload('Matching positive scan',png('Hansaplatz scan',night));
  await upload('Second digital photograph','silvercellar/data/demos/Urban Street 02.jpg');
  await upload('Second positive scan',png('Street scan',day));
  await shot('calibrate-pairs');await press('Fit and validate');
  await sheet.getByText(/Validation error decreased/).waitFor();
  await button('Apply profile').scrollIntoViewIfNeeded();
  await shot('calibrate-result');
  const report=JSON.parse(await download('Save report'));
  assert(report.validation.deltaE76.meanAfter<report.validation.deltaE76.meanBefore);
  assert(JSON.parse(await download('Save profile')).settings.calibration.length===30);
  await page.setViewportSize({width:1140,height:880});
}

async function negative(){
  await fresh();
  // Simulate an orange color-negative base, clear margins and dust on
  // the bundled panorama, using the same density ramp as web/tests/invert.cjs.
  const input=await page.evaluate(async()=>{
    const img=new Image();img.src='demos/day.jpg';await img.decode();
    const c=document.createElement('canvas');c.width=600;c.height=400;
    const ctx=c.getContext('2d');ctx.drawImage(img,18,18,564,364);
    const pixels=ctx.getImageData(0,0,c.width,c.height),d=pixels.data,clear=[.84,.42,.19];
    for(let y=0,i=0;y<c.height;y++)for(let x=0;x<c.width;x++,i+=4){
      for(let j=0;j<3;j++){
        const code=d[i+j]/255,s=code<=.04045?code/12.92:((code+.055)/1.055)**2.4;
        const density=x>=c.width-18?1.3:1.3*(1+Math.log2(Math.max(2**-6.3,s))/6.3);
        const t=clear[j]*10**-density;
        d[i+j]=255*(t<=.0031308?12.92*t:1.055*t**(1/2.4)-.055);
      }
      d[i+3]=255;
    }
    for(let i=1;i<64;i++)d.set([0,0,0,255],4*((i*719%340+30)*c.width+i*199%540+30));
    ctx.putImageData(pixels,0,0);
    return c.toDataURL('image/png').split(',')[1];
  });
  await load(png('Street negative',input));await open('Invert a negative');await press('Pick base');
  await page.waitForTimeout(200);
  const r=await sheet.locator('canvas[aria-label]').boundingBox();
  await page.mouse.move(r.x+r.width*.42,r.y+r.height*.022);
  await shot('negative-base',sheet,true);
  await page.mouse.click(r.x+r.width*.42,r.y+r.height*.022);
  await sheet.getByText(/Sampled RGB/).waitFor();
  await slider('Dust repair',.75);await slider('Exposure',.25);await page.waitForTimeout(220);
  await press('Prepare positive PNG');
  const data=await download('Save positive PNG');
  assert.equal(data.readUInt32BE(16),600);
  await shot('negative-result');
}

async function brush(){
  await fresh();await load(gallery+'lake-source.jpg');await open('Local adjustments');
  await kind('Brush');await slider('Exposure',1.25);await slider('Radius',.04);
  await slider('Warmth',.20);await press('Overlay');
  const move=async(x,y,steps)=>{
    const box=await sheet.locator('.local-stage canvas').boundingBox();
    await page.mouse.move(box.x+box.width*x,box.y+box.height*y,{steps});
  };
  await move(.34,.477,1);await page.mouse.down();
  for(const [x,y] of [[.42,.465],[.58,.461],[.75,.463],[.99,.465]])await move(x,y,8);
  await page.mouse.up();await shot('brush');
  await press('Add mask');await kind('Gradient');await sheet.getByLabel('Dodge / burn on print').check();
  await slider('Exposure',-.9);
  await move(.39,.66,1);await page.mouse.down();await move(.39,.97,12);await page.mouse.up();
  await shot('burn');await apply();await shot('brush-result',page);
}

(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true});
  try{
    page=await browser.newPage({viewport:{width:1140,height:880},acceptDownloads:true});
    page.setDefaultTimeout(120000);
    page.on('pageerror',e=>console.error(e.message));
    page.on('request',req=>{if(/^https?:/.test(req.url()))assert.equal(new URL(req.url()).origin,site.origin);});
    sheet=page.locator('#sheet');
    const chapters=process.argv.slice(2);
    for(const run of [subject,proof,local,suggestions,match,lut,calibration,negative,brush])if(!chapters.length||chapters.includes(run.name))await run();
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
