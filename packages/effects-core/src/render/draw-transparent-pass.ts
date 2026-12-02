import { RenderPass, RenderPassEvent } from './render-pass';
import type { Renderer } from './renderer';
import type { RenderingData } from './rendering-data';

/** Draws the existing priority-ordered object list. */
export class DrawTransparentPass extends RenderPass {
  constructor (renderer: Renderer) {
    super(renderer);
    this.renderPassEvent = RenderPassEvent.BeforeRenderingTransparents;
    this.name = 'DrawTransparentPass';
  }

  override execute (renderer: Renderer, data: RenderingData): void {
    renderer.drawRenderers(data.renderList.objects);
  }
}
