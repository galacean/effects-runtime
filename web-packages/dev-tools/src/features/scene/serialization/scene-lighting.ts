import type { SerializedHalfFloatTexture, VFXItem } from '@galacean/effects';
import { generateGUID, glContext, spec } from '@galacean/effects';
import type { LightmapUserData } from '@galacean/effects-plugin-model';
import { getGeometryDataFromPropsList } from '@galacean/effects-plugin-model';
import type { BakedMesh, LightingBake } from '@galacean/effects-plugin-lightmap-baker';
import { objectReferences } from '../../assets/model/object-asset-data';
import type { SceneSerializer } from './scene-serializer';

// TODO: spec 补齐 LightmapGI 组件协议后改用 spec.LightmapGIComponentData。
interface LightmapComponent extends spec.ComponentData {
  lightData?: spec.DataPath,
  specularIntensity?: number,
}

// TODO: 将 LightmapGIData 的序列化结构移入 spec，供运行时和编辑器共用。
interface LightmapData extends spec.EffectsObjectData {
  lightmapTextures?: (spec.DataPath | null)[],
  usesSphericalHarmonics: boolean,
  bicubicFilter: boolean,
  userData: LightmapUserData[],
}

// TODO: spec 补齐 Texture2DArray 资源协议后改用 spec.Texture2DArrayData。
interface TextureArrayData extends spec.EffectsObjectData {
  images?: spec.DataPath[],
}

function writeMeshes (json: spec.JSONScene, serializer: SceneSerializer, bake: LightingBake): LightmapUserData[] {
  const receivers = new Map<string, BakedMesh>();
  const slots = new Map<string, number>();
  const users: LightmapUserData[] = [];

  for (const mesh of bake.meshes) {
    receivers.set(serializer.id(mesh.component), mesh);
  }
  // Reuse an inline geometry slot once, unless another mesh still needs the source.
  for (let i = 0; i < json.geometries.length; i++) {
    slots.set(json.geometries[i].id, i);
  }
  for (const component of json.components) {
    if (component.dataType === spec.DataType.MeshComponent && !receivers.has(component.id)) {
      slots.delete((component as spec.ModelMeshComponentData).geometry.id);
    }
  }
  for (const component of json.components) {
    const mesh = receivers.get(component.id);

    if (!mesh) {
      continue;
    }
    const target = component as spec.ModelMeshComponentData;
    const geometry = getGeometryDataFromPropsList([mesh.geometry])!;
    const slot = slots.get(target.geometry.id);

    geometry.subMeshes = mesh.geometry.subMeshes;
    geometry.name = mesh.geometry.name;
    if (slot === undefined) {
      json.geometries.push(geometry);
    } else {
      geometry.id = target.geometry.id;
      json.geometries[slot] = geometry;
      slots.delete(geometry.id);
    }
    target.geometry = { id: geometry.id };
    users.push(bake.getUser(mesh));
  }

  return users;
}

/** Materialize generated resources only in a save or export snapshot. */
export function writeLighting (
  json: spec.JSONScene, serializer: SceneSerializer, owner: VFXItem, specularIntensity: number, bake?: LightingBake,
): void {
  const root = owner === serializer.composition.sceneRoot
    ? json.compositions.find(entry => entry.id === json.compositionId)
    : json.items.find(entry => entry.id === serializer.id(owner));

  if (!root) {
    return;
  }
  let component = json.components.find(entry => String(entry.dataType) === 'LightmapGI'
    && entry.enabled !== false && root.components.some(ref => ref.id === entry.id)) as LightmapComponent | undefined;

  if (!component) {
    component = { id: generateGUID(), dataType: 'LightmapGI' as spec.DataType, item: { id: root.id } };
    root.components.push({ id: component.id });
    json.components.push(component);
  }

  component.specularIntensity = specularIntensity;
  if (!bake) {
    return;
  }

  const users = writeMeshes(json, serializer, bake);
  let data = json.miscs.find(entry => entry.id === component.lightData?.id) as LightmapData | undefined;

  if (!data) {
    data = {
      id: generateGUID(), dataType: 'LightmapGIData' as spec.DataType,
      lightmapTextures: [], usesSphericalHarmonics: bake.status.directional, bicubicFilter: bake.status.bicubicFilter, userData: [],
    };
    component.lightData = { id: data.id };
    json.miscs.push(data);
  }
  let array = json.miscs.find(entry => entry.id === data.lightmapTextures?.[0]?.id) as TextureArrayData | undefined;

  if (!array) {
    array = { id: generateGUID(), dataType: 'Texture2DArray' as spec.DataType, images: [] };
    json.miscs.push(array);
  }

  writeLayers(json, array, bake);
  data.lightmapTextures = [{ id: array.id }];
  data.usesSphericalHarmonics = bake.status.directional;
  data.bicubicFilter = bake.status.bicubicFilter;
  data.userData = users;
}

