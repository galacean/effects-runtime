import * as spec from '@galacean/effects-specification';
import { Component } from '../../components';
import { effectsClass } from '../../decorators';
import type { Engine } from '../../engine';
import { Vector3 } from '@galacean/effects-math/es/core/vector3';
import { PLAYER_OPTIONS_ENV_EDITOR } from '../../constants';
import { BillboardComponent } from '../../components/billboard-component';
import { DrawFrustumComponent } from '../../components/draw-frustum-component';

@effectsClass(spec.DataType.CameraController)
export class CameraController extends Component {
  near = 0.1;
  far = 100;
  fov = 60;
  clipMode?: spec.CameraClipMode;

  private billboard?: BillboardComponent;
  private frustum?: DrawFrustumComponent;

  constructor (
    engine: Engine,
    props?: spec.CameraControllerData,
  ) {
    super(engine);

    if (props) {
      this.fromData(props);
    }
  }

  override onAwake (): void {
    if (this.engine.env !== PLAYER_OPTIONS_ENV_EDITOR) { return; }
    this.billboard = this.item.addComponent(BillboardComponent);
    this.billboard.isVisualizationComponent = true;
    this.billboard.icon = 'camera';
    this.frustum = this.item.addComponent(DrawFrustumComponent);
    this.frustum.isVisualizationComponent = true;
    this.updateDrawFrustum();
    // Keep the editor preview current even when this camera is disabled.
    this.engine.on('update', this.updateDrawFrustum);
  }

  private readonly updateDrawFrustum = (): void => {
    if (!this.frustum) { return; }
    this.frustum.fov = this.fov;
    this.frustum.aspect = this.item.composition!.camera.aspect;
    this.frustum.clipMode = this.clipMode ?? spec.CameraClipMode.landscape;
    this.frustum.localMatrix.compose(this.transform.position, this.transform.getQuaternion(), Vector3.ONE);
  };

  override onDestroy (): void {
    this.engine.off('update', this.updateDrawFrustum);
    this.billboard?.dispose();
    this.frustum?.dispose();
    this.billboard = undefined;
    this.frustum = undefined;
  }

  override onUpdate () {
    if (this.item.composition && this.item.transform.getValid()) {
      const camera = this.item.composition.camera;

      camera.near = this.near;
      camera.far = this.far;
      camera.fov = this.fov;
      camera.clipMode = this.clipMode;

      camera.transform.parentTransform = this.transform.parentTransform;
      camera.position = this.transform.position;
      camera.setQuat(this.transform.getQuaternion());
    }
  }

  override fromData (data: spec.CameraControllerData): void {
    super.fromData(data);

    this.near = data.options.near;
    this.far = data.options.far;
    this.fov = data.options.fov;
    this.clipMode = data.options.clipMode;
    this.updateDrawFrustum();
  }
}
