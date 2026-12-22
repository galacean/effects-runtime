import { generateGUID, spec } from '@galacean/effects';
import type { LightComponentOptions } from '@galacean/effects-plugin-model';
import { createSceneItemData, type SceneItemOptions } from '../../features/scene/factories/scene-item-factory';

/** Scene components for inspecting editor markers, directions and selected bounds. */
export function addGizmoShowcase (scene: spec.JSONScene): void {
  const composition = scene.compositions[0];
  const root: spec.VFXItemData = {
    id: generateGUID(), name: 'Gizmo Gallery', dataType: spec.DataType.VFXItemData, type: spec.ItemType.null,
    duration: composition.duration, endBehavior: spec.EndBehavior.freeze, components: [], children: [],
    transform: {
      position: { x: -40, y: 0, z: 0 }, eulerHint: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 },
    },
  };

  scene.items.push(root);
  composition.children!.push({ id: root.id });
  const add = (entry: SceneItemOptions, position: spec.vec3, rotation: spec.vec3 = [0, 0, 0]) => {
    const { item, objects } = createSceneItemData(entry, composition.duration);

    item.parentId = root.id;
    item.transform.position = { x: position[0], y: position[1], z: position[2] };
    item.transform.eulerHint = { x: rotation[0], y: rotation[1], z: rotation[2] };
    scene.items.push(item);
    scene.components.push(...objects as spec.ComponentData[]);
    root.children!.push({ id: item.id });

    return objects[0];
  };
  const light = (name: string, position: spec.vec3, rotation: spec.vec3, data: LightComponentOptions) => {
    Object.assign(add({ label: name, type: spec.ItemType.light, lightType: data.lightType }, position, rotation), data);
  };

  // Two rows of markers sit behind the material samples, with space for direction and frustum previews.
  light('Directional Light', [-8, 8, -9], [35, -35, 0], {
    lightType: spec.LightType.directional, color: { r: 1, g: 1, b: 1, a: 1 }, intensity: 1.5,
  });
  light('Point Light', [-4, 8, -9], [0, 0, 0], {
    lightType: spec.LightType.point, color: { r: 1, g: 0.75, b: 0.5, a: 1 }, intensity: 5, range: 2.5,
  });
  light('Spot Light', [0, 8, -9], [60, 0, 0], {
    lightType: spec.LightType.spot, color: { r: 0.6, g: 0.8, b: 1, a: 1 }, intensity: 8,
    range: 4, innerConeAngle: Math.PI / 12, outerConeAngle: Math.PI / 6,
  });
  light('Ambient Light', [4, 8, -9], [0, 0, 0], {
    lightType: spec.LightType.ambient, color: { r: 0.6, g: 0.75, b: 1, a: 1 }, intensity: 0.05,
  });
  // Authored cameras remain disabled so they do not take over the scene view.
  const camera = add({ label: 'Scene Camera', type: spec.ItemType.camera }, [8, 8, -9], [-35, -60, 0]) as spec.CameraControllerData;

  camera.options.fov = 35;
  add({ label: 'Skybox', type: spec.ItemType.skybox }, [-6, 4.5, -9]);
  add({ label: 'Post Process Volume', type: spec.ItemType.postProcessVolume }, [-2, 4.5, -9]);
  add({ label: 'Audio Source', type: spec.ItemType.audio }, [2, 4.5, -9]);
  add({ label: 'Particle System', type: spec.ItemType.particle }, [6, 4.5, -9]);

  const rows = [
    { names: ['Directional', 'Point', 'Spot', 'Ambient', 'Camera'], startX: -8, y: 7 },
    { names: ['Skybox', 'Post Process', 'Audio', 'Particles'], startX: -6, y: 3.5 },
  ];

  for (const row of rows) {
    for (const [index, name] of row.names.entries()) {
      const label = add({ label: name, type: spec.ItemType.text }, [row.startX + index * 4, row.y, -9], [20, 0, 0]) as spec.TextComponentData;

      label.options.fontSize = 32;
      label.options.lineHeight = 40;
    }
  }
}
