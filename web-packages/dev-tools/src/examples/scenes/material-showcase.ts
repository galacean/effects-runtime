import { generateGUID, spec, type Engine } from '@galacean/effects';
import { createPrimitiveGeometry, PrimitiveType } from '@galacean/effects-plugin-editor-gizmo';

const gridSize = 7;
const sphereRadius = 0.7;
const spacing = 2;
const galleryOffsetX = -40;

/** Store one sphere geometry shared by every material sample. */
function createSphereGeometryData (engine: Engine): spec.GeometryData {
  const geometry = createPrimitiveGeometry(engine, PrimitiveType.Sphere, {
    radius: sphereRadius, widthSegments: 64, heightSegments: 48,
  });
  const positions = geometry.getAttributeData('a_Position')!;
  const normals = geometry.getAttributeData('a_Normal')!;
  const uvs = geometry.getAttributeData('a_UV1')!;
  const indices = geometry.getIndexData();
  const indexOffset = positions.byteLength + normals.byteLength + uvs.byteLength;
  const buffer = new Uint8Array(indexOffset + indices.byteLength);
  let offset = 0;

  for (const data of [positions, normals, uvs, indices]) {
    buffer.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), offset);
    offset += data.byteLength;
  }
  const vertexCount = positions.length / 3;
  const data: spec.GeometryData = {
    id: generateGUID(), name: 'Material Sphere', dataType: spec.DataType.Geometry, mode: spec.GeometryType.TRIANGLES,
    vertexData: {
      vertexCount,
      channels: [
        { semantic: spec.VertexBufferSemantic.Position, offset: 0, format: spec.VertexFormatType.Float32, dimension: 3 },
        { semantic: spec.VertexBufferSemantic.Normal, offset: positions.byteLength, format: spec.VertexFormatType.Float32, dimension: 3 },
        { semantic: spec.VertexBufferSemantic.Uv, offset: positions.byteLength + normals.byteLength, format: spec.VertexFormatType.Float32, dimension: 2 },
      ],
    },
    indexFormat: spec.IndexFormatType.UInt16, indexOffset,
    subMeshes: [{ offset: 0, vertexCount, indexCount: indices.length }],
    buffer: btoa(Array.from(buffer, byte => String.fromCharCode(byte)).join('')),
  };

  geometry.dispose();

  return data;
}

function createMaterialData (metallic: number, roughness: number): spec.MaterialData {
  // The material input is gamma encoded; its linear reflectance is 0.9.
  const baseColor = Math.pow(0.9, 1 / 2.2);

  return {
    id: generateGUID(), name: 'White / Metallic ' + metallic.toFixed(2) + ' / Roughness ' + roughness.toFixed(2), dataType: spec.DataType.Material,
    shader: { id: spec.BuiltinObjectGUID.PBRShader },
    stringTags: { RenderType: spec.RenderType.Opaque, RenderFace: spec.RenderFace.Front },
    macros: [], ints: {}, vector4s: {}, textures: {},
    floats: { ZWrite: 1, ZTest: 1, _MetallicFactor: metallic, _RoughnessFactor: roughness },
    colors: { _BaseColorFactor: { r: baseColor, g: baseColor, b: baseColor, a: 1 } },
  };
}

function addItem (scene: spec.JSONScene, name: string, type: spec.ItemType, siblings: spec.DataPath[]): spec.VFXItemData {
  const item: spec.VFXItemData = {
    id: generateGUID(), name, dataType: spec.DataType.VFXItemData, type,
    duration: scene.compositions[0].duration, endBehavior: spec.EndBehavior.freeze,
    components: [], children: [],
  };

  scene.items.push(item);
  siblings.push({ id: item.id });

  return item;
}

/** Keep the 3D samples outside the initial 2D view. */
export function addMaterialShowcase (scene: spec.JSONScene, engine: Engine): void {
  const composition = scene.compositions[0];
  const gallery = addItem(scene, 'Metallic / Roughness', spec.ItemType.null, composition.children!);
  const geometry = createSphereGeometryData(engine);
  const center = (gridSize - 1) / 2;

  gallery.transform = {
    position: { x: galleryOffsetX, y: 0, z: 0 },
    eulerHint: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 },
  };
  scene.geometries.push(geometry);
  for (let rowIndex = 0; rowIndex < gridSize; rowIndex++) {
    const metallic = rowIndex / (gridSize - 1);
    const row = addItem(scene, 'Metallic ' + metallic.toFixed(2), spec.ItemType.null, gallery.children!);

    row.parentId = gallery.id;
    row.transform = {
      position: { x: 0, y: 0, z: (center - rowIndex) * spacing },
      eulerHint: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 },
    };
    for (let columnIndex = 0; columnIndex < gridSize; columnIndex++) {
      const roughness = 0.05 + 0.95 * (columnIndex / (gridSize - 1));
      const material = createMaterialData(metallic, roughness);
      const item = addItem(scene, 'Sphere - ' + material.name, spec.ItemType.mesh, row.children!);
      const component: spec.ModelMeshComponentData = {
        id: generateGUID(), dataType: spec.DataType.MeshComponent, item: { id: item.id },
        geometry: { id: geometry.id }, materials: [{ id: material.id }],
      };

      scene.materials.push(material);
      item.parentId = row.id;
      item.transform = {
        position: { x: (columnIndex - center) * spacing, y: sphereRadius, z: 0 },
        eulerHint: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
      };
      item.components.push({ id: component.id });
      scene.components.push(component);
    }
  }
  const light = addItem(scene, 'Key Light', spec.ItemType.light, composition.children!);
  const component: spec.ModelLightComponentData = {
    id: generateGUID(), dataType: spec.DataType.LightComponent, item: { id: light.id },
    lightType: spec.LightType.directional, color: { r: 1, g: 1, b: 1, a: 1 }, intensity: 1.5,
  };

  light.transform = {
    position: { x: galleryOffsetX, y: 4, z: 0 }, eulerHint: { x: -35, y: -35, z: 0 }, scale: { x: 1, y: 1, z: 1 },
  };
  light.components.push({ id: component.id });
  scene.components.push(component);
  composition.name = 'PBR Material Grid';
  composition.previewSize = [1280, 960];
  composition.camera.position = [galleryOffsetX + 20, 12, 18];
  composition.camera.rotation = [-24, 48, 0];
  composition.camera.fov = 90;
  composition.camera.clipMode = spec.CameraClipMode.portrait;
  composition.camera.near = 0.1;
  composition.camera.far = 10000;
}
