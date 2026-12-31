import type { spec } from '@galacean/effects';
import { addDefaultSkyboxResources } from '../../features/scene/factories/default-skybox';
import { applyRenderPreset, RenderPreset } from '../../features/scene/factories/render-presets';

export const studioName = 'Material Court';

// 加载已烘焙的场景，打开示例不依赖 WebGPU。
export async function createDefaultDemoScene (): Promise<spec.JSONScene> {
  const response = await fetch(new URL('../assets/studio/scene.json', import.meta.url));
  const scene: spec.JSONScene = await response.json();

  for (const image of scene.images) {
    image.url = new URL(`../assets/studio/maps/${image.url}`, import.meta.url).href;
  }
  scene.bins![0].url = new URL('../assets/studio/lighting.bin', import.meta.url).href;
  scene.renderSettings = applyRenderPreset(RenderPreset.PC, scene.renderSettings);
  addDefaultSkyboxResources(scene);

  return scene;
}
