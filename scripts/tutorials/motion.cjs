// SPDX-License-Identifier: GPL-3.0-only
// Run against a local build with Node, playwright-core, Edge and FFmpeg with
// libx264. Set SITE, BROWSER_CHANNEL and FFMPEG to override the defaults.
// Pass --rolls, --split, --inspect or --timeline for one lesson. --sources rebuilds
// the two bundled input clips (requires curl for the CC0 monarch footage).
const { chromium } = require('playwright-core');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../..');
const gallery = path.join(root, 'docs/gallery');
const out = path.join(gallery, 'tutorials');
const work = path.join(root, '.cache/manual/motion');
const site = process.env.SITE || 'http://127.0.0.1:7160/';
const asset = file => path.join(out, 'motion-' + file);
const raw = file => path.join(work, file);
const source = asset('source.mp4');
const result = asset('result.mp4');
const projectFile = asset('grade.scmotion');
const monarch = asset('split-source.mp4');
const comparison = asset('split.mp4');
assert(['localhost','127.0.0.1','[::1]'].includes(new URL(site).hostname));
const ffmpeg = (...args) => execFileSync(process.env.FFMPEG || 'ffmpeg',
  ['-v', 'error', '-y', ...args], {stdio:'inherit'});
fs.mkdirSync(out, {recursive:true});
fs.mkdirSync(work, {recursive:true});

// Repeat the three camera moves in scripts/motion_gallery.py at tutorial size.
// Soft synthetic chimes make audio retention at either cut easy to check.
function original() {
  const shots = ['harbor','flowers','lake'];
  const pans = shots.map((_,i) =>
    '['+i+':v]scale=3456:1944:force_original_aspect_ratio=increase,crop=3456:1944,'+
    "zoompan=z=1.18:x='(iw-iw/zoom)*"+(i===1?'(1-on/23)':'on/23')+"':"+
    "y='(ih-ih/zoom)*(0.26+on/46)':d=24:fps=12:s=640x360,setsar=1[v"+i+']');
  const chimes = 'aevalsrc=0.07*sin(2*PI*t*if(lt(t\\,2)\\,330\\,if(lt(t\\,4)\\,440\\,495)))'+
    '*exp(-3*mod(t\\,2))*min(1\\,80*mod(t\\,2)):s=48000:d=6';
  ffmpeg(...shots.flatMap(name => ['-i', path.join(gallery,name+'-source.jpg')]),
    '-f','lavfi','-i',chimes,
    '-filter_complex', [...pans,'[v0][v1][v2]concat=n=3:v=1:a=0,scale=out_color_matrix=bt709,format=yuv420p[clip]'].join(';'),
    '-map','[clip]','-map','3:a','-c:v','libx264','-crf','16','-g','12',
    '-color_primaries','bt709','-colorspace','bt709','-color_trc','bt709',
    '-c:a','aac','-movflags','+faststart',source);
}

// CC0, Truem, https://commons.wikimedia.org/wiki/File:Monarch_butterfly_3.webm
// A single source crop, centered on the wings. Motion handles both development
// and the fixed center divider during export, before the H.264 encode.
function butterfly() {
  const webm=raw('butterfly.webm');
  if(!fs.existsSync(webm))execFileSync('curl',['-fLsS',
    'https://upload.wikimedia.org/wikipedia/commons/6/65/Monarch_butterfly_3.webm','-o',webm]);
  assert.equal(createHash('sha256').update(fs.readFileSync(webm)).digest('hex'),
    '5b01f6d2f0077a084055e3cda2dcf32e002c5a201bcbad4b8b2fe4cf2e42901e');
  ffmpeg('-ss','12.55','-i',webm,'-an','-vf',
    'fps=20,crop=864:486:560:320,scale=out_color_matrix=bt709,format=yuv420p',
    '-frames:v','90','-c:v','libx264','-crf','15','-g','20','-color_primaries','bt709',
    '-colorspace','bt709','-color_trc','bt709','-movflags','+faststart',monarch);
}

