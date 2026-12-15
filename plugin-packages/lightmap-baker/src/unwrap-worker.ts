import createXAtlas, { type XAtlasModule } from 'xatlas-wasm';
import type { UnwrappedMesh } from './geometry';
import type { UnwrapRequest } from './unwrap';

const moduleReady = createXAtlas();
const floatEpsilon = 2 ** -23;

interface CollapsedFace {
  first: number,
  tip: number,
  baseCorner: number,
  tipCorner: number,
}

// xatlas leaves zero-area faces without a chart. They cannot supply UVs for
// a neighboring short edge, even if all three of their own edges are long.
function collapsedEdge (p: Float32Array, a: number, b: number, c: number): number {
  const x = p[b] - p[a];
  const y = p[b + 1] - p[a + 1];
  const z = p[b + 2] - p[a + 2];
  const u = p[c] - p[a];
  const v = p[c + 1] - p[a + 1];
  const w = p[c + 2] - p[a + 2];
  const ab = x * x + y * y + z * z;
  const bc = (x - u) ** 2 + (y - v) ** 2 + (z - w) ** 2;
  const ca = u * u + v * v + w * w;
  const shortest = Math.min(ab, bc, ca);
  const areaSquared = ((y * w - z * v) ** 2 + (z * u - x * w) ** 2 + (x * v - y * u) ** 2) * 0.25;

  if (shortest >= floatEpsilon && areaSquared > floatEpsilon ** 2) {
    return 0;
  }

  return shortest === ab ? 1 : shortest === bc ? 2 : 3;
}

// Avoid splitting a chart around a near-zero edge. Coincident positions can
// have different source indices at a normal or texture seam.
function unwrapFaces ({ positions, indices, groups }: UnwrapRequest) {
  const short = new Uint8Array(groups.length);
  const collapsed: CollapsedFace[] = [];
  const anchors = new Map<string, number>();

  function key (corner: number): string {
    const p = indices[corner] * 3;

    return `${groups[Math.floor(corner / 3)]},${positions[p]},${positions[p + 1]},${positions[p + 2]}`;
  }

  for (let i = 0; i < indices.length; i += 3) {
    const edge = collapsedEdge(positions, indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3);

    if (edge) {
      short[i / 3] = edge;
      for (let j = i; j < i + 3; j++) {
        anchors.set(key(j), -1);
      }
    }
  }
  if (!anchors.size) {
    return { indices, groups, collapsed };
  }
  for (let i = 0; i < indices.length; i += 3) {
    if (short[i / 3]) {
      continue;
    }
    for (let j = i; j < i + 3; j++) {
      const id = key(j);

      if (anchors.has(id)) {
        anchors.set(id, j);
      }
    }
  }

  const faces = new Uint32Array(indices.length);
  const materials = new Uint32Array(groups.length);
  let count = 0;

  for (let i = 0; i < indices.length; i += 3) {
    const edge = short[i / 3] - 1;

    if (edge >= 0) {
      const tip = (edge + 2) % 3;
      const a = anchors.get(key(i + edge))!;
      const b = anchors.get(key(i + (edge + 1) % 3))!;
      const c = anchors.get(key(i + tip))!;
      const base = a >= 0 ? a : b;

      // An isolated small part still needs its own lightmap.
      if (base >= 0 || c >= 0) {
        collapsed.push({ first: i, tip, baseCorner: base >= 0 ? base : c, tipCorner: c >= 0 ? c : base });
        continue;
      }
    }
    materials[count / 3] = groups[i / 3];
    faces[count++] = indices[i];
    faces[count++] = indices[i + 1];
    faces[count++] = indices[i + 2];
  }

  return { indices: faces.subarray(0, count), groups: materials.subarray(0, count / 3), collapsed };
}

function generate (module: XAtlasModule, input: UnwrapRequest): UnwrappedMesh {
  const { positions, normals, scale, texelSize } = input;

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
  const { indices, groups, collapsed } = unwrapFaces(input);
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
    const vertices = new Uint32Array(mesh.vertexCount + collapsed.length * 3);
    const chartIds = new Uint32Array(vertices.length);
    const uv = new Float32Array(vertices.length * 2);

    for (let i = 0; i < mesh.vertexCount; i++) {
      const vertex = mesh.vertices[i];

      vertices[i] = vertex.xref;
      chartIds[i] = vertex.chartIndex + 1;
      uv[i * 2] = vertex.uv[0] / width;
      uv[i * 2 + 1] = vertex.uv[1] / height;
    }

    if (!collapsed.length) {
      return { width, height, vertices, uv, chartIds, indices: mesh.indices };
    }

    // Keep every source corner in draw order for attribute remapping, material
    // ranges and ray tracing. Only the lightmap triangle collapses to a line.
    const output = new Uint32Array(input.indices.length);
    let start = 0;
    let removed = 0;

    for (const { first } of collapsed) {
      output.set(mesh.indices.subarray(start - removed, first - removed), start);
      start = first + 3;
      removed += 3;
    }
    output.set(mesh.indices.subarray(start - removed), start);
    let vertex = mesh.vertexCount;

    for (const { first, tip, baseCorner, tipCorner } of collapsed) {
      const base = output[baseCorner];
      const end = output[tipCorner];

      for (let j = 0; j < 3; j++) {
        const from = j === tip && chartIds[base] === chartIds[end] ? end : base;

        vertices[vertex] = input.indices[first + j];
        uv[2 * vertex] = uv[2 * from];
        uv[2 * vertex + 1] = uv[2 * from + 1];
        output[first + j] = vertex++;
      }
    }

    return { width, height, vertices, uv, chartIds, indices: output };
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
