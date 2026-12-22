import type { spec } from '@galacean/effects';
import { createSceneItemData as createItemData, type PrimitiveType, type SceneItemOptions as ItemOptions } from '@galacean/effects-plugin-editor-gizmo';
import type { ModelLightType } from '@galacean/effects-plugin-model';
import { defaultSkyboxOptions } from './default-skybox';

interface MeshItemOptions extends ItemOptions {
  type: spec.ItemType.mesh,
  primitive: PrimitiveType,
}

interface LightItemOptions extends ItemOptions {
  type: spec.ItemType.light,
  lightType: ModelLightType,
}

interface BasicItemOptions extends ItemOptions {
  type: Exclude<spec.ItemType, spec.ItemType.mesh | spec.ItemType.light>,
}

export type SceneItemOptions = MeshItemOptions | LightItemOptions | BasicItemOptions;

/** Keep the scene view camera in control and supply the bundled environment. */
export function createSceneItemData (entry: SceneItemOptions, duration: number) {
  return createItemData({
    cameraEnabled: false,
    includeBuiltinShaders: false,
    environmentTexture: defaultSkyboxOptions.environmentTexture,
    ...entry,
  }, duration);
}
