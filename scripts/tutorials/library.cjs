// SPDX-License-Identifier: GPL-3.0-only
// Serve the current build/site locally. Set SITE and BROWSER_CHANNEL if needed.
// node scripts/tutorials/library.cjs [organize|output|phone|offline]
// All photographs come from the repository. A fresh browser context owns every download.
const {chromium,webkit}=require('playwright-core');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const site=process.env.SITE||'http://127.0.0.1:7160/';
if(!/^http:\/\/(?:127\.0\.0\.1|localhost):\d+\/$/.test(site))throw Error('Serve the browser build on loopback.');
const gallery=path.join(root,'docs/gallery'),out=path.join(gallery,'tutorials');
const cache=path.join(root,'.cache/manual');
for(const dir of [out,cache])fs.mkdirSync(dir,{recursive:true});
const scratch=fs.mkdtempSync(path.join(cache,'library-'));
const photos=path.join(scratch,'Weekend');
fs.mkdirSync(photos);
const target=(key,ext='png')=>path.join(out,'library-'+key+'.'+ext);
const wanted=part=>!process.argv[2]||process.argv[2]===part;

async function setup(browser){
  const p=await browser.newPage();
  for(const name of ['Flowers','Harbor','Lake']){
    const src=path.join(gallery,name.toLowerCase()+'-source.jpg');
    const raw=await p.evaluate(async base64=>{
      const image=new Image();image.src='data:image/jpeg;base64,'+base64;await image.decode();
      const canvas=document.createElement('canvas'),scale=1050/Math.max(image.width,image.height);
      canvas.width=Math.round(image.width*scale);canvas.height=Math.round(image.height*scale);
      canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
      return canvas.toDataURL('image/jpeg',.96).split(',')[1];
    },fs.readFileSync(src,'base64'));
    fs.writeFileSync(path.join(photos,name+'.jpg'),Buffer.from(raw,'base64'));
  }
  await p.close();
}
async function exercise(browser,part){
  const phone=part==='phone',offline=part==='offline';
  const page=await browser.newPage(phone?{
    viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2,
    userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'
  }:{viewport:{width:1170,height:940},deviceScaleFactor:1.25});
  const p=page,loc=q=>p.locator(q),click=q=>p.click(q),btn=name=>loc('#content').getByRole('button',{name,exact:true});
  const menu=async name=>{await click('#more');await btn(name).click();};
  const close=()=>click('#close'),load=name=>loc('#file').setInputFiles(name);
  const ready=async()=>{
    await p.waitForTimeout(275);
    await p.waitForFunction(()=>!document.querySelector('#export').disabled&&document.querySelector('#progress').hidden);
    await p.waitForTimeout(175);
  };
  const lightReady=async()=>p.waitForFunction(()=>{
    const grid=Array.from(document.querySelectorAll('.scPrint canvas'));
    return grid.length>0&&grid.every(c=>c.getContext('2d').getImageData(150,100,1,1).data[3]);
  });
  const shots=async(key,items,pad=0,ext='png')=>{
    await p.mouse.move(0,0);await p.waitForTimeout(180);
    const list=Array.isArray(items)?items:[items];
    const rects=await Promise.all(list.map(el=>(typeof el==='string'?loc(el):el).boundingBox()));
    const x=Math.max(0,Math.floor(Math.min(...rects.map(r=>r.x))-pad));
    const y=Math.max(0,Math.floor(Math.min(...rects.map(r=>r.y))-pad));
    const endX=Math.min(p.viewportSize().width,Math.ceil(Math.max(...rects.map(r=>r.x+r.width))+pad));
    const endY=Math.min(p.viewportSize().height,Math.ceil(Math.max(...rects.map(r=>r.y+r.height))+pad));
    await p.screenshot({path:target(key,ext),clip:{x,y,width:endX-x,height:endY-y},
      ...(ext==='jpg'?{quality:92}:{}),animations:'disabled'});
    console.log(key,endX-x,endY-y);
  };
  const sheet=(name,ext='png')=>shots(name,'#sheet',6,ext);
  async function get(file,button){
    const [d]=await Promise.all([p.waitForEvent('download'),button.click()]);
    const saved=path.join(scratch,file||d.suggestedFilename());
    await d.saveAs(saved);assert.ok(fs.statSync(saved).size>100);return saved;
  }
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(35000);
  try{
    await p.goto(site+(offline?'':'?nosw'),{waitUntil:'domcontentloaded'});await ready();
    if(offline){
      await p.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
      if(!await p.evaluate(()=>!!navigator.serviceWorker.controller)){await p.reload();await ready();}
      await menu('Offline library');await sheet('offline');
      await btn('Download all films').click();
      await p.getByText('All film tables loaded.').waitFor({timeout:90000});
      await sheet('offline-ready');
    }else if(phone){
      await load(path.join(photos,'Harbor.jpg'));await ready();
      await click('#export');await sheet('phone-export');await btn('Develop and save').click();
      await loc('.photoSave img').waitFor();await loc('.photoSave img').evaluate(n=>n.decode());
      await sheet('iphone','jpg');
    }else if(part==='organize'){
      await click('#more');await btn('Light table').waitFor();
      await shots('tools',[loc('[aria-label="Library and queue"]'),loc('[aria-label="Save and exchange"]')],10);
      const [chooser]=await Promise.all([p.waitForEvent('filechooser'),btn('Open folder').click()]);
      await chooser.setFiles(photos);await loc('#frames .thumb').nth(4).waitFor();await ready();
      await shots('import','.roll',0,'jpg');
      await click('#copy');await ready();await p.keyboard.press('2');await ready();
      await click('#undo');await ready();await shots('undo',['#undo','#more'],7);
      await click('#redo');await ready();await shots('versions','.roll',0,'jpg');
      await click('#copy');await ready();
      const last=loc('#frames .thumb').last();
      await last.click({button:'right'});await loc('#frameMenu').waitFor();
      await shots('remove',['#frameMenu',last],9,'jpg');await click('#deleteFrame');await ready();
      await menu('Local catalog');await sheet('temporary');await btn('Enable local catalog').click();
      await btn('Turn off and erase catalog').waitFor();
      await p.getByLabel('Recipe name').fill('Weekend light');await shots('recipe-name',loc('#content .row').last(),8);
      await btn('Save look').click();await btn('Apply').waitFor();await btn('Save now').click();
      await loc('#content [role=status]').filter({hasText:'Saved on this device'}).waitFor();
      await sheet('catalog');await btn('Light table').click();await lightReady();
      const strips=loc('.scStrip');
      await strips.nth(2).locator('input').last().check();
      await strips.nth(3).locator('input').check();await strips.nth(4).locator('input').check();
      await p.getByLabel('Roll name').fill('Weekend');
      await loc('#sheet').evaluate(el=>el.scrollTop=0);
      await shots('selection',[btn('Select all matching'),btn('Save selection'),loc('.scLibrary > .row').nth(2).locator('small')],8);
      await strips.nth(2).evaluate(el=>el.scrollIntoView({block:'center'}));
      await shots('versions-grid',[strips.nth(2).locator('.scPrint').first(),strips.nth(2).locator('.scPrint').last()],8,'jpg');
      await btn('Save selection').click();await lightReady();
      await p.setViewportSize({width:470,height:1450});
      await loc('#sheet').evaluate(el=>el.scrollTop=0);
      await sheet('weekend','jpg');
      await close();await p.setViewportSize({width:1170,height:1320});await menu('Virtual rolls');
      const select=p.getByLabel('Choose a virtual roll');await select.selectOption({label:'Weekend'});
      await p.getByLabel('Column A').selectOption({label:'Recipe · Weekend light'});
      await p.getByLabel('Column B').selectOption({label:'Aura 640T'});
      const c=p.getByLabel('Column C');
      const mono=await c.locator('option').evaluateAll(o=>o.map(e=>e.text).find(s=>/Tri-X|HP5|Delta 100/i.test(s))||'Disposable');
      await c.selectOption({label:mono});
      await p.getByLabel('Harbor.jpg ± EV').fill('0.3');
      await sheet('virtual');await btn('Compare 20').click();await p.getByText(/Compared 3 of 3/).waitFor();
      await loc('[data-choice=B]').first().click();
      await loc('#sheet').evaluate(el=>el.scrollTop=el.scrollHeight);
      await shots('proofs',[loc('[data-choice=A]').first().locator('../..'),loc('[data-choice=C]').last()],9,'jpg');
      await btn('Develop checked').click();await ready();await shots('developed','.roll',0,'jpg');
      await p.setViewportSize({width:1170,height:940});
      await menu('Develop the roll');await btn('Group by light').click();
      await p.getByText(/Choose a lighting group/).waitFor();await btn('None').click();
      await loc('#content select').first().selectOption('each');
      for(const i of [4,5,6])await loc('#content label').filter({hasText:String(i)+' · '}).locator('input').check();
      await sheet('batch');await btn('Develop').click();
      const zip=loc('#content').getByRole('button',{name:/Save ZIP/});
      await zip.waitFor({timeout:120000});await sheet('zip');await get('',zip);await close();
      await menu('Development queue');await btn('Pause queue').click();
      await p.getByLabel('Queue selection').selectOption({label:'Weekend · 3'});
      await p.getByLabel('Queue file format').selectOption('tiff16');
      await btn('Add selection').click();await btn('Develop first').last().click();
      await sheet('queue');await btn('Cancel export').last().click();
      await shots('retry',loc('.scJob').last(),5);await btn('Retry').click();
      await btn('Resume queue').click();
      await btn('Save file').nth(2).waitFor({timeout:120000});
      await sheet('queue-done');await get('',btn('Save all as ZIP'));
      await close();await menu('Local catalog');await btn('Save now').click();
      await btn('Turn off and erase catalog').click();
      await btn('Erase saved copies').waitFor();
      await shots('erase',[loc('#content > p').last(),btn('Erase saved copies')],8);
    }else{
      await load(path.join(photos,'Lake.jpg'));await ready();
      await p.keyboard.press('2');await ready();await click('#more');
      await btn('Load recipe').waitFor();
      await shots('save-menu',loc('[aria-label="Save and exchange"]'),8);
      const recipe=await get('',btn('Save recipe'));
      const project=await get('',btn('Save frame with original'));await close();
      await load(path.join(photos,'Harbor.jpg'));await ready();
      const [chooser]=await Promise.all([p.waitForEvent('filechooser'),menu('Load recipe')]);
      await chooser.setFiles(recipe);await ready();
      await shots('recipe-applied','.roll',0,'jpg');
      await load(project);await ready();await loc('#notice').waitFor({state:'hidden'});
      await shots('restored',['nav','#chosenFilm','.roll'],0,'jpg');
      await click('#export');await sheet('export');
      const file=await get('',btn('Develop and save'));fs.copyFileSync(file,target('print','jpg'));
      await p.getByLabel('Print or negative').selectOption('negative');
      await p.getByLabel('Remove GPS metadata').uncheck();
      await shots('negative',[p.getByLabel('File format'),loc('#content [role=status]')],8);
      await p.getByLabel('Remove GPS metadata').check();
      await p.getByLabel('Print or negative').selectOption('print');
      await p.getByLabel('File format').selectOption('tiff16');await sheet('precision');
      const tiff=await get('',btn('Develop and save'));await close();
      await load(tiff);await ready();await menu('External editor');await sheet('editor');
      await btn('Prepare 16-bit TIFF').click();await btn('Download TIFF').waitFor();
      await sheet('pair');await get('',btn('Download pair as ZIP'));
    }
    assert.deepEqual(errors,[]);
  }catch(e){
    console.error(part,errors,await loc('#notice').textContent(),(await loc('#content').innerText()).slice(-800));
    await p.screenshot({path:path.join(cache,part+'-failure.jpg')});throw e;
  }finally{await p.close();}
}
(async()=>{
  const edge=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
  try{
    await setup(edge);
    for(const part of ['organize','output','offline'])if(wanted(part))await exercise(edge,part);
  }finally{await edge.close();}
  if(wanted('phone')){
    const safari=await webkit.launch();try{await exercise(safari,'phone');}finally{await safari.close();}
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
