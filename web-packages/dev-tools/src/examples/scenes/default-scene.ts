import { spec, type Engine } from '@galacean/effects';
import { addDefaultSkyboxResources } from '../../features/scene/factories/default-skybox';
import { createVectorStrokeScene } from './vector-stroke-scene';
import { addMaterialShowcase } from './material-showcase';
import { addGizmoShowcase } from './gizmo-showcase';

export function createDefaultDemoScene (engine: Engine): spec.JSONScene {
  const scene = createVectorStrokeScene();

  addDefaultSkyboxResources(scene);
  addMaterialShowcase(scene, engine);
  addGizmoShowcase(scene);

  const composition = scene.compositions[0];

  composition.name = 'Gizmo & Material Gallery';
  composition.previewSize = [1280, 960];
  composition.camera.position = [-40, 14, 28];
  composition.camera.rotation = [-20, 0, 0];
  composition.camera.fov = 30;
  composition.camera.clipMode = spec.CameraClipMode.landscape;
  composition.camera.near = 0.1;
  composition.camera.far = 10000;

  return scene;
}
