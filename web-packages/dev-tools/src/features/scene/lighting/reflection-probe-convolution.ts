// Round intermediate results to float32 before interpolation and accumulation.
const f = Math.fround;
const pi = f(Math.PI);
const log2e = f(Math.LOG2E);
const floatBits = new Float32Array(1);
const bits = new Uint32Array(floatBits.buffer);

// The sharpest lobe samples at most 64×64 per face. The grid budget also excludes larger faces.
export const maxSourceSize = 64;

// Two successive blocks of the same xorshift128 sequence.
function randomTable (): Uint16Array {
  const table = new Uint16Array(8192);
  let x = 0x026065ca;
  let y = 0x870742b3;
  let z = 0x7f741ba0;
  let w = 0xacf78621;

  for (let i = 0; i < table.length; i++) {
    const t = x ^ (x << 11);

    x = y;
    y = z;
    z = w;
    w = w ^ (w >>> 19) ^ t ^ (t >>> 8);
    table[i] = w;
  }

  return table;
}

const random = randomTable();
const randomX = random.subarray(0, 4096);
const randomY = random.subarray(4096);

function permutation (n: number, table: Uint16Array): Uint16Array {
  const indices = new Uint16Array(n);

  for (let i = 0; i < n; i++) {
    indices[i] = i;
  }
  for (let i = 0; i < n; i++) {
    const j = i + table[i] % (n - i);
    const value = indices[j];

    indices[j] = indices[i];
    indices[i] = value;
  }

  return indices;
}

// The sample loop uses polynomial approximations, separate from the scalar mip setup.
function sampleLog2 (value: number): number {
  floatBits[0] = value;
  const exponent = (bits[0] >>> 23) - 127;

  bits[0] = (bits[0] & 0x7fffff) | 0x3f800000;
  const x = floatBits[0] - 1;
  const p = f(f(x * f(0.19438113)) - f(0.6322882));

  return f(f(exponent + f(x * f(1.4379071))) + f(f(x * x) * p));
}

function sampleCos (turns: number): number {
  const x = f(0.25 - Math.abs(turns - Math.round(turns)));
  const x2 = f(x * x);
  const x4 = f(x2 * x2);
  const a = f(f(6.283185) - f(x2 * f(41.34166)));
  const b = f(f(81.60182) - f(x2 * f(76.56862)));

  return f(x * f(f(a + f(x4 * b)) + f(f(x4 * x4) * f(39.657032))));
}

function inverseLength (x: number, y: number, z: number): number {
  const square = f(f(f(x * x) + f(y * y)) + f(z * z));

  return f(1 / f(Math.sqrt(square)));
}

function direction (face: number, x: number, y: number, size: number, out: Float32Array, index: number): void {
  const u = (2 * x + 1) / size - 1;
  const v = 1 - (2 * y + 1) / size;
  const sign = face & 1 ? -1 : 1;
  const dx = face < 2 ? sign : face < 4 ? u : sign * u;
  const dy = face === 2 || face === 3 ? sign : v;
  const dz = face < 2 ? -sign * u : face < 4 ? -sign * v : sign;
  const inv = inverseLength(dx, dy, dz);

  out[index] = dx * inv;
  out[index + 1] = dy * inv;
  out[index + 2] = dz * inv;
  out[index + 3] = inv;
}

function project (x: number, y: number, z: number, uv: Float32Array): number {
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  const az = Math.abs(z);
  // On a shared edge the face priority is Y, Z, X.
  const axis = ay >= ax && ay >= az ? 1 : az >= ax ? 2 : 0;
  const major = axis === 0 ? x : axis === 1 ? y : z;
  const sign = major < 0 ? -1 : 1;
  const u = axis === 0 ? -sign * z : axis === 1 ? x : sign * x;
  const v = axis === 1 ? -sign * z : y;
  const mag = Math.abs(major);

  uv[0] = 0.5 + 0.5 * f(u / mag);
  uv[1] = 0.5 - 0.5 * f(v / mag);
  uv[2] = mag;

  return 2 * axis + (major < 0 ? 1 : 0);
}

