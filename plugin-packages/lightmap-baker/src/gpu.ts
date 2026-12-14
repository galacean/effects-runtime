import type { Atlas } from './atlas';

// Derivatives on small triangles can change when adjacent meshes are merged
// into one draw. Keep the same mesh and material boundaries for both passes.
export function drawSurfaces (pass: GPURenderPassEncoder, atlas: Atlas): void {
  for (const { first, count } of atlas.ranges) {
    pass.drawIndexed(count, 1, first);
  }
}

export function upload (device: GPUDevice, data: Float32Array | Uint32Array, usage = GPUBufferUsage.STORAGE): GPUBuffer {
  if (data.byteLength > device.limits.maxStorageBufferBindingSize) {
    throw new Error('The mesh data exceeds the WebGPU storage buffer limit.');
  }
  const buffer = device.createBuffer({ size: data.byteLength || 64, usage, mappedAtCreation: true });

  new Uint8Array(buffer.getMappedRange()).set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  buffer.unmap();

  return buffer;
}

export function texture (device: GPUDevice, size: number, format: GPUTextureFormat = 'rgba16float'): GPUTexture {
  return device.createTexture({
    size: [size, size], format,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC,
  });
}

export function target (device: GPUDevice, size: number, format: GPUTextureFormat): GPUTexture {
  return device.createTexture({
    size: [size, size], format, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT,
  });
}

export function bind (
  device: GPUDevice, pipeline: GPUComputePipeline | GPURenderPipeline, resources: (GPUBindingResource | undefined)[], group = 0,
): GPUBindGroup {
  const entries: GPUBindGroupEntry[] = [];

  for (let binding = 0; binding < resources.length; binding++) {
    const resource = resources[binding];

    if (resource) {
      entries.push({ binding, resource });
    }
  }

  return device.createBindGroup({ layout: pipeline.getBindGroupLayout(group), entries });
}

export function compute (device: GPUDevice, module: GPUShaderModule, entryPoint: string): GPUComputePipeline {
  return device.createComputePipeline({ layout: 'auto', compute: { module, entryPoint } });
}

export function dispatch (
  pass: GPUComputePassEncoder, pipeline: GPUComputePipeline, group: GPUBindGroup, x: number, y = 1, z = 1,
): void {
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, group);
  pass.dispatchWorkgroups(x, y, z);
}
