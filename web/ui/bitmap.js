// Share orientation and decode policy between reference, mask and roll tools.
import {isRaw,decodeRaw} from '../raw/index.js';
export async function bitmap(blob){
  if(isRaw(blob)){
    const {data,width,height}=await decodeRaw(blob);
    return createImageBitmap(new ImageData(data,width,height));
  }
  return createImageBitmap(blob,{imageOrientation:'from-image'});
}
