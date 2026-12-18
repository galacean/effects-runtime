import type { Geometry, Material, MaterialOverrides, Renderer, RenderingData } from '@galacean/effects';
import { DrawPass, RenderPass, RenderPassEvent, RendererFeature, VertexElementType, ViewFlags, ViewMode, spec } from '@galacean/effects';

const viewOverrides = {
  [ViewMode.Lit]: undefined,
  [ViewMode.Unlit]: { macros: { MATERIAL_UNLIT: true } },
  [ViewMode.Wireframe]: undefined,
  [ViewMode.Clay]: createDebugOverrides('DEBUG_DIFFUSE'),
  [ViewMode.BaseColor]: createDebugOverrides('DEBUG_BASECOLOR'),
  [ViewMode.WorldNormal]: createDebugOverrides('DEBUG_NORMAL'),
  [ViewMode.Metallic]: createDebugOverrides('DEBUG_METALLIC'),
  [ViewMode.Roughness]: createDebugOverrides('DEBUG_ROUGHNESS'),
  [ViewMode.MaterialAO]: createDebugOverrides('DEBUG_OCCLUSION'),
  [ViewMode.Opacity]: createDebugOverrides('DEBUG_ALPHA'),
  [ViewMode.Emissive]: createDebugOverrides('DEBUG_EMISSIVE'),
  [ViewMode.UV]: createDebugOverrides('DEBUG_UV'),
};

function createDebugOverrides (macro: string): MaterialOverrides {
  return { macros: { DEBUG_OUTPUT: true, [macro]: true }, blending: false };
}

/** 缺少当前视图所需的数据时，该子网格沿用原材质。 */
export function getModelViewOverrides (mode: ViewMode, geometry: Geometry, material: Material): MaterialOverrides | undefined {
  const overrides = viewOverrides[mode];

  if (!overrides) {
    return;
  }

  if (mode === ViewMode.Unlit && material.isMacroEnabled('MATERIAL_UNLIT')) {
    return;
  }

  const id = material.shader.shaderData.id;
  const requiresPBR = mode === ViewMode.Metallic || mode === ViewMode.Roughness || mode === ViewMode.Emissive || mode === ViewMode.Clay;
  const supportsMode = id === spec.BuiltinObjectGUID.PBRShader || id === spec.BuiltinObjectGUID.UnlitShader && !requiresPBR;
  const missing = !supportsMode
    || mode === ViewMode.UV && !geometry.getVertexBuffer(VertexElementType.TexCoord0)
    || mode === ViewMode.WorldNormal && !geometry.getVertexBuffer(VertexElementType.Normal)
    || mode === ViewMode.MaterialAO && !material.isMacroEnabled('HAS_OCCLUSION_MAP');

  return missing ? undefined : overrides;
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
    data.drawPass = DrawPass.Wireframe;
    renderer.drawRenderers(data.renderList.objects);
  }
}
