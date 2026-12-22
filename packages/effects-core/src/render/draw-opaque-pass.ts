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
    const { cameraData } = data;

    // Compositions share color unless this view requests a clear or a post-processing target.
    renderer.clear({
      colorAction: cameraData?.clearColor || cameraData?.postProcessEnabled ? TextureLoadAction.clear : undefined,
      clearColor: cameraData?.clearColor ?? [0, 0, 0, 0],
      depthAction: TextureLoadAction.clear,
      stencilAction: TextureLoadAction.clear,
    });
  }
}
