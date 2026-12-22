import { Matrix4 } from '@galacean/effects-math/es/core/matrix4';
import { Vector3 } from '@galacean/effects-math/es/core/vector3';
import { Vector4 } from '@galacean/effects-math/es/core/vector4';
import type { Engine } from '../engine';
import { glContext } from '../gl';
import { createVisualizationMaterial } from '../material/utils';
import { Geometry } from '../render/geometry';
import type { Renderer } from '../render/renderer';
import { EDITOR_PRIMITIVES_RENDER_GROUP } from '../render/scene-rendering';
import { RendererComponent } from './renderer-component';

/** A solid direction marker with a maximum projected size. */
export class ArrowComponent extends RendererComponent {
  screenSize = 0.25;
  readonly color = new Vector3(1, 1, 1);
  private readonly worldMatrix = new Matrix4();
  private readonly geometry: Geometry;

  constructor (engine: Engine) {
    super(engine);
    this.geometry = createArrowGeometry(engine);
    this.material = createVisualizationMaterial(engine);
  }

  override onEnable (): void {
    this.item.composition?.sceneRendering.addRenderer(this, EDITOR_PRIMITIVES_RENDER_GROUP);
  }

  override onDisable (): void {
    this.item.composition?.sceneRendering.removeRenderer(this, EDITOR_PRIMITIVES_RENDER_GROUP);
  }

  override render (renderer: Renderer): void {
    const camera = renderer.renderingData.cameraData!.camera;
    const { translation, rotation } = this.transform.getWorldMatrix().getTransform();
    const clip = new Vector4(translation.x, translation.y, translation.z, 1).applyMatrix(camera.getViewProjectionMatrix());
    const projection = camera.getProjectionMatrix().elements;
    const size = Math.min(1, Math.abs(clip.w * this.screenSize / Math.min(projection[0], projection[5])));

    this.worldMatrix.compose(translation, rotation, new Vector3(size, size, size));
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

function createArrowGeometry (engine: Engine): Geometry {
  const length = 0.8;
  const headLength = length * 0.2;
  const headAngle = 20 * Math.PI / 180;
  const headRadius = headLength * Math.sin(headAngle);
  const headBase = -length + headLength * Math.cos(headAngle);
  const headSegments = 32;
  const shaftRadius = length * 0.03;
  const shaftLength = length - headLength * 0.5;
  const shaftSegments = 16;
  const points = [0, 0, -length];
  const indices: number[] = [];

  for (let i = 0; i < headSegments; i++) {
    const angle = i * Math.PI * 2 / headSegments;

    points.push(headRadius * Math.cos(angle), headRadius * Math.sin(angle), headBase);
    indices.push(0, i + 1, (i + 1) % headSegments + 1);
  }
  const shaftStart = points.length / 3;

  for (const z of [0, -shaftLength]) {
    for (let i = 0; i < shaftSegments; i++) {
      const angle = i * Math.PI * 2 / shaftSegments;

      points.push(shaftRadius * Math.cos(angle), shaftRadius * Math.sin(angle), z);
    }
  }
  const startCap = points.length / 3;
  const endCap = startCap + 1;

  points.push(0, 0, 0, 0, 0, -shaftLength);
  for (let i = 0; i < shaftSegments; i++) {
    const a = shaftStart + i;
    const b = shaftStart + (i + 1) % shaftSegments;
    const c = a + shaftSegments;
    const d = b + shaftSegments;

    indices.push(a, c, b, b, c, d, startCap, a, b, endCap, d, c);
  }

  return Geometry.create(engine, {
    attributes: { a_Position: { size: 3, data: new Float32Array(points) } },
    indices: { data: new Uint16Array(indices) }, mode: glContext.TRIANGLES, drawCount: indices.length,
  });
}