function downsample (source: Float32Array, size: number, output: Float32Array): void {
  const row = size * 4;
  let dst = 0;

  for (let y = 0; y * row < source.length; y += 2) {
    for (let x = 0; x < row; x += 8) {
      const start = row * y + x;

      for (let i = start; i < start + 4; i++) {
        const top = f(source[i] + source[i + 4]);

        output[dst++] = f(f(top + source[i + row]) + source[i + row + 4]) * 0.25;
      }
    }
  }
}

// A single texel of padding allows bilinear taps to cross faces. Each corner averages its two adjacent edges.
function padFaces (source: Float32Array, size: number): Float32Array {
  const stride = (size + 2) * 4;
  const padded = new Float32Array(6 * (size + 2) * stride);
  const ray = new Float32Array(4);
  const uv = new Float32Array(3);

  for (let face = 0; face < 6; face++) {
    const base = face * (size + 2) * stride;

    for (let y = -1; y <= size; y++) {
      const border = y < 0 || y === size;
      const inset = border ? 0 : 1;

      for (let x = -inset; x < size + inset; x++) {
        const dst = base + (y + 1) * stride + (x + 1) * 4;
        let src = ((face * size + y) * size + x) * 4;

        if (border || x < 0 || x === size) {
          direction(face, x, y, size, ray, 0);
          const neighbor = project(ray[0], ray[1], ray[2], uv);

          src = ((neighbor * size + Math.floor(uv[1] * size)) * size + Math.floor(uv[0] * size)) * 4;
        }
        for (let c = 0; c < 4; c++) {
          padded[dst + c] = source[src + c];
        }
      }
    }
    for (let y = 0; y <= size + 1; y += size + 1) {
      for (let x = 0; x <= size + 1; x += size + 1) {
        const dst = base + y * stride + x * 4;

        for (let c = dst; c < dst + 4; c++) {
          padded[c] = (padded[c + (y ? -stride : stride)] + padded[c + (x ? -4 : 4)]) * 0.5;
        }
      }
    }
  }

  return padded;
}

function bilinear (source: Float32Array, size: number, face: number, u: number, v: number, color: Float32Array): void {
  const x = f(u * size - 0.5);
  const y = f(v * size - 0.5);
  const ix = Math.floor(f(x + 1)) - 1;
  const iy = Math.floor(f(y + 1)) - 1;
  const tx = f(x - ix);
  const ty = f(y - iy);
  const sx = f(1 - tx);
  const sy = f(1 - ty);
  const w0 = f(sx * sy);
  const w1 = f(tx * sy);
  const w2 = f(sx * ty);
  const w3 = f(tx * ty);
  const stride = (size + 2) * 4;
  const start = (face * (size + 2) + iy + 1) * stride + (ix + 1) * 4;

  for (let c = 0; c < 4; c++) {
    const i = start + c;
    const top = f(f(source[i] * w0) + f(source[i + 4] * w1));

    color[c] = f(top + f(source[i + stride] * w2)) + f(source[i + stride + 4] * w3);
  }
}

// Each lane accumulates every fourth sample. Preserve the pairwise reduction order.
function sum (lanes: Float32Array, offset: number): number {
  return f(f(lanes[offset] + lanes[offset + 4]) + f(lanes[offset + 8] + lanes[offset + 12]));
}

function integrateGrid (
  source: Float32Array, size: number, face: number, outSize: number, alphaSquared: number, output: Float32Array,
): void {
  const grid = new Float32Array(source.length);
  const ray = new Float32Array(4);
  const lanes = new Float32Array(20);

  for (let i = 0; i < size * size * 6; i++) {
    direction(Math.floor(i / (size * size)), i % size, Math.floor(i / size) % size, size, grid, i * 4);
  }
  for (let pixel = 0; pixel < output.length / 4; pixel++) {
    direction(face, pixel % outSize, Math.floor(pixel / outSize), outSize, ray, 0);
    const x = ray[0];
    const y = ray[1];
    const z = ray[2];
    const k = f(alphaSquared - 1);

    lanes.fill(0);
    for (let i = 0; i < grid.length; i += 4) {
      const t = f(f(f(x * grid[i]) + f(y * grid[i + 1])) + f(z * grid[i + 2]));

      if (t <= 0) {
        continue;
      }
      const d = f(f(f(t * t) * k) + 1);
      const density = f(f(t * alphaSquared) / f(d * f(pi * d)));
      const inv = grid[i + 3];
      const weight = f(f(f(density * inv) * inv) * inv);
      const lane = i & 12;

      lanes[16 + (lane >> 2)] += weight;
      for (let c = 0; c < 4; c++) {
        lanes[lane + c] += f(source[i + c] * weight);
      }
    }
    const total = f(f(lanes[16] + lanes[17]) + f(lanes[18] + lanes[19]));

    for (let c = 0; c < 4; c++) {
      output[pixel * 4 + c] = sum(lanes, c) / total;
    }
  }
}