function comparisonGif() {
  ffmpeg('-i',comparison,'-filter_complex',
    '[0:v]fps=10,scale=512:-2:flags=lanczos,split[a][b];[a]palettegen[p];'+
    '[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle','-loop','0',asset('split.gif'));
}

function animations() {
  const palette='split[a][b];[a]palettegen[p];[b][p]paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle';
  ffmpeg('-framerate','6','-i',raw('%02d.png'),'-frames:v','36','-filter_complex',
    '[0:v]scale=856:-2:flags=lanczos,'+palette,'-loop','0',asset('demo.gif'));
  ffmpeg('-i',result,'-filter_complex','[0:v]fps=6,scale=512:-2:flags=lanczos,'+palette,'-loop','0',asset('result.gif'));
}

async function chooseFilm(p,name){
  await p.locator('.motion').getByRole('button',{name:'Film library',exact:true}).click();
  await p.locator('#motionFilms .stock').getByText(name,{exact:true}).click();
}

async function develop(p) {
  p.setDefaultTimeout(30000);
  p.on('pageerror', e=>console.error(e));
  const sheet=p.locator('dialog:has(.motion)');
  const button=name=>sheet.getByRole('button',{name,exact:true});
  const input=file=>sheet.locator('input[type=file]').setInputFiles(file);
  const status=msg=>p.waitForFunction(m=>document.querySelector('.motion [role=status]').textContent.includes(m),msg);
  const shot=async name=>{
    await p.mouse.move(10,10);
    await sheet.screenshot({path:asset(name+'.jpg'),quality:93,animations:'disabled'});
    console.log(name,await sheet.locator('.motionStage output').textContent());
  };
  const frame=async action=>{
    const count=await p.evaluate(()=>window.drawn);
    await action();
    await p.waitForFunction(n=>window.drawn>n,count,{polling:10});
  };
  const film=name=>frame(()=>chooseFilm(p,name));
  const slider=(name,value)=>frame(()=>sheet.getByLabel(name,{exact:true}).fill(String(value)));
  const click=name=>frame(()=>button(name).click());
  await p.goto(site+'?nosw');
  await p.waitForSelector('#export:enabled');
  await p.click('#motion');
  await input(source);
  await status('Editing the entire clip.');
  assert.match(await sheet.locator('.motionStage output').textContent(),/Shot 1 \/ 3/);
  await p.evaluate(()=>{
    window.drawn=0;
    new MutationObserver(()=>window.drawn++).observe(
      document.querySelector('.motion [role=status]'),{childList:true});
  });
  await click('Original');
  await shot('open');
  await click('Original');
  await film('Daylight 50D');
  await slider('Exposure',-.55);
  await slider('Scan contrast',1.11);
  await click('Add key');
  await slider('Video frame',23);
  await slider('Exposure',.35);
  await shot('keys');
  await click('Next shot');
  await film('Gold 200');
  await slider('Exposure',.55);
  await frame(()=>sheet.getByLabel('Simulate paper print').check());
  await shot('cut');
  await click('Next shot');
  await film('Silver 400');
  await frame(()=>sheet.getByLabel('Simulate paper print').uncheck());
  await slider('Exposure',0);
  await sheet.getByLabel('Encoder',{exact:true}).selectOption('0');
  await sheet.getByLabel('Keep export checkpoints on this device').check();
  const [project]=await Promise.all([p.waitForEvent('download'),button('Save project').click()]);
  await project.saveAs(projectFile);
  const keys=JSON.parse(fs.readFileSync(projectFile)).timeline.keys;
  assert.deepEqual(keys.map(([n])=>n),[0,23,24,48]);
  await input(projectFile);
  await status('Select the matching source');
  await shot('project');
  await input(source);
  await status('Keyframes on');
  await button('Output').click();
  await shot('export');
  await p.evaluate(()=>{
    const label=document.querySelector('.motion [role=status]');
    const observer=new MutationObserver(()=>{
      if (!label.textContent.includes('frame 25 of')) return;
      observer.disconnect();
      [...document.querySelectorAll('.motion button')].find(b=>b.textContent==='Pause'&&!b.hidden).click();
    });
    observer.observe(label,{childList:true});
  });
  await button('Export video').click();
  await status('24 frames saved');
  await button('Resume export').waitFor();
  await shot('resume');
  await button('Resume export').click();
  await status('Select the matching source');
  const [movie]=await Promise.all([p.waitForEvent('download',{timeout:120000}),input(source)]);
  await movie.saveAs(result);
  await status('Developed 72 frames');
  await slider('Video frame',0);
  await button('Output').click();
  await p.waitForFunction(()=>document.querySelector('.motionRail').scrollTop>0);
  await button('Grade').click();
  await p.waitForFunction(()=>document.querySelector('.moJump button').getAttribute('aria-pressed')==='true');
  await p.mouse.move(10,10);

  // Only the browser clock is stepped. The live Play control drives the
  // playhead, worker, interpolation, film changes and canvas on every frame.
  const clip=await sheet.boundingBox();
  await p.clock.install();
  await p.clock.pauseAt(new Date(Date.now()+1000));
  const start=await p.evaluate(()=>window.drawn);
  await button('Play').evaluate(b=>b.click());
  for(let n=0;n<72;n++){
    if(n>0) await p.clock.runFor(Math.ceil(n*1000/12)-Math.ceil((n-1)*1000/12));
    const deadline=Date.now()+5000;
    while((await p.evaluate(()=>window.drawn))<=start+n){
      assert(Date.now()<deadline,'Timed out waiting for playback at frame '+n);
      await new Promise(resolve=>setTimeout(resolve,10));
    }
    assert.equal(await sheet.getByLabel('Video frame').inputValue(),String(n));
    if(n%2===0) await p.screenshot({clip,path:raw(String(n/2).padStart(2,'0')+'.png')});
  }
}

