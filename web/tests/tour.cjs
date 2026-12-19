// Capture the real browser compositor, including transitions and delayed renders.
const fs=require('node:fs'),{chromium}=require('playwright-core');
const out='.cache/browser-tour/';
fs.mkdirSync(out,{recursive:true});
(async()=>{
 const b=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
 try{
  const p=await b.newPage({viewport:{width:1280,height:832}});
  await p.goto((process.env.SITE||'http://127.0.0.1:7142/')+'?nosw');
  const ready=()=>p.waitForFunction(()=>!document.getElementById('export').disabled&&document.getElementById('progress').hidden);
  const pause=ms=>p.waitForTimeout(ms);
  await ready();await pause(320);
  const dev=await p.context().newCDPSession(p),frames=[];
  dev.on('Page.screencastFrame',({sessionId,data,metadata})=>{
    const name=frames.length+'.jpg';
    frames.push([metadata.timestamp,name]);
    fs.writeFileSync(out+name,Buffer.from(data,'base64'));
    dev.send('Page.screencastFrameAck',{sessionId}).catch(()=>{});
  });
  const box=await p.locator('#a').boundingBox();
  const x=box.x+box.width*.63,y=box.y+box.height*.43;
  await p.mouse.move(x,y);await pause(100);
  await dev.send('Page.startScreencast',{format:'jpeg',quality:90,everyNthFrame:2});
  await pause(650);
  for(let i=0;i<19;i++){await p.mouse.wheel(0,-108);await pause(92);}
  await p.waitForFunction(()=>+document.querySelector('#a .volume').style.opacity>=.99);
  await pause(620);
  await p.mouse.down();await p.mouse.move(x+124,y+80,{steps:55});await p.mouse.up();
  await pause(520);
  await p.click('#scientific');await pause(675);
  await p.selectOption('#mode','section');await pause(900);
  await p.click('#compare');await ready();
  await pause(500);await p.click('#compare');await ready();
  await p.click('#stockB');await p.locator('#content button.stock[data-key=hp5]').click();
  await ready();await pause(1100);
  await p.selectOption('#mode','auto');await pause(500);
  await p.click('#compare');await p.click('#strata');await pause(860);
  await dev.send('Page.stopScreencast');
  fs.writeFileSync(out+'frames.json',JSON.stringify(frames));
  console.log(frames.length,frames.at(-1)[0]-frames[0][0]);
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
