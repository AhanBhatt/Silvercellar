// SPDX-License-Identifier: GPL-3.0-only
// Run against the local site with playwright-core, Edge, curl and FFmpeg.
// Public-domain source https://svs.gsfc.nasa.gov/31375
// Video courtesy of the Earth Science and Remote Sensing Unit, NASA Johnson
// Space Center. Original video editor Marit Jentoft-Nilsen, NASA SVS.
const { chromium }=require('playwright-core');
const { execFileSync:run }=require('node:child_process');
const { createHash }=require('node:crypto');
const assert=require('node:assert/strict');
const fs=require('node:fs'), path=require('node:path');
const site=process.env.SITE||'http://127.0.0.1:7160/';
assert(['localhost','127.0.0.1','[::1]'].includes(new URL(site).hostname));
const dir=path.resolve(__dirname,'../../.cache/manual/cinema');
const out=path.resolve(__dirname,'../../docs/gallery/tutorials/motion-cinema');
const url='https://assets.science.nasa.gov/content/dam/science/cds/svs/a030000/a031300/a031375/ISS_20251112_071350-20251112_073549_1080p30.mp4';
fs.mkdirSync(dir,{recursive:true});
fs.mkdirSync(path.dirname(out),{recursive:true});
const ffmpeg=(...args)=>run(process.env.FFMPEG||'ffmpeg',['-v','error','-y',...args],{cwd:dir});

async function capture(p){
  await p.goto(site+'?nosw');
  await p.waitForSelector('#export:enabled');
  await p.click('#motion');
  const ui=p.locator('.motion');
  await ui.locator('input[type=file]').setInputFiles(path.join(dir,'aurora.mp4'));
  await ui.getByText('Editing the entire clip.').waitFor();
  assert.match(await ui.locator('.motionStage output').textContent(),/Frame 1 \/ 90/);
  await ui.getByRole('button',{name:'Film library',exact:true}).click();
  await p.locator('#motionFilms .stock[data-key="velvia50"]').click();
  await ui.getByLabel('Exposure meter').selectOption({label:'Per shot'});
  for(const [name,value] of Object.entries({
    Exposure:0.20,'White balance':-0.20,Halation:1.45,Grain:0.55
  })) await ui.getByLabel(name,{exact:true}).fill(String(value));
  const [file]=await Promise.all([p.waitForEvent('download',{timeout:120000}),
    ui.getByRole('button',{name:'Export video'}).click()]);
  await file.saveAs(out+'.mp4');
  await ui.getByText('Developed 90 frames').waitFor();
}

(async()=>{
  const source=path.join(dir,'iss.mp4');
  if(!fs.existsSync(source)) run('curl',['-fLsS',url,'-o',source],{stdio:'inherit'});
  assert.equal(createHash('sha256').update(fs.readFileSync(source)).digest('hex'),
    '9e38457e3db9fbce9501bbcf7ef4285452e4bbf3a584d61ba542643e156f8acf');
  // Sample 18 seconds of the original time lapse at triple playback speed.
  ffmpeg('-ss','59','-t','18','-i',source,'-an','-vf',
    'fps=5,settb=1/15,setpts=N,scale=896:504:flags=lanczos','-r','15','-frames:v','90',
    '-c:v','libx264','-crf','14','-g','15','-colorspace','bt709','-pix_fmt','yuv420p','aurora.mp4');
  fs.copyFileSync(path.join(dir,'aurora.mp4'),out+'-source.mp4');
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
  try { await capture(await browser.newPage()); }
  finally { await browser.close(); }
  ffmpeg('-i',out+'.mp4','-filter_complex',
    '[0:v]fps=8,scale=512:-2:flags=lanczos,split[a][b];[a]palettegen[p];'+
    '[b][p]paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle','-loop','0',out+'.gif');
})().catch(e=>{console.error(e);process.exitCode=1;});
