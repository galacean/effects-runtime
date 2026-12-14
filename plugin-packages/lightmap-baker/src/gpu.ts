import type { Atlas, AtlasPage } from './atlas';
import type { BakeRegion } from './batches';
import type { Size } from './packing';
import type { BVH, BVHInput } from './bvh';
import BVHWorker from './bvh-worker?worker';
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

interface BVHResult {
  input: BVHInput,
  bvh: BVH,
}

function prepareBVH (atlas: Atlas, signal?: AbortSignal): Promise<BVH> {
  signal?.throwIfAborted();

  return new Promise((resolve, reject) => {
    const worker = new BVHWorker();

    function stop (): void {
      signal?.removeEventListener('abort', abort);
      worker.terminate();
    }

    function abort (): void {
      stop();
      reject(signal!.reason);
    }

    signal?.addEventListener('abort', abort);
    worker.onmessage = (event: MessageEvent<BVHResult>) => {
      stop();
      // Seam stitching needs the same input buffers after the worker has built the tree.
      Object.assign(atlas, event.data.input);
      resolve(event.data.bvh);
    };
    worker.onerror = event => {
      stop();
      reject(new Error(event.message));
    };
    const { vertices, indices, materialIndices, sliceIndices } = atlas;

    worker.postMessage({ vertices, indices, materialIndices, sliceIndices },
      [vertices.buffer, indices.buffer, materialIndices.buffer, sliceIndices.buffer]);
  });
}

// Derivatives on small triangles can change when adjacent meshes are merged
// into one draw. Keep the same mesh and material boundaries for both passes.
export function drawSurfaces (pass: GPURenderPassEncoder, page: AtlasPage | BakeRegion, materialIndices?: Uint32Array): void {
  for (const { first, count } of page.ranges) {
    // The directional denoiser reads the material of each draw through the instance index.
    pass.drawIndexed(count, 1, first, 0, materialIndices?.[first / 3]);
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

  // Only a completed upload owns a reusable atlas. A cancelled worker may still own its inputs.
  get atlas (): Atlas | undefined {
    return this.geometry?.atlas;
  }

  async prepareAtlas (atlas: Atlas, signal?: AbortSignal): Promise<AtlasBuffers> {
    if (this.geometry?.atlas !== atlas) {
      const bvh = await prepareBVH(atlas, signal);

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
    label: string, size: number | Size, format: GPUTextureFormat = 'rgba16float',
    usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC, layers = 1,
  ): GPUTexture {
    const { width, height } = typeof size === 'number' ? { width: size, height: size } : size;
    let texture = this.textures.get(label);

    if (!texture || texture.width !== width || texture.height !== height || texture.format !== format || texture.usage !== usage || texture.depthOrArrayLayers !== layers) {
      texture?.destroy();
      texture = this.device.createTexture({ label, size: [width, height, layers], format, usage });
      this.textures.set(label, texture);
    }

    return texture;
  }

  directionalTexture (label: string, size: Size, layers: number): GPUTexture {
    const usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT
      | GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST;

    return this.texture(label, size, 'rgba16float', usage, layers);
  }

  target (label: string, size: number | Size, format: GPUTextureFormat, layers = 1): GPUTexture {
    return this.texture(label, size, format, GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT, layers);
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
