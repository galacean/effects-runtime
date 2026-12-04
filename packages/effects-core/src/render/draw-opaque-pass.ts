import { TextureLoadAction } from '../texture/types';
import { RenderPass, RenderPassEvent } from './render-pass';
import type { Renderer } from './renderer';
import type { RenderingData } from './rendering-data';

/** Initializes the scene target before sky and object rendering. */
export class DrawOpaquePass extends RenderPass {
  constructor (renderer: Renderer) {
    super(renderer);
    this.renderPassEvent = RenderPassEvent.BeforeRenderingOpaques;
    this.name = 'DrawOpaquePass';
  }

  override execute (renderer: Renderer, data: RenderingData): void {
    // Compositions share color, but never depth or stencil. Offscreen color starts transparent.
    renderer.clear({
      colorAction: data.cameraData?.postProcessEnabled ? TextureLoadAction.clear : undefined,
      clearColor: [0, 0, 0, 0],
      depthAction: TextureLoadAction.clear,
      stencilAction: TextureLoadAction.clear,
    });
  }
}
