import type { Renderer, RenderingData, RenderPassDestroyOptions } from '@galacean/effects';
import {
  COPY_VERTEX_SHADER, COPY_FRAGMENT_SHADER, glContext, Material, math,
  ClearFlag, DrawPass, RenderPass, RenderPassEvent, RendererFeature, ResourceData, SortingCriteria,
  EDITOR_PRIMITIVES_RENDER_GROUP,
} from '@galacean/effects';
import type { Editor3D } from '../editor-3d';

/** Renderer-owned overlay pass reused by the active editor. */
export class EditorPrimitivesRendererFeature extends RendererFeature {
  private primitivesPass: EditorPrimitivesPass;
  editor?: Editor3D;

  constructor (editor: Editor3D) {
    super();
    this.editor = editor;
  }

  override create (renderer: Renderer): void {
    this.primitivesPass = new EditorPrimitivesPass(renderer, this);
  }

  override addRenderPasses (renderer: Renderer, data: RenderingData): void {
    const editor = this.editor;
    const camera = data.cameraData!.camera;

    if (!editor?.enabled || editor.isDisposed || !editor.visible || camera !== editor.composition?.camera) { return; }
    renderer.enqueuePass(this.primitivesPass);
  }

  override dispose (): void {
    this.active = false;
    this.editor = undefined;
    this.primitivesPass.dispose();
  }
}

class EditorPrimitivesPass extends RenderPass {
  private readonly depthCopyMaterial: Material;

  constructor (renderer: Renderer, private readonly feature: EditorPrimitivesRendererFeature) {
    super(renderer);
    this.name = 'EditorPrimitivesPass';
    this.renderPassEvent = RenderPassEvent.AfterRendering;

    this.depthCopyMaterial = Material.create(renderer.engine, {
      shader: {
        name: 'CopyDepth',
        vertex: COPY_VERTEX_SHADER,
        fragment: COPY_FRAGMENT_SHADER,
        macros: [['DEPTH_TEXTURE', 1]],
      },
    });
    this.depthCopyMaterial.colorMask = false;
    this.depthCopyMaterial.blending = false;
    this.depthCopyMaterial.depthTest = true;
    this.depthCopyMaterial.depthFunc = glContext.ALWAYS;
    this.depthCopyMaterial.depthMask = true;
    this.depthCopyMaterial.stencilTest = false;
    this.depthCopyMaterial.culling = false;
    // Allow one depth-24 quantization step for coplanar scene helpers.
    this.depthCopyMaterial.setFloat('uDepthBias', 1 / 16777216);
  }

  override execute (renderer: Renderer, data: RenderingData): void {
    const editor = this.feature.editor;

    if (!editor || editor.isDisposed) { return; }
    const viewport = editor.viewportSize;

    renderer.setGlobalVector4('effects_GizmoViewportSize', new math.Vector4(viewport.x, viewport.y, 0, 0));
    const sceneDepth = data.frameData.get(ResourceData).cameraDepth;
    const target = renderer.getFramebuffer();

    if (sceneDepth && sceneDepth !== target?.getDepthTexture()) {
      renderer.blit(sceneDepth, target, this.depthCopyMaterial);
      this.depthCopyMaterial.setTexture('_MainTex', renderer.engine.assetServer.transparentTexture);
    }
    editor.gizmos.forEach(gizmo => {
      if (gizmo.visible && !gizmo.isActive) { gizmo.draw(renderer); }
    });
    editor.updateBillboards();
    const list = renderer.createRendererList({
      cullingResults: data.cullResults!,
      sortingCriteria: SortingCriteria.RendererPriority,
      group: EDITOR_PRIMITIVES_RENDER_GROUP,
    });

    data.drawPass = DrawPass.Forward;
    renderer.drawRendererList(list);
    editor.drawComponentVisualizers(renderer);
    const active = editor.activeGizmo;

    if (active?.visible) {
      renderer.clear(ClearFlag.Depth);
      active.draw(renderer);
    }
    renderer.clear(ClearFlag.Depth);
    editor.directionGizmo.drawGizmo(renderer);
  }

  override dispose (options?: RenderPassDestroyOptions): void {
    if (this.isDisposed) {
      return;
    }
    this.depthCopyMaterial.dispose();
    super.dispose(options);
  }
}
