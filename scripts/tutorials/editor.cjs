// SPDX-License-Identifier: GPL-3.0-only
// Capture the bundled demos and credited practice photos. See docs/gallery.md.
const { chromium } = require('playwright-core');
const path = require('node:path');
const fs = require('node:fs');
const {execFileSync} = require('node:child_process');
const assert = require('node:assert/strict');
const out = path.resolve('docs/gallery/tutorials');
fs.mkdirSync(out, {recursive:true});
const site = new URL(process.env.SITE || 'http://127.0.0.1:7160/');
assert(['localhost','127.0.0.1','[::1]'].includes(site.hostname));
fs.mkdirSync('.cache',{recursive:true});
site.searchParams.set('nosw','1');

async function capture(browser,scope) {
  const page = await browser.newPage({viewport:{width:1240,height:800}});
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  if (scope) {
    // Exercise the shipping Canvas 2D renderer without substituting any pixels.
    await page.addInitScript(()=>{
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function(kind, ...args) {
        return kind === 'webgl2' ? null : get.call(this,kind,...args);
      };
    });
  }
  const ready = async () => {
    await page.waitForTimeout(280);
    await page.waitForFunction(()=>!document.querySelector('#export').disabled &&
      document.querySelector('#progress').hidden);
    await page.waitForTimeout(320);
  };
  const shot = async (name, selector) => {
    await page.waitForTimeout(260);
    await (selector ? page.locator(selector) : page).screenshot({
      path:path.join(out,'editor-'+name+'.jpg'), quality:91, animations:'disabled'
    });
    console.log(name);
  };
  const click = name=>page.getByRole('button',{name,exact:true}).click();
  const tab = name=>page.click('[data-tab="'+name+'"]');
  const photo = name=>path.join(out,'source-'+name+'.jpg');
  const load = async name=>{
    await page.setInputFiles('#file',photo(name));
    await page.waitForFunction(name=>document.querySelector('#filename').textContent.includes(name),name);
    await ready();
  };
  const settings = async values=>{
    for(const [key,value] of Object.entries(values)){
      const input = page.locator((scope?'#micro-':'#track-')+key);
      await input.evaluate((el,v)=>{
        el.scrollIntoView({block:'center'});
        el.value=v;
        el.dispatchEvent(new Event('input',{bubbles:true}));
      },value);
    }
    await ready();
  };
  await page.goto(site.href);
  await ready();
  if (scope) {
    await page.click('#strata');
    const drawn = async () => {
      await page.waitForFunction(()=>+document.querySelector('#a .volume').style.opacity>.99);
      await page.waitForTimeout(500);
    };
    await drawn();
    assert(await page.locator('#a .volume').evaluate(c=>{
      const rgb=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
      return new Set(rgb).size>50;
    }));
    await shot('grains');
    const box = await page.locator('#a').boundingBox();
    const x = Math.round(box.x+box.width/2), y = Math.round(box.y+box.height/2);
    const temp = fs.mkdtempSync(path.resolve('.cache/strata-tutorial-'));
    const frame = async i => {
      await page.waitForTimeout(95);
      await page.locator('#views').screenshot({path:path.join(temp,i+'.png')});
    };
    await page.mouse.move(x,y);
    await page.mouse.down();
    for (let i=0;i<=19;i++) {
      const t=.5-.5*Math.cos(Math.PI*i/19);
      await page.mouse.move(x+120*t,y+100*t);
      await frame(i);
      if (i>0 && i<19) fs.copyFileSync(path.join(temp,i+'.png'),path.join(temp,(38-i)+'.png'));
    }
    await page.mouse.up();
    execFileSync(process.env.FFMPEG||'ffmpeg',['-hide_banner','-loglevel','error','-y',
      '-framerate','10','-i',path.join(temp,'%d.png'),'-filter_complex',
      'scale=500:-2:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse=dither=none:diff_mode=rectangle',
      '-loop','0',path.join(out,'editor-orbit.gif')]);
    await drawn();
    await shot('orbit');
    await page.mouse.click(x,y);
    await drawn();
    await shot('site');
    await page.click('#home');
    await page.selectOption('#mode','section');
    await settings({gap:4,slice:42});
    await drawn();
    await shot('section');
    await settings({gap:0,slice:6});
    await page.locator('#mode').evaluate(el=>el.scrollIntoView({block:'center'}));
    await page.selectOption('#mode','light');
    await page.click('#in');
    await drawn();
    await shot('light');
    await page.selectOption('#mode','grains');
    await page.click('#optical');
    await drawn();
    await shot('optical');
    await page.click('#scientific');
    await page.click('#out');
    await drawn();
    await page.click('#more');
    await shot('capture','#sheet');
    await click('Record view');
    await page.locator('#stopRecording').waitFor({state:'visible'});
    await page.selectOption('#mode','section');
    await settings({slice:42});
    await drawn();
    await shot('record');
    const download=page.waitForEvent('download');
    await page.click('#stopRecording');
    assert((await download).suggestedFilename());
    await page.click('#more');
    const still = page.waitForEvent('download');
    await click('Save view as PNG');
    await (await still).saveAs(path.join(out,'editor-still.png'));
  } else {
    await shot('start');
    await page.hover('#gpu');
    await shot('device');
    await page.mouse.move(1,1);
    await page.keyboard.press('Escape');
    await page.click('#stockInfo');
    await shot('information','#filmInfo');
    await page.click('#infoClose');
    await load('gondola');
    await page.keyboard.press('g');
    await shot('grid');
    await page.keyboard.press('g');
    await load('mountains');
    for(const id of ['contact','test']){
      await page.click('#'+id);
      await page.waitForFunction(()=>{
        const proofs=[...document.querySelectorAll('.proof canvas')];
        return proofs.length>0 && proofs.every(c=>c.width!==300);
      });
      await shot(id,'#sheet');
      await page.click('#close');
    }
    await load('doorway');
    await settings({exposure:.45,halation:1.65});
    await shot('film');
    await page.click('#negative');await ready();
    await shot('negative');
    await page.click('#negative');await ready();
    await load('canal');
    await page.click('#more');
    await click('Development sweep');
    const sweep = ()=>page.waitForFunction(()=>document.querySelector('#content canvas')?.getAttribute('aria-busy')==='false');
    await sweep();
    await page.getByLabel('Sweep value',{exact:true}).evaluate(el=>{
      el.value=1.35;el.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await sweep();
    await shot('sweep','#sheet');
    await page.getByLabel('Sweep view',{exact:true}).selectOption('0');
    await sweep();
    await shot('red','#sheet');
    await page.click('#close');
    await page.getByRole('button',{name:'source-gondola.jpg',exact:true}).click();
    await ready();
    await tab('Process');
    await page.selectOption('#choice-lens','Helios 44-2');
    await page.click('#lensControls summary');
    await settings({bokeh:.4,focus_m:2,blades:6,aperture:2.8});
    await shot('lens');
    await page.click('#lensControls summary');
    await page.getByRole('button',{name:'source-canal.jpg',exact:true}).click();
    await ready();await tab('Process');
    await settings({diffusion:.25,age:12,storage_c:24,temperature:2,bleach:.5});
    await shot('chemistry');
    await settings({leaks:.55,scratches:.3,pressure:.2});
    await shot('handling');
    await load('silhouette');await tab('Process');
    await page.setInputFiles('#secondFrame',photo('forest'));
    await settings({double_ev:-.5});
    await shot('double');
    await shot('combined','#views');
    await page.getByRole('button',{name:'source-mountains.jpg',exact:true}).click();
    await ready();
    await tab('Print');
    await page.selectOption('#choice-print_mode',{label:'Photographic paper'});
    await settings({print_ev:.3,grade:3,texture:.3});
    await shot('paper');
    await settings({highlights:1.4,hdr_gain:1.5});
    await shot('hdr');
  }
  assert.deepEqual(errors,[]);
  await page.close();
}
(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
  try {
    for(const scope of [true,false]){
      if(process.argv[2] && process.argv[2] !== (scope?'scope':'editor'))continue;
      await capture(browser,scope);
    }
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
