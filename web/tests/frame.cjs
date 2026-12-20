// A frame archive must retain source bytes, recipe, local edits, camera and seed.
const {chromium}=require('playwright-core'),fs=require('node:fs'),assert=require('node:assert/strict');
const name='.cache/reopened.silverframe',solo='.cache/solo.silverframe',site=process.env.SITE||'http://127.0.0.1:7142/';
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
  await idle();await page.click('#compare');await idle();
  await page.click('#stockB');await page.locator('#content button.stock[data-key=hp5]').click();await idle();
  await page.click('#sideA');
  // Edit the same control on both panes in one event-loop turn. Slider
  // coalescing must not group the two panes into one undo entry.
  await page.evaluate(()=>{
    const input=document.getElementById('track-exposure');
    const change=value=>{input.value=value;input.dispatchEvent(new Event('input'));};
    change(.35);
    document.getElementById('sideB').click();
    change(-.55);
  });
  await page.click('#undo');await idle();
  assert.equal(await page.getAttribute('#sideB','aria-pressed'),'true');
  assert.equal(Number(await page.inputValue('#track-exposure')),0);
  await page.click('#sideA');assert.equal(Number(await page.inputValue('#track-exposure')),.35);
  await page.click('#sideB');await page.click('#redo');await idle();
  assert.equal(Number(await page.inputValue('#track-exposure')),-.55);
  await page.click('#strata');await grain();
  const map=await page.locator('#navmap').boundingBox();
  await page.mouse.click(map.x+.44*map.width,map.y+.49*map.height);
  assert.equal(await page.getAttribute('#scientific','aria-pressed'),'true');
  await page.click('#optical');
  const first=await check();
  const project=await download(()=>menu('Save frame with original'));await project.saveAs(name);
  const source=fs.readFileSync('build/site/demos/day.jpg'),bytes=fs.readFileSync(name);
  assert.ok(bytes.subarray(-source.length).equals(source));
  const json=JSON.parse(bytes.subarray(16,bytes.length-source.length));
  assert.equal(json.camera.scientific,false);
  assert.equal(json.masks.length,1);assert.equal(json.a.settings.seed,json.b.settings.seed);
  assert.equal(json.pair,true);assert.equal(json.layout,'split');assert.equal(json.active,1);
  await page.click('#close');await page.click('#compare');await page.click('#compare');await idle();
  await (await download(()=>menu('Save frame with original'))).saveAs(solo);
  await page.reload();await idle();await page.setInputFiles('#file',name);
  const second=await check();
  assert.equal(await page.getAttribute('#optical','aria-pressed'),'true');
  assert.equal(await page.getAttribute('#sideB','aria-pressed'),'true');
  assert.equal(Number(await page.inputValue('#track-exposure')),-.55);
  assert.equal(first.coords,second.coords);
  if(!first.image.equals(second.image)){
    fs.writeFileSync('.cache/frame-start.png',first.image);
    fs.writeFileSync('.cache/frame-end.png',second.image);
    throw new Error('Reopened viewport differs from saved view.');
  }
  // Open two projects with different pane states in a single file selection.
  await page.reload();await idle();await page.setInputFiles('#file',[solo,name]);
  await page.waitForFunction(()=>document.querySelectorAll('#frames button').length===4);
  await idle();
  assert.equal(await page.isVisible('#sides'),false);
  await page.locator('#frames button').nth(3).click();await idle();await grain();
  assert.equal(await page.getAttribute('#sideB','aria-pressed'),'true');
  assert.equal(Number(await page.inputValue('#track-exposure')),-.55);
  await page.locator('#frames button').nth(2).click();await idle();
  assert.equal(await page.isVisible('#sides'),false);
  assert.equal(Number(await page.inputValue('#track-exposure')),.35);
  // A project written before the new field must still restore both recipes.
  const legacy={...json};delete legacy.active;delete legacy.aOriginal;delete legacy.bOriginal;delete legacy.split;delete legacy.layout;
  const header=Buffer.from(JSON.stringify(legacy)),prefix=Buffer.from(bytes.subarray(0,16));
  prefix.writeUInt32BE(header.length,12);
  await page.setInputFiles('#file',{name:'legacy.silverframe',mimeType:'application/octet-stream',
    buffer:Buffer.concat([prefix,header,source])});
  await page.waitForFunction(()=>document.querySelectorAll('#frames button').length===5);
  await idle();await grain();
  assert.equal(await page.getAttribute('#sideA','aria-pressed'),'true');
  await page.setInputFiles('#file',{name:'bad.silverframe',mimeType:'application/octet-stream',buffer:bytes.subarray(0,400)});
  await page.getByText('Invalid or unsupported Silverframe file.').waitFor();
  console.log('PASS',first.coords,'same source, paired grain views, per-pane undo, active pane and legacy archives');
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
