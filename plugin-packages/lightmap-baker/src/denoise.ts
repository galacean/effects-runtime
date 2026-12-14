import type { Atlas } from './atlas';
import { type AtlasBuffers, type BakeGPU, bind, dispatch, drawSurfaces, surfaceVertexLayout } from './gpu';
import shader from './denoise.wgsl?raw';

// Guide IDs are connected components in UV space, including duplicated
// vertices at material and normal discontinuities.
function chartIds ({ vertices, vertexCount, indices, indexCount }: Atlas): Float32Array {
  const parent = new Uint32Array(vertexCount);
  const welds = new Map<string, number>();

  function find (index: number): number {
    while (parent[index] !== index) {
      index = parent[index] = parent[parent[index]];
    }

    return index;
  }

  for (let i = 0; i < vertexCount; i++) {
    parent[i] = i;
    const key = vertices[i * 8 + 3] + ',' + vertices[i * 8 + 7];
    const other = welds.get(key);

    if (other === undefined) {
      welds.set(key, i);
    } else {
      const a = find(i);
      const b = find(other);

      parent[Math.max(a, b)] = Math.min(a, b);
    }
  }
  for (let i = 0; i < indexCount; i += 3) {
    for (let corner = 1; corner < 3; corner++) {
      const a = find(indices[i]);
      const b = find(indices[i + corner]);

      parent[Math.max(a, b)] = Math.min(a, b);
    }
  }
  const result = new Float32Array(vertexCount);

  for (let i = 0; i < vertexCount; i++) {
    result[i] = find(i) + 1;
  }

  return result;
}

export function denoise (
  gpu: BakeGPU, encoder: GPUCommandEncoder, geometry: AtlasBuffers, uniforms: GPUBuffer, offset: number,
  samples: number, image: GPUTexture, variance?: GPUTexture,
): GPUTexture {
  const { device } = gpu;
  const { atlas, vertices, indices } = geometry;
  const size = image.width;
  const stride = device.limits.minUniformBufferOffsetAlignment;
  const program = gpu.shader(shader);
  const { module } = program;
  const positions = gpu.target('guidePositions', size, 'rgba32float').createView();
  const normals = gpu.target('guideNormals', size, 'rgba16float').createView();
  const pipeline = gpu.guidePipeline ??= device.createRenderPipeline({
    layout: 'auto',
    vertex: {
      module, entryPoint: 'guide',
      buffers: [
        surfaceVertexLayout,
        { arrayStride: 4, attributes: [{ shaderLocation: 2, format: 'float32', offset: 0 }] },
      ],
    },
    fragment: { module, entryPoint: 'writeGuide', targets: [{ format: 'rgba32float' }, { format: 'rgba16float' }] },
  });
  const guides = encoder.beginRenderPass({
    colorAttachments: [
      { view: positions, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] },
      { view: normals, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] },
    ],
  });

  guides.setVertexBuffer(0, vertices);
  guides.setIndexBuffer(indices, 'uint32');
  geometry.chartIds ??= gpu.upload('chartIds', chartIds(atlas), GPUBufferUsage.VERTEX);
  guides.setVertexBuffer(1, geometry.chartIds);
  guides.setPipeline(pipeline);
  // Replay all subpixel positions, then prefer the center when it is covered.
  const center = gpu.buffer('center', 8, GPUBufferUsage.UNIFORM);

  for (let i = 0; i <= samples; i++) {
    const jitter = i === samples ? { buffer: center } : { buffer: uniforms, offset: offset + i * stride, size: 8 };

    guides.setBindGroup(0, bind(device, pipeline, [jitter]));
    drawSurfaces(guides, atlas);
  }
  guides.end();

  const pass = encoder.beginComputePass();
  const prepare = program.compute('prepare');
  const smooth = program.compute('fitPlane');
  const resolve = program.compute('resolve');
  const a = gpu.texture('denoise', size).createView();
  const b = image.createView();
  const count = Math.ceil(size / 8);
  const noise = (variance ?? gpu.texture('noVariance', 1, 'r32float')).createView();

  dispatch(pass, prepare, bind(device, prepare, [undefined, b, a, positions, undefined, noise]), count, count);
  for (let i = 0; i < 4; i++) {
    const step = { buffer: gpu.upload('denoiseStep' + i, new Uint32Array([1 << i]), GPUBufferUsage.UNIFORM) };
    const resources = [undefined, i % 2 ? b : a, i % 2 ? a : b, positions, normals, undefined, step];

    dispatch(pass, smooth, bind(device, smooth, resources), count, count);
  }
  dispatch(pass, resolve, bind(device, resolve, [undefined, a, b]), count, count);
  pass.end();

  return image;
}
