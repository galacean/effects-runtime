import { math } from '@galacean/effects';
import type { MeshData, UnwrappedMesh } from './geometry';
import { border, packCharts } from './packing';

const { Vector3 } = math;

export interface Surface {
  mesh: MeshData,
  points: math.Vector3[],
  groups: Uint32Array,
}

interface Edge {
  a: number,
  b: number,
  face: Face,
  paired: boolean,
}

interface Face {
  index: number,
  normal: math.Vector3,
  area: number,
  welds: number[],
  neighbors: Face[],
  assigned: boolean,
  chart?: Chart,
}

interface Chart {
  surface: Surface,
  faces: Face[],
  vertices: Map<number, number>,
  triangles: Triangle[],
  uv: number[][],
  output: number[][],
  index: number,
  x: number,
  y: number,
  width: number,
  height: number,
  area: number,
}

interface Triangle {
  a: number,
  b: number,
  c: number,
  length: number,
  x: number,
  y: number,
  cross: number,
  area: number,
}

// Weld exact local positions for adjacency only. Split attributes keep their
// original vertex indices when rebuilding the geometry.
function topology (surface: Surface): Face[] {
  const { mesh: { positions, indices }, groups, points } = surface;
  const unique = new Map<string, number>();
  const welds: number[] = [];

  for (let i = 0; i < positions.length; i += 3) {
    const key = positions[i] + ',' + positions[i + 1] + ',' + positions[i + 2];
    const weld = unique.get(key) ?? unique.size;

    unique.set(key, weld);
    welds.push(weld);
  }
  const edges = new Map<number, Edge[]>();
  const faces: Face[] = [];

  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i];
    const b = indices[i + 1];
    const c = indices[i + 2];
    const normal = points[b].clone().subtract(points[a]).cross(points[c].clone().subtract(points[a]));
    const area = normal.length() / 2;
    const longest = Math.max(points[a].distanceSquared(points[b]), points[b].distanceSquared(points[c]), points[c].distanceSquared(points[a]));
    const face: Face = {
      index: i / 3, normal, area, welds: [welds[a], welds[b], welds[c]], neighbors: [], assigned: !(area > longest * 1e-6),
    };

    faces.push(face);
    if (face.assigned) {
      continue;
    }
    normal.scale(1 / (2 * area));
    for (let j = 0; j < 3; j++) {
      const from = face.welds[j];
      const to = face.welds[(j + 1) % 3];
      const key = Math.min(from, to) * unique.size + Math.max(from, to);
      const list = edges.get(key) ?? [];

      list.push({ a: from, b: to, face, paired: false });
      edges.set(key, list);
    }
  }

  // Keep the two sides of a double shell separate on non-manifold edges.
  for (const list of edges.values()) {
    for (const edge of list) {
      if (edge.paired) {
        continue;
      }
      let best: Edge | undefined;
      let score = -Infinity;

      for (const other of list) {
        if (other.paired || edge.a !== other.b || edge.b !== other.a || groups[edge.face.index] !== groups[other.face.index]) {
          continue;
        }
        const dot = edge.face.normal.dot(other.face.normal);

        if (dot > score) {
          best = other;
          score = dot;
        }
      }
      if (best) {
        edge.paired = best.paired = true;
        edge.face.neighbors.push(best.face);
        best.face.neighbors.push(edge.face);
      }
    }
  }

  return faces;
}

function bounds (points: number[][]) {
  let x = Infinity;
  let y = Infinity;
  let right = -Infinity;
  let top = -Infinity;

  for (const p of points) {
    x = Math.min(x, p[0]);
    y = Math.min(y, p[1]);
    right = Math.max(right, p[0]);
    top = Math.max(top, p[1]);
  }

  return { x, y, right, top, width: right - x, height: top - y };
}

function overlaps (a: number[][], b: number[][], epsilon: number): boolean {
  for (const triangle of [a, b]) {
    for (let i = 0; i < 3; i++) {
      const p = triangle[i];
      const q = triangle[(i + 1) % 3];
      const x = p[1] - q[1];
      const y = q[0] - p[0];
      let minA = Infinity;
      let maxA = -Infinity;
      let minB = Infinity;
      let maxB = -Infinity;

      for (let j = 0; j < 3; j++) {
        const da = a[j][0] * x + a[j][1] * y;
        const db = b[j][0] * x + b[j][1] * y;

        minA = Math.min(minA, da);
        maxA = Math.max(maxA, da);
        minB = Math.min(minB, db);
        maxB = Math.max(maxB, db);
      }
      if (Math.min(maxA, maxB) - Math.max(minA, minB) <= epsilon * Math.sqrt(x * x + y * y)) {
        return false;
      }
    }
  }

  return true;
}

