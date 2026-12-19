// Capture real user-interface exports before comparing them to the desktop PNG path.
const {chromium}=require('playwright-core'),fs=require('node:fs'),assert=require('node:assert/strict');
const url=process.env.SITE||'https://ahanbhatt.github.io/Silvercellar/';
const optics=process.argv.includes('--optics');
const dest=optics?'.cache/optics-files/':'.cache/browser-files/';fs.mkdirSync(dest,{recursive:true});
(async()=>{
 const b=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
 try{
  const p=await b.newPage({viewport:{width:1440,height:920}});
  const wait=()=>p.waitForFunction(()=>!document.querySelector('#export').disabled&&document.querySelector('#progress').hidden);
  const download=async(fn,name)=>{
    const [file]=await Promise.all([p.waitForEvent('download',{timeout:120000}),fn()]);
    await file.saveAs(dest+name);
  };
  await p.goto(url+'?nosw');await wait();await p.locator('.thumb').nth(1).waitFor();
  const result=[];
  const cases=[[0,'night',4,'Helios 44-2'],[1,'day',3,'Canon FD'],[0,'silver',5,'Leica Summicron']];
  if(optics)cases.push([1,'takumar',3,'Super Takumar']);
  for(const [index,label,stock,lens] of cases){
    await p.locator('.thumb').nth(index).click();await wait();
    // Preserve the same films as the recorded desktop comparisons when the
    // browser's initial selection changes.
    if(label==='night'||label==='silver'){
      const key=label==='night'?'portra':'hp5';
      await p.click('#stock');await p.locator('#content button.stock[data-key='+key+']').click();await wait();
    }
    if(optics){
      await p.click('[data-tab="Process"]');await p.selectOption('#choice-lens',lens);await wait();
    }
    const film=await p.innerText('#stock strong');
    await p.click('#more');
    await download(()=>p.getByText('Save frame with original',{exact:true}).click(),label+'.silverframe');
    await p.click('#close');await p.click('#export');
    await p.locator('#content select').first().selectOption('png');
    await download(()=>p.click('#content button.primary'),label+'.png');await p.click('#close');
    // Preserve exact sRGB input values seen by the browser for a decoder control.
    const uri=await p.evaluate(async name=>{
      const f=await fetch('demos/'+name+'.jpg');
      const bmp=await createImageBitmap(await f.blob(),{imageOrientation:'from-image'});
      const c=document.createElement('canvas');c.width=bmp.width;c.height=bmp.height;
      c.getContext('2d',{colorSpace:'srgb',willReadFrequently:true}).drawImage(bmp,0,0);
      return c.toDataURL();
    },index?'day':'night');
    fs.writeFileSync(dest+label+'-input.png',Buffer.from(uri.split(',')[1],'base64'));
    result.push({label,film,stock,lens:optics?lens:undefined,backend:await p.innerText('#device')});
  }
  assert.equal(result.length,optics?4:3);console.log(result);
  fs.writeFileSync(dest+'info.json',JSON.stringify({url,edge:b.version(),result},null,2));
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
