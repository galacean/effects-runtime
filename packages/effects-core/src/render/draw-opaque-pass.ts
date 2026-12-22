import { RenderPass, RenderPassEvent } from './render-pass';
import type { Renderer } from './renderer';

/** Initializes the scene target before sky and object rendering. */
export class DrawOpaquePass extends RenderPass {
  constructor (renderer: Renderer) {
    super(renderer);
    this.renderPassEvent = RenderPassEvent.BeforeRenderingOpaques;
    this.name = 'DrawOpaquePass';
  }
}
