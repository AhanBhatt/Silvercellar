// SPDX-License-Identifier: GPL-3.0-only
// node web/tests/motion-transfer.cjs [--bench] (Node 22+)
const assert=require('node:assert/strict');
const matrix=[.6274039,.32928304,.04331307,.06909729,.9195404,.01136232,.01639144,.08801331,.89559525];

// Scalar reference before the CPU and split export optimization.
function direct(rgb,curve){
  const result=new Uint16Array(rgb.length);
  for(let i=0;i<rgb.length;i+=3){
    const r=rgb[i],g=rgb[i+1],b=rgb[i+2];
    for(let k=0;k<3;k++){
      const x=curve===0?rgb[i+k]:matrix[3*k]*r+matrix[3*k+1]*g+matrix[3*k+2]*b;
      let value;
      if(curve===0)value=x<.018?x*4.5:1.099*x**.45-.099;
      else if(curve===3){
        const y=(Math.max(0,x)*(203/10000))**(2610/16384);
        value=((3424/4096+2413/128*y)/(1+2392/128*y))**(2523/32);
      }else{
        const y=Math.max(0,x)*3.17955;
        value=y<=1?Math.sqrt(y)*.5:.17883277*Math.log(y-.28466892)+.55991073;
      }
      result[i+k]=Math.max(0,Math.min(65535,value*65535+.5));
    }
  }
  return result;
}

function boundary(code,curve){
  const y=(code+.5)/65535;
  if(curve===0)return y<.081?y/4.5:Math.max(.018,((y+.099)/1.099)**(1/.45));
  if(curve===3){
    const u=y**(32/2523);
    return (10000/203)*((u-3424/4096)/(2413/128-2392/128*u))**(16384/2610)/matrix[0];
  }
  return (y<=.5?4*y*y:Math.exp((y-.55991073)/.17883277)+.28466892)/3.17955/matrix[0];
}

function check(fn,values,curve){
  const expected=direct(values,curve),actual=fn(values,curve);
  assert.equal(actual.length,expected.length);
  const i=actual.findIndex((v,i)=>v!==expected[i]);
  assert.equal(i,-1,'Transfer '+curve+', channel '+i+': '+actual[i]+' vs '+expected[i]);
}

(async()=>{
  const {encode48,linearize}=await import('../motion/color.js');
  const ramp=Uint16Array.from({length:65536},(_,i)=>i);
  const decoded=linearize(ramp,0);
  assert.ok(decoded.every((v,i)=>{
    const x=i/65535;
    return v===Math.fround(x<.081?x/4.5:((x+.099)/1.099)**(1/.45));
  }));
  const bench=process.argv.includes('--bench');
  const rgb=new Float32Array(bench?1920*1080*3:300000);
  let seed=42;
  for(let i=0;i<rgb.length;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    rgb[i]=1.1*(seed/2**32)**3-.0001;
  }
  // Time ordinary Float32 frames before probing the half steps with Float64.
  if(bench)for(const curve of [0,3,4]){
    check(encode48,rgb,curve);
    const median=fn=>Array.from({length:5},()=>{
      const start=performance.now();fn(rgb,curve);return performance.now()-start;
    }).sort((a,b)=>a-b)[2].toFixed(1);
    console.log('1080p transfer',curve,'median ms, scalar',median(direct),'optimized',median(encode48));
  }
  for(const curve of [0,3,4]){
    const edges=new Float64Array(65535*9);
    for(let i=0;i<65535;i++){
      const x=boundary(i,curve);
      edges[9*i]=x*(1-1e-9);
      edges[9*i+3]=x;
      edges[9*i+6]=x*(1+1e-9);
    }
    check(encode48,edges,curve);
    check(encode48,new Float32Array(edges),curve);
    check(encode48,rgb,curve);
    check(encode48,[-1,0,.018,1/4096,10000/203,100],curve);
    for(const bad of [NaN,Infinity,-Infinity])assert.throws(()=>encode48([0,bad,1],curve),/Nonfinite/);
    console.log('PASS transfer',curve,'all RGB48 rounding boundaries and mixed colors');
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
