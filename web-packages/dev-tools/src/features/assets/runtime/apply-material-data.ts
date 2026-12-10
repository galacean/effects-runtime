import type { Material, RendererComponent, spec } from '@galacean/effects';
import { MeshComponent } from '@galacean/effects-plugin-model';

export function applyMaterialSlot (renderer: RendererComponent, index: number, material: Material): void {
  renderer.materials[index] = material;
  if (!(renderer instanceof MeshComponent)) { return; }
  const subMesh = renderer.subMeshes[index];

  if (subMesh) {
    subMesh.setMaterial(material);
    if (renderer.isBuilt && renderer.sceneManager) {
      subMesh.build(renderer.sceneManager.maxLightCount, renderer.sceneManager.skybox);
    }
  }
}

export function applyMaterialData (material: Material, data: spec.MaterialData): void {
  material.setData(data);
  for (const object of Object.values(material.engine.effectsObjectServer.objectsCache)) {
    if (!(object instanceof MeshComponent)) { continue; }
    object.materials.forEach((bound, index) => {
      if (bound === material) { applyMaterialSlot(object, index, material); }
    });
  }
}
