import {
  ContextItem, DrawPass, FilterMode, RenderPass, RenderPassEvent, RenderTextureFormat, ResourceData, TextureLoadAction, ViewMode, glContext,
  type GPUFramebuffer, type Renderer, type RenderingData, type Texture,
} from '@galacean/effects';

/** Shared by the selection outline and depth-tested editor primitives for one camera. */
export class EditorSceneDepth extends ContextItem {
  needsTexture = false;
  texture?: Texture;
  target?: GPUFramebuffer;

  override reset (): void {
    this.needsTexture = false;
    this.texture = undefined;
    this.target = undefined;
  }
}

/** Draw the original surfaces once when the main pass cannot supply depth. */
export class SceneDepthPass extends RenderPass {
  constructor (renderer: Renderer) {
    super(renderer);
    this.name = 'SceneDepthPass';
    this.renderPassEvent = RenderPassEvent.BeforeRenderingPostProcessing;
  }

  override execute (renderer: Renderer, data: RenderingData): void {
    const sceneDepth = data.frameData.getOrCreate(EditorSceneDepth);
    const { camera, targetTexture } = data.cameraData!;
    const cameraDepth = data.frameData.get(ResourceData).cameraDepth;

    // Gizmos can use the bound depth buffer directly. Outlines need a readable texture.
    if (camera.renderMode !== ViewMode.Wireframe && (cameraDepth || !sceneDepth.needsTexture)) {
      sceneDepth.texture = cameraDepth;

      return;
    }

    const target = renderer.getFramebuffer();
    const viewport = renderer.getViewport();
    const width = targetTexture?.viewport[2] ?? renderer.getWidth();
    const height = targetTexture?.viewport[3] ?? renderer.getHeight();
    const depth = renderer.getTemporaryRT('EditorSceneDepth', width, height, 24, FilterMode.Nearest, RenderTextureFormat.RGBA32, renderer.msaaSamples);

    sceneDepth.target = depth;
    renderer.setFramebuffer(depth);
    renderer.clear({ depthAction: TextureLoadAction.clear, clearDepth: 1, stencilAction: TextureLoadAction.clear });
    // Replay the scene surfaces with their original depth writes and alpha clipping.
    data.drawPass = DrawPass.Forward;
    renderer.drawRenderers(data.renderList.objects);
    depth.resolve(glContext.DEPTH_BUFFER_BIT);
    sceneDepth.texture = depth.getDepthTexture();
    renderer.setFramebuffer(target);
    renderer.setViewport(...viewport);
  }

  override onCameraCleanup (renderer: Renderer, data: RenderingData): void {
    const depth = data.frameData.get(EditorSceneDepth).target;

    if (depth) {
      renderer.releaseTemporaryRT(depth);
    }
  }
}
