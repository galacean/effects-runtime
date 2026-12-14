import createXAtlas, { type XAtlasModule } from 'xatlas-wasm';
import type { UnwrappedMesh } from './geometry';
import type { UnwrapRequest } from './unwrap';

const moduleReady = createXAtlas();

function generate (module: XAtlasModule, input: UnwrapRequest): UnwrappedMesh {
  const { positions, normals, indices, groups, scale, texelSize } = input;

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
  const atlas = module.createAtlas();

  try {
    const error = atlas.addMesh({ positions, normals, indices, faceMaterialData: groups });

    if (error !== module.AddMeshError.Success) {
      throw new Error(module.addMeshErrorString(error));
    }
    atlas.generate({ fixWinding: true }, { texelsPerUnit: 1 / texelSize, maxChartSize: 4094, padding: 1, blockAlign: true });
    const { width, height } = atlas;

    if (!width || !height) {
      throw new Error('No non-degenerate triangles to unwrap.');
    }
    const mesh = atlas.getMesh(0);
    const vertices = new Uint32Array(mesh.vertexCount);
    const chartIds = new Uint32Array(mesh.vertexCount);
    const uv = new Float32Array(mesh.vertexCount * 2);

    for (let i = 0; i < vertices.length; i++) {
      const vertex = mesh.vertices[i];

      vertices[i] = vertex.xref;
      chartIds[i] = vertex.chartIndex + 1;
      uv[i * 2] = vertex.uv[0] / width;
      uv[i * 2 + 1] = vertex.uv[1] / height;
    }

    return { width, height, vertices, uv, chartIds, indices: mesh.indices };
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
