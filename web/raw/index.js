// SPDX-License-Identifier: GPL-3.0-only
export const rawAccept='.arw,.cr2,.cr3,.crw,.dcr,.dng,.erf,.fff,.iiq,.kdc,.mef,.mos,.mrw,.nef,.nrw,.orf,.pef,.raf,.raw,.rw2,.rwl,.sr2,.srf,.srw,.x3f,.3fr';
const extensions=new Set(rawAccept.split(','));

export function isRaster(input){
  return /\.(?:jpe?g|jpe|jfif|png|exr|tiff?|hdr|heic|heif|hif)$/i.test(input?.name||'')||
    /^image\/(?:jpeg|png|x-exr|x-hdr|tiff|heic|heif)$/i.test(input?.type||'');
}

export function isRaw(input) {
  const name=typeof input==='string'?input:input?.name || '';
  return extensions.has(name.slice(name.lastIndexOf('.')).toLowerCase()) ||
    /^image\/(?:x-[\w-]+-(?:arw|cr2|cr3|dng|nef|nrw|orf|pef|raf|raw|rw2|srw)|dng)$/i.test(input?.type || '');
}

export async function decodeRaw(blob,{signal,displayOnly=false}={}) {
  if (!(blob instanceof Blob) || !blob.size) throw new Error('Choose a nonempty camera RAW file.');
  if (blob.size>128*1024*1024) throw new RangeError('RAW files are limited to 128 MiB in this browser.');
  signal?.throwIfAborted();
  // Dispose the WASM heap immediately on completion, error or cancellation.
  // Workers can be nested inside the film worker. No object URLs are needed.
  if (typeof Worker==='undefined') {
    const {decode}=await import('./reactor.js');
    return decode(blob,{displayOnly});
  }
  const worker=new Worker(new URL('./worker.js',import.meta.url),{type:'module',name:'Silvercellar RAW'});
  let timer,abort;
  try {
    return await new Promise((resolve,reject)=>{
      abort=()=>reject(signal.reason);
      signal?.addEventListener('abort',abort,{once:true});
      timer=setTimeout(()=>reject(new Error('RAW decoding timed out. Try a smaller frame.')),120000);
      worker.onmessage=({data})=>data.error?reject(new Error(data.error)):resolve(data);
      worker.onerror=()=>reject(new Error('Could not start the local RAW decoder.'));
      worker.onmessageerror=()=>reject(new Error('Could not read the decoded camera image.'));
      worker.postMessage({blob,displayOnly});
    });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort',abort);
    worker.terminate();
  }
}
