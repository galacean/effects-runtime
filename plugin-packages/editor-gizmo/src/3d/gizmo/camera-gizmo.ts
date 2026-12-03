import { CameraController, math, spec, type Geometry, type Renderer } from '@galacean/effects';
import type { ModelCameraComponent } from '@galacean/effects-plugin-model';
import { ComponentGizmo } from './component-gizmo';
import { createWireFrustumGeometry } from './debug-draw';

interface CameraProjection {
  fov: number,
  aspect: number,
  clipMode: spec.CameraClipMode,
}

const frustumColor = new math.Vector3(1, 0, 1);
const frustumStartDistance = 0.1;
const frustumDrawDistance = 10;

/** Scene camera marker and a bounded preview of its projection. */
export class CameraGizmo extends ComponentGizmo<CameraController | ModelCameraComponent> {
  private projection?: CameraProjection;
  private frustum?: Geometry;

  protected override updateMatrix (): void {
    const transform = this.component.transform;
    const { translation, rotation } = transform.getMatrix().getTransform();

    if (this.component instanceof CameraController) {
      // Match the scene camera controller's local rotation convention.
      translation.copyFrom(transform.position);
      rotation.copyFrom(transform.getQuaternion()).conjugate();
    }
    this.matrix.compose(translation, rotation, math.Vector3.ONE);
    if (transform.parentTransform) { this.matrix.premultiply(transform.parentTransform.getWorldMatrix()); }
  }

  protected override updateGeometry (): void {
    const projection = this.readProjection();

    if (!projection) { return; }
    const previous = this.projection;

    if (previous?.fov === projection.fov && previous.aspect === projection.aspect && previous.clipMode === projection.clipMode) { return; }
    this.frustum?.dispose();
    this.projection = projection;
    this.frustum = createWireFrustumGeometry(this.owner.engine, [0, 0, 0], [0, 0, 0],
      projection.fov, projection.aspect, frustumStartDistance, frustumStartDistance + frustumDrawDistance,
      projection.clipMode === spec.CameraClipMode.portrait);
  }

  private readProjection (): CameraProjection | undefined {
    const component = this.component;
    const aspect = this.owner.composition!.camera.aspect;

    if (component instanceof CameraController) {
      const options = component.definition.options as spec.CameraControllerData['options'] | undefined;

      return options && { fov: options.fov, aspect, clipMode: options.clipMode ?? spec.CameraClipMode.landscape };
    }
    const { content, data } = component;

    if (!data) { return; }

    return {
      fov: content?.fov ?? data.fov ?? 45,
      aspect: content?.aspect ?? data.aspect ?? aspect,
      clipMode: content?.clipMode ?? data.clipMode ?? spec.CameraClipMode.landscape,
    };
  }

  protected override drawDetails (renderer: Renderer): void {
    if (this.frustum) {
      this.shapeMaterial.setVector3('_Color', frustumColor);
      renderer.drawGeometry(this.frustum, this.matrix, this.shapeMaterial);
    }
  }

  override dispose (): void {
    this.frustum?.dispose();
    super.dispose();
  }
}
