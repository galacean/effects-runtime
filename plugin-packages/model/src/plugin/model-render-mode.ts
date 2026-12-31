import type { Geometry, Material, Renderer, RenderingData } from '@galacean/effects';
import { DrawPass, RenderPass, RenderPassEvent, RendererFeature, SortingCriteria, VertexElementType, ViewFlags, ViewMode, spec } from '@galacean/effects';

/** 缺少当前视图所需的数据时，该子网格沿用原材质。 */
export function supportsModelView (mode: ViewMode, geometry: Geometry, material: Material): boolean {
  if (mode === ViewMode.Unlit && material.isMacroEnabled('MATERIAL_UNLIT')) {
    return false;
  }

  const id = material.shader.shaderData.id;
  const requiresPBR = mode === ViewMode.Metallic || mode === ViewMode.Roughness || mode === ViewMode.Emissive || mode === ViewMode.Clay;
  const supportsMode = id === spec.BuiltinObjectGUID.PBRShader || id === spec.BuiltinObjectGUID.UnlitShader && !requiresPBR;
  const missing = !supportsMode
    || mode === ViewMode.UV && !geometry.getVertexBuffer(VertexElementType.TexCoord0)
    || mode === ViewMode.WorldNormal && !geometry.getVertexBuffer(VertexElementType.Normal)
    || mode === ViewMode.MaterialAO && !material.isMacroEnabled('HAS_OCCLUSION_MAP');

  return !missing;
}

export class ModelRenderModeFeature extends RendererFeature {
  private meshEdgesPass: ModelMeshEdgesPass;

  override create (renderer: Renderer): void {
    this.meshEdgesPass = new ModelMeshEdgesPass(renderer);
  }

  override addRenderPasses (renderer: Renderer, data: RenderingData): void {
    const { camera } = data.cameraData!;

    if (camera.renderMode !== ViewMode.Wireframe && (camera.renderFlags & ViewFlags.MeshEdges) !== 0) {
      renderer.enqueuePass(this.meshEdgesPass);
    }
  }

  override dispose (): void {
    this.meshEdgesPass.dispose();
  }
}

class ModelMeshEdgesPass extends RenderPass {
  constructor (renderer: Renderer) {
    super(renderer);
    this.name = 'ModelMeshEdgesPass';
    this.renderPassEvent = RenderPassEvent.AfterRenderingTransparents;
  }

  override execute (renderer: Renderer, data: RenderingData): void {
    const list = renderer.createRendererList({
      cullingResults: data.cullResults!,
      sortingCriteria: SortingCriteria.RendererPriority,
    });

    data.drawPass = DrawPass.Wireframe;
    renderer.setGlobalMacro('PREVIEW_BORDER', true);
    renderer.drawRendererList(list);
    renderer.setGlobalMacro('PREVIEW_BORDER', false);
  }
}
