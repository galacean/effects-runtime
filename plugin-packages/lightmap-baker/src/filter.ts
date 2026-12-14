import type { Atlas, AtlasPage } from './atlas';
import type { Sampling } from './compute';
import { type AtlasBuffers, type BakeGPU, bind, dispatch } from './gpu';
import seams from './seams.wgsl?raw';
import gutters from './gutter.wgsl?raw';

function findSeams ({ vertices: v, indices }: Atlas, page: AtlasPage): number[] {
  const { firstVertex, vertexCount, firstIndex, indexCount } = page;
  const welds = new Map<string, number>();
  const weld = new Uint32Array(vertexCount);
  const edges = new Map<number, number[]>();
  let extent = 1e-6;

  for (let axis = 0; axis < 3; axis++) {
    let min = Infinity;
    let max = -Infinity;

    for (let i = firstVertex * 8 + axis; i < (firstVertex + vertexCount) * 8; i += 8) {
      min = Math.min(min, v[i]);
      max = Math.max(max, v[i]);
    }
    extent = Math.max(extent, max - min);
  }
  const tolerance = extent * 1e-6;

  for (let i = 0; i < vertexCount; i++) {
    const j = (firstVertex + i) * 8;
    const key = Math.round(v[j] / tolerance) + ',' + Math.round(v[j + 1] / tolerance) + ',' + Math.round(v[j + 2] / tolerance);
    const id = welds.get(key) ?? welds.size;

    welds.set(key, id);
    weld[i] = id;
  }
  for (let i = firstIndex; i < firstIndex + indexCount; i += 3) {
    const p = indices[i] * 8;
    const q = indices[i + 1] * 8;
    const r = indices[i + 2] * 8;
    const det = (v[q + 3] - v[p + 3]) * (v[r + 7] - v[p + 7]) - (v[q + 7] - v[p + 7]) * (v[r + 3] - v[p + 3]);

    if (Math.abs(det) < 1e-12) {
      continue;
    }
    for (let k = 0; k < 3; k++) {
      const a = indices[i + k];
      const b = indices[i + (k + 1) % 3];
      const x = weld[a - firstVertex];
      const y = weld[b - firstVertex];

      if (x !== y) {
        const key = Math.min(x, y) * welds.size + Math.max(x, y);
        const list = edges.get(key) ?? [];

        list.push(a, b);
        edges.set(key, list);
      }
    }
  }
  const pairs: number[] = [];

  function dot (a: number, b: number): number {
    return v[a + 4] * v[b + 4] + v[a + 5] * v[b + 5] + v[a + 6] * v[b + 6];
  }

  for (const list of edges.values()) {
    if (list.length !== 4) {
      continue;
    }
    const same = weld[list[0] - firstVertex] === weld[list[2] - firstVertex];
    const a = list[0] * 8;
    const b = list[1] * 8;
    const c = list[same ? 2 : 3] * 8;
    const d = list[same ? 3 : 2] * 8;

    if (v[a + 3] === v[c + 3] && v[a + 7] === v[c + 7] && v[b + 3] === v[d + 3] && v[b + 7] === v[d + 7]) {
      continue;
    }
    if (dot(a, c) >= 0.9 && dot(b, d) >= 0.9) {
      pairs.push(v[a + 3], v[a + 7], v[b + 3], v[b + 7], v[c + 3], v[c + 7], v[d + 3], v[d + 7]);
    }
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

function stitch (gpu: BakeGPU, encoder: GPUCommandEncoder, system: SeamBuffers, image: GPUTexture): void {
  const { device } = gpu;
  const { texels, constraints, entries } = system;
  const program = gpu.shader(seams);
  const values = { buffer: gpu.buffer('seamValues', system.unknowns * 64, GPUBufferUsage.STORAGE) };
  const residuals = { buffer: gpu.buffer('seamResiduals', system.count * 16, GPUBufferUsage.STORAGE) };
  const pass = encoder.beginComputePass();

  function step (name: string, resources: (GPUBindingResource | undefined)[], count = system.unknowns) {
    const pipeline = program.compute(name);
    const group = bind(device, pipeline, resources);

    return () => dispatch(pass, pipeline, group, Math.ceil(count / 64));
  }

  const initialize = step('initialize', [texels, undefined, undefined, values, undefined, image.createView()]);
  const limit = step('limits', [texels, constraints, entries, values]);
  const residual = step('residual', [undefined, constraints, undefined, values, residuals], system.count);
  const solve = step('solve', [texels, constraints, entries, values, residuals]);
  const scatter = step('scatter', [texels, undefined, undefined, values, undefined, undefined, image.createView()]);

  initialize();
  limit();
  for (let i = 0; i < 64; i++) {
    residual();
    solve();
  }
  scatter();
  pass.end();
}

export function filterAtlas (gpu: BakeGPU, encoder: GPUCommandEncoder, geometry: AtlasBuffers, page: AtlasPage, image: GPUTexture, options: Sampling): GPUTexture {
  if (options.stitchSeams) {
    if (geometry.seams === undefined || geometry.atlas.pages.length > 1) {
      geometry.seams = prepareSeams(gpu, geometry.atlas, page);
    }
    if (geometry.seams) {
      stitch(gpu, encoder, geometry.seams, image);
    }
  }
  if (!options.fillGutters) {
    return image;
  }
  const { device, sampler } = gpu;
  const program = gpu.shader(gutters);
  const push = program.compute('push');
  const pull = program.compute('pull');
  const levels = [image];
  const pass = encoder.beginComputePass();

  let { width, height } = image;

  while (width > 1 || height > 1) {
    width = Math.max(1, width >> 1);
    height = Math.max(1, height >> 1);
    const lower = gpu.texture('gutter' + levels.length, { width, height });
    const group = bind(device, push, [levels[levels.length - 1].createView(), lower.createView()]);

    dispatch(pass, push, group, Math.ceil(width / 8), Math.ceil(height / 8));
    levels.push(lower);
  }
  for (let i = levels.length - 2; i >= 0; i--) {
    const { width, height } = levels[i];
    const above = levels[Math.max(0, i - 1)];

    if (i === 0) {
      levels[i] = gpu.texture('gutter0', image);
    }
    const group = bind(device, pull, [above.createView(), levels[i].createView(), levels[i + 1].createView(), sampler]);

    dispatch(pass, pull, group, Math.ceil(width / 8), Math.ceil(height / 8));
  }
  pass.end();

  return levels[0];
}
