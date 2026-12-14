import type { Engine, GPUFramebuffer, Renderer } from '@galacean/effects';
import { RenderPassAttachmentStorageType, RenderingData, Texture, TextureLoadAction, TextureSourceType, TextureStoreAction, glContext, math } from '@galacean/effects';
import type { EditorRenderingDevice } from '../../../platform/effects-runtime/editor-rendering-device';
import type { RenderedPreview } from './texture-preview-cache';
import { materialPreviewCamera, type MaterialPreviewSettings } from './material-preview-settings';

export abstract class AssetPreviewRenderer implements RenderedPreview {
  abstract readonly statistics: string;
  protected abstract readonly view: MaterialPreviewSettings;
  protected abstract draw (time: number, position: math.Vector3, light: math.Vector3, world: math.Matrix4): void;
  protected abstract release (): void;

  get texture (): Texture | (() => Texture | undefined) {
    return () => this.ready && !this.disposed ? this.color : undefined;
  }
  readonly flipY = true;
  error?: string;
  protected readonly renderer: Renderer;
  private readonly renderingData = new RenderingData();
  private readonly target: GPUFramebuffer;
  private readonly color: Texture;
  private ready = false;
  protected disposed = false;

  get byteSize (): number {
    return this.width * this.height * 8 * (this.target.samples > 1 ? this.target.samples + 1 : 1);
  }

  constructor (protected readonly engine: Engine, public width: number, public height: number) {
    const device = engine.displayServer.renderingDevice;

    this.renderer = engine.renderer;
    this.color = Texture.create(engine, {
      name: 'AssetPreviewColor', sourceType: TextureSourceType.framebuffer, data: { width, height },
      minFilter: glContext.LINEAR, magFilter: glContext.LINEAR, wrapS: glContext.CLAMP_TO_EDGE, wrapT: glContext.CLAMP_TO_EDGE,
    });
    this.color.unregisterObject();
    this.target = device.createFramebuffer({
      name: 'AssetPreview', attachments: [this.color], viewport: [0, 0, width, height],
      samples: this.renderer.msaaSamples,
      depthStencilAttachment: { storageType: RenderPassAttachmentStorageType.depth_stencil_opaque },
      storeAction: { colorAction: TextureStoreAction.store },
    });
  }

  resize (width: number, height: number): void {
    this.width = width;
    this.height = height;
  }

  render (time: number): void {
    const device = this.engine.displayServer.renderingDevice as EditorRenderingDevice;

    if (this.disposed || device.contextWasLost || device.gl.isContextLost()) {
      return;
    }
    const previousData = this.renderer.renderingData;

    this.ready = false;
    this.renderer.renderingData = this.renderingData;
    try {
      this.renderPreview(time, device);
    } finally {
      this.renderer.renderingData = previousData;
    }
  }

  private renderPreview (time: number, device: EditorRenderingDevice): void {
    device.prepareFrame();
    const view = this.view;
    const camera = materialPreviewCamera(view);
    const world = camera.world.elements;
    const position = new math.Vector3(world[12], world[13], world[14]);
    const light = new math.Vector3(Math.sin(view.lightYaw) * Math.cos(view.lightPitch), Math.sin(view.lightPitch), Math.cos(view.lightYaw) * Math.cos(view.lightPitch));

    this.renderer.setGlobalMatrix('effects_MatrixVP', camera.viewProjection);
    this.renderer.setGlobalMatrix('effects_MatrixV', camera.view);
    this.renderer.setGlobalMatrix('effects_MatrixInvV', camera.world);
    this.renderer.setGlobalMatrix('_MatrixP', camera.projection);
    this.renderer.setGlobalVector3('effects_WorldSpaceCameraPos', position);
    this.target.initialize();
    this.target.resize(0, 0, this.width, this.height);
    this.renderer.setFramebuffer(this.target);
    this.renderer.clear({ colorAction: TextureLoadAction.clear, clearColor: [0, 0, 0, 0],
      depthAction: TextureLoadAction.clear, clearDepth: 1, stencilAction: TextureLoadAction.clear, clearStencil: 0 });
    this.draw(time, position, light, camera.world);
    this.target.resolve(glContext.COLOR_BUFFER_BIT);
    this.ready = true;
  }

  dispose (): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.ready = false;
    this.release();
    this.target.dispose();
  }
}
