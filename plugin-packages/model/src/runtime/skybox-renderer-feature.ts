import type { Renderer, RenderingData } from '@galacean/effects';
import { DrawPass, RenderPass, RenderPassEvent, RendererFeature, SortingCriteria } from '@galacean/effects';
import type { SkyboxComponent } from '../plugin/skybox-component';
import { SKYBOX_RENDER_GROUP } from './common';
import { getProbeCaptureStates } from './reflection-probes';

/** Schedules the current scene's skyboxes before ordinary objects. */
export class SkyboxRendererFeature extends RendererFeature {
  private skyboxPass: SkyboxPass;

  override create (renderer: Renderer): void {
    this.skyboxPass = new SkyboxPass(renderer);
  }

  override addRenderPasses (renderer: Renderer, data: RenderingData): void {
    const skyboxes = data.cullResults!.groups.get(SKYBOX_RENDER_GROUP) as SkyboxComponent[] | undefined;

    if (skyboxes) {
      for (const skybox of skyboxes) {
        skybox.setupDefaultReflection(renderer);
      }
      renderer.enqueuePass(this.skyboxPass);
    } else {
      getProbeCaptureStates(data)?.skybox?.setupDefaultReflection(renderer);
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
    const list = renderer.createRendererList({
      cullingResults: data.cullResults!,
      sortingCriteria: SortingCriteria.RendererPriority,
      group: SKYBOX_RENDER_GROUP,
    });

    data.drawPass = DrawPass.Forward;
    renderer.drawRendererList(list);
  }
}
