import type { Material, spec } from '@galacean/effects';
import { ModelMeshComponent } from '@galacean/effects-plugin-model';

export function applyMaterialData (material: Material, data: spec.MaterialData): void {
  material.setData(data);
  for (const object of Object.values(material.engine.effectsObjectServer.objectsCache)) {
    if (!(object instanceof ModelMeshComponent) || !object.content?.isBuilt || !object.sceneManager) { continue; }
    for (const subMesh of object.content.subMeshes) {
      if (subMesh.getEffectsMaterial() === material) {
        subMesh.setMaterial(material);
        subMesh.build(object.sceneManager.maxLightCount, object.sceneManager.skybox);
      }
    }
  }
}
