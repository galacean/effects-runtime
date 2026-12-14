import type { AtlasPage } from './atlas';
import { type AtlasBuffers, type BakeGPU, bind, dispatch, drawSurfaces, surfaceVertexLayout } from './gpu';
import shader from './denoise.wgsl?raw';

export function denoise (
  gpu: BakeGPU, encoder: GPUCommandEncoder, geometry: AtlasBuffers, page: AtlasPage, uniforms: GPUBuffer, offset: number,
  samples: number, image: GPUTexture, variance?: GPUTexture,
): GPUTexture {
  const { device } = gpu;
  const { atlas, vertices, indices } = geometry;
  const stride = device.limits.minUniformBufferOffsetAlignment;
  const program = gpu.shader(shader);
  const { module } = program;
  const positions = gpu.target('guidePositions', image, 'rgba32float').createView();
  const normals = gpu.target('guideNormals', image, 'rgba16float').createView();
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
  geometry.chartIds ??= gpu.upload('chartIds', atlas.chartIds, GPUBufferUsage.VERTEX);
  guides.setVertexBuffer(1, geometry.chartIds);
  guides.setPipeline(pipeline);
  // Replay all subpixel positions, then prefer the center when it is covered.
  const center = gpu.buffer('center', 8, GPUBufferUsage.UNIFORM);

  for (let i = 0; i <= samples; i++) {
    const jitter = i === samples ? { buffer: center } : { buffer: uniforms, offset: offset + i * stride, size: 8 };

    guides.setBindGroup(0, bind(device, pipeline, [jitter]));
    drawSurfaces(guides, page);
  }
  guides.end();

  const pass = encoder.beginComputePass();
  const prepare = program.compute('prepare');
  const smooth = program.compute('fitPlane');
  const resolve = program.compute('resolve');
  const a = gpu.texture('denoise', image).createView();
  const b = image.createView();
  const x = Math.ceil(image.width / 8);
  const y = Math.ceil(image.height / 8);
  const noise = (variance ?? gpu.texture('noVariance', 1, 'r32float')).createView();

  dispatch(pass, prepare, bind(device, prepare, [undefined, b, a, positions, undefined, noise]), x, y);
  for (let i = 0; i < 4; i++) {
    const step = { buffer: gpu.upload('denoiseStep' + i, new Uint32Array([1 << i]), GPUBufferUsage.UNIFORM) };
    const resources = [undefined, i % 2 ? b : a, i % 2 ? a : b, positions, normals, undefined, step];

    dispatch(pass, smooth, bind(device, smooth, resources), x, y);
  }
  dispatch(pass, resolve, bind(device, resolve, [undefined, a, b]), x, y);
  pass.end();

  return image;
}
