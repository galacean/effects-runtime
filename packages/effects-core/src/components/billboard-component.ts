import { Box3 } from '@galacean/effects-math/es/core/box3';
import { Matrix4 } from '@galacean/effects-math/es/core/matrix4';
import { Vector3 } from '@galacean/effects-math/es/core/vector3';
import { Vector4 } from '@galacean/effects-math/es/core/vector4';
import type { Vector2 } from '@galacean/effects-math/es/core/vector2';
import type { Camera } from '../camera';
import type { Engine } from '../engine';
import { createVisualizationMaterial } from '../material/utils';
import { Geometry } from '../render/geometry';
import type { Renderer } from '../render/renderer';
import { EDITOR_PRIMITIVES_RENDER_GROUP } from '../render/scene-rendering';
import { RendererComponent } from './renderer-component';

/** A camera-facing marker with a world size and a CSS-pixel size limit. */
export class BillboardComponent extends RendererComponent {
  icon = '';
  size = 1;
  screenSize = 32;
  readonly worldMatrix = new Matrix4();
  readonly color = new Vector3(1, 1, 1);
  readonly bounds = new Box3(new Vector3(-0.5, -0.5, 0), new Vector3(0.5, 0.5, 0));
  private readonly geometry: Geometry;

  constructor (engine: Engine) {
    super(engine);
    this.geometry = Geometry.create(engine, {
      attributes: {
        a_Position: { size: 3, data: new Float32Array([-0.5, 0.5, 0, 0.5, 0.5, 0, -0.5, -0.5, 0, 0.5, -0.5, 0]) },
        a_UV1: { size: 2, data: new Float32Array([0, 1, 1, 1, 0, 0, 1, 0]) },
      },
      indices: { data: new Uint16Array([0, 2, 1, 1, 2, 3]) }, drawCount: 6,
    });
    this.material = createVisualizationMaterial(engine, true);
  }

  override onEnable (): void {
    this.item.composition?.sceneRendering.addRenderer(this, EDITOR_PRIMITIVES_RENDER_GROUP);
  }

  override onDisable (): void {
    this.item.composition?.sceneRendering.removeRenderer(this, EDITOR_PRIMITIVES_RENDER_GROUP);
  }

  updateForView (camera: Camera, viewportSize: Vector2): void {
    const position = this.transform.getWorldMatrix().getTranslation(new Vector3());
    const rotation = camera.getInverseViewMatrix().getTransform().rotation;
    const clip = new Vector4(position.x, position.y, position.z, 1).applyMatrix(camera.getViewProjectionMatrix());
    const projection = camera.getProjectionMatrix().elements;
    const scale = this.item.composition!.editorTransform.x;
    const size = Math.min(this.size, 2 * Math.abs(clip.w / (projection[0] * scale)) * this.screenSize / viewportSize.x);

    this.worldMatrix.compose(position, rotation, new Vector3(size, size, size));
  }

  override render (renderer: Renderer): void {
    this.material.setVector3('_Color', this.color);
    this.material.setVector4('_EditorTransform', this.item.composition!.editorTransform);
    renderer.drawGeometry(this.geometry, this.worldMatrix, this.material);
  }

  override dispose (): void {
    this.geometry.dispose();
    this.material.dispose();
    super.dispose();
  }

  hitTest (point: { x: number, y: number }, camera: Camera, viewportSize: Vector2): Vector3 | undefined {
    const position = this.worldMatrix.getTranslation(new Vector3());
    const viewProjection = camera.getViewProjectionMatrix();
    const center = new Vector4(position.x, position.y, position.z, 1).applyMatrix(viewProjection);

    if (center.w <= 0 || center.z < -center.w || center.z > center.w) { return; }
    const corner = new Vector4(0.5, 0.5, 0, 1).applyMatrix(this.worldMatrix).applyMatrix(viewProjection);
    const transform = this.item.composition!.editorTransform;
    const x = ((center.x / center.w * transform.x + transform.z) + 1) * viewportSize.x / 2;
    const y = (1 - (center.y / center.w * transform.y + transform.w)) * viewportSize.y / 2;
    const halfWidth = Math.abs((corner.x / corner.w - center.x / center.w) * transform.x * viewportSize.x / 2);
    const halfHeight = Math.abs((corner.y / corner.w - center.y / center.w) * transform.y * viewportSize.y / 2);

    if (Math.abs(point.x - x) <= halfWidth && Math.abs(point.y - y) <= halfHeight) { return position; }
  }
}
