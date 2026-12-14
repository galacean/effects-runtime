import type { Atlas, AtlasPage } from './atlas';
import type { Sampling } from './compute';
import { type AtlasBuffers, type BakeGPU, bind, dispatch, drawSurfaces, surfaceVertexLayout } from './gpu';
import shader from './directional-filter.wgsl?raw';

// Only weld coincident edges with identical endpoint normals within the same mesh.
function prepareSeams (gpu: BakeGPU, { meshes, vertices, indices, pages }: Atlas, page: AtlasPage): GPUBuffer | null {
  const { firstVertex, vertexCount, firstIndex } = page;
  const ids = new Uint32Array(vertexCount);
  const pairs: number[] = [];
  let first = firstIndex;

  for (const { geometry, user } of meshes) {
    if (pages[user.sliceIndex] !== page) {
      continue;
    }
    const end = first + geometry.indices.data.length;
    const welds = new Map<string, number>();
    const edges = new Map<number, number>();

    for (let i = first; i < end; i++) {
      const vertex = indices[i];

      if (ids[vertex - firstVertex]) {
        continue;
      }
      const v = vertex * 8;
      const key = `${vertices[v]},${vertices[v + 1]},${vertices[v + 2]},${vertices[v + 4]},${vertices[v + 5]},${vertices[v + 6]}`;
      let id = welds.get(key);

      if (id === undefined) {
        id = welds.size + 1;
        welds.set(key, id);
      }
      ids[vertex - firstVertex] = id;
    }
    for (let i = first; i < end; i++) {
      const next = (i - first) % 3 === 2 ? i - 2 : i + 1;
      const a = ids[indices[i] - firstVertex];
      const b = ids[indices[next] - firstVertex];

      if (a === b) {
        continue;
      }
      const key = Math.min(a, b) * welds.size + Math.max(a, b);
      const other = edges.get(key);

      if (other === undefined) {
        edges.set(key, i);
      } else if (other >= 0) {
        const adjacent = (other - first) % 3 === 2 ? other - 2 : other + 1;
        const same = a === ids[indices[other] - firstVertex];
        const p = indices[i] * 8;
        const q = indices[next] * 8;
        const r = indices[same ? other : adjacent] * 8;
        const s = indices[same ? adjacent : other] * 8;

        if (vertices[p + 3] !== vertices[r + 3] || vertices[p + 7] !== vertices[r + 7]
          || vertices[q + 3] !== vertices[s + 3] || vertices[q + 7] !== vertices[s + 7]) {
          pairs.push(vertices[p + 3], vertices[p + 7], vertices[q + 3], vertices[q + 7],
            vertices[r + 3], vertices[r + 7], vertices[s + 3], vertices[s + 7]);
          edges.set(key, -1);
        }
      }
    }
    first = end;
  }

  return pairs.length ? gpu.upload('directionalSeams', new Float32Array(pairs)) : null;
}

export function filterDirectional (
  gpu: BakeGPU, encoder: GPUCommandEncoder, geometry: AtlasBuffers, page: AtlasPage, source: GPUTexture, scratch: GPUTexture, options: Sampling,
): GPUTexture {
  const { device, sampler } = gpu;
  const program = gpu.shader(shader);
  const { module } = program;
  const { width, height } = source;
  const layers = { arrayLayerCount: 4 };

  if (options.fillGutters) {
    const pipeline = program.compute('dilate');
    const pass = encoder.beginComputePass();
    const group = bind(device, pipeline, [source.createView(layers), scratch.createView(layers)]);

    dispatch(pass, pipeline, group, Math.ceil(width / 8), Math.ceil(height / 8));
    pass.end();
    [source, scratch] = [scratch, source];
  }

  if (!options.stitchSeams) {
    return source;
  }
  if (geometry.directionalSeams === undefined || geometry.atlas.pages.length > 1) {
    geometry.directionalSeams = prepareSeams(gpu, geometry.atlas, page);
  }
  const seams = geometry.directionalSeams;

  if (!seams) {
    return source;
  }

  // Sample an immutable copy while blending all coefficients with the same coverage.
  encoder.copyTextureToTexture({ texture: source }, { texture: scratch }, [width, height, 4]);
  const targets: GPUColorTargetState[] = [];
  const colorAttachments: GPURenderPassColorAttachment[] = [];

  for (let i = 0; i < 4; i++) {
    const view = scratch.createView({ dimension: '2d', baseArrayLayer: i, arrayLayerCount: 1 });

    targets.push({
      format: 'rgba16float',
      blend: { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } },
    });
    colorAttachments.push({ view, loadOp: 'load', storeOp: 'store' });
  }
  const depthStencil: GPUDepthStencilState = { format: 'depth24plus', depthCompare: 'less', depthWriteEnabled: true };
  const fragment = { module, entryPoint: 'blendSeams', targets };
  const lines = gpu.seamLinesPipeline ??= device.createRenderPipeline({
    layout: 'auto', vertex: { module, entryPoint: 'seam' }, primitive: { topology: 'line-list' }, fragment, depthStencil,
  });
  const mask = gpu.seamMaskPipeline ??= device.createRenderPipeline({
    layout: 'auto', vertex: { module, entryPoint: 'interior', buffers: [surfaceVertexLayout] }, fragment, depthStencil,
  });
  const depth = gpu.texture('seamDepth', source, 'depth24plus', GPUTextureUsage.RENDER_ATTACHMENT);
  const pass = encoder.beginRenderPass({
    colorAttachments,
    depthStencilAttachment: { view: depth.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
  });
  const view = source.createView(layers);
  const group = bind(device, lines, [view, sampler, { buffer: seams }]);
  const count = seams.size / 32 * 4;

  // Draw the seam first, mask the triangle interior, then blend the eight exterior offsets.
  pass.setPipeline(lines);
  pass.setBindGroup(0, group);
  pass.draw(count);
  pass.setPipeline(mask);
  pass.setBindGroup(0, bind(device, mask, [view, sampler]));
  pass.setVertexBuffer(0, geometry.vertices);
  pass.setIndexBuffer(geometry.indices, 'uint32');
  drawSurfaces(pass, page);
  pass.setPipeline(lines);
  pass.setBindGroup(0, group);
  pass.draw(count, 8, 0, 1);
  pass.end();

  return scratch;
}