// Open one clip at a fixed frame in each viewport. Wait on the worker's
// paint notifications so the controls and the canvas are always in sync.
async function monarchFrame(p,film){
  await p.goto(site+'?nosw');
  await p.waitForSelector('#export:enabled');
  await p.click('#motion');
  const ui=p.locator('.motion');
  await ui.locator('input[type=file]').setInputFiles(monarch);
  await p.waitForFunction(()=>document.querySelector('.motion [role=status]').textContent.includes('Editing the entire clip.'));
  await p.evaluate(()=>{
    window.drawn=0;
    new MutationObserver(()=>window.drawn++).observe(document.querySelector('.motion [role=status]'),{childList:true});
  });
  await chooseFilm(p,film);
  await p.waitForFunction(()=>window.drawn===1);
  await ui.getByLabel('Video frame',{exact:true}).fill('42');
  await p.waitForFunction(()=>window.drawn===2);
  assert.match(await ui.locator('.motionStage output').textContent(),/Frame 43 \/ 90/);
  return name=>ui.getByRole('button',{name,exact:true});
}

async function rolls(p){
  const button=await monarchFrame(p,'Super 8 · Ektachrome 100D');
  await button('Film library').click();
  await p.locator('#motionFilms').getByLabel('Film category').selectOption('Recommended');
  await p.mouse.move(0,0);
  await p.locator('#motionFilms').screenshot({path:asset('rolls.png'),animations:'disabled'});
  await p.locator('#motionFilmsClose').click();
  await button('Output').click();
  await p.locator('.motion').getByLabel('Output FPS').selectOption('18');
  await p.screenshot({path:asset('rate.jpg'),quality:94,animations:'disabled'});
  const [movie]=await Promise.all([p.waitForEvent('download',{timeout:120000}),button('Export video').click()]);
  await movie.saveAs(asset('super8.mp4'));
  await p.locator('.moStatus').getByText(/Developed 81 frames/).waitFor();
}

