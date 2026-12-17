import {
  ContextItem, Geometry, ViewMode, glContext, math,
  type MaterialOverrides, type Renderer, type RendererComponent, type VertexBuffer,
} from '@galacean/effects';

/** Per-camera wireframe colors keyed by the component, independent of shared materials. @hidden */
export class WireframeData extends ContextItem {
  readonly colors = new Map<RendererComponent, math.Vector3>();

  override reset (): void {
    this.colors.clear();
  }
}

const defaultColor = new math.Vector3(0, 1, 1);
const wireframeOverrides: MaterialOverrides = {
  macros: { PREVIEW_BORDER: true },
  depthTest: true,
  depthFunc: glContext.LEQUAL,
  depthMask: true,
  blending: false,
};
const meshEdgesOverrides: MaterialOverrides = { ...wireframeOverrides, depthMask: false };

export function setupWireframe (renderer: Renderer, component: RendererComponent): MaterialOverrides {
  const { cameraData, frameData } = renderer.renderingData;
  const color = frameData.contains(WireframeData) ? frameData.get(WireframeData).colors.get(component) : undefined;

  renderer.setGlobalVector3('_WireframeColor', color ?? defaultColor);

  return cameraData?.camera.renderMode === ViewMode.Wireframe ? wireframeOverrides : meshEdgesOverrides;
}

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
    const triangleCount = Math.floor(Math.max(0, count) / 3);
    const use16Bit = indices.length ? indices instanceof Uint16Array : start + triangleCount * 3 <= 65535;
    const lines = use16Bit ? new Uint16Array(triangleCount * 6) : new Uint32Array(triangleCount * 6);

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
