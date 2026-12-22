// SPDX-License-Identifier: GPL-3.0-only
// WebGL is a separate diagnostic, never the source of the film worker's status.
// A matching vendor is necessary but doesn't prove the two adapters are identical.
const vendors={
  nvidia:/\b(?:NVIDIA|GeForce|Quadro)\b/i,
  amd:/\b(?:AMD|Radeon|ATI Technologies|Advanced Micro Devices)\b/i,
  intel:/\bIntel\b/i,
  apple:/\bApple\b/i
};

export function rendererName(vendor,raw){
  const match=vendors[vendor?.trim().toLowerCase()];
  if(!(match instanceof RegExp)||typeof raw!=='string'||
     /swiftshader|llvmpipe|software|microsoft basic|virtualbox|vmware|unknown/i.test(raw))return '';
  // ANGLE (vendor, device (PCI ID) Direct3D11 vs_5_0 ps_5_0, backend)
  const device=raw.replace(/^ANGLE \([^,]+,\s*/i,'').split(',')[0]
    .replace(/\s+(?:\(0x[\da-f]+\)|Direct3D\d+|D3D\d+|OpenGL\b|Vulkan\b).*$/i,'')
    .replace(/^ANGLE Metal Renderer:\s*/i,'').trim();
  if(!match.test(device)||!/\d/.test(device)||device.length>120)return '';
  return device;
}

export function matchingRenderer(vendor){
  if(!Object.hasOwn(vendors,vendor?.trim().toLowerCase()))return '';
  let gl;
  try{
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=1;
    gl=canvas.getContext('webgl2',{powerPreference:'high-performance',failIfMajorPerformanceCaveat:true});
    const info=gl?.getExtension('WEBGL_debug_renderer_info');
    return info?rendererName(vendor,gl.getParameter(info.UNMASKED_RENDERER_WEBGL)):'';
  }catch{return '';}
  finally{
    try{gl?.getExtension('WEBGL_lose_context')?.loseContext();}catch{/* Optional diagnostic context. */}
  }
}
