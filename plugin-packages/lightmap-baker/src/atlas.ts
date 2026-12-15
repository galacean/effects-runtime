import type { Geometry, Material } from '@galacean/effects';
import { glContext, math, spec, VertexElementType } from '@galacean/effects';
import type { LightmapUserData, MeshComponent } from '@galacean/effects-plugin-model';
import type { BakeScene, Receiver } from './scene';
import type { BVHInput } from './bvh';
import { nextBakeFrame } from './batches';
import { lightmapPath } from './scene';
import type { BakedGeometry, MeshData } from './geometry';
import { readMesh, writeMesh } from './geometry';
import { materialGroups, unwrap } from './unwrap';
import { type Layout, packMeshes, type Size } from './packing';

interface DrawRange {
  first: number,
  count: number,
}

export interface SurfaceRange extends DrawRange {
  uvScale: math.Vector4Like,
}

export interface BakedMesh {
  component: MeshComponent,
  geometry: BakedGeometry,
  user: LightmapUserData,
}

export interface AtlasPage {
  ranges: SurfaceRange[],
  firstVertex: number,
  vertexCount: number,
  firstIndex: number,
  indexCount: number,
}

export interface Atlas extends BVHInput {
  resolution: number,
  layout: Layout,
  pages: AtlasPage[],
  sources: MeshSource[],
  meshes: BakedMesh[],
  chartIds: Float32Array,
  indexCount: number,
  materials: Float32Array,
  emitters: Float32Array,
}

interface MeshSource extends Receiver {
  geometry: Geometry,
  texelSize: number,
  texelScale: number,
  subMeshes: spec.SubMesh[],
  materialIds: number[],
  path?: string,
}

interface Placement {
  mesh: MeshData,
  points: math.Vector3[],
  groups: Uint32Array,
  receiver: MeshSource,
  ranges: DrawRange[],
}

enum Side {
  Front = 0,
  Back = 1,
  Both = 2,
}

function addMaterial (values: number[], material: Material): void {
  const base = material.getColor('_BaseColorFactor');
  const unlit = material.shader.shaderData?.id === spec.BuiltinObjectGUID.UnlitShader;
  const diffuse = unlit ? 0 : 1 - (material.getFloat('_MetallicFactor') ?? 0);
  const emission = material.getColor('_EmissiveFactor');
  const intensity = material.getFloat('_EmissiveIntensity') ?? 1;
  const face = material.stringTags.RenderFace as spec.RenderFace;
  const side = face === spec.RenderFace.Both ? Side.Both : face === spec.RenderFace.Back ? Side.Back : Side.Front;
  const r = base?.r ?? 1;
  const g = base?.g ?? 1;
  const b = base?.b ?? 1;

  values.push(
    r * diffuse, g * diffuse, b * diffuse, side,
    unlit ? r : (emission?.r ?? 0) * intensity,
    unlit ? g : (emission?.g ?? 0) * intensity,
    unlit ? b : (emission?.b ?? 0) * intensity, 0,
  );
}

function addEmitter (emitters: number[], a: math.Vector3, b: math.Vector3, c: math.Vector3, materials: number[], offset: number): void {
  const e1 = b.clone().subtract(a);
  const e2 = c.clone().subtract(a);
  const area = e1.clone().cross(e2).length() * 0.5;

  if (area > 0) {
    const side = materials[offset + 3] as Side;
    const r = materials[offset + 4];
    const g = materials[offset + 5];
    const blue = materials[offset + 6];
    const power = area * (0.2126 * r + 0.7152 * g + 0.0722 * blue) * (side === Side.Both ? 2 : 1);

    // Fold the Lambertian factor into the sampled color, keeping the sampling weights unchanged.
    emitters.push(
      a.x, a.y, a.z, 0, e1.x, e1.y, e1.z, area, e2.x, e2.y, e2.z, side,
      r / Math.PI, g / Math.PI, blue / Math.PI, power,
    );
  }
}

