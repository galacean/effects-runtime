import type { Atlas, AtlasPage } from './atlas';
import type { Sampling } from './compute';
import { type AtlasBuffers, type BakeGPU, bind, dispatch } from './gpu';
import { layersPerPage } from './lighting';
import seams from './seams.wgsl?raw';
import gutters from './gutter.wgsl?raw';

// Only weld coincident edges with identical endpoint normals within the same mesh.
function findSeams ({ meshes, vertices, indices, pages }: Atlas, page: AtlasPage): number[] {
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

  return pairs;
}

// A constraint links the eight bilinear corners on the two sides of the seam.
// Store the inverse lookup as contiguous ranges for the per-texel solver.
function createSystem (pairs: number[], width: number, height: number) {
  const samples: number[] = [];

  for (let i = 0; i < pairs.length; i += 8) {
    const [ax, ay, bx, by, cx, cy, dx, dy] = pairs.slice(i, i + 8);
    const length = Math.max(Math.hypot((bx - ax) * width, (by - ay) * height), Math.hypot((dx - cx) * width, (dy - cy) * height));
    const count = Math.max(1, Math.ceil(length * 2));

    for (let j = 0; j < count; j++) {
      const t = (j + 0.5) / count;

      samples.push(ax + (bx - ax) * t, ay + (by - ay) * t, cx + (dx - cx) * t, cy + (dy - cy) * t, length / count);
    }
  }

  const unknowns = new Map<number, number>();
  const count = samples.length / 5;
  const constraints = new Uint32Array(count * 16);
  const floats = new Float32Array(constraints.buffer);
  const ranges: number[] = [];

  for (let i = 0; i < count; i++) {
    const offset = i * 16;

    floats[offset + 12] = samples[i * 5 + 4];
    for (let side = 0; side < 2; side++) {
      const x = samples[i * 5 + side * 2] * width - 0.5;
      const y = samples[i * 5 + side * 2 + 1] * height - 0.5;
      const col = Math.floor(x);
      const row = Math.floor(y);

      floats[offset + 8 + side * 2] = x - col;
      floats[offset + 9 + side * 2] = y - row;
      for (let corner = 0; corner < 4; corner++) {
        const pixel = (row + (corner >> 1)) * width + col + (corner & 1);
        let index = unknowns.get(pixel);

        if (index === undefined) {
          index = unknowns.size;
          unknowns.set(pixel, index);
          ranges.push(pixel, 0, 0);
        }
        constraints[offset + side * 4 + corner] = index;
        ranges[index * 3 + 2]++;
      }
    }
  }

  const entries = new Uint32Array(count * 8);
  const filled = new Uint32Array(unknowns.size);
  let start = 0;

  for (let i = 0; i < ranges.length; i += 3) {
    ranges[i + 1] = start;
    start += ranges[i + 2];
  }
  for (let i = 0; i < entries.length; i++) {
    const index = constraints[(i >> 3) * 16 + (i & 7)];

    entries[ranges[index * 3 + 1] + filled[index]++] = i;
  }

  return { texels: new Uint32Array(ranges), constraints, entries, count, unknowns: unknowns.size };
}

export interface SeamBuffers {
  texels: GPUBufferBinding,
  constraints: GPUBufferBinding,
  entries: GPUBufferBinding,
  count: number,
  unknowns: number,
}

function prepareSeams (gpu: BakeGPU, atlas: Atlas, page: AtlasPage): SeamBuffers | null {
  const pairs = findSeams(atlas, page);

  if (!pairs.length) {
    return null;
  }
  const system = createSystem(pairs, atlas.layout.width, atlas.layout.height);

  return {
    texels: { buffer: gpu.upload('seamTexels', system.texels) },
    constraints: { buffer: gpu.upload('seamConstraints', system.constraints) },
    entries: { buffer: gpu.upload('seamEntries', system.entries) },
    count: system.count, unknowns: system.unknowns,
  };
}

function stitch (gpu: BakeGPU, encoder: GPUCommandEncoder, system: SeamBuffers, image: GPUTexture, layers: number): void {
  const { device } = gpu;
  const { texels, constraints, entries } = system;
  const program = gpu.shader(seams);
  const colors = { buffer: gpu.buffer('seamColors', system.unknowns * 16, GPUBufferUsage.STORAGE) };
  const values = { buffer: gpu.buffer('seamValues', system.unknowns * 48, GPUBufferUsage.STORAGE) };
  const residuals = { buffer: gpu.buffer('seamResiduals', system.count * 16, GPUBufferUsage.STORAGE) };
  const pass = encoder.beginComputePass();

  function step (name: string, resources: (GPUBindingResource | undefined)[], count = system.unknowns) {
    const pipeline = program.compute(name);
    const group = bind(device, pipeline, resources);

    return () => dispatch(pass, pipeline, group, Math.ceil(count / 64));
  }

  const residual = step('residual', [undefined, constraints, undefined, colors, residuals], system.count);
  const solve = step('solve', [texels, constraints, entries, colors, residuals, values]);

  // All layers share the constraint system and reuse the same working buffers.
  for (let layer = 0; layer < layers; layer++) {
    const view = image.createView({ dimension: '2d', baseArrayLayer: layer, arrayLayerCount: 1 });
    const initialize = step('initialize', [texels, constraints, entries, colors, undefined, values, view]);
    const scatter = step('scatter', [texels, undefined, undefined, colors, undefined, undefined, undefined, view]);

    initialize();
    for (let i = 0; i < 64; i++) {
      residual();
      solve();
    }
    scatter();
  }
  pass.end();
}

export function filterAtlas (
  gpu: BakeGPU, encoder: GPUCommandEncoder, geometry: AtlasBuffers, page: AtlasPage,
  image: GPUTexture, scratch: GPUTexture, options: Sampling,
): GPUTexture {
  const layers = layersPerPage(options.directional);

  if (options.stitchSeams) {
    if (geometry.seams === undefined || geometry.atlas.pages.length > 1) {
      geometry.seams = prepareSeams(gpu, geometry.atlas, page);
    }
    if (geometry.seams) {
      stitch(gpu, encoder, geometry.seams, image, layers);
    }
  }
  if (!options.fillGutters) {
    return image;
  }
  const { device } = gpu;
  const pipeline = gpu.shader(gutters).compute('dilate');
  const pass = encoder.beginComputePass();
  const view: GPUTextureViewDescriptor = { dimension: '2d-array', arrayLayerCount: layers };
  const group = bind(device, pipeline, [image.createView(view), scratch.createView(view)]);

  dispatch(pass, pipeline, group, Math.ceil(image.width / 8), Math.ceil(image.height / 8));
  pass.end();

  return scratch;
}
