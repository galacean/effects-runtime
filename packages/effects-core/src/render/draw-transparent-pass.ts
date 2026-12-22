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
    data.drawPass = data.cameraData!.camera.renderMode === ViewMode.Wireframe ? DrawPass.Wireframe : DrawPass.Forward;
    renderer.drawRenderers(data.renderList.objects);
  }
}