function writeSurface (
  atlas: Atlas, surface: Placement, first: number, baseVertex: number, materials: number[], emitters: number[],
  baked?: BakedMesh,
): void {
  const { mesh, receiver, points } = surface;
  const mirrored = receiver.world.determinant() < 0;
  const matrix = receiver.world.clone().invert().transpose();
  const normal = new math.Vector3();
  const data = atlas.vertices;
  const output = baked?.geometry;
  const uv = output?.attributes[VertexElementType.TexCoord1].data;
  const scale = baked?.user.uvScale;

  for (let i = 0; i < mesh.indices.length; i += 3) {
    const id = receiver.materialIds[surface.groups[i / 3]];
    const offset = id * 8;
    const sign = (materials[offset + 3] as Side) === Side.Back ? -1 : 1;

    atlas.materialIndices[(first + i) / 3] = id;
    for (let j = 0; j < 3; j++) {
      const corner = i + (mirrored && j > 0 ? 3 - j : j);
      const source = mesh.indices[corner];
      const point = points[source];
      const vertex = output ? output.indices.data[corner] : source;
      const index = baseVertex + vertex;
      const dest = index * 8;

      atlas.indices[first + i + j] = index;
      data[dest] = point.x;
      data[dest + 1] = point.y;
      data[dest + 2] = point.z;
      if (uv && scale) {
        const coord = vertex * 2;

        normal.set(mesh.normals[source * 3], mesh.normals[source * 3 + 1], mesh.normals[source * 3 + 2]);
        matrix.transformNormal(normal, normal).normalize();
        data[dest + 3] = uv[coord] * scale.z + scale.x;
        data[dest + 4] = normal.x * sign;
        data[dest + 5] = normal.y * sign;
        data[dest + 6] = normal.z * sign;
        data[dest + 7] = uv[coord + 1] * scale.w + scale.y;
      }
    }
    if (materials[offset + 4] + materials[offset + 5] + materials[offset + 6] > 0) {
      const a = points[mesh.indices[i]];
      const b = points[mesh.indices[i + 1]];
      const c = points[mesh.indices[i + 2]];

      addEmitter(emitters, a, mirrored ? c : b, mirrored ? b : c, materials, offset);
    }
  }
}

function createSurface (receiver: MeshSource, mesh: MeshData): Placement {
  const points: math.Vector3[] = [];
  const ranges: DrawRange[] = [];
  const indexed = mesh.source.getIndexData().length > 0;
  const groups = materialGroups(mesh.indices, receiver.materialIds.length > 1 ? receiver.subMeshes : [], indexed);

  for (let i = 0; i < mesh.positions.length; i += 3) {
    const p = new math.Vector3(mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]);

    points.push(receiver.world.transformPoint(p, p));
  }
  if (receiver.materialIds.length > 1) {
    for (let i = 0; i < mesh.source.subMeshes.length; i++) {
      const sub = mesh.source.subMeshes[i];
      const first = indexed ? sub.offset / mesh.indices.BYTES_PER_ELEMENT : sub.offset;
      const count = indexed ? sub.indexCount ?? mesh.indices.length - first : sub.vertexCount;

      ranges.push({ first, count });
    }
  } else {
    ranges.push({ first: 0, count: mesh.indices.length });
  }

  return { receiver, mesh, points, groups, ranges };
}

function sameSubMeshes (a: spec.SubMesh[], b: spec.SubMesh[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i++) {
    if (a[i].offset !== b[i].offset || a[i].indexCount !== b[i].indexCount || a[i].vertexCount !== b[i].vertexCount) {
      return false;
    }
  }

  return true;
}

function sameValues (a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      return false;
    }
  }

  return true;
}

// The dot products of the three world axes preserve lengths and angles under
// rigid motion, and detect shear from rotating under a non-uniformly scaled parent.
function sameShape (a: math.Matrix4, b: math.Matrix4): boolean {
  const x = a.elements;
  const y = b.elements;

  function dot (m: number[], i: number, j: number): number {
    return m[i] * m[j] + m[i + 1] * m[j + 1] + m[i + 2] * m[j + 2];
  }

  for (let i = 0; i < 12; i += 4) {
    for (let j = i; j < 12; j += 4) {
      const delta = dot(x, i, j) - dot(y, i, j);

      if (delta * delta > 1e-12 * dot(x, i, i) * dot(x, j, j)) {
        return false;
      }
    }
  }

  return true;
}

