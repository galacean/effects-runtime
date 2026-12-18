import type { RenderingDevice } from '../rendering-device';
import * as spec from '@galacean/effects-specification';
import { Box3 } from '@galacean/effects-math/es/core/box3';
import { Vector3 } from '@galacean/effects-math/es/core/vector3';
import { Asset } from '../asset';
import { effectsClass } from '../decorators';
import type { Engine } from '../engine';
import type { GPUBuffer, GPUBufferOptions, IndexData, IndicesArray } from './gpu-buffer';
import {
  BufferDataType, BufferUsage, createTypedArray, getBytesPerElement, getDataType,
} from './gpu-buffer';
import type { VertexBuffer } from './vertex-buffer';
import { VertexElementType } from './vertex-element-type';
import type { ShaderVariant } from './shader';

export type GeometryDrawMode = number;

export type Attribute =
  | spec.AttributeWithData
  | spec.AttributeWithDataPointer
  | spec.AttributeWithType
  | spec.AttributeWithDataSource
  ;

export interface GeometryProps {
  name?: string,
  attributes: Record<string, Attribute>,
  indices?: { data: IndexData },
  mode?: GeometryDrawMode,
  drawCount?: number,
  drawStart?: number,
  instanceCount?: number,
  /**
   * 顶点和索引缓冲区的使用方式，默认使用静态缓冲区。
   */
  bufferUsage?: number,
  /**
   * 为初始空缓冲区预留的最大顶点数量。
   */
  maxVertex?: number,
}

export interface SkinProps {
  boneNames?: string[],
  rootBoneName?: string,
  inverseBindMatrices?: number[],
}

interface GeometryBufferData {
  data: spec.TypedArray,
  options: GPUBufferOptions,
}

let geometryId = 1;

type VertexArrayObject = object;

interface VertexArrayObjectDevice {
  recordVertexArrayObject: (
    vertexBuffers: Readonly<Record<string, VertexBuffer>>,
    indexBuffer: GPUBuffer | null,
    shader: ShaderVariant,
  ) => VertexArrayObject | undefined,
  bindVertexArrayObject: (
    vertexArrayObject: VertexArrayObject,
    indexBuffer: GPUBuffer | null,
  ) => void,
  releaseVertexArrayObject: (vertexArrayObject: VertexArrayObject) => void,
}

/**
 * 几何数据、属性布局和绘制范围的后端无关实现。
 */
@effectsClass(spec.DataType.Geometry)
export class Geometry extends Asset {
  static create = (engine: Engine, props?: GeometryProps): Geometry => new Geometry(engine, props);

  name = '';
  subMeshes: spec.SubMesh[] = [];
  /** @hidden */
  mode: GeometryDrawMode = 4;
  /** @hidden */
  instanceCount = 0;

  private vertexBuffers: Readonly<Record<string, VertexBuffer>> = {};
  private readonly ownedBuffers = new Set<GPUBuffer>();
  private readonly bufferData = new Map<GPUBuffer, GeometryBufferData>();
  private indices: IndexData = new Uint16Array(0);
  private _indexVersion = 0;
  private drawCount = 0;
  private drawStart = 0;
  private skin: SkinProps = {};
  private indexBuffer?: GPUBuffer;
  private disposed = false;
  private initialized = false;
  private options?: GeometryProps;
  private bufferUsage = BufferUsage.Static;
  private vertexArrayObjects?: Record<string, VertexArrayObject>;

  /** @hidden */
  constructor (engine: Engine, props?: GeometryProps) {
    super(engine);
    if (supportsVertexArrayObjects(engine.displayServer.renderingDevice)) {
      this.vertexArrayObjects = {};
    }
    if (props) {
      this.processProps(props);
    }
  }

  /** @hidden */
  isDisposed (): boolean {
    return this.disposed;
  }

  /**
   * @internal
   */
  get isInitialized (): boolean {
    return this.initialized;
  }

  /**
   * @internal
   */
  getOptions (): GeometryProps | undefined {
    return this.options ? { ...this.options } : undefined;
  }

  /** @hidden */
  getVertexBuffer (kind: string): VertexBuffer | undefined {
    return this.vertexBuffers[kind];
  }

  /** @hidden */
  getVertexBuffers (): Readonly<Record<string, VertexBuffer>> {
    return this.vertexBuffers;
  }

