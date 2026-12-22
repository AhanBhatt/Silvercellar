// SPDX-License-Identifier: GPL-3.0-only
// Virtual roll metering, non-destructive application and proof selection.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const site=process.env.SITE||'http://127.0.0.1:7142/';
(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
  try{
    const p=await browser.newPage({viewport:{width:1280,height:820}});
    p.setDefaultTimeout(15000);
    const errors=[];
    p.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
    await p.goto(site+'?nosw&cpu');
    const btn=name=>p.locator('#content').getByRole('button',{name,exact:true});
    const open=async()=>{
      await p.waitForFunction(()=>!document.querySelector('#export').disabled);
      await p.click('#more');await btn('Virtual rolls').click();
      await p.locator('#content [role=status]').filter({hasText:'readable'}).waitFor();
    };
    const plan=await p.evaluate(async()=>{
      const {balanceGroups,recipeFor}=await import('./ui/roll.js');
      const rows=[0,.8,1].map((v,i)=>({reading:{group:'Bright',values:[v,v,3]},
        frame:{settings:{seed:i}},offset:.3}));
      balanceGroups(rows);
      const recipe={seed:99,exposure:0,wb:0};
      return [recipeFor(rows[0],recipe,true),recipeFor(rows[0],recipe,false)];
    });
    assert.equal(plan[0].seed,0);assert.equal(plan[0].wb,.25);
    assert(Math.abs(plan[0].exposure-.9)<1e-5);assert.equal(plan[1].exposure,.3);
    // A slow first visit creates the range control before either demo arrives.
    await p.waitForFunction(()=>document.querySelectorAll('#frames .thumb').length===2&&
      !document.querySelector('#export').disabled&&document.querySelector('#progress').hidden);
    const initial=await p.locator('#track-exposure').inputValue();
    await open();
    const offsets=p.locator('#content input[type=number]'),n=await offsets.count();
    assert(n>0);
    await btn('None').click();assert(await btn('Develop checked').isDisabled());
    await btn('All').click();
    await p.getByLabel('Roll name',{exact:true}).fill('Studio proofs');
    await btn('Save selection').click();
    await btn('None').click();
    await p.getByLabel('Choose a virtual roll').selectOption({label:'Studio proofs'});
    await p.getByLabel('Balance by group').uncheck();
    await offsets.first().fill('0.7');
    await btn('Match reference').click();
    await btn('Back to rolls').click();assert.equal(await offsets.first().inputValue(),'0.7');
    await btn('Compare 20').click();
    await p.locator('#content [role=status]').filter({hasText:'Compared'}).waitFor();
    assert.equal(await p.locator('#content [data-choice]').count(),Math.min(n,20)*3);
    await btn('Fit all').click();
    assert(await p.locator('#content [data-choice]').first().isDisabled());
    await btn('Review').click();await p.locator('#content [data-choice="B"]').first().click();
    assert.equal(await p.getByLabel('Recipe to apply').inputValue(),'B');
    await p.setViewportSize({width:390,height:844});
    assert(await p.locator('#sheet').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await p.setViewportSize({width:1280,height:820});
    await btn('Develop checked').click();
    await p.locator('#sheet').waitFor({state:'hidden'});
    assert.equal(Number(await p.locator('#track-exposure').inputValue()),.7);
    await p.click('#undo');assert.equal(await p.locator('#track-exposure').inputValue(),initial);
    // A small synthetic roll exercises the comparison cap independently
    // from the set of versions receiving edits.
    await p.evaluate(async()=>{
      const {virtualRoll}=await import('./ui/roll.js');
      const c=document.createElement('canvas'),ctx=c.getContext('2d');
      c.width=c.height=16;
      const source=color=>new Promise(resolve=>{
        ctx.fillStyle=color;ctx.fillRect(0,0,16,16);c.toBlob(resolve);
      });
      const bright=await source('#dddddd'),dark=await source('#151515');
      const frames=Array.from({length:22},(_,seed)=>({blob:seed?bright:dark,
        settings:{stock:0,exposure:0,wb:0,seed},name:'Test '+seed}));
      const defaults=frames[0].settings,content=document.querySelector('#content');
      document.querySelector('#sheet').showModal();content.replaceChildren();
      virtualRoll({frames,current:frames[0],settings:defaults,show:()=>content,close:()=>{},
        catalog:{defaults,stocks:['A','B','C'].map(name=>({name}))},namedRolls:()=>[],
        savedRecipes:()=>[{name:'Boost',settings:{...defaults,exposure:1.3}}],
        render:async()=>ctx.getImageData(0,0,16,16),applyRoll:changes=>{
          window.rollChanges=changes.map(({settings})=>[settings.seed,settings.exposure]);
        }});
    });
    await p.locator('#content [role=status]').filter({hasText:'22 readable'}).waitFor();
    await p.getByLabel('Filter by lighting').selectOption('Bright · neutral');
    await p.getByLabel('Column A',{exact:true}).selectOption({label:'Recipe · Boost'});
    await btn('Compare 20').click();
    await btn('Review').waitFor();
    assert.equal(await p.locator('#content [data-choice]').count(),60);
    await btn('Develop checked').click();
    assert.deepEqual(await p.evaluate(()=>window.rollChanges),Array.from({length:21},(_,i)=>[i+1,1.3]));
    assert.deepEqual(errors,[]);
    console.log('PASS virtual roll metering, saved selection, A/B/C proofs, EV and undo');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
