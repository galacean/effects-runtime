import { ViewMode } from '../camera';
import { RenderPass, RenderPassEvent } from './render-pass';
import type { Renderer } from './renderer';
import { DrawPass, type RenderingData } from './rendering-data';

/** Draws the existing priority-ordered object list. */
export class DrawTransparentPass extends RenderPass {
  constructor (renderer: Renderer) {
    super(renderer);
    this.renderPassEvent = RenderPassEvent.BeforeRenderingTransparents;
    this.name = 'DrawTransparentPass';
  }

  override execute (renderer: Renderer, data: RenderingData): void {
    const mode = data.cameraData!.camera.renderMode;
    const wireframe = mode === ViewMode.Wireframe;
    const list = renderer.createRendererList(data.renderList.objects);

    data.drawPass = wireframe ? DrawPass.Wireframe : DrawPass.Forward;
    if (mode === ViewMode.Lit) {
      renderer.drawRendererList(list);

      return;
    }

    const keyword = wireframe ? 'PREVIEW_BORDER' : 'DEBUG_OUTPUT';

    renderer.setGlobalMacro(keyword, true);
    if (!wireframe) {
      renderer.setGlobalInt('_DebugMaterialMode', mode);
    }
    renderer.drawRendererList(list);
    renderer.setGlobalMacro(keyword, false);
  }
}
