import { Geometry, glContext, type MaterialOverrides, type VertexBuffer } from '@galacean/effects';

export const wireframeOverrides: MaterialOverrides = {
  macros: { PREVIEW_BORDER: true },
  depthTest: true,
  depthFunc: glContext.LEQUAL,
  depthMask: false,
  blending: false,
};

/** A submesh owns its edge indices and borrows the source vertex buffers. */
export class WireframeGeometry {
  readonly geometry: Geometry;
  private buffers?: Readonly<Record<string, VertexBuffer>>;
  private indexVersion: number;
  private start: number;
  private count: number;

  constructor (private readonly source: Geometry) {
    this.geometry = Geometry.create(source.engine, { attributes: {}, mode: glContext.LINES });
  }

  update (index: number): Geometry {
    const { source, geometry } = this;
    const buffers = source.getVertexBuffers();

    if (this.buffers !== buffers) {
      for (const name of Object.keys(buffers)) {
        geometry.setVerticesBuffer(buffers[name]);
      }
      this.buffers = buffers;
    }
    geometry.instanceCount = source.instanceCount;
    const indices = source.getIndexData();
    const sub = source.subMeshes[index];
    const count = sub ? (indices.length ? sub.indexCount ?? 0 : sub.vertexCount) : source.getDrawCount();
    const offset = sub?.offset ?? source.getDrawStart();
    const start = indices.length ? offset / indices.BYTES_PER_ELEMENT : offset;

    if (this.indexVersion === source.indexVersion && this.start === start && this.count === count) {
      return geometry;
    }
    const lines = new Uint32Array(Math.floor(Math.max(0, count) / 3) * 6);

    for (let i = 0; i < lines.length; i += 6) {
      const base = start + i / 2;
      const a = indices.length ? indices[base] : base;
      const b = indices.length ? indices[base + 1] : base + 1;
      const c = indices.length ? indices[base + 2] : base + 2;

      lines[i] = lines[i + 5] = a;
      lines[i + 1] = lines[i + 2] = b;
      lines[i + 3] = lines[i + 4] = c;
    }
    geometry.setIndexData(lines);
    geometry.setDrawCount(lines.length);
    this.indexVersion = source.indexVersion;
    this.start = start;
    this.count = count;

    return geometry;
  }
}
