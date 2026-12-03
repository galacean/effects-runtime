import { spec, type Engine } from '@galacean/effects';
import { addDefaultSkyboxResources } from '../../features/scene/factories/default-skybox';
import { createSceneItemData } from '../../features/scene/factories/scene-item-factory';
import { createVectorStrokeScene } from './vector-stroke-scene';
import { addMaterialShowcase } from './material-showcase';
import { addGizmoShowcase } from './gizmo-showcase';

export function createDefaultDemoScene (engine: Engine): spec.JSONScene {
  const scene = createVectorStrokeScene();
  const composition = scene.compositions[0];
  const { item, objects } = createSceneItemData({ type: spec.ItemType.skybox, label: 'Skybox' }, composition.duration);

  addDefaultSkyboxResources(scene);
  scene.items.push(item as spec.VFXItemData);
  scene.components.push(...objects as spec.ComponentData[]);
  composition.children!.push({ id: item.id });
  addMaterialShowcase(scene, engine);
  addGizmoShowcase(scene);

  return scene;
}