// Rotate the tangent frame by the per-texel phase, using the least aligned axis.
function tangentFrame (ray: Float32Array, angle: number, tangent: Float32Array, bitangent: Float32Array): void {
  const x = ray[0];
  const y = ray[1];
  const z = ray[2];

  if (Math.abs(x) <= Math.abs(y) && Math.abs(x) <= Math.abs(z)) {
    tangent[0] = 0;
    tangent[1] = -z;
    tangent[2] = y;
  } else if (Math.abs(y) <= Math.abs(z)) {
    tangent[0] = z;
    tangent[1] = 0;
    tangent[2] = -x;
  } else {
    tangent[0] = -y;
    tangent[1] = x;
    tangent[2] = 0;
  }
  const inv = inverseLength(tangent[0], tangent[1], tangent[2]);
  const tx = f(tangent[0] * inv);
  const ty = f(tangent[1] * inv);
  const tz = f(tangent[2] * inv);

  bitangent[0] = f(z * ty) - f(y * tz);
  bitangent[1] = f(x * tz) - f(z * tx);
  bitangent[2] = f(y * tx) - f(x * ty);
  const sin = f(Math.sin(angle));
  const cos = f(Math.cos(angle));

  for (let i = 0; i < 3; i++) {
    const t = f(tangent[i] * inv);
    const b = bitangent[i];

    tangent[i] = f(sin * t) + f(cos * b);
    bitangent[i] = f(cos * t) - f(sin * b);
  }
}

function integrateSamples (
  levels: Float32Array[], resolution: number, face: number, size: number,
  alphaSquared: number, minimumLod: number, count: number, output: Float32Array,
): void {
  const orderX = permutation(count, randomX);
  const orderY = permutation(count, randomY);
  const angleStep = f(2 * pi / count);
  const maxLod = levels.length - 1;
  // Integer division is intentional. For small faces log(0) selects the minimum LOD.
  const bias = f(f(Math.log(Math.floor(resolution * resolution / (4 * count)))) * log2e) * 0.5;
  const ray = new Float32Array(4);
  const tangent = new Float32Array(3);
  const bitangent = new Float32Array(3);
  const uv = new Float32Array(3);
  const low = new Float32Array(4);
  const high = new Float32Array(4);
  const lanes = new Float32Array(16);
  const k = f(alphaSquared - 1);

  for (let pixel = 0; pixel < size * size; pixel++) {
    const x = pixel % size;
    const y = Math.floor(pixel / size);
    const angle = f(randomY[(x + randomX[y]) & 4095] / 65536 * angleStep);
    const shift = randomY[(y + randomX[x]) & 4095];

    direction(face, x, y, size, ray, 0);
    tangentFrame(ray, angle, tangent, bitangent);
    lanes.fill(0);
    for (let i = 0; i < count; i++) {
      const index = orderY[i] + shift;
      const jitter = index & 4095;
      const turns = f(f(f(i + randomX[jitter] / 65536) * angleStep) * f(1 / (2 * Math.PI)));
      const u = f(orderX[index & (count - 1)] + randomY[jitter] / 65536) / count;
      const t = f(Math.sqrt(f(u / f(alphaSquared + f(-k * u)))));
      const t2 = f(t * t);
      const sin = f(Math.sqrt(Math.max(0, f(1 - t2))));
      const a = f(sin * sampleCos(turns));
      const b = f(sin * sampleCos(f(turns - 0.25)));
      const dx = f(f(f(a * tangent[0]) + f(b * bitangent[0])) + f(t * ray[0]));
      const dy = f(f(f(a * tangent[1]) + f(b * bitangent[1])) + f(t * ray[1]));
      const dz = f(f(f(a * tangent[2]) + f(b * bitangent[2])) + f(t * ray[2]));
      const side = project(dx, dy, dz, uv);
      const mag = uv[2];
      const d = f(f(t2 * k) + 1);
      const density = f(f(t * alphaSquared) / f(d * f(pi * d)));
      const pdf = f(f(f(density * mag) * mag) * mag);
      const lod = Math.min(maxLod, Math.max(minimumLod, f(bias - 0.5 * sampleLog2(Math.max(pdf, 2 ** -23)))));
      const level = Math.floor(lod);
      const next = Math.min(level + 1, maxLod);
      const blend = f(lod - level);
      const lane = (i & 3) * 4;

      bilinear(levels[level], resolution >> level, side, uv[0], uv[1], low);
      bilinear(levels[next], resolution >> next, side, uv[0], uv[1], high);
      for (let c = 0; c < 4; c++) {
        lanes[lane + c] += f(f(low[c] * f(1 - blend)) + f(high[c] * blend));
      }
    }
    for (let c = 0; c < 4; c++) {
      output[pixel * 4 + c] = sum(lanes, c) / count;
    }
  }
}