  /**
   * Bind one attribute view by kind. External buffers are borrowed by default.
   * @hidden
   */
  setVerticesBuffer (
    view: VertexBuffer,
    disposeExistingBuffer = true,
    takeBufferOwnership = false,
  ): void {
    const previous = this.vertexBuffers[view.kind];

    this.disposeVertexArrayObjects();
    this.vertexBuffers = { ...this.vertexBuffers, [view.kind]: view };
    if (takeBufferOwnership) {
      this.ownedBuffers.add(view.buffer);
    }
    if (previous && disposeExistingBuffer) {
      this.releaseUnusedBuffer(previous.buffer);
    }
  }

  /**
   * Creates or replaces an attribute's owned buffer and vertex format.
   * Retains its CPU data for queries and rebuilding.
   * @hidden
   */
  setVerticesData (
    kind: string,
    data: spec.TypedArray,
    attribute: Omit<spec.AttributeWithData, 'data'>,
    usage = this.bufferUsage,
  ): void {
    const type = attribute.type ?? getDataType(data);
    const byteStride = attribute.stride || attribute.size * getBytesPerElement(type);
    const divisor = attribute.instanceDivisor ?? 0;
    const buffer = this.createOwnedBuffer(data, {
      usage, type, byteStride, instanceDivisor: divisor, label: kind,
    });

    this.setVerticesBuffer({
      kind, buffer, type, size: attribute.size, byteStride,
      byteOffset: attribute.offset ?? 0,
      normalized: attribute.normalize ?? false,
      divisor,
    });
  }

  getAttributeData (name: string): spec.TypedArray | undefined {
    const buffer = this.getVertexBuffer(name)?.buffer;

    return buffer ? this.bufferData.get(buffer)?.data : undefined;
  }

  /** 由绘制范围内的顶点计算几何体的局部边界。 */
  getBoundingBox (out = new Box3()): Box3 {
    out.makeEmpty();
    const position = this.getVertexBuffer(VertexElementType.Position);
    const data = this.getAttributeData(VertexElementType.Position);

    if (!position || !data) { return out; }
    const bytes = getBytesPerElement(position.type);
    const stride = position.byteStride || position.size * bytes;

    if (!bytes || !stride || !position.size) { return out; }
    const vertexCount = 1 + Math.floor((data.byteLength - position.byteOffset - position.size * bytes) / stride);
    const read = vertexValueReader(new DataView(data.buffer, data.byteOffset, data.byteLength), position);
    const indexed = this.indices.length > 0;
    const point = new Vector3();
    const expandRange = (offset: number, count: number) => {
      // Indexed draw offsets are bytes. Non-indexed draw offsets are vertex numbers.
      const start = indexed ? offset / this.indices.BYTES_PER_ELEMENT : offset;
      const end = Math.min(start + count, indexed ? this.indices.length : vertexCount);

      for (let i = start; i < end; i++) {
        const vertex = indexed ? this.indices[i] : i;

        if (vertex < 0 || vertex >= vertexCount) { continue; }
        const at = position.byteOffset + vertex * stride;

        point.set(
          read(at),
          position.size > 1 ? read(at + bytes) : 0,
          position.size > 2 ? read(at + 2 * bytes) : 0,
        );
        out.expandByPoint(point);
      }
    };

    if (this.subMeshes.length) {
      for (const subMesh of this.subMeshes) {
        expandRange(subMesh.offset, indexed ? subMesh.indexCount ?? 0 : subMesh.vertexCount);
      }
    } else {
      expandRange(this.drawStart, this.drawCount);
    }

    return out;
  }

  /** Updates an existing dynamic buffer, preserving its vertex format and capacity. */
  setAttributeData (name: string, data: spec.TypedArray): void {
    const buffer = this.getVertexBuffer(name)?.buffer;
    const source = buffer && this.bufferData.get(buffer);

    if (!buffer || source?.options.usage === BufferUsage.Static) {
      return;
    }
    this.engine.displayServer.renderingDevice.updateDynamicVertexBuffer(buffer, data);
    if (source) {
      if (source.data.byteLength === data.byteLength) {
        source.data = data;
      } else {
        new Uint8Array(source.data.buffer, source.data.byteOffset, source.data.byteLength)
          .set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
      }
    }
    this.disposeVertexArrayObjects();
  }

