import type { Geometry, GeometryProps, IndexData, math, spec, VertexBuffer } from '@galacean/effects';
import { createTypedArray, getBytesPerElement, getGeometryProps, glContext, VertexElementType } from '@galacean/effects';
import { MeshComponent } from '@galacean/effects-plugin-model';
import type { Size } from './packing';
import { materialGroups, unwrap } from './unwrap';

export interface MeshData extends MeshInput {
  source: Geometry,
}

export interface MeshInput {
  positions: Float32Array,
  normals: Float32Array,
  indices: IndexData,
}

export interface UnwrappedMesh extends Size {
  vertices: Uint32Array,
  indices: Uint32Array,
  uv: Float32Array,
  chartIds: Uint32Array,
}

interface BakedAttribute extends spec.AttributeWithData {
  data: spec.TypedArray,
}

export interface BakedGeometry extends GeometryProps {
  attributes: Record<string, BakedAttribute>,
  indices: { data: IndexData },
  subMeshes: spec.SubMesh[],
}

function copyAttribute (source: Geometry, view: VertexBuffer, vertices?: Uint32Array): spec.TypedArray {
  const data = source.getAttributeData(view.kind)!;
  const bytes = getBytesPerElement(view.type);
  const width = view.size * bytes;
  const stride = view.byteStride || width;
  const count = vertices ? vertices.length : Math.floor((data.byteLength - view.byteOffset - width) / stride) + 1;
  const result = createTypedArray(view.type, count * view.size);
  const input = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  const output = new Uint8Array(result.buffer);

  for (let i = 0; i < count; i++) {
    const from = view.byteOffset + (vertices ? vertices[i] : i) * stride;

    for (let j = 0; j < width; j++) {
      output[i * width + j] = input[from + j];
    }
  }

  return result;
}

function readFloat3 (source: Geometry, kind: VertexElementType): Float32Array {
  const view = source.getVertexBuffer(kind);

  if (!view || view.type !== glContext.FLOAT || view.size !== 3) {
    throw new Error(`Geometry ${source.name} needs a float3 ${kind} attribute.`);
  }
  const data = source.getAttributeData(kind);

  if (data instanceof Float32Array && !view.byteOffset && view.byteStride === 12) {
    return data;
  }

  return copyAttribute(source, view) as Float32Array;
}

/** Prime the same unwrap cache used by a later scene bake, before the model is instantiated. */
export async function prepareLightmapUVs (data: spec.GeometryData, world: math.Matrix4, texelSize = MeshComponent.defaultLightmapTexelSize): Promise<void> {
  const props = getGeometryProps(data);
  const position = props?.attributes[VertexElementType.Position];
  const normal = props?.attributes[VertexElementType.Normal];

  if (!position || !normal || !('data' in position) || !('data' in normal)
    || !(position.data instanceof Float32Array) || !(normal.data instanceof Float32Array)) {
    return;
  }
  const indices = props.indices?.data ?? sequentialIndices(position.data.length / 3);
  const groups = materialGroups(indices, data.subMeshes, !!props.indices);

  await unwrap({ positions: position.data, normals: normal.data, indices }, groups, world, texelSize);
}

function sequentialIndices (count: number): Uint32Array {
  const indices = new Uint32Array(count);

  for (let i = 0; i < count; i++) {
    indices[i] = i;
  }

  return indices;
}

export function readMesh (source: Geometry): MeshData {
  const positions = readFloat3(source, VertexElementType.Position);
  const normals = readFloat3(source, VertexElementType.Normal);
  const data = source.getIndexData();
  const indices = data.length ? data : sequentialIndices(positions.length / 3);

  return { source, positions, normals, indices };
}

// Chart seams can split vertices. Remap every attribute without mutating shared geometry.
export function writeMesh (mesh: MeshData, output: UnwrappedMesh): BakedGeometry {
  const { source } = mesh;
  const { vertices, uv } = output;
  const vertexCount = vertices.length;
  const attributes: Record<string, BakedAttribute> = {};

  const buffers = source.getVertexBuffers();

  for (const name in buffers) {
    const view = buffers[name];

    if ((name as VertexElementType) !== VertexElementType.TexCoord1) {
      attributes[name] = {
        size: view.size, type: view.type as spec.BufferType, normalize: view.normalized, data: copyAttribute(source, view, vertices),
      };
    }
  }
  attributes[VertexElementType.TexCoord1] = { size: 2, data: uv };
  const indices = vertexCount > 65535 ? output.indices : new Uint16Array(output.indices);
  const subMeshes: spec.SubMesh[] = [];
  const indexed = source.getIndexData().length > 0;

  for (const sub of source.subMeshes) {
    const first = indexed ? sub.offset / mesh.indices.BYTES_PER_ELEMENT : sub.offset;

    subMeshes.push({
      offset: first * indices.BYTES_PER_ELEMENT,
      indexCount: indexed ? sub.indexCount : sub.vertexCount,
      vertexCount,
    });
  }

  return { name: source.name, attributes, indices: { data: indices }, drawCount: indices.length, subMeshes };
}
