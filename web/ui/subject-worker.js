// SPDX-License-Identifier: GPL-3.0-only
// Load the same U²-Net weights as silvercellar/masks.py, entirely locally.
importScripts('../studio/ort.wasm.min.js');
onmessage=async({data})=>{
  try{
    ort.env.wasm.numThreads=1;
    ort.env.wasm.wasmPaths=new URL('../studio/',location.href).href;
    const session=await ort.InferenceSession.create('../studio/u2netp.onnx',{executionProviders:['wasm']});
    const rgb=new Float32Array(320*320*3),mean=[.485,.456,.406],sigma=[.229,.224,.225];
    let peak=1;
    for(let i=0;i<data.length;i+=4)peak=Math.max(peak,data[i],data[i+1],data[i+2]);
    for(let i=0;i<320*320;i++)for(let c=0;c<3;c++)rgb[c*320*320+i]=(data[4*i+c]/peak-mean[c])/sigma[c];
    const result=await session.run({[session.inputNames[0]]:new ort.Tensor('float32',rgb,[1,3,320,320])});
    const channel=result[session.outputNames[0]].data;
    if(channel.length!==320*320)throw Error('Unexpected model output size.');
    // Store the prediction with the mask, so edits survive reopens offline.
    const bytes=new Uint8Array(channel.buffer,channel.byteOffset,channel.byteLength);
    let packed='';
    for(let i=0;i<bytes.length;i+=8192)packed+=String.fromCharCode(...bytes.subarray(i,i+8192));
    postMessage({prediction:btoa(packed)});
  }catch(e){postMessage({error:e.message});}
};
