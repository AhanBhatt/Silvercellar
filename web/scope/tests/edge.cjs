// Silvercellar · GPL-3.0-only
// npm install --no-save playwright-core, or set NODE_PATH to its node_modules.
// Run 'node web/scope/tests/edge.cjs' in the repository root.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const {chromium}=require('playwright-core');
const root=path.join(__dirname,'..');
const out=path.resolve('.cache/scope-web');
fs.mkdirSync(out,{recursive:true});
const server=http.createServer((req,res)=>{
    if (req.url==='/') {
        res.writeHead(200,{'Content-Type':'text/html'});
        return res.end('<!doctype html><meta name=viewport content="width=device-width"><style>body{margin:0}canvas{display:block}</style><canvas width="101" height="101"></canvas>');
    }
    if (/^\/(strata|geometry|shaders)\.js$/.test(req.url)) {
        res.writeHead(200,{'Content-Type':'text/javascript'});
        return res.end(fs.readFileSync(path.join(root,req.url)));
    }
    if (/^\/(sites|grains|section|light|scientific)\.bin$/.test(req.url)) {
        res.writeHead(200,{'Content-Type':'application/octet-stream'});
        return res.end(fs.readFileSync(path.join(out,req.url)));
    }
    res.writeHead(404);
    res.end();
});

async function test({reference,force8}) {
    const {Strata, ORIGIN, SECTION, orbit} = await import('./strata.js');
    const canvas=document.querySelector('canvas');
    const events=[];
    const scope=new Strata(canvas,{half:!force8,onLost:()=>events.push('lost'),
        onRestored:()=>events.push('restored'),onError:e=>events.push(e.message)});
    const gl=scope.gl, debug=gl.getExtension('WEBGL_debug_renderer_info');
    function check(ok,reason) {
        if (!ok) throw new Error(reason);
    }
    const channels=4;
    function render(options={}) {
        check(scope.draw({center:[18000,12000,9],pitch:.05,...options}), 'Missing draw');
        const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
        const buf=new Uint8Array(w*h*channels);
        gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,buf);
        const err=gl.getError();
        check(err===gl.NO_ERROR,'WebGL error '+err);
        return buf;
    }
    function grain(overrides={}) {
        const site=new Float32Array([18000,12000,9,1,.75,.55,.2,.75,1,2,-1,.2,Math.log10(2),.02,0,0,0,4]);
        for (const [key,value] of Object.entries(overrides)) site[key]=value;
        new Uint32Array(site.buffer)[16]=1386;
        return site;
    }
    function batch(...sites) {
        const data=new Float32Array(18*sites.length);
        sites.forEach((site,i)=>data.set(site,i*18));
        scope.setBatch(data);
    }
    function center(buf) {
        const start=(Math.floor(canvas.width/2)+Math.floor(canvas.height/2)*canvas.width)*4;
        return Array.from(buf.slice(start,start+3));
    }
    function expect(buf,expected) {
        const pixel=center(buf);
        check(expected.every((v,i)=>Math.abs(v-pixel[i])<=1),JSON.stringify({pixel,expected}));
    }
    function picked(x=50.5,y=50.5) {
        return scope.pick(x,y)?.index ?? -1;
    }
    batch(grain({8:0,2:15}),grain(),grain({8:2,2:3,9:0}));
    const plain=render();
    check(picked()===1 && picked(90.5)===-1,'Nearest dye');
    check(scope.findSite(scope.pick(50.5,50.5))===1,'Address');
    check(!render({selected:1}).every((v,i)=>v===plain[i]),'Highlight');
    render({scientific:true});
    check(picked()===2,'Precursor');
    render({scientific:true,precursors:false});
    check(picked()===1,'Hidden precursor');
    render({near:10});
    check(picked()===0,'Z clip');
    render({layer:2});
    check(picked()===-1,'Layer');
    render({rotation:orbit(ORIGIN,0,Math.PI/.008)});
    check(picked()===0,'Reversed camera');
    check(render().every((v,i)=>v===plain[i]),'Revisit');
    const lamp=render({lightAngle:0});
    check(!lamp.every((v,i)=>v===plain[i]),'Lighting');
    const focus=render({focus:4,aperture:.5});
    check(!focus.every((v,i)=>v===plain[i]),'Focus');
    batch(grain({1:12001.5}),grain({8:2,2:3}));
    render({rotation:SECTION,mode:'section',pitch:.25,slice:.4});
    check(picked()===-1 && picked(50.5,26.5)===1,'Slice exclusion');
    render({mode:'section',pitch:.25,slice:2.6,gap:2});
    check(picked()===0 && picked(50.5,26.5)===-1 && picked(50.5,18.5)===1,'Partial slice and spread');
    const light={mode:'light',pitch:.025};
    batch(grain());
    expect(render(light),[255,188,255]);
    expect(render({...light,near:9,far:12}),[255,219,255]);
    expect(render({...light,scientific:true}),[0,188,0]);
    batch(grain(),grain());
    expect(render(light),[255,137,255]);
    batch(grain({2:3,8:0,9:1}));
    expect(render({...light,mono:true,gap:40}),[188,188,188]);
    batch(grain({9:0}));
    expect(render(light),[255,255,255]);
    check(picked()===-1,'Halide must be clear in light transport');
    batch(grain({5:1,7:0,2:9.94}),grain({5:.25,7:0,2:9}));
    for (const angle of [0,.03]) {
        render({...light,rotation:orbit(ORIGIN,0,angle/.008)});
        check(picked()===1,'Physical support vs bounding box');
    }
    const cell=Math.fround(3.65), hash=15165;
    const x=(64000+((hash&255)+.5)/256)*cell;
    const y=(50225+((hash>>>8)+.5)/256)*cell;
    const tiny=grain({0:x,1:y,3:.022,4:.022,14:64000,15:50225,17:.022});
    new Uint32Array(tiny.buffer)[16]=hash;
    scope.setBatch(tiny);
    const micro={...light,cell,pitch:.003,center:[x,y,9]};
    expect(render(micro),[255,188,255]);
    check(picked(57.5)===0 && picked(58.5)===-1,'Large-format subcell');
    check(scope.siteAt(0).x===x && scope.siteAt(0).y===y,'Exact position');
    canvas.width=147;canvas.height=302;
    expect(render({...micro,width:98,height:201}),[255,189,255]);
    check(picked(49,100.5)===0,'Fractional portrait display');
    const comparisons={}, shots={};
    if (reference) {
        const read=async key=>(await fetch('/'+key+'.bin')).arrayBuffer();
        const real=new Float32Array(await read('sites'));
        scope.setBatch(real);
        canvas.width=640;canvas.height=360;
        for (const key of ['grains','section','light','scientific']) {
            const rotation=key==='section'?SECTION:key==='light'?ORIGIN:orbit(ORIGIN,-31,-58);
            const before=performance.now();
            const got=render({cell:3,mode:key,scientific:['section','scientific'].includes(key),pitch:.085,
                rotation,slice:12,gap:key==='section'?2:0});
            const elapsed=performance.now()-before;
            shots[key]=canvas.toDataURL();
            const ref=new Uint8Array(await read(key));
            let sum=0,max=0,large=0;
            for (let i=0;i<ref.length;++i) {
                const offset=Math.floor(i/3), row=Math.floor(offset/canvas.width), col=offset%canvas.width;
                const delta=Math.abs(got[((canvas.height-1-row)*canvas.width+col)*4+i%3]-ref[i]);
                sum+=delta;max=Math.max(max,delta);large+=delta>5;
            }
            comparisons[key]={mean:sum/ref.length,max,over5:large/ref.length,renderPlusReadbackMs:elapsed};
            check(sum/ref.length<(force8?1.5:.8) && large/ref.length<.02,JSON.stringify(comparisons));
        }
    }
    if (reference) {
        render({cell:3,pitch:.04,rotation:orbit(ORIGIN,-31,-58),lightAngle:104,
                aperture:.14,focus:1.2});
        shots.focus=canvas.toDataURL();
    }
    const backend=debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):'redacted';
    const ext=gl.getExtension('WEBGL_lose_context');
    if (ext) {
        const pause=()=>new Promise(done=>setTimeout(done,10));
        ext.loseContext();
        for(let k=0;k<100 && !events.length;k++) await pause();
        check(scope.lost && events[0]==='lost','Context loss');
        ext.restoreContext();
        for(let k=0;k<300 && events.length<2;k++) await pause();
        check(!scope.lost && events[1]==='restored','Restore '+JSON.stringify(events));
        canvas.width=canvas.height=101;
        scope.setBatch(tiny);
        expect(render(micro),[255,188,255]);
    }
    const precision=scope.precision;
    scope.dispose();
    return {backend,precision,events,comparisons,shots};
}

