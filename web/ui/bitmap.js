// Share orientation and decode policy between reference, mask and roll tools.
import {isRaw,isRaster,decodeRaw} from '../raw/index.js';
export async function bitmap(blob){
  if(isRaw(blob)){
    const {data,width,height}=await decodeRaw(blob,{displayOnly:true});
    return createImageBitmap(new ImageData(data,width,height));
  }
  if(isRaster(blob)){
    const raster=await (await import('../raw/raster.js')).decodeRaster(blob);
    if(raster)return createImageBitmap(new ImageData(raster.data,raster.width,raster.height));
  }
  return createImageBitmap(blob,{imageOrientation:'from-image'});
}
