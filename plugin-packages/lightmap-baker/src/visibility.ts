import type { Camera } from '@galacean/effects';
import type { AtlasPage } from './atlas';
import { type AtlasBuffers, type BakeGPU, bind, drawSurfaces, surfaceVertexLayout } from './gpu';
import traceShader from './trace.wgsl?raw';
import visibilityShader from './visibility.wgsl?raw';

const shader = traceShader + '\n' + visibilityShader;

// Project the receiver texels into the viewport once. The same mask partitions
// every subsequent jittered sample, so the two passes cover each texel exactly once.
export function markVisible (
  gpu: BakeGPU, encoder: GPUCommandEncoder, geometry: AtlasBuffers, camera: Camera, mask: GPUTextureView, page: AtlasPage,
): void {
  const { device } = gpu;
  const { module } = gpu.shader(shader);
  const pipeline = gpu.visibilityPipeline ??= device.createRenderPipeline({
    layout: 'auto',
    vertex: { module, entryPoint: 'texelPosition', buffers: [surfaceVertexLayout] },
    fragment: { module, entryPoint: 'markVisible', targets: [{ format: 'r8unorm' }] },
  });
  const view = new Float32Array(20);

  camera.getViewProjectionMatrix().fill(view, 0);
  camera.worldPosition.fill(view, 16);
  view[19] = camera.near;
  const group = bind(device, pipeline, [
    { buffer: geometry.nodes }, { buffer: geometry.triangles }, undefined,
    { buffer: gpu.upload('previewCamera', view, GPUBufferUsage.UNIFORM) },
  ]);
  const pass = encoder.beginRenderPass({
    colorAttachments: [{ view: mask, loadOp: 'clear', clearValue: [0, 0, 0, 0], storeOp: 'store' }],
  });

  pass.setPipeline(pipeline);
  pass.setVertexBuffer(0, geometry.vertices);
  pass.setIndexBuffer(geometry.indices, 'uint32');
  pass.setBindGroup(0, group);
  drawSurfaces(pass, page);
  pass.end();
}