  /** Offset retains the existing API's Float32 element units. */
  setAttributeSubData (name: string, offset: number, data: spec.TypedArray): void {
    const buffer = this.getVertexBuffer(name)?.buffer;
    const source = buffer && this.bufferData.get(buffer);

    if (!buffer || source?.options.usage === BufferUsage.Static) {
      return;
    }
    const byteOffset = offset * Float32Array.BYTES_PER_ELEMENT;

    this.engine.displayServer.renderingDevice.updateDynamicVertexBuffer(buffer, data, byteOffset);
    if (source) {
      new Uint8Array(source.data.buffer, source.data.byteOffset, source.data.byteLength)
        .set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), byteOffset);
    }
    this.disposeVertexArrayObjects();
  }

  getAttributeStride (name: string): number {
    return this.getVertexBuffer(name)?.byteStride ?? 0;
  }

  getAttributeNames (): string[] {
    return Object.keys(this.vertexBuffers);
  }

  /** @hidden */
  getIndexBuffer (): GPUBuffer | undefined {
    return this.indexBuffer;
  }

  getIndexData (): IndexData {
    return this.indices;
  }

  /** @hidden Changes on full and in-place index updates so derived geometry can be reused. */
  get indexVersion (): number {
    return this._indexVersion;
  }

  setIndexData (data: IndicesArray): void {
    if (!isIndexData(data)) {
      throw new TypeError('Index data must use a supported integer array.');
    }

    this.indices = Array.isArray(data)
      ? shouldUse32Bits(data) ? new Uint32Array(data) : new Uint16Array(data)
      : data;
    this._indexVersion++;
    this.releaseIndexBuffer();
    this.disposeVertexArrayObjects();
    if (this.initialized) {
      this.createIndexBuffer();
    }
  }

  setIndexSubData (offset: number, data: IndicesArray): void {
    const indices = this.indices;

    if (offset < 0 || offset + data.length > indices.length) {
      throw new RangeError(`Buffer '${this.name}##index' update is out of range.`);
    }
    indices.set(data, offset);
    this._indexVersion++;
    if (this.indexBuffer) {
      const updatedData = indices.slice(offset, offset + data.length) as IndicesArray;

      this.engine.displayServer.renderingDevice.updateDynamicIndexBuffer(
        this.indexBuffer,
        updatedData,
        offset * (this.indexBuffer.is32Bits ? Uint32Array.BYTES_PER_ELEMENT : Uint16Array.BYTES_PER_ELEMENT),
      );
      this.disposeVertexArrayObjects();
    }
  }

  setDrawStart (start: number): void {
    this.drawStart = start;
  }

  getDrawStart (): number {
    return this.drawStart;
  }

  setDrawCount (count: number): void {
    this.drawCount = count;
  }

  getDrawCount (): number {
    return this.drawCount;
  }

  getSkinProps (): SkinProps {
    return this.skin;
  }

  /** @hidden */
  bind (shader: ShaderVariant): void {
    const vertexArrayObjects = this.vertexArrayObjects;
    const device = this.engine.displayServer.renderingDevice;

    if (!vertexArrayObjects || !supportsVertexArrayObjects(device)) {
      device.bindBuffers(this.vertexBuffers, this.indexBuffer ?? null, shader);

      return;
    }
    let vertexArrayObject: VertexArrayObject | undefined = vertexArrayObjects[shader.key];

    if (!vertexArrayObject) {
      vertexArrayObject = device.recordVertexArrayObject(
        this.vertexBuffers,
        this.indexBuffer ?? null,
        shader,
      );
      if (vertexArrayObject) {
        vertexArrayObjects[shader.key] = vertexArrayObject;
      }
    }
    if (vertexArrayObject) {
      device.bindVertexArrayObject(vertexArrayObject, this.indexBuffer ?? null);
    } else {
      device.bindBuffers(this.vertexBuffers, this.indexBuffer ?? null, shader);
    }
  }

  private releaseVertexArrayObject (key: string): void {
    const vertexArrayObjects = this.vertexArrayObjects;

    if (!vertexArrayObjects) {
      return;
    }
    const vertexArrayObject = vertexArrayObjects[key];

    if (vertexArrayObject && hasVertexArrayObjectMethods(this.engine.displayServer.renderingDevice)) {
      this.engine.displayServer.renderingDevice.releaseVertexArrayObject(vertexArrayObject);
    }
    delete vertexArrayObjects[key];
  }

  initialize (): void {
    if (this.initialized || this.disposed) {
      return;
    }
    this.createIndexBuffer();
    this.engine.effectsObjectServer.addGeometry(this);
    this.initialized = true;
    this.options = undefined;
  }

  flush (): void {
    if (this.disposed) {
      return;
    }
    this.initialize();
  }

  /** @hidden */
  restore (): void {
    if (!this.initialized || this.disposed) {
      return;
    }
    if (this.vertexArrayObjects) {
      this.vertexArrayObjects = {};
    }
    for (const [buffer, source] of this.bufferData) {
      buffer.initialize({ ...source.options, data: source.data });
    }
    if (this.indices.length > 0) {
      this.createIndexBuffer();
    }
  }

  override fromData (data: spec.GeometryData): void {
    super.fromData(data);
    this.subMeshes = data.subMeshes?.map(subMesh => ({ ...subMesh })) ?? [];
    const props = getGeometryProps(data);

    if (!props) {
      return;
    }
    this.processProps(props);
    this.skin = {
      boneNames: data.boneNames?.slice(),
      rootBoneName: data.rootBoneName,
      inverseBindMatrices: data.inverseBindMatrices?.slice(),
    };
  }

  override dispose (): void {
    if (this.disposed) {
      return;
    }
    this.disposeVertexArrayObjects();
    for (const buffer of this.ownedBuffers) {
      buffer.dispose();
    }
    this.ownedBuffers.clear();
    this.bufferData.clear();
    this.releaseIndexBuffer();
    this.vertexBuffers = {};
    this.indices = new Uint16Array(0);
    this.options = undefined;
    this.drawStart = 0;
    this.drawCount = 0;
    if (this.initialized) {
      this.engine.effectsObjectServer.removeGeometry(this);
    }
    this.initialized = false;
    this.disposed = true;
    super.dispose();
  }

  private processProps (props: GeometryProps): void {
    this.releaseCurrentBuffers();
    const usage = props.bufferUsage ?? BufferUsage.Static;
    const sourceBuffers: Record<string, GPUBuffer> = {};
    const sourceDivisors: Record<string, number> = {};
    const sourceTypes: Record<string, number> = {};

    Object.keys(props.attributes).forEach(name => {
      const attribute = props.attributes[name];
      const source = 'dataSource' in attribute ? attribute.dataSource : name;

      sourceDivisors[source] = Math.max(sourceDivisors[source] ?? 0, attribute.instanceDivisor ?? 0);
    });
    Object.keys(props.attributes).forEach(name => {
      const attribute = props.attributes[name];

      if ('dataSource' in attribute) {
        return;
      }
      const typedData = isTypedArray(attribute.data) ? attribute.data : undefined;
      const type = attribute.type ?? (typedData ? getDataType(typedData) : BufferDataType.Float);
      const bytesPerElement = getBytesPerElement(type);
      const byteStride = attribute.stride || attribute.size * bytesPerElement;
      let data = typedData ?? createTypedArray(type, 0);

      if (data.length === 0 && props.maxVertex && props.maxVertex > 0) {
        const elementStride = byteStride / bytesPerElement;

        data = createTypedArray(type, Math.ceil(props.maxVertex * elementStride));
      }
      const instanceDivisor = sourceDivisors[name] ?? 0;

      sourceTypes[name] = type;
      sourceBuffers[name] = this.createOwnedBuffer(data, {
        usage,
        type,
        byteStride,
        instanceDivisor,
        label: name,
      });
    });
    Object.keys(props.attributes).forEach(name => {
      const attribute = props.attributes[name];
      const source = 'dataSource' in attribute ? attribute.dataSource : name;
      const buffer = sourceBuffers[source];

      if (!buffer) {
        throw new Error(`Attribute '${name}' references missing data source '${source}'.`);
      }
      const type = attribute.type ?? sourceTypes[source] ?? BufferDataType.Float;

      const byteStride = attribute.stride || this.bufferData.get(buffer)!.options.byteStride;
      const instanceDivisor = attribute.instanceDivisor ?? 0;

      this.setVerticesBuffer({
        kind: name, buffer, size: attribute.size, type, byteStride,
        byteOffset: attribute.offset ?? 0,
        normalized: attribute.normalize ?? false,
        divisor: instanceDivisor,
      });
    });
    this.name = props.name ?? `effectsGeometry:${geometryId++}`;
    this.drawStart = props.drawStart ?? 0;
    this.drawCount = props.drawCount ?? 0;
    this.mode = props.mode ?? 4;
    this.instanceCount = props.instanceCount ?? 0;
    this.bufferUsage = usage;
    this.options = props;
    this._indexVersion++;
    if (props.indices) {
      const data = props.indices.data;

      if (!isIndexData(data)) {
        throw new TypeError('Index data must use a supported integer array.');
      }
      // 索引还会参与 CPU 侧的命中检测和几何查询，因此始终保留源数据。
      this.indices = Array.isArray(data)
        ? shouldUse32Bits(data) ? new Uint32Array(data) : new Uint16Array(data)
        : data;
    }
    this.disposeVertexArrayObjects();
  }

  private releaseCurrentBuffers (): void {
    const wasInitialized = this.initialized;

    this.disposeVertexArrayObjects();
    for (const buffer of this.ownedBuffers) {
      buffer.dispose();
    }
    this.ownedBuffers.clear();
    this.bufferData.clear();
    this.releaseIndexBuffer();
    this.vertexBuffers = {};
    this.indices = new Uint16Array(0);
    if (wasInitialized) {
      this.engine.effectsObjectServer.removeGeometry(this);
      this.initialized = false;
    }
  }

  private disposeVertexArrayObjects (): void {
    const vertexArrayObjects = this.vertexArrayObjects;

    if (!vertexArrayObjects) {
      return;
    }
    for (const key in vertexArrayObjects) {
      this.releaseVertexArrayObject(key);
    }
  }

  private createIndexBuffer (): void {
    const indices = this.indices;

    if (indices.length === 0) {
      return;
    }
    this.indexBuffer ??= this.engine.displayServer.renderingDevice.createBuffer();
    this.indexBuffer.initialize({
      data: indices,
      index: true,
      usage: this.bufferUsage,
      type: shouldUse32Bits(indices) ? BufferDataType.UnsignedInt : BufferDataType.UnsignedShort,
      byteStride: 0,
      instanceDivisor: 0,
      label: `${this.name}##index`,
    });
  }

  private releaseIndexBuffer (): void {
    if (!this.indexBuffer) {
      return;
    }
    this.indexBuffer.dispose();
    this.indexBuffer = undefined;
  }

  private createOwnedBuffer (data: spec.TypedArray, options: GPUBufferOptions): GPUBuffer {
    const buffer = this.engine.displayServer.renderingDevice.createBuffer();

    buffer.initialize({ ...options, data });
    this.ownedBuffers.add(buffer);
    this.bufferData.set(buffer, { data, options });

    return buffer;
  }

  private releaseUnusedBuffer (buffer: GPUBuffer): void {
    if (Object.values(this.vertexBuffers).some(view => view.buffer === buffer)) {
      return;
    }
    if (this.ownedBuffers.delete(buffer)) {
      buffer.dispose();
    }
    this.bufferData.delete(buffer);
  }

}

