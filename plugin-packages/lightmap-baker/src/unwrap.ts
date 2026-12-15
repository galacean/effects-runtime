import type { math } from '@galacean/effects';
import type { MeshInput, UnwrappedMesh } from './geometry';
import UnwrapWorker from './unwrap-worker?worker';

export interface UnwrapRequest {
  positions: Float32Array,
  normals: Float32Array,
  indices: Uint32Array,
  indexCounts: number[],
  scale: number[],
  texelSize: number,
}

interface Job {
  input: UnwrapRequest,
  resolve (mesh: UnwrappedMesh): void,
  reject (error: Error): void,
}

const queue: Job[] = [];
let active = 0;

function runWorker (): void {
  const worker = new UnwrapWorker();

  active++;
  function next (): void {
    const job = queue.shift();

    if (!job) {
      worker.terminate();
      active--;

      return;
    }
    worker.onmessage = (event: MessageEvent<UnwrappedMesh | Error>) => {
      if (event.data instanceof Error) {
        job.reject(event.data);
      } else {
        job.resolve(event.data);
      }
      next();
    };
    worker.onerror = event => {
      job.reject(new Error(event.message));
      worker.terminate();
      active--;
      if (queue.length) {
        runWorker();
      }
    };
    worker.postMessage(job.input, [job.input.positions.buffer]);
  }
  next();
}

// Import and scene instantiation produce distinct geometry objects. Key the
// shared work by the exact buffers, material boundaries, scale and density.
const pending = new Map<string, Promise<UnwrappedMesh>>();
const cache = new Map<string, UnwrappedMesh>();
const cacheLimit = 128 * 1024 * 1024;
let bytes = 0;

function byteLength (mesh: UnwrappedMesh): number {
  return mesh.uv.byteLength + mesh.chartIds.byteLength + mesh.vertices.byteLength + mesh.indices.byteLength + mesh.indexCounts.length * 8;
}

export async function unwrap (mesh: MeshInput, world: math.Matrix4, texelSize: number): Promise<UnwrappedMesh> {
  if (!Number.isFinite(texelSize) || texelSize <= 0) {
    throw new Error('Lightmap Texel Size must be a positive number.');
  }
  const scale: number[] = [];
  const m = world.elements;

  for (let i = 0; i < 12; i += 4) {
    scale.push(Math.fround(Math.hypot(m[i], m[i + 1], m[i + 2])));
  }
  if (scale.includes(0)) {
    throw new Error('Cannot unwrap a mesh with zero scale.');
  }
  const indexCounts: number[] = [];
  let count = 0;

  for (const range of mesh.ranges) {
    indexCounts.push(range.count);
    count += range.count;
  }
  const length = mesh.positions.length;
  const buffer = new ArrayBuffer((length * 2 + count) * 4);
  const positions = new Float32Array(buffer, 0, length);
  const normals = new Float32Array(buffer, length * 4, length);
  const indices = new Uint32Array(buffer, length * 8);
  let offset = 0;

  positions.set(mesh.positions);
  normals.set(mesh.normals);
  for (const range of mesh.ranges) {
    indices.set(mesh.indices.subarray(range.first, range.first + range.count), offset);
    offset += range.count;
  }
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  const key = [length, ...scale, texelSize, ...indexCounts, ...new Uint32Array(digest)].join(',');
  const cached = cache.get(key);

  if (cached) {
    cache.delete(key);
    cache.set(key, cached);

    return cached;
  }
  const running = pending.get(key);

  if (running) {
    return running;
  }
  const task = new Promise<UnwrappedMesh>((resolve, reject) => {
    queue.push({ input: { positions, normals, indices, indexCounts, scale, texelSize }, resolve, reject });
    if (active < 2) {
      runWorker();
    }
  });

  pending.set(key, task);
  try {
    const output = await task;

    bytes += byteLength(output);
    cache.set(key, output);
    for (const [id, entry] of cache) {
      if (bytes <= cacheLimit) {
        break;
      }
      cache.delete(id);
      bytes -= byteLength(entry);
    }

    return output;
  } finally {
    // A failed job must be retryable on the next build.
    pending.delete(key);
  }
}