export interface ConvolutionInput {
  source: Float32Array,
  resolution: number,
  maxSpecularMip: number,
  face: number,
}

// Reduce one face in the readback buffer before reading the next face.
export function prepareSourceFace (pixels: Float32Array, resolution: number): Float32Array {
  while (resolution > maxSourceSize) {
    downsample(pixels, resolution, pixels);
    pixels = pixels.subarray(0, pixels.length / 4);
    resolution >>= 1;
  }

  return pixels;
}

/** Compute one output face across all filtered levels. The source chain stays unfiltered. */
export function convolveFace ({ source, resolution, maxSpecularMip, face }: ConvolutionInput): Float32Array {
  const mipCount = Math.log2(resolution) + 1;
  const last = Math.min(maxSpecularMip, mipCount - 1);
  const first = Math.max(0, Math.log2(resolution / maxSourceSize));
  const sources: Float32Array[] = [];
  const padded: Float32Array[] = new Array(mipCount);

  sources[first] = source;
  for (let level = first + 1; level < mipCount; level++) {
    const size = resolution >> level;
    const mip = new Float32Array(6 * size * size * 4);

    downsample(sources[level - 1], size * 2, mip);
    sources[level] = mip;
  }

  const pixels = new Float32Array((resolution * resolution - 1) / 3 * 4);
  let offset = 0;
  let previous = pixels;

  for (let level = 1; level < mipCount; level++) {
    const size = resolution >> level;
    const output = pixels.subarray(offset, offset + size * size * 4);

    if (level > last) {
      downsample(previous, size * 2, output);
    } else {
      const count = Math.min(256 << level, 4096);
      const roughness = f(level / last);
      const alpha = f(roughness * roughness);
      const alphaSquared = f(alpha * alpha);
      const strata = Math.floor(Math.sqrt(count) * 0.5);
      const u = f((strata - 0.5) / strata);
      const cos = f(Math.sqrt(f(u / f(f(f(1 - alphaSquared) * u) + alphaSquared))));
      const sin = f(Math.sqrt(f(1 - f(cos * cos))));
      const diameter = Math.max(2 * f(sin / cos), 2 ** -23);
      const minimumLod = Math.max(0, f(mipCount - f(f(Math.log(f(1 / diameter))) * log2e)));
      const gridMip = Math.max(0, Math.min(Math.floor(minimumLod) - 1, mipCount - 6));
      const gridSize = resolution >> gridMip;

      if (mipCount >= 6 && level < last && 6 * gridSize * gridSize <= 8 * count) {
        integrateGrid(sources[gridMip], gridSize, face, size, alphaSquared, output);
      } else {
        for (let i = Math.floor(minimumLod); i < mipCount; i++) {
          padded[i] ??= padFaces(sources[i], resolution >> i);
        }
        integrateSamples(padded, resolution, face, size, alphaSquared, minimumLod, count, output);
      }
    }
    previous = output;
    offset += output.length;
  }

  return pixels;
}
