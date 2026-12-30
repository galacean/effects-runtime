import type { Renderer, RenderingData } from '@galacean/effects';
import { DrawPass, RenderPass, RenderPassEvent, RendererFeature } from '@galacean/effects';
import type { SkyboxComponent } from '../plugin/skybox-component';

export const SKYBOX_RENDER_GROUP = 'model-skybox';

/** Schedules the current scene's skyboxes before ordinary objects. */
export class SkyboxRendererFeature extends RendererFeature {
  private skyboxPass: SkyboxPass;

  override create (renderer: Renderer): void {
    this.skyboxPass = new SkyboxPass(renderer);
  }

  override addRenderPasses (renderer: Renderer, data: RenderingData): void {
    const skyboxes = data.renderList.groups.get(SKYBOX_RENDER_GROUP) as SkyboxComponent[] | undefined;

    if (skyboxes) {
      for (const skybox of skyboxes) {
        skybox.setupDefaultReflection(renderer);
      }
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
    const skyboxes = data.renderList.groups.get(SKYBOX_RENDER_GROUP)!;

    data.drawPass = DrawPass.Forward;
    renderer.drawRendererList(renderer.createRendererList(skyboxes));
  }
}
