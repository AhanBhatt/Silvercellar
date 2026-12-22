// SPDX-License-Identifier: GPL-3.0-only
import {decode} from './reactor.js';

self.onmessage=async ({data})=>{
  try {
    const image=await decode(data.blob,data);
    const transfer=[image.data.buffer];
    if(image.linear)transfer.push(image.linear.buffer);
    self.postMessage(image,transfer);
  } catch (reason) {
    self.postMessage({error:reason?.message || 'RAW decoding failed.'});
  } finally {
    self.close();
  }
};
