import { CameraClipMode } from '@galacean/effects-specification';
import { Matrix4 } from '@galacean/effects-math/es/core/matrix4';
import { Vector3 } from '@galacean/effects-math/es/core/vector3';
import type { Engine } from '../engine';
import { glContext } from '../gl';
import { createVisualizationMaterial } from '../material/utils';
import { Geometry } from '../render/geometry';
import { BufferUsage } from '../render/gpu-buffer';
import type { Renderer } from '../render/renderer';
import { EDITOR_PRIMITIVES_RENDER_GROUP } from '../render/scene-rendering';
import { RendererComponent } from './renderer-component';

/** A bounded wireframe preview of a camera projection. */
export class DrawFrustumComponent extends RendererComponent {
  fov = 45;
  aspect = 1;
  clipMode = CameraClipMode.landscape;
  startDistance = 0.1;
  endDistance = 10.1;
  /** Local camera pose supplied by the owner, excluding its scale. */
  readonly localMatrix = new Matrix4();
  readonly color = new Vector3(1, 0, 1);
  private readonly worldMatrix = new Matrix4();
  private readonly worldPosition = new Vector3();
  private readonly geometry: Geometry;
  private readonly positions = new Float32Array(24);

  constructor (engine: Engine) {
    super(engine);
    this.geometry = Geometry.create(engine, {
      bufferUsage: BufferUsage.Dynamic,
      attributes: { a_Position: { size: 3, data: this.positions } },
      indices: { data: new Uint16Array([0, 1, 4, 5, 0, 4, 1, 2, 5, 6, 1, 5, 2, 3, 6, 7, 2, 6, 3, 0, 7, 4, 3, 7]) },
      mode: glContext.LINES, drawCount: 24,
    });
    this.material = createVisualizationMaterial(engine);
  }

  override onEnable (): void {
    this.item.composition?.sceneRendering.addRenderer(this, EDITOR_PRIMITIVES_RENDER_GROUP);
  }

  override onDisable (): void {
    this.item.composition?.sceneRendering.removeRenderer(this, EDITOR_PRIMITIVES_RENDER_GROUP);
  }

  override render (renderer: Renderer): void {
    let offset = 0;
    const horizontalFov = this.clipMode === CameraClipMode.portrait;

    for (const distance of [this.startDistance, this.endDistance]) {
      const half = distance * Math.tan(this.fov * Math.PI / 360);
      const halfX = horizontalFov ? half : half * this.aspect;
      const halfY = horizontalFov ? half / this.aspect : half;

      for (const [x, y] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
        this.positions.set([x * halfX, y * halfY, -distance], offset);
        offset += 3;
      }
    }
    this.geometry.setAttributeData('a_Position', this.positions);
    const parent = this.transform.parentTransform;

    if (parent) {
      this.localMatrix.getTranslation(this.worldPosition);
      parent.getWorldMatrix().transformPoint(this.worldPosition);
      parent.getWorldMatrixNoScale(this.worldMatrix).multiply(this.localMatrix).setPosition(this.worldPosition);
    } else {
      this.worldMatrix.copyFrom(this.localMatrix);
    }
    this.material.setVector3('_Color', this.color);
    this.material.setVector4('_EditorTransform', this.item.composition!.editorTransform);
    renderer.drawGeometry(this.geometry, this.worldMatrix, this.material);
  }

  override dispose (): void {
    this.geometry.dispose();
    this.material.dispose();
    super.dispose();
  }
}