async function split(p,phone){
  const button=await monarchFrame(p,'Silver 400');
  await button('Split').click();
  await p.waitForFunction(()=>window.drawn===3);
  await p.mouse.move(0,0);
  await p.screenshot({path:asset(phone?'phone.jpg':'split-ui.jpg'),quality:93});
  if(phone)return;
  await button('Output').click();
  await p.locator('.motion').getByLabel('Export split video',{exact:true}).check();
  const [movie]=await Promise.all([p.waitForEvent('download',{timeout:120000}),button('Export split').click()]);
  await movie.saveAs(comparison);
  comparisonGif();
}

async function inspect(p){
  const button=await monarchFrame(p,'Aura 640T');
  await button('Zoom').click();
  const scope=p.locator('.motionScope');
  await scope.getByRole('button',{name:'Fit frame'}).click();
  await p.waitForTimeout(550);
  const clip=await scope.boundingBox();
  const x=clip.x+clip.width/2,y=clip.y+clip.height/2;
  let n=0;
  const nextFile=()=>raw('scope-'+String(n++).padStart(2,'0')+'.png');
  async function frame(repeats=1){
    const file=nextFile();
    await p.screenshot({clip,path:file});
    for(let i=1;i<repeats;i++)fs.copyFileSync(file,nextFile());
  }
  await p.mouse.move(x,y);
  await frame(5);
  for(let i=0;i<12;i++){
    await p.mouse.wheel(0,-55);
    await p.waitForTimeout(135);
    await frame();
  }
  // Sample the live transition on a stepped clock so a slower GPU can take
  // its time resolving sites without losing the zoom into the emulsion.
  await p.clock.install();
  await p.clock.pauseAt(new Date(Date.now()+1000));
  await scope.getByRole('button',{name:'Strata',exact:true}).evaluate(el=>el.click());
  for(let i=0;i<13;i++){
    await p.clock.runFor(40);
    await frame();
  }
  await p.clock.resume();
  await p.waitForFunction(()=>+document.querySelector('.motionScope .volume').style.opacity>.99);
  await frame(3);
  await p.mouse.move(x,y);
  await p.mouse.down();
  for(let i=1;i<=18;i++){
    const t=.5-.5*Math.cos(Math.PI*i/18);
    await p.mouse.move(x+120*t,y+95*t);
    await p.waitForTimeout(70);
    await frame();
  }
  await p.mouse.up();
  await p.waitForTimeout(400);
  await frame(8);
  // The browser switches from RGB to RGBA when the 3D canvas appears.
  // Keep the same palette graph alive across that transition.
  ffmpeg('-framerate','10','-reinit_filter','0','-i',raw('scope-%02d.png'),'-frames:v',String(n),'-filter_complex',
    '[0:v]scale=432:-2:flags=lanczos,split[a][b];[a]palettegen[p];'+
    '[b][p]paletteuse=dither=none:diff_mode=rectangle','-loop','0',asset('inspect.gif'));
}

(async()=>{
  if(process.argv.includes('--sources')){original();butterfly();return;}
  const run=name=>process.argv.length===2||process.argv.includes('--'+name);
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
  async function capture(action,phone=false){
    const p=await browser.newPage(phone?{viewport:{width:390,height:844},hasTouch:true,isMobile:true}
      :{viewport:{width:1280,height:860}});
    try { await action(p,phone); }
    catch(e){console.error(await p.locator('.motion [role=status]').textContent({timeout:300}).catch(()=>''));throw e;}
    finally { await p.close(); }
  }
  try{
    if(run('rolls'))await capture(rolls);
    if(run('split')){await capture(split,true);await capture(split);}
    if(run('inspect'))await capture(inspect);
    if(run('timeline')){await capture(develop);animations();}
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
