import type { AtlasPage } from './atlas';
import { type AtlasBuffers, type BakeGPU, bind, dispatch, drawSurfaces, surfaceVertexLayout } from './gpu';
import shader from './denoise.wgsl?raw';
import traceShader from './trace.wgsl?raw';
import directionalShader from './directional-denoise.wgsl?raw';

const directionalFilter = traceShader + '\n' + directionalShader;

interface SamplePositions {
  uniforms: GPUBuffer,
  offset: number,
  stride: number,
  samples: number,
}

export async function denoise (
  gpu: BakeGPU, encoder: GPUCommandEncoder, geometry: AtlasBuffers, page: AtlasPage, sampling: SamplePositions,
  image: GPUTexture, accum: GPUTexture, variance?: GPUTexture, signal?: AbortSignal,
): Promise<GPUTexture> {
  const { device } = gpu;
  const { atlas, vertices, indices } = geometry;
  const { width, height } = image;
  const { uniforms, offset, stride, samples } = sampling;
  const program = gpu.shader(shader);
  const { module } = program;
  const positions = gpu.target('guidePositions', image, 'rgba32float').createView();
  const normals = gpu.target('guideNormals', image, 'rgba16float').createView();
  const directional = image.depthOrArrayLayers === 4;
  const faces = directional ? gpu.target('guideFaces', image, 'rgba16float').createView() : undefined;
  const key = directional ? 'directionalGuidePipeline' : 'guidePipeline';
  const buffers = [surfaceVertexLayout];
  const targets: GPUColorTargetState[] = [{ format: 'rgba32float' }, { format: 'rgba16float' }];
  const views = [positions, normals];

  if (faces) {
    targets.push({ format: 'rgba16float' });
    views.push(faces);
  } else {
    buffers.push({ arrayStride: 4, attributes: [{ shaderLocation: 2, format: 'float32', offset: 0 }] });
  }
  const pipeline = gpu[key] ??= device.createRenderPipeline({
    layout: 'auto',
    vertex: { module, entryPoint: directional ? 'guideDirectional' : 'guide', buffers },
    fragment: { module, entryPoint: directional ? 'writeDirectionalGuide' : 'writeGuide', targets },
  });
  const colorAttachments: GPURenderPassColorAttachment[] = [];

  for (const view of views) {
    colorAttachments.push({ view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] });
  }
  const guides = encoder.beginRenderPass({ colorAttachments });

  guides.setVertexBuffer(0, vertices);
  guides.setIndexBuffer(indices, 'uint32');
  if (!directional) {
    geometry.chartIds ??= gpu.upload('chartIds', atlas.chartIds, GPUBufferUsage.VERTEX);
    guides.setVertexBuffer(1, geometry.chartIds);
  }
  guides.setPipeline(pipeline);
  // Replay all subpixel positions, then prefer the center when it is covered.
  const center = gpu.buffer('center', 8, GPUBufferUsage.UNIFORM);

  for (let i = 0; i <= samples; i++) {
    const jitter = i === samples ? { buffer: center } : { buffer: uniforms, offset: offset + i * stride, size: 8 };

    guides.setBindGroup(0, bind(device, pipeline, [jitter]));
    drawSurfaces(guides, page, atlas.materialIndices);
  }
  guides.end();

  const pass = encoder.beginComputePass();
  const groupsX = Math.ceil(width / 8);
  const groupsY = Math.ceil(height / 8);

  if (faces) {
    const filter = gpu.shader(directionalFilter);
    const mask = filter.compute('albedoAndOcclusion');
    const smooth = filter.compute('denoiseDirectional');
    const albedo = gpu.texture('guideAlbedo', image, 'rgba8unorm').createView();

    dispatch(pass, mask, bind(device, mask, [
      { buffer: geometry.nodes }, { buffer: geometry.triangles }, undefined, { buffer: geometry.materials }, positions, faces, albedo,
    ]), groupsX, groupsY);
    pass.end();
    device.queue.submit([encoder.finish()]);

    // Reuse the raw sums for output. Limit long-running patch comparisons to one region per submission.
    const regionSize = 256;
    const region = gpu.buffer('denoiseRegion', 8, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    const output = accum.createView({ arrayLayerCount: image.depthOrArrayLayers });
    const group = bind(device, smooth, [image.createView(), normals, albedo, output, { buffer: region }]);

    for (let y = 0; y < height; y += regionSize) {
      for (let x = 0; x < width; x += regionSize) {
        const commands = device.createCommandEncoder();
        const tile = commands.beginComputePass();

        device.queue.writeBuffer(region, 0, new Uint32Array([x, y]));
        dispatch(tile, smooth, group, Math.ceil(Math.min(regionSize, width - x) / 8), Math.ceil(Math.min(regionSize, height - y) / 4));
        tile.end();
        device.queue.submit([commands.finish()]);
        await device.queue.onSubmittedWorkDone();
        signal?.throwIfAborted();
      }
    }

    return accum;
  }

  const prepare = program.compute('prepare');
  const smooth = program.compute('fitPlane');
  const resolve = program.compute('resolve');
  const a = gpu.texture('denoise', image).createView();
  const b = image.createView();
  const noise = (variance ?? gpu.texture('noVariance', 1, 'r32float')).createView();

  dispatch(pass, prepare, bind(device, prepare, [undefined, b, a, positions, undefined, noise]), groupsX, groupsY);
  for (let i = 0; i < 4; i++) {
    const step = { buffer: gpu.upload('denoiseStep' + i, new Uint32Array([1 << i]), GPUBufferUsage.UNIFORM) };
    const resources = [undefined, i % 2 ? b : a, i % 2 ? a : b, positions, normals, undefined, step];

    dispatch(pass, smooth, bind(device, smooth, resources), groupsX, groupsY);
  }
  dispatch(pass, resolve, bind(device, resolve, [undefined, a, b]), groupsX, groupsY);
  pass.end();
  device.queue.submit([encoder.finish()]);

  return image;
}
