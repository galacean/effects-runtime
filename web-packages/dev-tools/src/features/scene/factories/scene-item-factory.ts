import { createSceneItemData as createItemData, type SceneItemOptions } from '@galacean/effects-plugin-editor-gizmo';
import { defaultSkyboxOptions } from './default-skybox';

export type { SceneItemOptions };

/** Keep the scene view camera in control and supply the bundled environment. */
export function createSceneItemData (entry: SceneItemOptions, duration: number) {
  return createItemData({
    cameraEnabled: false,
    includeBuiltinShaders: false,
    environmentTexture: defaultSkyboxOptions.environmentTexture,
    ...entry,
  }, duration);
}
