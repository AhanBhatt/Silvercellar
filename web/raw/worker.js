// SPDX-License-Identifier: GPL-3.0-only
import {decode} from './reactor.js';

self.onmessage=async ({data})=>{
  try {
    const image=await decode(data);
    self.postMessage(image,[image.data.buffer]);
  } catch (reason) {
    self.postMessage({error:reason?.message || 'RAW decoding failed.'});
  } finally {
    self.close();
  }
};