function writeLayers (json: spec.JSONScene, array: TextureArrayData, bake: LightingBake): void {
  const { width, height } = bake.status;
  const textures = json.textures ??= [];
  const bins = json.bins ??= [];
  const previousImages = array.images ?? [];

  array.images = [];
  for (let i = 0; i < bake.layerCount; i++) {
    const image = previousImages[i];
    const layer = bake.getLayer(i);
    const binBase64 = encodeBase64(new Uint8Array(layer.buffer, layer.byteOffset, layer.byteLength));
    const existing = image ? textures.findIndex(texture => texture.id === image.id
      && texture.type === glContext.HALF_FLOAT && 'width' in texture) : -1;
    const previous = textures[existing] as SerializedHalfFloatTexture | undefined;
    let bin = previous && bins.find(file => file.dataType === spec.DataType.BinaryAsset && file.id === previous.source.id);

    if (!bin) {
      bin = { id: generateGUID(), dataType: spec.DataType.BinaryAsset, url: '' };
      bins.push(bin);
    }
    bin.url = `data:application/octet-stream;base64,${binBase64}`;
    const texture: SerializedHalfFloatTexture = {
      id: previous?.id ?? generateGUID(),
      dataType: spec.DataType.Texture,
      source: { id: bin.id },
      width, height,
      target: glContext.TEXTURE_2D,
      format: glContext.RGB,
      type: glContext.HALF_FLOAT,
      minFilter: glContext.LINEAR,
      magFilter: glContext.LINEAR,
      wrapS: glContext.CLAMP_TO_EDGE,
      wrapT: glContext.CLAMP_TO_EDGE,
      flipY: false,
      generateMipmap: false,
    };

    textures[existing === -1 ? textures.length : existing] = texture;
    array.images.push({ id: texture.id });
  }

  if (previousImages.length > bake.layerCount) {
    // Remove only unused layers appended by the baker. Geometry and mipmaps can refer to bins by index.
    const used = objectReferences([json.miscs, json.materials, json.components]);

    for (let i = previousImages.length - 1; i >= bake.layerCount; i--) {
      const { id } = previousImages[i];
      const index = textures.findIndex(texture => texture.id === id && texture.type === glContext.HALF_FLOAT && 'width' in texture);
      const texture = textures[index] as SerializedHalfFloatTexture | undefined;
      const bin = bins[bins.length - 1];

      if (!texture || used.has(id) || bin?.id !== texture.source.id || !bin.url.startsWith('data:application/octet-stream;base64,')) {
        break;
      }
      textures.splice(index, 1);
      bins.pop();
    }
  }
}

interface EncodableBytes extends Uint8Array {
  toBase64? (): string,
}

export function encodeBase64 (bytes: EncodableBytes): string {
  if (bytes.toBase64) {
    return bytes.toBase64();
  }
  let binary = '';

  for (let i = 0; i < bytes.length; i += 32768) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  }

  return btoa(binary);
}