function vertexValueReader (data: DataView, { type, normalized }: VertexBuffer): (offset: number) => number {
  switch (type as BufferDataType) {
    case BufferDataType.Byte:
      return normalized ? i => Math.max(-1, data.getInt8(i) / 127) : i => data.getInt8(i);
    case BufferDataType.UnsignedByte:
      return normalized ? i => data.getUint8(i) / 255 : i => data.getUint8(i);
    case BufferDataType.Short:
      return normalized ? i => Math.max(-1, data.getInt16(i, true) / 32767) : i => data.getInt16(i, true);
    case BufferDataType.UnsignedShort:
      return normalized ? i => data.getUint16(i, true) / 65535 : i => data.getUint16(i, true);
    case BufferDataType.Int:
      return normalized ? i => Math.max(-1, data.getInt32(i, true) / 2147483647) : i => data.getInt32(i, true);
    case BufferDataType.UnsignedInt:
      return normalized ? i => data.getUint32(i, true) / 4294967295 : i => data.getUint32(i, true);
    default:
      return i => data.getFloat32(i, true);
  }
}

function isTypedArray (value: unknown): value is spec.TypedArray {
  return ArrayBuffer.isView(value) && !(value instanceof DataView);
}

function hasVertexArrayObjectMethods (engine: RenderingDevice): engine is RenderingDevice & VertexArrayObjectDevice {
  const candidate = engine as RenderingDevice & Partial<VertexArrayObjectDevice>;

  return typeof candidate.recordVertexArrayObject === 'function'
    && typeof candidate.bindVertexArrayObject === 'function'
    && typeof candidate.releaseVertexArrayObject === 'function';
}

