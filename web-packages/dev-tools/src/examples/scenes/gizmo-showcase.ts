import { generateGUID, spec } from '@galacean/effects';

/** Scene components for inspecting editor markers, directions and selected bounds. */
export function addGizmoShowcase (scene: spec.JSONScene): void {
  const composition = scene.compositions[0];
  const root: spec.VFXItemData = {
    id: generateGUID(), name: 'Scene Helpers', dataType: spec.DataType.VFXItemData, type: spec.ItemType.null,
    duration: composition.duration, endBehavior: spec.EndBehavior.freeze, components: [], children: [],
    transform: {
      position: { x: -40, y: 0, z: 0 }, eulerHint: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 },
    },
  };

  scene.items.push(root);
  composition.children!.push({ id: root.id });
  const add = (name: string, type: spec.ItemType, position: spec.vec3, rotation: spec.vec3, component: Omit<spec.ComponentData, 'item'>) => {
    const item: spec.VFXItemData = {
      id: generateGUID(), name, dataType: spec.DataType.VFXItemData, type, parentId: root.id,
      duration: composition.duration, endBehavior: spec.EndBehavior.freeze,
      components: [{ id: component.id }], children: [],
      transform: {
        position: { x: position[0], y: position[1], z: position[2] },
        eulerHint: { x: rotation[0], y: rotation[1], z: rotation[2] }, scale: { x: 1, y: 1, z: 1 },
      },
    };

    scene.items.push(item);
    scene.components.push({ ...component, item: { id: item.id } });
    root.children!.push({ id: item.id });
  };
  const light = (data: Omit<spec.ModelLightComponentData, 'id' | 'dataType' | 'item'>): Omit<spec.ModelLightComponentData, 'item'> => ({
    id: generateGUID(), dataType: spec.DataType.LightComponent, ...data,
  });

  add('Directional Light', spec.ItemType.light, [0, 4, 0], [35, -35, 0], light({
    lightType: spec.LightType.directional, color: { r: 1, g: 1, b: 1, a: 1 }, intensity: 1.5,
  }));
  add('Point Light', spec.ItemType.light, [-7, 2.5, -10], [0, 0, 0], light({
    lightType: spec.LightType.point, color: { r: 1, g: 0.75, b: 0.5, a: 1 }, intensity: 5, range: 2.5,
  }));
  add('Spot Light', spec.ItemType.light, [0, 4, -10], [60, 0, 0], light({
    lightType: spec.LightType.spot, color: { r: 0.6, g: 0.8, b: 1, a: 1 }, intensity: 8,
    range: 4, innerConeAngle: Math.PI / 12, outerConeAngle: Math.PI / 6,
  }));
  add('Ambient Light', spec.ItemType.light, [7, 2.5, -10], [0, 0, 0], light({
    lightType: spec.LightType.ambient, color: { r: 0.6, g: 0.75, b: 1, a: 1 }, intensity: 0.05,
  }));
  const sceneCamera: Omit<spec.CameraControllerData, 'item'> = {
    id: generateGUID(), dataType: spec.DataType.CameraController, enabled: false,
    options: { fov: 35, near: 0.1, far: 100, clipMode: spec.CameraClipMode.portrait },
  };
  const modelCamera: Omit<spec.ModelCameraComponentData, 'item'> = {
    id: generateGUID(), dataType: spec.DataType.CameraComponent, enabled: false,
    fov: 50, aspect: 16 / 9, near: 0.1, far: 100, clipMode: spec.CameraClipMode.portrait,
  };

  // Keep authored cameras visible in the editor without taking over the scene view.
  add('Scene Camera', spec.ItemType.camera, [-11, 3.5, 2], [0, 0, 0], sceneCamera);
  add('Model Camera', spec.ItemType.camera, [11, 3.5, 2], [0, 0, 0], modelCamera);
}
