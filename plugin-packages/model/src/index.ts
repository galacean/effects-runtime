import * as EFFECTS from '@galacean/effects';
import type { spec } from '@galacean/effects';
import { logger, registerPlugin } from '@galacean/effects';
import { ModelPlugin } from './plugin';
import type { ReflectionProbeUsage } from './runtime/reflection-probe-options';
import type { ShadowCastingMode } from './runtime/shadow-options';

registerPlugin('model', ModelPlugin);

/**
 * 插件版本号
 */
export const version = __VERSION__;

export type BaseTransform = spec.BaseItemTransform;
export type ModelBaseItem = spec.BaseItem;
export type ModelItemLight = spec.ModelLightItem;
export type ModelLightContent = spec.ModelLightContent;
export type ModelTextureTransform = spec.ModelTextureTransform;
export type ModelItemBoundingBox = spec.ModelItemBoundingBox;
export type ModelItemBoundingSphere = spec.ModelItemBoundingSphere;
export type ModelItemBounding = spec.ModelItemBounding;
export type ModelLightBaseOptions = spec.ModelLightBaseOptions;
export type ModelLightPointOptions = spec.ModelLightPointOptions;
export type ModelLightSpotOptions = spec.ModelLightSpotOptions;
export type ModelLightDirOptions = spec.ModelLightDirOptions;
export type ModelAmbientLightOptions = spec.ModelAmbientLightOptions;
export type ModelLightOptions = spec.ModelLightOptions;

export type ModelItemMesh = spec.ModelMeshItem<'studio'>;
export type ModelMeshContent = spec.ModelMeshItemContent<'studio'>;
export type ModelMeshOptions = spec.ModelMeshOptions<'studio'>;
export type ModelSkinOptions = spec.SkinOptions<'studio'>;
export type ModelPrimitiveOptions = spec.PrimitiveOptions<'studio'>;
export type ModelMaterialUnlitOptions = spec.MaterialUnlitOptions<'studio'>;
export type ModelMaterialPBROptions = spec.MaterialPBROptions<'studio'>;
export type ModelMaterialHariOptions = spec.MaterialHairOptions<'studio'>;
export type ModelMaterialOptions = spec.MaterialOptions<'studio'>;
export type ModelTreeOptions = spec.ModelTreeOptions<'studio'>;
export type ModelTreeContent = spec.ModelTreeContent<'studio'>;
export type ModelAnimTrackOptions = spec.ModelAnimTrackOptions<'studio'>;
export type ModelAnimationOptions = spec.ModelAnimationOptions<'studio'>;

export type ModelMeshSkinData = spec.SkinData;
export type ModelMeshMorphData = spec.MorphData;
export type ModelMeshPrimitiveData = spec.PrimitiveData;
export interface MeshComponentData extends spec.RendererComponentData {
  geometry: spec.DataPath,
  materials: spec.DataPath[],
  rootBone?: spec.DataPath,
  morph?: ModelMeshMorphData,
  interaction?: ModelItemBounding,
  shadowCastingMode?: ShadowCastingMode,
  receiveShadows?: boolean,
  reflectionProbeUsage?: ReflectionProbeUsage,
  probeAnchor?: spec.DataPath | null,
}

// TODO: spec.SkyboxComponentData 支持 environmentTexture 和 backgroundIntensity 后移除此接口。
export interface SkyboxComponentData extends spec.ComponentData {
  renderable: boolean,
  intensity: number,
  reflectionsIntensity: number,
  environmentTexture: spec.DataPath,
  backgroundIntensity?: number,
}
export type AnimationComponentData = spec.AnimationComponentData;

export * from './gltf';
export * from './plugin';
export * from './runtime';
export * from './utility';

logger.info(`Plugin model version: ${version}.`);

if (version !== EFFECTS.version) {
  console.error(
    '注意：请统一 Model 插件与 Player 版本，不统一的版本混用会有不可预知的后果！',
    '\nAttention: Please ensure the Model plugin is synchronized with the Player version. Mixing and matching incompatible versions may result in unpredictable consequences!'
  );
}
