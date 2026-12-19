// SPDX-License-Identifier: GPL-3.0-only
// The reactor has no filesystem, environment, socket or clock capabilities.
const noDescriptor=()=>8;
const memoryError='Not enough memory to decode this RAW. Close other images or use the desktop app.';
const errors=[
  '',
  'This file is not a supported RAW or is damaged.',
  'This RAW exceeds the sensor limit of 64 Mi pixels or 16,384 pixels per side.',
  memoryError,
  'Unsupported RAW compression or incomplete camera data. Try an uncompressed DNG.'
];

export async function decode(blob) {
  const response=await fetch(new URL('./decode.wasm',import.meta.url));
  if (!response.ok) throw new Error('The local RAW decoder is unavailable.');
  let wasm;
  const wasi={
    environ_get:()=>0,
    environ_sizes_get:(count,size)=>{
      const words=new Uint32Array(wasm.memory.buffer);
      words[count>>>2]=0;
      words[size>>>2]=0;
      return 0;
    },
    fd_close:noDescriptor,fd_fdstat_get:noDescriptor,fd_fdstat_set_flags:noDescriptor,
    fd_prestat_get:noDescriptor,fd_prestat_dir_name:noDescriptor,fd_read:noDescriptor,
    fd_seek:noDescriptor,fd_write:noDescriptor,path_open:noDescriptor,poll_oneoff:noDescriptor,
    random_get:(addr,length)=>{
      if (length>65536) return 52;
      crypto.getRandomValues(new Uint8Array(wasm.memory.buffer,addr,length));
      return 0;
    },
    proc_exit:()=>{throw new Error('The RAW decoder stopped. Check the camera file.');}
  };
  try {
    const bytes=await response.arrayBuffer();
    wasm=(await WebAssembly.instantiate(bytes,{wasi_snapshot_preview1:wasi})).instance.exports;
    wasm._initialize();
    const addr=wasm.malloc(blob.size);
    if (!addr) throw new Error(memoryError);
    // Avoid retaining another full compressed input alongside LibRaw's buffers.
    const data=new Uint8Array(wasm.memory.buffer,addr,blob.size);
    for (let i=0;i<blob.size;i+=4*1024*1024) {
      data.set(new Uint8Array(await blob.slice(i,i+4*1024*1024).arrayBuffer()),i);
    }
    const status=wasm.decode(addr,blob.size);
    if (status) throw new Error(errors[status] || errors[4]);
    const width=wasm.image_width(),height=wasm.image_height(),offset=wasm.rgba();
    if (!offset || width<=0 || height<=0 || width*height>64*1024*1024) throw new Error(errors[4]);
    return {width,height,data:new Uint8ClampedArray(wasm.memory.buffer,offset,width*height*4).slice()};
  } catch (err) {
    if (err instanceof WebAssembly.CompileError)
      throw new Error('This browser needs WebAssembly exception handling to decode RAW.');
    if (err instanceof RangeError) throw new Error(memoryError);
    if (typeof WebAssembly.Exception==='function' && err instanceof WebAssembly.Exception)
      throw new Error(errors[1]);
    if (err instanceof WebAssembly.RuntimeError)
      throw new Error('RAW decoding failed. Check the file and available device memory.');
    throw err;
  }
}
