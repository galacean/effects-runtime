import { Geometry, Material, VFXItem, math, spec, type Composition } from '@galacean/effects';
import { ModelMeshComponent, fetchPBRShaderCode, fetchUnlitShaderCode, PBRShaderGUID, UnlitShaderGUID } from '@galacean/effects-plugin-model';

export function createModelTriangle (composition: Composition, unlit = false) {
  const { engine } = composition;
  const item = new VFXItem(engine);
  const component = item.addComponent(ModelMeshComponent);
  const geometry = Geometry.create(engine, {
    attributes: {
      aPos: { size: 3, data: new Float32Array([-1, -1, 0, 1, -1, 0, 0, 1, 0]) },
      aNormal: { size: 3, data: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]) },
      aUV: { size: 2, data: new Float32Array([0, 0, 1, 0, 0, 1]) },
    },
    drawCount: 3,
  });
  const { vertexShaderCode, fragmentShaderCode } = unlit ? fetchUnlitShaderCode() : fetchPBRShaderCode();
  const material = Material.create(engine, { shader: { vertex: vertexShaderCode, fragment: fragmentShaderCode } });

  material.shader.shaderData.id = unlit ? UnlitShaderGUID : PBRShaderGUID;
  item.type = spec.ItemType.mesh;
  material.setColor('_BaseColorFactor', new math.Color(1, 1, 1, 1));
  item.addSceneAssets([geometry, material]);
  component.fromData({
    id: component.getInstanceId(), dataType: spec.DataType.MeshComponent, item: { id: item.getInstanceId() },
    geometry: { id: geometry.getInstanceId() }, materials: [{ id: material.getInstanceId() }],
    interaction: { type: spec.ModelBoundingType.box, center: [0, 0, 0], size: [1, 1, 1] },
  });
  composition.addItem(item);

  return { item, component, geometry, material };
}