function hasOverlap (uv: number[][], triangles: Triangle[]): boolean {
  const box = bounds(uv);
  const extent = Math.max(box.width, box.height);
  const stride = Math.ceil(Math.sqrt(triangles.length)) + 1;
  const cellSize = extent / Math.sqrt(triangles.length);
  const cells = new Map<number, number[]>();
  const points: number[][][] = [];
  const seen = new Int32Array(triangles.length).fill(-1);

  for (let i = 0; i < triangles.length; i++) {
    const { a, b, c } = triangles[i];
    const tri = [uv[a], uv[b], uv[c]];
    const rect = bounds(tri);
    const endX = Math.floor((rect.right - box.x) / cellSize);
    const endY = Math.floor((rect.top - box.y) / cellSize);

    points.push(tri);
    for (let x = Math.floor((rect.x - box.x) / cellSize); x <= endX; x++) {
      for (let y = Math.floor((rect.y - box.y) / cellSize); y <= endY; y++) {
        const key = x * stride + y;
        const cell = cells.get(key) ?? [];

        for (const other of cell) {
          if (seen[other] !== i) {
            seen[other] = i;
            if (overlaps(tri, points[other], extent * 1e-10)) {
              return true;
            }
          }
        }
        cell.push(i);
        cells.set(key, cell);
      }
    }
  }

  return false;
}

// Bound the singular-value ratio and texel density of the local UV Jacobian.
function chartArea (uv: number[][], triangles: Triangle[], worldArea: number, tolerance = 1): number {
  let area = 0;
  let min = Infinity;
  let max = 0;

  for (const t of triangles) {
    const p = uv[t.a];
    const q = uv[t.b];
    const r = uv[t.c];
    const determinant = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);

    if (!(determinant > 0)) {
      return 0;
    }
    area += determinant * 0.5;
    const ux = (q[0] - p[0]) / t.length;
    const vx = (q[1] - p[1]) / t.length;
    const uy = (r[0] - p[0] - ux * t.x) / t.y;
    const vy = (r[1] - p[1] - vx * t.x) / t.y;
    const aa = ux * ux + vx * vx;
    const bb = uy * uy + vy * vy;
    const cc = ux * uy + vx * vy;
    const ratio = determinant / t.cross;
    const stretch = (aa + bb + Math.sqrt((aa - bb) ** 2 + 4 * cc * cc)) * 0.5 / ratio;

    if (!(stretch <= 1.5 * tolerance * (1 + 1e-8))) {
      return 0;
    }
    min = Math.min(min, ratio);
    max = Math.max(max, ratio);
  }
  const mean = area / worldArea;

  if (min / mean < 1 / (2 * tolerance) - 1e-8 || max / mean > 2 * tolerance + 1e-8 || hasOverlap(uv, triangles)) {
    return 0;
  }

  return area;
}

function align (chart: Chart, scale: number): void {
  const { uv } = chart;
  let x = 0;
  let y = 0;
  let xx = 0;
  let yy = 0;
  let xy = 0;

  for (const p of uv) {
    p[0] *= scale;
    p[1] *= scale;
    x += p[0];
    y += p[1];
  }
  x /= uv.length;
  y /= uv.length;
  for (const p of uv) {
    xx += (p[0] - x) ** 2;
    yy += (p[1] - y) ** 2;
    xy += (p[0] - x) * (p[1] - y);
  }
  const angle = 0.5 * Math.atan2(2 * xy, xx - yy);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const rotated: number[][] = [];

  for (const p of uv) {
    rotated.push([cos * p[0] + sin * p[1], -sin * p[0] + cos * p[1]]);
  }
  let box = bounds(uv);
  const candidate = bounds(rotated);

  if (candidate.width * candidate.height < box.width * box.height) {
    chart.uv = rotated;
    box = candidate;
  }
  chart.width = box.width;
  chart.height = box.height;
  for (const p of chart.uv) {
    p[0] -= box.x;
    p[1] -= box.y;
  }
}

function split (chart: Chart, charts: Chart[]): void {
  const { surface, faces } = chart;
  const half = Math.floor(faces.length / 2);

  for (const subset of [faces.slice(0, half), faces.slice(half)]) {
    const remaining = new Set(subset);

    for (const seed of subset) {
      if (!remaining.delete(seed)) {
        continue;
      }
      const group = [seed];

      for (const face of group) {
        for (const neighbor of face.neighbors) {
          if (remaining.delete(neighbor)) {
            group.push(neighbor);
          }
        }
      }
      project(surface, group, charts);
    }
  }
}

