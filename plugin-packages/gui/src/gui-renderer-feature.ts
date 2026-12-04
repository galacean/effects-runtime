import { RenderPass, RenderPassEvent, RendererFeature } from '@galacean/effects';
import type { Renderer, RenderingData } from '@galacean/effects';
import type { WindowRootControl } from './core/roots';

/** Draw every registered screen-space canvas at the frame's final output. */
export class GUIRendererFeature extends RendererFeature {
  private pass: DrawScreenSpaceUIPass;

  constructor (private readonly windowRoot: WindowRootControl) {
    super();
  }

  override create (renderer: Renderer): void {
    this.pass = new DrawScreenSpaceUIPass(renderer, this.windowRoot);
  }

  override addRenderPasses (renderer: Renderer, data: RenderingData): void {
    const { isLastCamera } = data.cameraData!;

    if (isLastCamera) {
      renderer.enqueuePass(this.pass);
    }
  }

  override dispose (): void {
    this.pass.dispose();
  }
}

class DrawScreenSpaceUIPass extends RenderPass {
  constructor (renderer: Renderer, private readonly windowRoot: WindowRootControl) {
    super(renderer);
    this.name = 'DrawScreenSpaceUIPass';
    // Scene helpers use AfterRendering; the window UI is drawn after them.
    this.renderPassEvent = RenderPassEvent.AfterRendering + 100;
  }

  override execute (renderer: Renderer, data: RenderingData): void {
    renderer.setFramebuffer(data.cameraData?.targetTexture ?? null);
    this.windowRoot.render();
  }
}
