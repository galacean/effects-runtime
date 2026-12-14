import type { Geometry, GeometryProps, IndexData, spec, VertexBuffer } from '@galacean/effects';
import { createTypedArray, getBytesPerElement, glContext, VertexElementType } from '@galacean/effects';

export interface MeshData {
  source: Geometry,
  positions: Float32Array,
  normals: Float32Array,
  indices: IndexData,
}

export interface UnwrappedMesh {
  vertices: number[],
  indices: Uint32Array,
  uv: Float32Array,
}

interface BakedAttribute extends spec.AttributeWithData {
  data: spec.TypedArray,
}

export interface BakedGeometry extends GeometryProps {
  attributes: Record<string, BakedAttribute>,
  indices: { data: IndexData },
  subMeshes: spec.SubMesh[],
}

function copyAttribute (source: Geometry, view: VertexBuffer, vertices?: number[]): spec.TypedArray {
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

export function readMesh (source: Geometry): MeshData {
  if (source.mode !== glContext.TRIANGLES) {
    throw new Error(`Geometry ${source.name} needs triangles.`);
  }
  const positions = readFloat3(source, VertexElementType.Position);
  const normals = readFloat3(source, VertexElementType.Normal);
  let indices = source.getIndexData();

  if (!indices.length) {
    indices = new Uint32Array(positions.length / 3);
    for (let i = 0; i < indices.length; i++) {
      indices[i] = i;
    }
  }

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
