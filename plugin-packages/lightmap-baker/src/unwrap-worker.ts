import createXAtlas, { type XAtlasModule } from 'xatlas-wasm';
import type { UnwrappedMesh } from './geometry';
import type { UnwrapRequest } from './unwrap';

const moduleReady = createXAtlas();
const floatEpsilon = 2 ** -23;

function shortEdge (positions: Float32Array, a: number, b: number): boolean {
  const x = Math.fround(positions[a] - positions[b]);
  const y = Math.fround(positions[a + 1] - positions[b + 1]);
  const z = Math.fround(positions[a + 2] - positions[b + 2]);
  const xy = Math.fround(Math.fround(x * x) + Math.fround(y * y));

  return Math.fround(xy + Math.fround(z * z)) < floatEpsilon;
}

// Compact the worker's copy in draw order. Keep empty material slots in place.
function filterFaces ({ positions, indices, indexCounts }: UnwrapRequest): Uint32Array {
  let read = 0;
  let write = 0;

  for (let group = 0; group < indexCounts.length; group++) {
    const end = read + indexCounts[group];
    const start = write;

    for (; read < end; read += 3) {
      const a = indices[read] * 3;
      const b = indices[read + 1] * 3;
      const c = indices[read + 2] * 3;

      if (shortEdge(positions, a, b) || shortEdge(positions, b, c) || shortEdge(positions, c, a)) {
        continue;
      }
      indices[write++] = indices[read];
      indices[write++] = indices[read + 1];
      indices[write++] = indices[read + 2];
    }
    indexCounts[group] = write - start;
  }

  return indices.subarray(0, write);
}

function generate (module: XAtlasModule, input: UnwrapRequest): UnwrappedMesh {
  const { positions, normals, scale, texelSize, indexCounts } = input;

  for (let i = 0; i < positions.length; i += 3) {
    for (let j = 0; j < 3; j++) {
      positions[i + j] *= scale[j];
      normals[i + j] /= scale[j];
    }
    const length = Math.hypot(normals[i], normals[i + 1], normals[i + 2]);

    if (length > 0) {
      normals[i] /= length;
      normals[i + 1] /= length;
      normals[i + 2] /= length;
    }
  }
  const indices = filterFaces(input);

  if (!indices.length) {
    throw new Error('No non-degenerate triangles to unwrap.');
  }
  const atlas = module.createAtlas();

  try {
    const error = atlas.addMesh({ positions, normals, indices });

    if (error !== module.AddMeshError.Success) {
      throw new Error(module.addMeshErrorString(error));
    }
    // Pass the xatlas_mesh_lightmap_unwrap_callback options (Godot, 1c4f1d9768) to jpcy/xatlas via xatlas-wasm 0.2.0.
    atlas.generate({ fixWinding: true }, { texelsPerUnit: 1 / texelSize, maxChartSize: 4094, padding: 1, blockAlign: true });
    const { width, height } = atlas;

    if (!width || !height) {
      throw new Error('No non-degenerate triangles to unwrap.');
    }
    const { vertices: points, indices: output } = atlas.getMesh(0);
    const vertices = new Uint32Array(points.length);
    const chartIds = new Uint32Array(vertices.length);
    const uv = new Float32Array(vertices.length * 2);

    for (let i = 0; i < points.length; i++) {
      const vertex = points[i];

      vertices[i] = vertex.xref;
      chartIds[i] = vertex.chartIndex + 1;
      uv[i * 2] = vertex.uv[0] / width;
      uv[i * 2 + 1] = vertex.uv[1] / height;
    }

    return { width, height, vertices, uv, chartIds, indices: output, indexCounts };
  } finally {
    // The atlas owns native allocations even when an input mesh is rejected.
    atlas.destroy();
  }
}

self.onmessage = async (event: MessageEvent<UnwrapRequest>) => {
  try {
    const result = generate(await moduleReady, event.data);

    self.postMessage(result, { transfer: [result.vertices.buffer, result.indices.buffer, result.uv.buffer, result.chartIds.buffer] });
  } catch (error) {
    // Worker promise rejections do not reach the caller's error event.
    self.postMessage(error);
  }
};
