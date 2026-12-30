import { Color } from '@galacean/effects-math/es/core/color';
import { effectsClass } from './decorators';
import type { Engine } from './engine';
import type { Composition } from './composition';
import { EngineServer } from './engine-server';
import { Graphics } from './render/graphics';
import { Renderer } from './render/renderer';
import { CameraType, type CameraData } from './render/camera-data';
import type { CullResultsPostProcessor } from './render/culling';
import type { GPUFramebuffer } from './render/gpu-framebuffer';
import type { SceneRendering } from './render/scene-rendering';
import { RenderTargetPool } from './render/render-target-pool';
import { ClearFlag } from './render/render-pass';

/** Owns per-engine drawing services, after the graphics device is initialized. */
@effectsClass('RenderingServer')
export class RenderingServer extends EngineServer {
  renderer: Renderer;
  /** Output target for scene rendering. Null renders to the screen; the caller owns the target. */
  targetTexture: GPUFramebuffer | null = null;
  /** @internal */
  renderTargetPool: RenderTargetPool;
  private _graphics?: Graphics;
  private disposed = false;

  constructor (engine: Engine) {
    super(engine, -900);
  }

  /** Lazily allocate the shared 2D buffers, materials and text cache. */
  get graphics (): Graphics {
    if (this.disposed) {
      throw new Error('RenderingServer is disposed.');
    }

    return this._graphics ??= new Graphics(this.engine);
  }

  override onInit (): void {
    this.renderTargetPool = new RenderTargetPool(this.engine);
    this.renderer = Renderer.create(this.engine);
  }

  /** Prepare camera views and submit them in composition order without advancing scene time. */
  render (compositions: readonly Composition[]): void {
    for (const composition of compositions) {
      composition.camera.updateMatrix();
      composition.sceneTicking.preRender.tick(0);
    }

    this.renderer.setFramebuffer(this.targetTexture);
    this.renderer.clear(ClearFlag.All, Color.CLEAR);
    for (let index = 0; index < compositions.length; index++) {
      const composition = compositions[index];

      this.renderCamera(composition.sceneRendering, {
        camera: composition.camera,
        cameraType: CameraType.Composition,
        targetTexture: this.targetTexture,
        postProcessEnabled: composition.postProcessingEnabled,
        isLastCamera: index === compositions.length - 1,
      });
    }
    this.renderTargetPool.flush();
  }

  /** Check camera requirements before acquiring entries in the shared frame data. */
  renderCamera (scene: SceneRendering, cameraData: CameraData, postProcessCullResults?: CullResultsPostProcessor): void {
    if (cameraData.postProcessEnabled) {
      const {
        halfFloatTexture, halfFloatColorAttachment, halfFloatLinear, readableDepthStencilTextures, writableFragDepth,
      } = this.engine.displayServer.renderingDevice.gpuCapability.detail;

      if (!halfFloatTexture || !halfFloatColorAttachment || !halfFloatLinear || !readableDepthStencilTextures || !writableFragDepth) {
        throw new Error('Post processing requires half float textures with color attachment and linear filtering support, readable depth stencil textures, and fragment depth writes.');
      }
    }

    const data = this.renderer.renderingData;

    data.reset(cameraData, scene);
    this.renderer.setCullingPostprocessing(postProcessCullResults);

    const cullingParameters = cameraData.camera.getCullingParameters();

    this.renderer.onPreCullRenderPasses();
    data.cullResults = this.renderer.cull(cullingParameters);
    this.renderer.onPostCullRenderPasses();
    this.renderer.execute();
    data.clear();
  }

  override onDispose (): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this._graphics?.dispose();
    this._graphics = undefined;
    this.renderer.dispose();
    this.renderTargetPool.dispose();
  }
}
