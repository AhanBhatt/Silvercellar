// Local edits from the linear-light operator through browser undo and PNG export.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const base={
  a:[0,.5],b:[1,.5],ev:1,opacity:1,tone:.5,saturation:0,warmth:0,protect:0,
  radius:.2,feather:.6,enabled:true,invert:false,strokes:[]
};
async function math(){
  const {adjust}=await import('../ui/masks.js');
  function image(color=[80,80,80],w=101,h=101){
    const data=new Uint8ClampedArray(w*h*4);
    for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i+=4){
      const rgb=typeof color==='function'?color(x,y):color;
      data.set([...rgb,241],i);
    }
    return {width:w,height:h,data};
  }
  function apply(input,...edits){
    const copy=structuredClone(input);
    assert.equal(adjust(copy,edits.map(e=>({...base,...e}))),copy);
    return copy;
  }
  const v=(p,x,y,c=0)=>p.data[(y*p.width+x)*4+c];
  const gray=image();
  assert.deepEqual(apply(gray),gray);
  const radial={kind:'Radial',a:[.5,.5]};
  assert.deepEqual(apply(gray,{...radial,enabled:false}),gray);
  const out=apply(gray,radial),full=v(out,50,50);
  assert.equal(full,111);assert.equal(v(out,50,50,3),241);
  assert.equal(v(out,0,0),80);assert.ok(v(out,50,67)>80&&v(out,50,67)<111);
  assert.deepEqual(apply(gray,radial,{...radial,ev:-1}),gray);
  const gradient=apply(gray,{kind:'Gradient'}),reverse=apply(gray,{kind:'Gradient',invert:true});
  assert.ok(v(gradient,0,1)<v(gradient,50,1)&&v(gradient,50,1)<v(gradient,100,1));
  for(let x=0;x<101;x++)assert.equal(v(gradient,x,9),v(reverse,100-x,9));
  const tone=apply(gray,{kind:'Luminosity',tone:.28});
  assert.equal(v(tone,50,50),full);assert.deepEqual(apply(gray,{kind:'Luminosity',tone:1}),gray);
  const stroke={radius:.05,feather:.3,points:[.1,.1,.9,.9]};
  const brush={kind:'Brush',strokes:[stroke]};
  const line=apply(gray,brush);
  for(let i=10;i<=90;i++)assert.equal(v(line,i,i),full);
  assert.equal(v(line,40,60),80);
  assert.deepEqual(apply(gray,{...brush,strokes:[stroke,{...stroke,erase:true}]}).data.slice(20400,20404),gray.data.slice(20400,20404));
  const skin=image([160,110,85]);
  assert.ok(v(apply(skin,{kind:'Skin'}),0,0)>v(skin,0,0));
  assert.deepEqual(apply(skin,{kind:'Frame',protect:1}),skin);
  const neutral=apply(skin,{kind:'Frame',ev:0,saturation:-1});
  assert.equal(v(neutral,50,50),v(neutral,50,50,2));
  const sky=image((x,y)=>y>40&&y<60?[30,30,30]:[76,130,185]);
  const light=apply(sky,{kind:'Sky'});
  assert.ok(v(light,50,10)>76);assert.equal(v(light,50,93),76);
  const pin=image((x,y)=>x>=20&&x<50&&y>=35&&y<65?[160,80,45]:[40,130,150]);
  const figure=apply(pin,{kind:'Subject',a:[.35,.5]});
  assert.ok(v(figure,35,50)>200);assert.equal(v(figure,94,43),40);
  assert.deepEqual(apply(gray,radial),out);
  console.log('Linear adjustments, coverage, color, connectivity and source immutability passed.');
}
async function ui(){
  const {chromium}=require('playwright-core');
  const mobile=process.argv.includes('--mobile'),cpu=process.argv.includes('--cpu');
  const dir=path.resolve('.cache/browser-masks',mobile?'mobile':'desktop');
  fs.mkdirSync(dir,{recursive:true});
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true});
  const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:900}});
  const url=new URL(process.env.SITE||'http://127.0.0.1:7142/');
  url.searchParams.set('nosw','1');
  if(cpu)url.searchParams.set('cpu','1');
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  page.setDefaultTimeout(60000);
  const dialog=page.locator('#sheet'),canvas=dialog.locator('.local-stage canvas');
  const click=name=>dialog.getByRole('button',{name,exact:true}).click();
  const open=async()=>{
    await page.locator('#more').click();await click('Local adjustments');
    await canvas.waitFor();
  };
  const close=()=>page.locator('#close').click();
  const kind=dialog.getByRole('combobox',{name:'Selection type'});
  const choose=value=>kind.selectOption(value);
  const screenshot=async name=>{
    assert.equal(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth),true);
    await page.screenshot({path:path.join(dir,name+'.png')});
  };
  const stroke=async(x1,y1,x2,y2)=>{
    const b=await canvas.boundingBox();
    await page.mouse.move(b.x+b.width*x1,b.y+b.height*y1);
    await page.mouse.down();
    await page.mouse.move(b.x+b.width*x2,b.y+b.height*y2,{steps:12});
    await page.mouse.up();
  };
  const hash=()=>page.locator('#hist').evaluate(el=>el.toDataURL());
  const changed=async original=>page.waitForFunction(orig=>document.querySelector('#hist').toDataURL()!==orig,original);
  const settle=async original=>page.waitForFunction(orig=>document.querySelector('#hist').toDataURL()===orig,original);
  const png=async name=>{
    await page.locator('#export').click();
    await dialog.getByRole('combobox').first().selectOption('png');
    const down=page.waitForEvent('download');
    await click('Develop and save');
    const file=path.join(dir,name+'.png');
    await (await down).saveAs(file);await close();
    return fs.readFileSync(file);
  };
  try{
    await page.goto(url.href);
    await page.waitForFunction(()=>document.querySelectorAll('#frames button').length===2);
    const data=await page.evaluate(async()=>{
      const img=await createImageBitmap(await (await fetch('./demos/day.jpg')).blob());
      const c=document.createElement('canvas');c.width=360;c.height=240;
      c.getContext('2d').drawImage(img,0,0,c.width,c.height);img.close();
      return c.toDataURL('image/png').split(',')[1];
    });
    await page.locator('#file').setInputFiles({name:'scene.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')});
    await page.waitForFunction(()=>document.querySelector('#count').innerText.endsWith('/ 3')&&!document.querySelector('#export').disabled);
    console.log('Browser',browser.version(),await page.locator('#device').textContent());
    const original=await hash(),before=await png('before');
    await open();
    await choose('Brush');await stroke(.2,.2,.8,.75);
    await click('Overlay');await screenshot('painted');
    await click('Erase');await stroke(.5,.2,.4,.72);
    await click('Undo stroke');
    await click('Add mask');await choose('Radial');await stroke(.5,.5,.77,.48);
    await dialog.getByRole('slider',{name:'Exposure'}).evaluate(input=>{
      input.value=1.65;input.dispatchEvent(new Event('input'));
    });
    await dialog.getByRole('slider',{name:'Protect skin'}).evaluate(input=>{
      input.value=.72;input.dispatchEvent(new Event('input'));
    });
    await screenshot('radial');
    await click('Apply');await changed(original);
    const edited=await hash(),after=await png('after');
    assert.ok(!before.equals(after),'Edit must change the export');
    await page.locator('#undo').click();await settle(original);
    assert.ok((await png('undo')).equals(before),'Undo did not restore the original print');
    if(await page.locator('#redo').isVisible())await page.locator('#redo').click();
    else await page.keyboard.press('Control+Shift+z');
    await settle(edited);
    assert.ok((await png('redo')).equals(after),'Redo did not restore the edited print');
    await open();assert.equal(await kind.inputValue(),'Radial');
    await click('Remove');assert.equal(await kind.inputValue(),'Brush');
    for(const k of ['Sky','Skin','Subject','Luminosity','Gradient']){
      await choose(k);await stroke(.4,.4,.6,.7);
      await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    }
    await click('Remove');await click('Cancel');
    assert.equal(await hash(),edited);
    await open();await click('Remove');await click('Remove');await click('Apply');await settle(original);
    // Local exposure must change the emulsion driving Strata while preserving
    // the deterministic identities in the unedited coating.
    const microscope=await page.evaluate(async mask=>{
      const {Renderer}=await import('./ui/client.js');
      const {catalog}=await import('./engine/profile.js');
      const renderer=new Renderer(),s={...(await catalog()).defaults,stock:4,seed:417};
      const frame={blob:{width:180,height:120,data:new Uint8ClampedArray(180*120*4).fill(80)}};
      const sites=layers=>{
        frame.masks=layers;
        return renderer.run(frame,s,{x:18000,y:12000,radius:16,stride:1},'sites');
      };
      try{
        const first=await sites([]),next=await sites([mask]),last=await sites([]);
        const words=a=>new Uint32Array(a.buffer,a.byteOffset,a.length);
        const a=words(first),b=words(next),c=words(last);
        return {
          stable:first.length===next.length&&a.every((v,i)=>i%18!==16||v===b[i]),
          changed:first.some((v,i)=>i%18===10&&Math.abs(v-next[i])>.001),
          restored:first.length===last.length&&a.every((v,i)=>v===c[i])
        };
      }finally{renderer.close();}
    },{...base,kind:'Radial',a:[.5,.5],radius:.18});
    assert.deepEqual(microscope,{stable:true,changed:true,restored:true});
    assert.deepEqual(errors,[]);
    console.log('Mask editor, original print, edited print, exact undo/redo, cancel, clearing and emulsion correspondence passed.');
  }catch(e){
    console.error(errors,(await dialog.innerText()).slice(0,600));
    await page.screenshot({path:path.join(dir,'error.png')});
    throw e;
  }finally{await browser.close();}
}
math().then(()=>process.argv.includes('--math')?null:ui()).catch(e=>{console.error(e);process.exitCode=1;});
