import { math, spec, type Geometry, type Renderer, type Texture } from '@galacean/effects';
import type { ModelLightComponent } from '@galacean/effects-plugin-model';
import type { Editor3D } from '../editor-3d';
import { ComponentGizmo } from './component-gizmo';
import { createLightArrowGeometry, createWirePointLightGeometry, createWireSpotLightGeometry } from './debug-draw';

interface LightShape {
  type: spec.LightType,
  range: number,
  innerAngle: number,
  outerAngle: number,
}

const radiusColor = new math.Vector3(200 / 255, 1, 1);
const innerConeColor = new math.Vector3(150 / 255, 200 / 255, 1);

/** Light position, direction and selected attenuation bounds. */
export class LightGizmo extends ComponentGizmo<ModelLightComponent> {
  private readonly arrow: Geometry;
  private readonly arrowMatrix = new math.Matrix4();
  private shape?: LightShape;
  private outer?: Geometry;
  private inner?: Geometry;

  constructor (owner: Editor3D, component: ModelLightComponent, texture: Texture) {
    super(owner, component, texture);
    this.arrow = createLightArrowGeometry(owner.engine);
  }

  protected override updateGeometry (): void {
    const { data, content } = this.component;

    if (!data) { return; }
    const shape = {
      type: data.lightType,
      range: content?.range ?? data.range ?? -1,
      innerAngle: content?.innerConeAngle ?? data.innerConeAngle ?? 0,
      outerAngle: content?.outerConeAngle ?? data.outerConeAngle ?? Math.PI,
    };
    const previous = this.shape;

    if (previous?.type === shape.type && previous.range === shape.range
      && previous.innerAngle === shape.innerAngle && previous.outerAngle === shape.outerAngle) { return; }
    this.outer?.dispose();
    this.inner?.dispose();
    this.outer = undefined;
    this.inner = undefined;
    this.shape = shape;
    // A non-positive range is an unbounded light, so it has no attenuation boundary.
    if (shape.range <= 0) { return; }
    if (shape.type === spec.LightType.point) {
      const segments = Math.min(64, Math.max(16, Math.floor(shape.range / 0.04)));

      this.outer = createWirePointLightGeometry(this.owner.engine, shape.range, segments);
    } else if (shape.type === spec.LightType.spot) {
      this.outer = createWireSpotLightGeometry(this.owner.engine, shape.range, shape.outerAngle * 360 / Math.PI);
      if (shape.innerAngle > 0) {
        this.inner = createWireSpotLightGeometry(this.owner.engine, shape.range, shape.innerAngle * 360 / Math.PI);
      }
    }
  }

  protected override drawDetails (renderer: Renderer): void {
    if (this.shape?.type === spec.LightType.directional || this.shape?.type === spec.LightType.spot) {
      const { content, data } = this.component;
      const lightColor = content ? content.color : new math.Vector3(data!.color.r, data!.color.g, data!.color.b);

      // Light colors are linear, while editor primitives are drawn after the output conversion.
      const displayColor = new math.Vector3(...lightColor.toArray().map(value => math.Color.linearToGamma(value)));
      const camera = this.owner.composition!.camera;
      const { translation, rotation } = this.matrix.getTransform();
      const clip = new math.Vector4(translation.x, translation.y, translation.z, 1).applyMatrix(camera.getViewProjectionMatrix());
      const projection = camera.getProjectionMatrix().elements;
      // Shrink nearby arrows to a fixed screen size; keep their world size at a distance.
      const size = Math.min(1, Math.abs(clip.w * 0.25 / Math.min(projection[0], projection[5])));

      this.shapeMaterial.setVector3('_Color', displayColor);
      this.arrowMatrix.compose(translation, rotation, new math.Vector3(size, size, size));
      renderer.drawGeometry(this.arrow, this.arrowMatrix, this.shapeMaterial);
    }
    if (this.selected && this.outer) {
      this.shapeMaterial.setVector3('_Color', radiusColor);
      renderer.drawGeometry(this.outer, this.matrix, this.shapeMaterial);
      if (this.inner) {
        this.shapeMaterial.setVector3('_Color', innerConeColor);
        renderer.drawGeometry(this.inner, this.matrix, this.shapeMaterial);
      }
    }
  }

  override dispose (): void {
    this.arrow.dispose();
    this.outer?.dispose();
    this.inner?.dispose();
    super.dispose();
  }
}
