import type { Atlas } from './atlas';
import { buildBVH } from './bvh';
import type { SeamBuffers } from './filter';

export const surfaceVertexLayout: GPUVertexBufferLayout = {
  arrayStride: 32, attributes: [
    { shaderLocation: 0, offset: 0, format: 'float32x4' },
    { shaderLocation: 1, offset: 16, format: 'float32x4' },
  ],
};

export interface AtlasBuffers {
  atlas: Atlas,
  vertices: GPUBuffer,
  indices: GPUBuffer,
  nodes: GPUBuffer,
  triangles: GPUBuffer,
  materials: GPUBuffer,
  emitters: GPUBuffer,
  chartIds?: GPUBuffer,
  seams?: SeamBuffers | null,
  directionalSeams?: GPUBuffer | null,
}

// Derivatives on small triangles can change when adjacent meshes are merged
// into one draw. Keep the same mesh and material boundaries for both passes.
export function drawSurfaces (pass: GPURenderPassEncoder, atlas: Atlas): void {
  for (const { first, count } of atlas.ranges) {
    // The directional denoiser reads the material of each draw through the instance index.
    pass.drawIndexed(count, 1, first, 0, atlas.materialIndices[first / 3]);
  }
}

class BakeShader {
  readonly module: GPUShaderModule;
  private readonly pipelines = new Map<string, GPUComputePipeline>();

  constructor (private readonly device: GPUDevice, code: string) {
    this.module = device.createShaderModule({ code });
  }

  compute (entryPoint: string): GPUComputePipeline {
    let pipeline = this.pipelines.get(entryPoint);

    if (!pipeline) {
      pipeline = this.device.createComputePipeline({ layout: 'auto', compute: { module: this.module, entryPoint } });
      this.pipelines.set(entryPoint, pipeline);
    }

    return pipeline;
  }
}

/** One set of working resources shared by successive bakes on the same device. */
export class BakeGPU {
  readonly sampler: GPUSampler;
  readonly rasterPipelines = new Map<string, Promise<GPURenderPipeline>>();
  guidePipeline?: GPURenderPipeline;
  directionalGuidePipeline?: GPURenderPipeline;
  seamLinesPipeline?: GPURenderPipeline;
  seamMaskPipeline?: GPURenderPipeline;
  visibilityPipeline?: GPURenderPipeline;
  private readonly shaders = new Map<string, BakeShader>();
  private readonly buffers = new Map<string, GPUBuffer>();
  private readonly textures = new Map<string, GPUTexture>();
  private geometry?: AtlasBuffers;

  constructor (readonly device: GPUDevice) {
    this.sampler = device.createSampler({ minFilter: 'linear', magFilter: 'linear' });
  }

  prepareAtlas (atlas: Atlas): AtlasBuffers {
    if (this.geometry?.atlas !== atlas) {
      const bvh = buildBVH(atlas);

      this.geometry = {
        atlas,
        vertices: this.upload('vertices', atlas.vertices, GPUBufferUsage.VERTEX | GPUBufferUsage.STORAGE),
        indices: this.upload('indices', atlas.indices, GPUBufferUsage.INDEX | GPUBufferUsage.STORAGE),
        nodes: this.upload('nodes', bvh.nodes),
        triangles: this.upload('triangles', bvh.triangles),
        materials: this.upload('materials', atlas.materials),
        emitters: this.upload('emitters', atlas.emitters),
      };
    }

    return this.geometry;
  }

  shader (code: string): BakeShader {
    let shader = this.shaders.get(code);

    if (!shader) {
      shader = new BakeShader(this.device, code);
      this.shaders.set(code, shader);
    }

    return shader;
  }

  buffer (label: string, size: number, usage: GPUBufferUsageFlags): GPUBuffer {
    let buffer = this.buffers.get(label);

    // Storage shaders use arrayLength, so the binding must match the current data exactly.
    if (!buffer || buffer.size !== size || buffer.usage !== usage) {
      buffer?.destroy();
      buffer = this.device.createBuffer({ label, size, usage });
      this.buffers.set(label, buffer);
    }

    return buffer;
  }

  upload (label: string, data: Float32Array | Uint32Array, usage = GPUBufferUsage.STORAGE): GPUBuffer {
    if (data.byteLength > this.device.limits.maxStorageBufferBindingSize) {
      throw new Error('The mesh data exceeds the WebGPU storage buffer limit.');
    }
    const buffer = this.buffer(label, data.byteLength || 64, usage | GPUBufferUsage.COPY_DST);

    if (data.byteLength) {
      this.device.queue.writeBuffer(buffer, 0, data);
    }

    return buffer;
  }

  texture (
    label: string, size: number, format: GPUTextureFormat = 'rgba16float',
    usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC, layers = 1,
  ): GPUTexture {
    let texture = this.textures.get(label);

    if (!texture || texture.width !== size || texture.format !== format || texture.usage !== usage || texture.depthOrArrayLayers !== layers) {
      texture?.destroy();
      texture = this.device.createTexture({ label, size: [size, size, layers], format, usage });
      this.textures.set(label, texture);
    }

    return texture;
  }

  directionalTexture (label: string, size: number): GPUTexture {
    const usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT
      | GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST;

    return this.texture(label, size, 'rgba16float', usage, 4);
  }

  target (label: string, size: number, format: GPUTextureFormat): GPUTexture {
    return this.texture(label, size, format, GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT);
  }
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

export function dispatch (
  pass: GPUComputePassEncoder, pipeline: GPUComputePipeline, group: GPUBindGroup, x: number, y = 1, z = 1,
): void {
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, group);
  pass.dispatchWorkgroups(x, y, z);
}
