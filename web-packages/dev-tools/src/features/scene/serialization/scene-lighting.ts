import type { SerializedTexture2DArray, VFXItem } from '@galacean/effects';
import { generateGUID, glContext, spec } from '@galacean/effects';
import type { LightmapUserData } from '@galacean/effects-plugin-model';
import { getGeometryDataFromPropsList, LightmapGI, LightmapGIData, MeshComponent } from '@galacean/effects-plugin-model';
import type { BakedMesh, LightingBake } from '@galacean/effects-plugin-lightmap-baker';
import type { SceneDocument } from '../document/scene-document';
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

// Walk outwards from the lightmap owner so paths also cover receivers in sibling branches.
function visitReceivers (owner: VFXItem, accept: (item: VFXItem, path: string) => void): void {
  function visit (item: VFXItem, path: string, from?: VFXItem): void {
    if (item.getComponent(MeshComponent)) {
      accept(item, path || '.');
    }
    const prefix = path ? path + '/' : '';

    if (item.parent && item.parent !== from) {
      visit(item.parent, prefix + '..', item);
    }
    for (const child of item.children) {
      if (child !== from) {
        visit(child, prefix + child.name, item);
      }
    }
  }

  visit(owner, '');
}

// History restores the scene JSON before replaying mutations. Only keep the resource reference.
function syncLightmapUsers (document: SceneDocument, data: LightmapGIData): void {
  const id = document.serializer.id(data);
  const sync = () => {
    const saved = document.scene.miscs.find(entry => entry.id === id) as LightmapData;

    data.userData = saved.userData;
  };

  sync();
  document.recordMutation(data, { undo: sync, redo: sync });
}

/** Resolve stored paths before editing, then follow the same items through the hierarchy change. */
export function captureLightmapUsers (document: SceneDocument): () => void {
  const updates: (() => void)[] = [];
  const { scene, serializer } = document;

  for (const entry of scene.components) {
    if (String(entry.dataType) !== 'LightmapGI') {
      continue;
    }
    // A live preview may temporarily replace the component's lightData.
    const component = serializer.object(entry.id);
    const id = (entry as LightmapComponent).lightData?.id;
    const saved = scene.miscs.find(data => data.id === id) as LightmapData | undefined;
    const data = saved && serializer.object(saved.id);

    if (!(component instanceof LightmapGI) || !saved || !(data instanceof LightmapGIData)) {
      continue;
    }
    const owner = component.item;
    const targets = new Map<string, VFXItem>();

    visitReceivers(owner, (item, path) => {
      if (!targets.has(path)) {
        targets.set(path, item);
      }
    });
    updates.push(() => {
      const paths = new Map<VFXItem, string>();
      const users: LightmapUserData[] = [];
      let changed = false;

      visitReceivers(owner, (item, path) => paths.set(item, path));
      for (const user of saved.userData) {
        const target = targets.get(user.path);
        const path = target ? paths.get(target) : user.path;

        if (path !== user.path) {
          changed = true;
        }
        // Exclude deleted receivers, but leave previously unresolved paths intact.
        if (path !== undefined) {
          user.path = path;
          users.push(user);
        }
      }
      if (changed) {
        saved.userData = users;
        syncLightmapUsers(document, data);
      }
    });
  }

  return () => {
    for (const update of updates) {
      update();
    }
  };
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
