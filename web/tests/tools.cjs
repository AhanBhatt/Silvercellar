// Exercise Silvercellar's actual browser UI and downloads. Node 22.15+, playwright-core.
// Pass --cpu for mobile layout and WASM, --deep for a full catalog search.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {crc32}=require('node:zlib'),{chromium}=require('playwright-core');
const cpu=process.argv.includes('--cpu'),deep=process.argv.includes('--deep');
const mode=cpu?'wasm':'webgpu';
const dir=path.resolve('.cache/browser-tools',mode);
fs.mkdirSync(dir,{recursive:true});

function checkCube(buffer){
  const lines=buffer.toString().trim().split(/\r?\n/);
  assert.equal(lines.length,4+33**3);
  assert.match(lines[0],/^TITLE "Silvercellar-equinox sRGB"$/);
  assert.deepEqual(lines.slice(1,4),['LUT_3D_SIZE 33','DOMAIN_MIN 0 0 0','DOMAIN_MAX 1 1 1']);
  for(const row of lines.slice(4)){
    const rgb=row.split(' ').map(Number);
    assert.equal(rgb.length,3);
    assert.ok(rgb.every(x=>0<=x&&x<=1));
  }
  assert.notEqual(lines[4],lines.at(-1));
}

// Check the local headers, central directory, unique names, decoding, and CRCs.
async function checkRoll(browser,zip){
  const end=zip.length-22;
  assert.equal(zip.readUInt32LE(end),0x06054b50);
  assert.equal(zip.readUInt16LE(end+10),2);
  let ptr=zip.readUInt32LE(end+16);
  for(const name of ['Élan','West']){
    assert.equal(zip.readUInt32LE(ptr),0x02014b50);
    const n=zip.readUInt16LE(ptr+28),offset=zip.readUInt32LE(ptr+42);
    const file=zip.subarray(ptr+46,ptr+46+n).toString();
    assert.ok(file.includes('-'+name+'-'),file);
    assert.ok(file.endsWith(cpu?'.png':'.jpg'));
    assert.equal(zip.readUInt32LE(offset),0x04034b50);
    assert.equal(zip.readUInt16LE(offset+8),0);
    assert.equal(zip.subarray(offset+30,offset+30+n).toString(),file);
    const begin=offset+30+n,data=zip.subarray(begin,begin+zip.readUInt32LE(ptr+24));
    assert.equal(crc32(data),zip.readUInt32LE(ptr+16));
    assert.equal(crc32(data),zip.readUInt32LE(offset+14));
    const size=await browser.evaluate(async bytes=>{
      const image=await createImageBitmap(new Blob([Uint8Array.from(atob(bytes),x=>x.charCodeAt(0))]));
      try{return [image.width,image.height];} finally {image.close();}
    },data.toString('base64'));
    assert.deepEqual(size,[240,160]);
    ptr+=46+n;
  }
  assert.equal(ptr,end);
}

