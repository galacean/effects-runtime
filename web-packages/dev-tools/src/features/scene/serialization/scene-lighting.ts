import type { SerializedTexture2DArray, VFXItem } from '@galacean/effects';
import { generateGUID, glContext, spec } from '@galacean/effects';
import type { LightmapUserData } from '@galacean/effects-plugin-model';
import { getGeometryDataFromPropsList } from '@galacean/effects-plugin-model';
import type { BakedMesh, LightingBake } from '@galacean/effects-plugin-lightmap-baker';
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

  const texture = writeLightmapTexture(json, bake, data.lightmapTextures?.[0]?.id);

  data.lightmapTextures = [{ id: texture.id }];
  data.usesSphericalHarmonics = bake.status.directional;
  data.bicubicFilter = bake.status.bicubicFilter;
  data.userData = users;
}

function writeLightmapTexture (json: spec.JSONScene, bake: LightingBake, textureId?: string): SerializedTexture2DArray {
  const { width, height } = bake.status;
  const textures: (spec.TextureDefine | SerializedTexture2DArray)[] = json.textures ??= [];
  const bins = json.bins ??= [];
  const index = textures.findIndex(entry => entry.id === textureId && entry.target === glContext.TEXTURE_2D_ARRAY);
  const previous = textures[index] as SerializedTexture2DArray | undefined;
  const binIndex = previous ? previous.mipmaps[0][0][1][0] : bins.length;
  const { pixels } = bake;
  const bytes = new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength);
  const layerBytes = bake.getLayer(0).byteLength;
  const layers: spec.BinaryPointer[] = [];

  for (let i = 0; i < bake.layerCount; i++) {
    layers.push([spec.ValueType.BINARY, [binIndex, i * layerBytes, layerBytes]]);
  }
  bins[binIndex] = {
    id: bins[binIndex]?.id ?? generateGUID(),
    dataType: spec.DataType.BinaryAsset,
    url: `data:application/octet-stream;base64,${encodeBase64(bytes)}`,
  };
  const texture: SerializedTexture2DArray = {
    id: previous?.id ?? generateGUID(),
    dataType: spec.DataType.Texture,
    target: glContext.TEXTURE_2D_ARRAY,
    width, height,
    format: glContext.RGB,
    type: glContext.HALF_FLOAT,
    minFilter: glContext.LINEAR,
    magFilter: glContext.LINEAR,
    wrapS: glContext.CLAMP_TO_EDGE,
    wrapT: glContext.CLAMP_TO_EDGE,
    flipY: false,
    generateMipmap: false,
    mipmaps: [layers],
  };

  textures[previous ? index : textures.length] = texture;

  return texture;
}

interface EncodableBytes extends Uint8Array {
  toBase64? (): string,
}

function encodeBase64 (bytes: EncodableBytes): string {
  if (bytes.toBase64) {
    return bytes.toBase64();
  }
  let binary = '';

  for (let i = 0; i < bytes.length; i += 32768) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  }

  return btoa(binary);
}