interface AtlasOptions {
  resolution: number,
  texelScale: number,
  layerLimit: number,
  sourceGeometries?: ReadonlyMap<MeshComponent, Geometry>,
  signal?: AbortSignal,
  onUnwrap (completed: number): void,
}

export async function buildAtlas (scene: BakeScene, options: AtlasOptions, previous?: Atlas): Promise<Atlas> {
  const { resolution, layerLimit, sourceGeometries, signal, onUnwrap } = options;
  const sources: MeshSource[] = [];
  const lookup = new Map<Material, number>();
  const materials: number[] = [];
  const paths = new Set<string>();
  const receiverCount = scene.receivers.length;
  let reuseLayout = previous?.resolution === resolution
    && previous.meshes.length === receiverCount && previous.pages.length <= layerLimit;
  let unchanged = previous?.sources.length === receiverCount + scene.occluders.length;

  for (const { component, world } of [...scene.receivers, ...scene.occluders]) {
    const geometry = sourceGeometries?.get(component) ?? component.geometry;

    if (!geometry) {
      throw new Error('Missing geometry for ' + component.item.name);
    }
    if (geometry.mode !== glContext.TRIANGLES) {
      throw new Error(`Geometry ${geometry.name} needs triangles.`);
    }
    const materialIds: number[] = [];

    for (const material of component.materials) {
      let id = lookup.get(material);

      if (id === undefined) {
        id = materials.length / 8;
        lookup.set(material, id);
        addMaterial(materials, material);
      }
      materialIds.push(id);
    }

    const texelSize = component.lightmapTexelSize;
    const texelScale = options.texelScale * component.lightmapTexelScale;
    const old = previous?.sources[sources.length];
    const sameMesh = old && old.component === component && old.geometry === geometry
      && old.texelSize === texelSize && old.texelScale === texelScale
      && old.materialIds.length === materialIds.length && sameSubMeshes(old.subMeshes, geometry.subMeshes);
    const sameTransform = sameMesh && sameValues(old.world.elements, world.elements);
    let path: string | undefined;

    if (sources.length < receiverCount) {
      path = lightmapPath(scene.owner, component.item);
      if (!Number.isFinite(texelScale) || texelScale <= 0) {
        throw new Error('Lightmap Texel Scale must be a positive number for ' + path);
      }
      if (paths.has(path)) {
        throw new Error('Ambiguous lightmap path "' + path + '". Give sibling meshes unique names.');
      }
      paths.add(path);
      reuseLayout = reuseLayout && !!sameMesh && (sameTransform || sameShape(world, old.world));
    }
    if (sameTransform && old.path === path && sameValues(old.materialIds, materialIds)) {
      sources.push(old);
    } else {
      const subMeshes: spec.SubMesh[] = [];

      for (const subMesh of geometry.subMeshes) {
        subMeshes.push({ ...subMesh });
      }
      sources.push({ component, geometry, world: world.clone(), subMeshes, materialIds, path, texelSize, texelScale });
      unchanged = false;
    }
  }

  const materialData = new Float32Array(materials);

  if (previous && reuseLayout && unchanged && sameValues(previous.materials, materialData)) {
    return previous;
  }

  const inputs = new Map<Geometry, MeshData>();
  const placements: Placement[] = [];
  let count = 0;
  let sliceStart = performance.now();

  // Reading attributes and remapping the unwrapped vertices both run on the editor thread.
  async function yieldIfBusy (): Promise<void> {
    if (performance.now() - sliceStart >= 8) {
      await nextBakeFrame(signal);
      sliceStart = performance.now();
    }
  }

  for (const source of sources) {
    const mesh = inputs.get(source.geometry) ?? readMesh(source.geometry);

    inputs.set(source.geometry, mesh);
    placements.push(createSurface(source, mesh));
    count += mesh.indices.length;
    await yieldIfBusy();
  }

  const tasks = [];
  const names: string[] = [];
  let completed = 0;

  if (!reuseLayout) {
    for (let i = 0; i < receiverCount; i++) {
      const { mesh, groups, receiver } = placements[i];

      names.push(receiver.path!);
      tasks.push(unwrap(mesh, groups, receiver.world, receiver.texelSize).then(result => {
        signal?.throwIfAborted();
        onUnwrap(++completed);

        return result;
      }));
    }
  }
  const outputs = await Promise.all(tasks);
  const sizes: Size[] = [];

  sliceStart = performance.now();
  // Preserve the cached UVs and size hints when only the bake density changes.
  for (let i = 0; i < outputs.length; i++) {
    const scale = sources[i].texelScale;

    sizes.push({
      width: Math.max(1, Math.floor(outputs[i].width * scale)),
      height: Math.max(1, Math.floor(outputs[i].height * scale)),
    });
  }
  const layout = reuseLayout ? previous!.layout : packMeshes(sizes, names, resolution, layerLimit);
  const meshes: BakedMesh[] = [];
  const buckets: number[][] = [];
  let vertexCount = 0;

  for (let i = 0; i < layout.pages; i++) {
    buckets.push([]);
  }
  for (let i = 0; i < receiverCount; i++) {
    const { mesh, receiver } = placements[i];
    const geometry = reuseLayout ? previous!.meshes[i].geometry : writeMesh(mesh, outputs[i]);
    const user = { path: receiver.path!, ...layout.placements[i] };

    meshes.push({ component: receiver.component, geometry, user });
    buckets[user.sliceIndex].push(i);
    vertexCount += geometry.attributes[VertexElementType.TexCoord1].data.length / 2;
    await yieldIfBusy();
  }
  const chartIds = reuseLayout ? previous!.chartIds : new Float32Array(vertexCount);

  for (let i = receiverCount; i < placements.length; i++) {
    vertexCount += placements[i].points.length;
  }
  const atlas: Atlas = {
    resolution, layout, sources, meshes, pages: [], chartIds,
    vertices: new Float32Array(vertexCount * 8), indices: new Uint32Array(count), indexCount: 0,
    materialIndices: new Uint32Array(count / 3), sliceIndices: new Uint32Array(count / 3),
    materials: materialData, emitters: new Float32Array(),
  };
  const emitters: number[] = [];
  let first = 0;
  let baseVertex = 0;

  // Consecutive ranges let each page rasterize and stitch only its own meshes.
  // Ray tracing still uses one index buffer including all pages and occluders.
  for (const bucket of buckets) {
    const firstVertex = baseVertex;
    const firstIndex = first;
    const ranges: SurfaceRange[] = [];

    for (const i of bucket) {
      const surface = placements[i];

      writeSurface(atlas, surface, first, baseVertex, materials, emitters, meshes[i]);
      for (const range of surface.ranges) {
        ranges.push({ first: first + range.first, count: range.count, uvScale: meshes[i].user.uvScale });
      }
      if (!reuseLayout) {
        const ids = outputs[i].chartIds;

        for (let j = 0; j < ids.length; j++) {
          chartIds[baseVertex + j] = ids[j] === 0 ? 0 : baseVertex + ids[j];
        }
      }
      baseVertex += meshes[i].geometry.attributes[VertexElementType.TexCoord1].data.length / 2;
      first += surface.mesh.indices.length;
      await yieldIfBusy();
    }
    atlas.sliceIndices.fill(atlas.pages.length, firstIndex / 3, first / 3);
    atlas.pages.push({ ranges, firstVertex, firstIndex, vertexCount: baseVertex - firstVertex, indexCount: first - firstIndex });
  }
  atlas.indexCount = first;
  for (let i = receiverCount; i < placements.length; i++) {
    const surface = placements[i];

    writeSurface(atlas, surface, first, baseVertex, materials, emitters);
    baseVertex += surface.points.length;
    first += surface.mesh.indices.length;
    await yieldIfBusy();
  }

  let power = 0;

  for (let i = 0; i < emitters.length; i += 16) {
    power += emitters[i + 15];
    emitters[i + 3] = power;
  }
  for (let i = 0; i < emitters.length; i += 16) {
    emitters[i + 3] /= power;
    emitters[i + 15] /= power;
  }
  atlas.emitters = new Float32Array(emitters);

  return atlas;
}
