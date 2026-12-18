import type { Renderer, RenderingData } from '@galacean/effects';
import { DrawPass, RenderPass, RenderPassEvent, RendererFeature } from '@galacean/effects';

export const SKYBOX_RENDER_GROUP = 'model-skybox';

/** Schedules the current scene's skyboxes before ordinary objects. */
export class SkyboxRendererFeature extends RendererFeature {
  private skyboxPass: SkyboxPass;

  override create (renderer: Renderer): void {
    this.skyboxPass = new SkyboxPass(renderer);
  }

  override addRenderPasses (renderer: Renderer, data: RenderingData): void {
    if (data.renderList.groups.has(SKYBOX_RENDER_GROUP)) {
      renderer.enqueuePass(this.skyboxPass);
    }
  }

  override dispose (): void {
    this.skyboxPass.dispose();
  }
}

class SkyboxPass extends RenderPass {
  constructor (renderer: Renderer) {
    super(renderer);
    this.name = 'SkyboxPass';
    this.renderPassEvent = RenderPassEvent.BeforeRenderingSkybox;
  }

  override execute (renderer: Renderer, data: RenderingData): void {
    data.drawPass = DrawPass.Forward;
    renderer.drawRenderers(data.renderList.groups.get(SKYBOX_RENDER_GROUP)!);
  }
}