function supportsVertexArrayObjects (engine: RenderingDevice): engine is RenderingDevice & VertexArrayObjectDevice {
  return engine.gpuCapability?.detail.vertexArrayObject === true
    && hasVertexArrayObjectMethods(engine);
}

function isIndexData (data: IndicesArray): boolean {
  return Array.isArray(data)
    || data instanceof Int32Array
    || data instanceof Uint16Array
    || data instanceof Uint32Array;
}

function shouldUse32Bits (data: IndicesArray): boolean {
  if (data instanceof Uint32Array) {
    return true;
  }
  if (data instanceof Uint16Array) {
    return false;
  }
  for (let i = 0; i < data.length; i++) {
    if (data[i] >= 65535) {
      return true;
    }
  }

  return false;
}

/** Decode the vertex channels without creating rendering resources. */
export function getGeometryProps (data: spec.GeometryData): GeometryProps | undefined {
  let buffer: Uint8Array | undefined;

  if (data.buffer) {
    buffer = new Uint8Array(decodeBase64ToArrayBuffer(data.buffer));
  } else if (data.binaryData) {
    buffer = data.binaryData.slice();
  }
  if (!buffer) {
    return;
  }
  const vertexCount = data.vertexData.vertexCount;
  const props: GeometryProps = {
    name: data.name,
    mode: 4,
    attributes: {},
  };

  if (hasSemantic(data)) {
    for (const channel of data.vertexData.channels) {
      const attributeName = vertexBufferSemanticMap[channel.semantic] ?? channel.semantic;

      props.attributes[attributeName] = {
        type: vertexFormatToDataType(channel.format),
        size: channel.dimension,
        data: createVertexTypedArray(channel, buffer, vertexCount),
        normalize: channel.normalize,
      };
    }
  } else {
    const positionChannel = data.vertexData.channels[0];
    const uvChannel = data.vertexData.channels[1];
    const normalChannel = data.vertexData.channels[2];

    props.attributes = {
      [VertexElementType.Position]: createAttributeFromChannel(positionChannel, buffer, vertexCount, 3),
      [VertexElementType.TexCoord0]: createAttributeFromChannel(uvChannel, buffer, vertexCount, 2),
      [VertexElementType.Normal]: createAttributeFromChannel(normalChannel, buffer, vertexCount, 3),
    };
  }
  if (data.indexFormat !== spec.IndexFormatType.None) {
    const indices = createIndexTypedArray(data.indexFormat, buffer, data.indexOffset);

    props.indices = { data: indices };
    props.drawCount = indices.length;
  } else {
    props.drawCount = vertexCount;
  }

  return props;
}

