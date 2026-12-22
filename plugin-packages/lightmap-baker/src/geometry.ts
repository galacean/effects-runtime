import type { Geometry, GeometryProps, IndexData, math, spec, VertexBuffer } from '@galacean/effects';
import { createTypedArray, getBytesPerElement, getGeometryProps, glContext, VertexElementType } from '@galacean/effects';
import { MeshComponent } from '@galacean/effects-plugin-model';
import type { Size } from './packing';
import { unwrap } from './unwrap';

export interface DrawRange {
  first: number,
  count: number,
}

export interface MeshData extends MeshInput {
  source: Geometry,
}

export interface MeshInput {
  positions: Float32Array,
  normals: Float32Array,
  indices: IndexData,
  ranges: DrawRange[],
}

export interface UnwrappedMesh extends Size {
  vertices: Uint32Array,
  indices: Uint32Array,
  indexCounts: number[],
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

interface AttributeStream {
  view: VertexBuffer,
  input: Uint8Array,
  width: number,
  stride: number,
}

function attributeStream (source: Geometry, view: VertexBuffer): AttributeStream {
  const data = source.getAttributeData(view.kind)!;
  const width = view.size * getBytesPerElement(view.type);
  const input = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);

  return { view, input, width, stride: view.byteStride || width };
}

function copyAttribute ({ view, input, width, stride }: AttributeStream, vertices?: Uint32Array): spec.TypedArray {
  const count = vertices ? vertices.length : Math.floor((input.byteLength - view.byteOffset - width) / stride) + 1;
  const result = createTypedArray(view.type, count * view.size);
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

  return copyAttribute(attributeStream(source, view)) as Float32Array;
}

function drawRanges (indices: IndexData, subMeshes: spec.SubMesh[], indexed: boolean): DrawRange[] {
  if (!subMeshes.length) {
    return [{ first: 0, count: indices.length }];
  }
  const ranges: DrawRange[] = [];

  for (const sub of subMeshes) {
    const first = indexed ? sub.offset / indices.BYTES_PER_ELEMENT : sub.offset;
    const count = indexed ? sub.indexCount ?? indices.length - first : sub.vertexCount;

    ranges.push({ first, count });
  }

  return ranges;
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
  const ranges = drawRanges(indices, data.subMeshes, !!props.indices);

  await unwrap({ positions: position.data, normals: normal.data, indices, ranges }, world, texelSize);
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

  return { source, positions, normals, indices, ranges: drawRanges(indices, source.subMeshes, data.length > 0) };
}

export function readBakedMesh (geometry: BakedGeometry): MeshInput {
  const positions = geometry.attributes[VertexElementType.Position].data as Float32Array;
  const normals = geometry.attributes[VertexElementType.Normal].data as Float32Array;
  const indices = geometry.indices.data;

  return { positions, normals, indices, ranges: drawRanges(indices, geometry.subMeshes, true) };
}

// Reindex per surface after unwrapping. The old UV2 can split otherwise identical
// vertices, so compare only the attributes that will be drawn and the new UV2.
function indexVertices (output: UnwrappedMesh, streams: AttributeStream[]) {
  const { vertices, uv, indexCounts } = output;
  const uvBits = new Uint32Array(uv.buffer, uv.byteOffset, uv.length);
  const remap = new Uint32Array(vertices.length);
  const order: number[] = [];
  const vertexCounts: number[] = [];
  const indices = new Uint32Array(output.indices.length);
  const fnvPrime = 0x01000193;

  function hash (vertex: number): number {
    let value = Math.imul(uvBits[vertex * 2], fnvPrime) ^ uvBits[vertex * 2 + 1];

    for (const { input, view, width, stride } of streams) {
      const start = view.byteOffset + vertices[vertex] * stride;

      for (let i = start; i < start + width; i++) {
        value = Math.imul(value ^ input[i], fnvPrime);
      }
    }

    return value;
  }

  function equal (a: number, b: number): boolean {
    if (uvBits[a * 2] !== uvBits[b * 2] || uvBits[a * 2 + 1] !== uvBits[b * 2 + 1]) {
      return false;
    }
    for (const { input, view, width, stride } of streams) {
      const x = view.byteOffset + vertices[a] * stride;
      const y = view.byteOffset + vertices[b] * stride;

      for (let i = 0; i < width; i++) {
        if (input[x + i] !== input[y + i]) {
          return false;
        }
      }
    }

    return true;
  }

  let corner = 0;

  for (const count of indexCounts) {
    const lookup = new Map<number, number>();
    const base = order.length;
    const end = corner + count;

    for (; corner < end; corner++) {
      const vertex = output.indices[corner];

      // Store one-based IDs so a vertex from a previous surface is never reused.
      if (remap[vertex] <= base) {
        let key = hash(vertex);
        let index = lookup.get(key);

        while (index !== undefined && !equal(vertex, order[index])) {
          index = lookup.get(++key);
        }
        if (index === undefined) {
          index = order.length;
          lookup.set(key, index);
          order.push(vertex);
        }
        remap[vertex] = index + 1;
      }
      indices[corner] = remap[vertex] - 1;
    }
    vertexCounts.push(order.length - base);
  }

  return { order, vertexCounts, indices: order.length > 65535 ? indices : new Uint16Array(indices) };
}

export function writeMesh (mesh: MeshData, output: UnwrappedMesh) {
  const { source } = mesh;
  const buffers = source.getVertexBuffers();
  const streams: AttributeStream[] = [];

  for (const name in buffers) {
    if ((name as VertexElementType) !== VertexElementType.TexCoord1) {
      streams.push(attributeStream(source, buffers[name]));
    }
  }
  const { order, vertexCounts, indices } = indexVertices(output, streams);
  const vertexCount = order.length;
  const vertices = new Uint32Array(vertexCount);
  const uv = new Float32Array(vertexCount * 2);
  const chartIds = new Uint32Array(vertexCount);

  for (let i = 0; i < vertexCount; i++) {
    const vertex = order[i];

    vertices[i] = output.vertices[vertex];
    uv[i * 2] = output.uv[vertex * 2];
    uv[i * 2 + 1] = output.uv[vertex * 2 + 1];
    chartIds[i] = output.chartIds[vertex];
  }

  const attributes: Record<string, BakedAttribute> = {};

  for (const stream of streams) {
    const { view } = stream;

    attributes[view.kind] = {
      size: view.size, type: view.type as spec.BufferType, normalize: view.normalized, data: copyAttribute(stream, vertices),
    };
  }
  attributes[VertexElementType.TexCoord1] = { size: 2, data: uv };
  const subMeshes: spec.SubMesh[] = [];
  let offset = 0;

  for (let i = 0; i < source.subMeshes.length; i++) {
    const indexCount = output.indexCounts[i];

    subMeshes.push({ offset, indexCount, vertexCount: vertexCounts[i] });
    offset += indexCount * indices.BYTES_PER_ELEMENT;
  }

  const geometry: BakedGeometry = { name: source.name, attributes, indices: { data: indices }, drawCount: indices.length, subMeshes };

  return { geometry, chartIds };
}