function project (surface: Surface, faces: Face[], charts: Chart[]): void {
  const { mesh, points } = surface;
  const normal = new Vector3();
  const chart: Chart = {
    surface, faces, vertices: new Map(), triangles: [], uv: [], output: [], area: 0,
    index: 0, x: 0, y: 0, width: 0, height: 0,
  };

  for (const face of faces) {
    normal.addScaledVector(face.normal, face.area);
    chart.area += face.area;
  }
  normal.scale(1 / normal.length());
  const u = Math.abs(normal.x) < 0.8 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);

  u.cross(normal);
  u.scale(1 / u.length());
  const v = normal.clone().cross(u);
  const origin = points[mesh.indices[faces[0].index * 3]];
  const positions: math.Vector3[] = [];

  for (const face of faces) {
    const corners: number[] = [];

    for (let j = 0; j < 3; j++) {
      const key = face.welds[j];
      let vertex = chart.vertices.get(key);

      if (vertex === undefined) {
        const p = points[mesh.indices[face.index * 3 + j]].clone().subtract(origin);

        vertex = positions.length;
        chart.vertices.set(key, vertex);
        positions.push(p);
        chart.uv.push([p.dot(u), p.dot(v)]);
      }
      corners.push(vertex);
    }
    const [a, b, c] = corners;
    const ab = positions[b].clone().subtract(positions[a]);
    const ac = positions[c].clone().subtract(positions[a]);
    const length = ab.length();
    const x = ac.dot(ab) / length;
    const cross = ab.cross(ac).length();

    chart.triangles.push({ a, b, c, length, x, y: cross / length, cross, area: face.area });
  }
  const area = chartArea(chart.uv, chart.triangles, chart.area);

  if (area) {
    align(chart, Math.sqrt(chart.area / area));
    charts.push(chart);
  } else if (faces.length > 1) {
    split(chart, charts);
  }
}

// Float32 rounding after atlas translation can flip a sliver. Drop only
// invalid subtexel faces and split larger failures before packing again.
function validate (chart: Chart, size: number, density: number): boolean {
  const { triangles, faces, output } = chart;

  output.length = 0;
  for (const p of chart.uv) {
    output.push([
      Math.fround((chart.x + border + p[0] * density) / size),
      Math.fround((chart.y + border + p[1] * density) / size),
    ]);
  }
  for (const face of faces) {
    face.chart = chart;
  }
  if (chartArea(output, triangles, chart.area, 1.0005)) {
    return true;
  }
  let area = chart.area;
  const kept: Triangle[] = [];

  for (let i = 0; i < triangles.length; i++) {
    const t = triangles[i];

    if (triangles.length === 1 || t.area * density * density < 1 && !chartArea(output, [t], t.area, 1.0005)) {
      faces[i].chart = undefined;
      area -= t.area;
    } else {
      kept.push(t);
    }
  }
  if (!kept.length || chartArea(output, kept, area, 1.0005)) {
    return true;
  }
  for (const face of faces) {
    face.chart = undefined;
  }

  return false;
}

function rebuild (surface: Surface, faces: Face[]): UnwrappedMesh {
  const weldUVs = new Map<number, number[]>();
  const lookup = new Map<string, number>();
  const vertices: number[] = [];
  const values: number[] = [];
  const indices = new Uint32Array(surface.mesh.indices.length);

  for (const { chart, welds } of faces) {
    if (chart) {
      for (const key of welds) {
        weldUVs.set(key, chart.output[chart.vertices.get(key)!]);
      }
    }
  }
  for (const { chart, welds, index } of faces) {
    const fallback = weldUVs.get(welds[0]) ?? weldUVs.get(welds[1]) ?? weldUVs.get(welds[2]) ?? [0, 0];

    for (let i = 0; i < 3; i++) {
      const offset = index * 3 + i;
      const vertex = surface.mesh.indices[offset];
      const key = vertex + ',' + (chart ? chart.index : fallback.join(','));
      let remap = lookup.get(key);

      if (remap === undefined) {
        const p = chart ? chart.output[chart.vertices.get(welds[i])!] : fallback;

        remap = vertices.length;
        vertices.push(vertex);
        values.push(p[0], p[1]);
        lookup.set(key, remap);
      }
      indices[offset] = remap;
    }
  }

  return { vertices, indices, uv: new Float32Array(values) };
}

export function unwrap (surfaces: Surface[], size: number): UnwrappedMesh[] {
  const charts: Chart[] = [];
  const meshes: Face[][] = [];

  for (const surface of surfaces) {
    const faces = topology(surface);

    meshes.push(faces);
    for (const seed of faces) {
      if (seed.assigned) {
        continue;
      }
      const group = [seed];

      seed.assigned = true;
      for (let i = 0; i < group.length && group.length < 8192; i++) {
        for (const neighbor of group[i].neighbors) {
          if (!neighbor.assigned && neighbor.normal.dot(seed.normal) >= 1 / 1.5) {
            neighbor.assigned = true;
            group.push(neighbor);
            if (group.length === 8192) {
              break;
            }
          }
        }
      }
      project(surface, group, charts);
    }
  }

  while (charts.length) {
    const density = packCharts(charts, size);
    const failed: Chart[] = [];

    for (let i = charts.length - 1; i >= 0; i--) {
      charts[i].index = i;
      if (!validate(charts[i], size, density)) {
        failed.push(charts[i]);
        charts.splice(i, 1);
      }
    }
    if (!failed.length) {
      break;
    }
    for (const chart of failed) {
      split(chart, charts);
    }
  }

  const result: UnwrappedMesh[] = [];

  for (let i = 0; i < surfaces.length; i++) {
    result.push(rebuild(surfaces[i], meshes[i]));
  }

  return result;
}
