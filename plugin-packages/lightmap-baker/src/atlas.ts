import type { Geometry, Material, VFXItem } from '@galacean/effects';
import { glContext, math, spec, VertexElementType } from '@galacean/effects';
import type { LightmapUserData, MeshComponent } from '@galacean/effects-plugin-model';
import type { BakeScene, Receiver } from './scene';
import type { BVHInput } from './bvh';
import { nextBakeFrame } from './batches';
import { lightmapPath } from './scene';
import type { BakedGeometry, DrawRange, MeshData, MeshInput } from './geometry';
import { readBakedMesh, readMesh, writeMesh } from './geometry';
import { unwrap } from './unwrap';
import { type Layout, packMeshes, type Size } from './packing';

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
  atlas: Atlas, receiver: MeshSource, mesh: MeshInput, first: number, baseVertex: number, materials: number[], emitters: number[],
  baked?: BakedMesh,
): number {
  const { positions, normals, indices, ranges } = mesh;
  const mirrored = receiver.world.determinant() < 0;
  const matrix = receiver.world.clone().invert().transpose();
  const normal = new math.Vector3();
  const data = atlas.vertices;
  const uv = baked?.geometry.attributes[VertexElementType.TexCoord1].data;
  const scale = baked?.user.uvScale;
  const points: math.Vector3[] = [];

  for (let i = 0; i < positions.length; i += 3) {
    const p = new math.Vector3(positions[i], positions[i + 1], positions[i + 2]);

    points.push(receiver.world.transformPoint(p, p));
  }
  for (let group = 0; group < ranges.length; group++) {
    const range = ranges[group];
    const id = receiver.materialIds[receiver.materialIds.length === 1 ? 0 : group];
    const offset = id * 8;
    const sign = (materials[offset + 3] as Side) === Side.Back ? -1 : 1;

    for (let i = range.first; i < range.first + range.count; i += 3) {
      atlas.materialIndices[first / 3] = id;
      for (let j = 0; j < 3; j++) {
        const vertex = indices[i + (mirrored && j > 0 ? 3 - j : j)];
        const point = points[vertex];
        const index = baseVertex + vertex;
        const dest = index * 8;

        atlas.indices[first + j] = index;
        data[dest] = point.x;
        data[dest + 1] = point.y;
        data[dest + 2] = point.z;
        if (uv && scale) {
          const coord = vertex * 2;

          normal.set(normals[vertex * 3], normals[vertex * 3 + 1], normals[vertex * 3 + 2]);
          matrix.transformNormal(normal, normal).normalize();
          data[dest + 3] = uv[coord] * scale.z + scale.x;
          data[dest + 4] = normal.x * sign;
          data[dest + 5] = normal.y * sign;
          data[dest + 6] = normal.z * sign;
          data[dest + 7] = uv[coord + 1] * scale.w + scale.y;
        }
      }
      if (materials[offset + 4] + materials[offset + 5] + materials[offset + 6] > 0) {
        const a = points[indices[i]];
        const b = points[indices[i + 1]];
        const c = points[indices[i + 2]];

        addEmitter(emitters, a, mirrored ? c : b, mirrored ? b : c, materials, offset);
      }
      first += 3;
    }
  }

  return first;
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
  const receiverItems = new Set<VFXItem>();
  const duplicateNames = new Map<VFXItem, Set<string>>();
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
      path = lightmapPath(scene.owner, component.item, duplicateNames);
      if (!Number.isFinite(texelScale) || texelScale <= 0) {
        throw new Error('Lightmap Texel Scale must be a positive number for ' + path);
      }
      if (receiverItems.has(component.item)) {
        throw new Error('Multiple lightmap receivers on the same item "' + path + '".');
      }
      receiverItems.add(component.item);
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

  const meshCache = new Map<Geometry, MeshData>();
  const inputs: MeshData[] = [];
  let sliceStart = performance.now();

  // Reading attributes and remapping the unwrapped vertices both run on the editor thread.
  async function yieldIfBusy (): Promise<void> {
    if (performance.now() - sliceStart >= 8) {
      await nextBakeFrame(signal);
      sliceStart = performance.now();
    }
  }

  for (const source of sources) {
    const mesh = meshCache.get(source.geometry) ?? readMesh(source.geometry);

    meshCache.set(source.geometry, mesh);
    inputs.push(mesh);
    await yieldIfBusy();
  }

  const tasks = [];
  const names: string[] = [];
  let completed = 0;

  if (!reuseLayout) {
    for (let i = 0; i < receiverCount; i++) {
      const receiver = sources[i];

      names.push(receiver.path!);
      tasks.push(unwrap(inputs[i], receiver.world, receiver.texelSize).then(result => {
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
  const surfaces: MeshInput[] = [];
  const meshCharts: Uint32Array[] = [];
  let vertexCount = 0;
  let count = 0;

  for (let i = 0; i < layout.pages; i++) {
    buckets.push([]);
  }
  for (let i = 0; i < receiverCount; i++) {
    const receiver = sources[i];
    let geometry: BakedGeometry;

    if (reuseLayout) {
      geometry = previous!.meshes[i].geometry;
    } else {
      const result = writeMesh(inputs[i], outputs[i]);

      geometry = result.geometry;
      meshCharts.push(result.chartIds);
    }
    const surface = readBakedMesh(geometry);
    const user = { path: receiver.path!, ...layout.placements[i] };

    meshes.push({ component: receiver.component, geometry, user });
    surfaces.push(surface);
    buckets[user.sliceIndex].push(i);
    vertexCount += surface.positions.length / 3;
    count += surface.indices.length;
    await yieldIfBusy();
  }
  const chartIds = reuseLayout ? previous!.chartIds : new Float32Array(vertexCount);

  for (let i = receiverCount; i < inputs.length; i++) {
    const mesh = inputs[i];

    vertexCount += mesh.positions.length / 3;
    for (const range of mesh.ranges) {
      count += range.count;
    }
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
      const surface = surfaces[i];

      for (const range of surface.ranges) {
        if (range.count) {
          ranges.push({ first: first + range.first, count: range.count, uvScale: meshes[i].user.uvScale });
        }
      }
      if (!reuseLayout) {
        const ids = meshCharts[i];

        for (let j = 0; j < ids.length; j++) {
          chartIds[baseVertex + j] = ids[j] === 0 ? 0 : baseVertex + ids[j];
        }
      }
      first = writeSurface(atlas, sources[i], surface, first, baseVertex, materials, emitters, meshes[i]);
      baseVertex += surface.positions.length / 3;
      await yieldIfBusy();
    }
    atlas.sliceIndices.fill(atlas.pages.length, firstIndex / 3, first / 3);
    atlas.pages.push({ ranges, firstVertex, firstIndex, vertexCount: baseVertex - firstVertex, indexCount: first - firstIndex });
  }
  atlas.indexCount = first;
  for (let i = receiverCount; i < inputs.length; i++) {
    const mesh = inputs[i];

    first = writeSurface(atlas, sources[i], mesh, first, baseVertex, materials, emitters);
    baseVertex += mesh.positions.length / 3;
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
