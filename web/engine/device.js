// SPDX-License-Identifier: GPL-3.0-only
// Report only the adapter actually selected by this worker. The binding limit
// requested by the developer is not a measure of the device's memory.
export function describeEngine(engine,reason=''){
  const {backend,software,device,info}=engine;
  const gpu=device?.adapterInfo??info;
  const adapter=gpu&&{vendor:gpu.vendor,architecture:gpu.architecture,description:gpu.description};
  return {backend,software,adapter,reason};
}

export const accelerated=status=>status?.backend==='WebGPU'&&!status.software;
