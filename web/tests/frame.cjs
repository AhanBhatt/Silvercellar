// A frame archive must retain source bytes, recipe, local edits, camera and seed.
const {chromium}=require('playwright-core'),fs=require('node:fs'),assert=require('node:assert/strict');
const name='.cache/reopened.silverframe',site=process.env.SITE||'http://127.0.0.1:7142/';
(async()=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true});
  page.on('pageerror',console.error);
  const idle=()=>page.waitForFunction(()=>!document.getElementById('export').disabled&&document.getElementById('progress').hidden);
  const grain=()=>page.waitForFunction(()=>Array.from(document.querySelectorAll('.volume')).every(n=>+n.style.opacity>.999));
  const menu=async title=>{await page.click('#more');await page.getByRole('button',{name:title,exact:true}).click();};
  const download=async fn=>{
    const [d]=await Promise.all([page.waitForEvent('download'),fn()]);return d;
  };
  const check=async()=>{
    await idle();await grain();await page.waitForTimeout(250);
    return {coords:await page.innerText('#location'),image:await page.locator('#views').screenshot()};
  };
  await page.goto(site+'?nosw');await idle();
  await page.setInputFiles('#file','build/site/demos/day.jpg');await idle();
  await menu('Local adjustments');await page.getByRole('button',{name:'Apply',exact:true}).click();
  await idle();await page.click('#compare');await idle();await page.click('#strata');await grain();
  const map=await page.locator('#navmap').boundingBox();
  await page.mouse.click(map.x+.44*map.width,map.y+.49*map.height);
  await page.click('#scientific');
  const first=await check();
  const project=await download(()=>menu('Save frame with original'));await project.saveAs(name);
  const source=fs.readFileSync('build/site/demos/day.jpg'),bytes=fs.readFileSync(name);
  assert.ok(bytes.subarray(-source.length).equals(source));
  const json=JSON.parse(bytes.subarray(16,bytes.length-source.length));
  assert.equal(json.masks.length,1);assert.equal(json.a.settings.seed,json.b.settings.seed);
  await page.reload();await idle();await page.setInputFiles('#file',name);
  const second=await check();
  assert.equal(first.coords,second.coords);
  if(!first.image.equals(second.image)){
    fs.writeFileSync('.cache/frame-start.png',first.image);
    fs.writeFileSync('.cache/frame-end.png',second.image);
    throw new Error('Reopened viewport differs from saved view.');
  }
  await page.setInputFiles('#file',{name:'bad.silverframe',mimeType:'application/octet-stream',buffer:bytes.subarray(0,400)});
  await page.getByText('Invalid or unsupported Silverframe file.').waitFor();
  console.log('PASS',first.coords,'same print source and paired grain views');
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