(async()=>{
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const launch={channel:process.env.BROWSER_CHANNEL || 'msedge',headless:true,
        args:['--enable-webgl','--ignore-gpu-blocklist']};
    if (process.env.SCOPE_SOFTWARE) launch.args.push('--use-angle=swiftshader','--enable-unsafe-swiftshader');
    const browser=await chromium.launch(launch);
    try {
        const evidence=[];
        for (const force8 of [false,true]) {
            const page=await browser.newPage();
            page.on('pageerror',e=>console.error(e.message));
            page.on('console',msg=>{if(msg.type()==='warning') console.log(msg.text());});
            await page.goto('http://127.0.0.1:'+server.address().port);
            const report=await page.evaluate(test,{force8,reference:process.argv.includes('--reference')});
            if (force8) assert.equal(report.precision,'unorm8');
            for (const [key,data] of Object.entries(report.shots)) {
                fs.writeFileSync(path.join(out,report.precision+'-'+key+'.png'),Buffer.from(data.split(',')[1],'base64'));
            }
            delete report.shots;
            report.browser=browser.version();
            console.log(JSON.stringify(report,null,2));
            for (const stat of Object.values(report.comparisons)) delete stat.renderPlusReadbackMs;
            evidence.push(report);
            await page.close();
        }
        if (process.argv.includes('--record')) {
            assert(process.argv.includes('--reference'));
            const crypto=require('node:crypto');
            const batch=fs.readFileSync(path.join(out,'sites.bin'));
            const result={
                source:'Hansaplatz, Portrait 400, seed 417. 640x360 at 0.085 µm/px, Qt OpenGL and WebGL2.',
                method:'Identical records for the projection check. Absolute channel differences in 0–255 RGB code units. over5 is the fraction above five codes. unorm8 is forced on the same adapter.',
                sites:batch.length/72,sha256:crypto.createHash('sha256').update(batch).digest('hex'),evidence
            };
            fs.writeFileSync(path.join(__dirname,'results.json'),JSON.stringify(result,null,2)+'\n');
        }
    } finally {await browser.close();}
})().catch(error=>{ console.error(error);process.exitCode=1; }).finally(()=>server.close());
