// SPDX-License-Identifier: GPL-3.0-only
// A neutral step wedge with a bright strip isolates the stock's color response.
// Exercise the touch library, both canvases, portable recipes and exported pixels.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict'),fs=require('node:fs');
const site=process.env.SITE||'http://127.0.0.1:7142/',cpu=process.argv.includes('--cpu');
const dir='.cache/tungsten-'+(cpu?'wasm':'gpu');
fs.mkdirSync(dir,{recursive:true});

function chart(){
  const c=document.createElement('canvas');c.width=420;c.height=280;
  const ctx=c.getContext('2d');
  [4,18,40,68,92,120,145,174,202,228].forEach((v,i)=>{
    ctx.fillStyle='rgb('+[v,v,v].join(',')+')';
    ctx.fillRect(42*i,0,42,280);
  });
  ctx.fillStyle='#fff';ctx.fillRect(30,30,360,6);
  return c.toDataURL().split(',')[1];
}

// Mean signed blue minus red, in sRGB codes. Exclude any transparent margins.
async function cast({side,png}){
  let c;
  if(png){
    const image=new Image();image.src='data:image/png;base64,'+png;await image.decode();
    c=document.createElement('canvas');c.width=image.width;c.height=image.height;
    c.getContext('2d').drawImage(image,0,0);
  }else c=document.querySelector('#'+side+' .photo');
  const pixels=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
  let sum=0,n=0;
  for(let i=0;i<pixels.length;i+=4)if(pixels[i+3]===255){sum+=pixels[i+2]-pixels[i];n++;}
  return sum/n;
}

(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
  try{
    const p=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    const idle=async()=>{
      await p.waitForFunction(()=>document.querySelector('#progress').hidden&&!document.querySelector('#export').disabled);
      await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    };
    const select=async(side,name)=>{
      await p.tap('#stock'+side);await p.fill('#search',name);
      const card=p.locator('#content button.stock');
      assert.equal(await card.count(),1);
      await card.tap();await idle();
      assert.equal(await p.innerText('#stock'+side+' strong'),name);
      return p.evaluate(cast,{side:side.toLowerCase()});
    };
    const download=async(fn,path,expected)=>{
      const [file]=await Promise.all([p.waitForEvent('download'),fn()]);
      if(expected)assert.equal(file.suggestedFilename(),expected);
      await file.saveAs(path);return fs.readFileSync(path);
    };
    const print=async(side,key,name,preview)=>{
      await p.tap('#side'+side);await p.tap('#export');
      assert.ok((await p.innerText('#content p')).startsWith(side+' · '+name+' · '));
      await p.locator('#content select').first().selectOption('png');
      const bytes=await download(()=>p.tap('#content button.primary'),dir+'/'+key+'.png');
      assert.deepEqual([bytes.readUInt32BE(16),bytes.readUInt32BE(20)],[420,280]);
      const result=await p.evaluate(cast,{png:bytes.toString('base64')});
      assert.ok(Math.abs(result-preview)<2,key+' export and preview color');
      const recipe=await download(()=>p.getByText('Save .silver recipe',{exact:true}).tap(),dir+'/'+key+'.silver',
        'wedge-'+(key==='ember'?'equinox':key)+'.silver');
      const data=JSON.parse(recipe);
      assert.equal(data.film,key);assert.equal(data.settings.seed,0);
      await p.tap('#close');
      return bytes;
    };
    await p.goto(site+'?nosw'+(cpu?'&cpu':''));await idle();
    await p.setInputFiles('#file',{name:'wedge.png',mimeType:'image/png',buffer:Buffer.from(await p.evaluate(chart),'base64')});
    await idle();await p.tap('#compare');await idle();
    const night=await select('A','Night 640T'),chrome=await select('B','Chrome 640T');
    const arc=await select('A','Arc 640T'),equinox=await select('B','Equinox 640T');
    const backend=await p.innerText('#device');
    console.log(backend,'mean blue minus red',{night,chrome,arc,equinox});
    assert.equal(backend,cpu?'WebAssembly':'WebGPU');
    assert.ok(arc>15&&equinox< -15,'opposing casts on the same neutral steps');
    for(const older of [night,chrome])assert.ok(Math.abs(arc-older)>10&&Math.abs(equinox-older)>10);
    const a=await print('A','arc','Arc 640T',arc),b=await print('B','ember','Equinox 640T',equinox);
    await p.tap('#more');
    const path=dir+'/pair.silverframe';
    const frame=await download(()=>p.getByText('Save frame with original',{exact:true}).tap(),path);
    const header=JSON.parse(frame.subarray(16,16+frame.readUInt32BE(12)));
    assert.deepEqual([header.a.film,header.b.film,header.active],['arc','ember',1]);
    await p.reload();await idle();await p.setInputFiles('#file',path);await p.locator('#sides').waitFor();await idle();
    assert.equal(await p.getAttribute('#sideB','aria-pressed'),'true');
    assert.ok(a.equals(await print('A','arc','Arc 640T',arc)),'Arc replay');
    assert.ok(b.equals(await print('B','ember','Equinox 640T',equinox)),'Equinox replay');
    assert.deepEqual(errors,[]);
    console.log('PASS paired 640T stocks, neutral wedge, portable recipes and exact PNG replay');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