(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true});
  const page=await browser.newPage({viewport:cpu?{width:390,height:844}:{width:1280,height:900}});
  const url=new URL(process.env.SITE||'http://127.0.0.1:7142/');
  url.searchParams.set('nosw','1');
  if(cpu) url.searchParams.set('cpu','1');
  const errors=[];
  page.on('pageerror',e=>errors.push(String(e)));
  const click=name=>page.getByRole('button',{name,exact:typeof name==='string'}).click();
  const open=async name=>{
    await page.locator('#more').click();await click(name);
  };
  const modal=page.locator('#sheet');
  const cards=modal.locator('.proof');
  const snapshot=async name=>{
    assert.equal(await modal.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
    await page.screenshot({path:path.join(dir,name+'.png')});
  };
  const ready=async(n,name)=>{
    await page.waitForFunction(n=>document.querySelectorAll('#content .proof').length===n,n,{timeout:180000});
    assert.equal(await cards.locator('canvas').count(),n);
    assert.ok(await cards.evaluateAll(nodes=>nodes.every(el=>el.querySelector('canvas').height>1)));
    await snapshot(name);
    console.log(name,await cards.locator('strong').allTextContents());
  };
  const save=async button=>{
    const [download]=await Promise.all([page.waitForEvent('download',{timeout:180000}),click(button)]);
    const file=path.join(dir,download.suggestedFilename());
    await download.saveAs(file);
    return fs.readFileSync(file);
  };
  try{
    await page.goto(url.href);
    await page.waitForFunction(()=>document.querySelectorAll('#frames button').length===2);
    const png=await page.evaluate(async()=>{
      const img=await createImageBitmap(await (await fetch('./demos/day.jpg')).blob());
      const canvas=document.createElement('canvas');
      canvas.width=240;canvas.height=160;
      canvas.getContext('2d').drawImage(img,0,0,240,160);img.close();
      return canvas.toDataURL('image/png').split(',')[1];
    });
    const frames=['Élan','West'].map(title=>({name:title+'.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')}));
    const secondPage=deep?Array.from({length:17},(_,i)=>({...frames[0],name:'Roll '+(i+1)+'.png'})):[];
    await page.locator('#file').setInputFiles([...frames,...secondPage]);
    await page.waitForFunction(n=>document.querySelector('#count').innerText.endsWith('/ '+n)&&!document.querySelector('#export').disabled,4+secondPage.length);
    const engine=await page.locator('#device').textContent();
    console.log('Renderer',engine,'browser',browser.version());
    assert.equal(engine,cpu?'WebAssembly':'WebGPU');
    await open('Suggest five developments');
    await ready(5,'suggestions');
    await cards.first().click();
    assert.equal(await modal.isVisible(),false);
    await page.locator('#undo').click();
    assert.equal(await page.locator('#stock strong').textContent(),'Equinox 640T');

    await open('Export a .cube LUT');
    await click('Build LUT');
    checkCube(await save('Save .cube'));
    await page.locator('#close').click();

    await open('Match a reference');
    await modal.locator('input[type=file]').setInputFiles(frames[0]);
    if(cpu&&!deep){
      await page.getByText('Lock settings').click();
      await modal.getByRole('checkbox',{name:'Film',exact:true}).check();
    }
    if(deep) await modal.getByRole('checkbox',{name:/Search all/}).check();
    await click('Find three recipes');
    await click('Stop');
    await click('Find three recipes');
    await ready(3,'match');
    if(cpu&&!deep) assert.deepEqual(await cards.locator('strong').allTextContents(),Array(3).fill('Equinox 640T'));
    await click('Compare across the roll');
    const comparisons=n=>page.waitForFunction(n=>document.querySelectorAll('.rollProof canvas').length===n,n,{timeout:180000});
    await comparisons(deep?60:12);
    if(deep){
      await modal.getByRole('combobox',{name:'Comparison frames'}).selectOption('1');
      await click('Compare across the roll');
      await comparisons(3);
    }
    const result=modal.locator('.rollProof').nth(deep?0:6);
    await result.scrollIntoViewIfNeeded();
    await snapshot('roll-comparison');
    await result.click();
    assert.equal(await modal.isVisible(),false);
    await page.locator('#undo').click();

    await open('Develop the roll');
    await click('Group by light');
    await modal.getByText(/Choose a lighting group/).waitFor();
    await click('None');
    for(const frame of frames)await modal.getByRole('checkbox',{name:new RegExp(frame.name)}).check();
    if(cpu){
      await modal.getByRole('combobox',{name:'Development'}).selectOption('each');
      await modal.getByRole('combobox',{name:'File type'}).selectOption('image/png');
    }else await modal.getByRole('checkbox',{name:/meter for every frame/}).check();
    await click('Develop');
    await checkRoll(page,await save(/Save ZIP/));
    await snapshot('batch');
    assert.deepEqual(errors,[]);
    console.log('All workflow checks passed.');
  }catch(e){
    console.error(errors,(await modal.innerText()).slice(0,1200));
    await page.screenshot({path:path.join(dir,'error.png')});
    throw e;
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