function createAttributeFromChannel (
  channel: spec.VertexChannel,
  buffer: Uint8Array,
  vertexCount: number,
  size: number,
): spec.AttributeWithData {
  return {
    type: vertexFormatToDataType(channel.format),
    size,
    data: createVertexTypedArray(channel, buffer, vertexCount),
    normalize: channel.normalize,
  };
}

function createVertexTypedArray (
  channel: spec.VertexChannel,
  baseBuffer: Uint8Array,
  vertexCount: number,
): spec.TypedArray {
  const arrayBuffer = baseBuffer.buffer;
  const byteOffset = baseBuffer.byteOffset + channel.offset;
  const length = channel.dimension * vertexCount;

  switch (channel.format) {
    case spec.VertexFormatType.Float32:
      return new Float32Array(arrayBuffer, byteOffset, length);
    case spec.VertexFormatType.Int16:
      return new Int16Array(arrayBuffer, byteOffset, length);
    case spec.VertexFormatType.Int8:
      return new Int8Array(arrayBuffer, byteOffset, length);
    case spec.VertexFormatType.UInt16:
      return new Uint16Array(arrayBuffer, byteOffset, length);
    case spec.VertexFormatType.UInt8:
      return new Uint8Array(arrayBuffer, byteOffset, length);
    default:
      throw new Error(`Unsupported vertex format: ${channel.format}.`);
  }
}

