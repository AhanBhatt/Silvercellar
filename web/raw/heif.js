// SPDX-License-Identifier: GPL-3.0-only
// Use libheif's high-depth C interface. The convenience display binding
// converts every image to 8-bit RGBA, including 10/12-bit PQ and HLG.
import makeHeif from '../studio/heif.js';
import {check,dimensions} from './raster.js';

export function heif(bytes){
  const api=makeHeif();
  const context=api._heif_context_alloc(),holder=api._malloc(24),out=holder+16;
  const word=p=>api.HEAPU32[p>>>2];
  const error=()=>check(!word(holder),'Cannot decode this HEIF image. Use a valid HEVC primary image.');
  let handle,image,input;
  try{
    check(context&&holder);
    input=api._malloc(bytes.length);check(input,'Not enough memory to decode the HEIF image.');
    api.HEAPU8.set(bytes,input);
    // Status is returned by value. Emscripten places the struct in holder.
    api._heif_context_read_from_memory(holder,context,input,bytes.length,0);error();
    api._free(input);input=0;
    api._heif_context_get_primary_image_handle(holder,context,out);error();
    handle=word(out);
    const width=api._heif_image_handle_get_width(handle),height=api._heif_image_handle_get_height(handle);
    dimensions(width,height);
    const high=api._heif_image_handle_get_luma_bits_per_pixel(handle)>8;
    const alpha=api._heif_image_handle_has_alpha_channel(handle)?new Float32Array(width*height):null;
    const associated=alpha&&api._heif_image_handle_is_premultiplied_alpha(handle);
    // Libheif applies irot/imir. Duplicated EXIF orientation must be ignored.
    const mode=high?(alpha?15:14):(alpha?11:10); // RRGGBB(AA) LE or RGB(A)
    api._heif_decode_image(holder,handle,out,1,mode,0);error();
    image=word(out);
    const bits=api._heif_image_get_bits_per_pixel_range(image,10);
    // pillow-heif's RGB;16 path aligns the sensor code to the high bits
    // before dividing by 65535. The last step matters for bright PQ lights.
    const max=high?65535/(2**(16-bits)):255;
    const n=alpha?4:3,element=high?2:1;
    const base=api._heif_image_get_plane_readonly(image,10,out),stride=word(out);
    check(base&&bits>=8&&bits<=element*8&&stride>=width*n*element&&
      base+(height-1)*stride+width*n*element<=api.HEAPU8.length,'Invalid HEIF RGB plane.');
    const rgb=new Float32Array(width*height*3),samples=high?api.HEAPU16:api.HEAPU8;
    for(let y=0,p=0;y<height;y++){
      let offset=(base+y*stride)/element;
      for(let x=0;x<width;x++,p++,offset+=n){
        if(alpha)alpha[p]=samples[offset+3]/max;
        const denominator=associated&&alpha[p]>0?samples[offset+3]:max;
        rgb[p*3]=samples[offset]/denominator;
        rgb[p*3+1]=samples[offset+1]/denominator;
        rgb[p*3+2]=samples[offset+2]/denominator;
      }
    }
    let profile,cicp;
    const size=api._heif_image_handle_get_raw_color_profile_size(handle);
    if(size){
      check(size<=4*1024*1024,'Oversized embedded HEIF profile.');
      const addr=api._malloc(size);check(addr);
      try{
        api._heif_image_handle_get_raw_color_profile(holder,handle,addr);error();
        profile=api.HEAPU8.slice(addr,addr+size);
      }finally{api._free(addr);}
    }else{
      api._heif_image_handle_get_nclx_color_profile(holder,handle,out);
      if(!word(holder)){
        const color=word(out);
        // Matrix and range were already consumed by the YCbCr → RGB conversion.
        cicp=[word(color+4),word(color+8),0,1];
        api._heif_nclx_color_profile_free(color);
      }
    }
    return {width,height,rgb,alpha,profile,cicp};
  }finally{
    if(input)api._free(input);
    if(image)api._heif_image_release(image);
    if(handle)api._heif_image_handle_release(handle);
    if(context)api._heif_context_free(context);
    if(holder)api._free(holder);
  }
}
