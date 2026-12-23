import type { Engine, GPUFramebuffer } from '@galacean/effects';
import { Composition, VFXItem, math, spec } from '@galacean/effects';
import { getCompositionSceneManager, LightComponent, PGlobalState, ReflectionProbeServer } from '@galacean/effects-plugin-model';
import type { MaterialPreviewSettings } from './material-preview-settings';
import { materialPreviewCamera, previewFieldOfView } from './material-preview-settings';

/** A manually scheduled composition for a single asset viewport or a thumbnail collection. */
export class PreviewScene {
  private readonly composition: Composition;
  private readonly keyLight: VFXItem;
  private readonly modelSettings = { ...PGlobalState.getInstance() };

  constructor (private readonly engine: Engine) {
    this.composition = this.withModelSettings(() => new Composition(engine, { reusable: true }));
    this.composition.interactive = false;
    const { camera } = this.composition;

    camera.fov = math.radToDeg(previewFieldOfView);
    camera.clipMode = spec.CameraClipMode.landscape;
    camera.near = 0.05;
    camera.far = 100;
    this.keyLight = this.addLight(spec.LightType.directional, 1.5);
    this.addLight(spec.LightType.ambient, 0.25);
  }

  private addLight (type: spec.LightType, intensity: number): VFXItem {
    const item = new VFXItem(this.engine);
    const light = item.addComponent(LightComponent);

    light.lightType = type;
    light.intensity = intensity;
    item.setParent(this.composition.sceneRoot);

    return item;
  }

  // Model plugin initialization resets a singleton also used when building mesh shaders.
  // Restore the document's settings even when loading or drawing a preview fails.
  private withModelSettings<T> (run: () => T): T {
    const global = PGlobalState.getInstance();
    const previous = { ...global };

    Object.assign(global, this.modelSettings);
    try {
      return run();
    } finally {
      Object.assign(this.modelSettings, global);
      Object.assign(global, previous);
    }
  }

  render (target: GPUFramebuffer, view: MaterialPreviewSettings, prepare: (composition: Composition) => void): void {
    const { camera, sceneTicking, sceneRendering } = this.composition;
    const { world, projection } = materialPreviewCamera(view);
    const [, , width, height] = target.viewport;

    if (this.engine.canvas.width !== width || this.engine.canvas.height !== height) {
      this.engine.displayServer.setSize(width, height);
    }
    camera.transform.cloneFromMatrix(world);
    camera.aspect = view.aspect;
    camera.setViewportMatrix(math.Matrix4.IDENTITY);
    if (view.orthographic) {
      // The viewport transform is applied after the camera's perspective projection.
      camera.setViewportMatrix(projection.multiply(camera.getProjectionMatrix().invert()));
    }
    this.keyLight.transform.cloneFromMatrix(math.Matrix4.fromRotationY(view.lightYaw).multiply(math.Matrix4.fromRotationX(-view.lightPitch)));
    this.withModelSettings(() => {
      prepare(this.composition);
      // The viewport controls absolute playback time, including paused scrubbing.
      sceneTicking.update.tick(0);
      sceneTicking.lateUpdate.tick(0);
      camera.updateMatrix();
      const scene = getCompositionSceneManager(this.composition);

      if (scene) {
        this.engine.getServer(ReflectionProbeServer).renderProbes(scene);
      }
      sceneTicking.preRender.tick(0);
      this.engine.renderingServer.renderCamera(sceneRendering, { camera, targetTexture: target, isLastCamera: true });
    });
  }

  dispose (): void {
    this.composition.dispose();
  }
}