function createIndexTypedArray (
  type: spec.IndexFormatType,
  baseBuffer: Uint8Array,
  offset: number,
): Uint16Array | Uint32Array {
  const arrayBuffer = baseBuffer.buffer;
  const byteOffset = baseBuffer.byteOffset + offset;
  const byteLength = baseBuffer.byteLength - offset;

  switch (type) {
    case spec.IndexFormatType.UInt16:
      return new Uint16Array(arrayBuffer, byteOffset, byteLength / Uint16Array.BYTES_PER_ELEMENT);
    case spec.IndexFormatType.UInt32:
      return new Uint32Array(arrayBuffer, byteOffset, byteLength / Uint32Array.BYTES_PER_ELEMENT);
    default:
      throw new Error(`Unsupported index format: ${type}.`);
  }
}

function vertexFormatToDataType (format: spec.VertexFormatType): spec.BufferType {
  switch (format) {
    case spec.VertexFormatType.Float32:
      return BufferDataType.Float;
    case spec.VertexFormatType.Int16:
      return BufferDataType.Short;
    case spec.VertexFormatType.Int8:
      return BufferDataType.Byte;
    case spec.VertexFormatType.UInt16:
      return BufferDataType.UnsignedShort;
    case spec.VertexFormatType.UInt8:
      return BufferDataType.UnsignedByte;
    default:
      throw new Error(`Unsupported vertex format: ${format}.`);
  }
}

function hasSemantic (data: spec.GeometryData): boolean {
  return data.vertexData.channels.some(channel => !!channel.semantic);
}

function decodeBase64ToArrayBuffer (value: string): ArrayBuffer {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  return bytes.buffer;
}

const vertexBufferSemanticMap: Record<string, string> = {
  POSITION: VertexElementType.Position,
  TEXCOORD0: VertexElementType.TexCoord0,
  TEXCOORD_0: VertexElementType.TexCoord0,
  TEXCOORD1: VertexElementType.TexCoord1,
  NORMAL: VertexElementType.Normal,
  TANGENT: VertexElementType.Tangent,
  COLOR: VertexElementType.Color,
  JOINTS: VertexElementType.BlendIndices,
  JOINTS_0: VertexElementType.BlendIndices,
  WEIGHTS: VertexElementType.BlendWeights,
  WEIGHTS_0: VertexElementType.BlendWeights,
  POSITION_BS0: 'aTargetPosition0',
  POSITION_BS1: 'aTargetPosition1',
  POSITION_BS2: 'aTargetPosition2',
  POSITION_BS3: 'aTargetPosition3',
  POSITION_BS4: 'aTargetPosition4',
  POSITION_BS5: 'aTargetPosition5',
  POSITION_BS6: 'aTargetPosition6',
  POSITION_BS7: 'aTargetPosition7',
  NORMAL_BS0: 'aTargetNormal0',
  NORMAL_BS1: 'aTargetNormal1',
  NORMAL_BS2: 'aTargetNormal2',
  NORMAL_BS3: 'aTargetNormal3',
  TANGENT_BS0: 'aTargetTangent0',
  TANGENT_BS1: 'aTargetTangent1',
  TANGENT_BS2: 'aTargetTangent2',
  TANGENT_BS3: 'aTargetTangent3',
};

export const BYTES_TYPE_MAP: Record<string, number> = {
  [BufferDataType.Float]: 4,
  [BufferDataType.Int]: 4,
  [BufferDataType.UnsignedInt]: 4,
  [BufferDataType.Short]: 2,
  [BufferDataType.UnsignedShort]: 2,
  [BufferDataType.Byte]: 1,
  [BufferDataType.UnsignedByte]: 1,
};

export function generateEmptyTypedArray (type: number): spec.TypedArray {
  return createTypedArray(type, 0);
}
