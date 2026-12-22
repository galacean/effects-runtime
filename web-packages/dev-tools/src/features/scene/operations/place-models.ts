import { AssetManager, generateGUID, math } from '@galacean/effects';
import type { Scene, VFXItem, spec } from '@galacean/effects';
import { MeshComponent } from '@galacean/effects-plugin-model';
import { EditorSelection } from '../../../framework/selection/editor-selection';
import { assetLibrary } from '../../assets/asset-library';
import type { AssetEntry, AssetModel } from '../../assets/model/asset-types';
import { CONTENT_ASSET_PAYLOAD, type ContentAssetDrag } from '../../assets/ui/asset-drag';
import type { SceneDocument } from '../document/scene-document';
import { sceneWorkspace } from '../scene-workspace';
import { instantiateItems } from './instantiate-items';
import type { SceneItemPlacement } from './scene-item-operations';
import { editSceneStructure } from './scene-structure-edit';

export interface ModelPlacement extends SceneItemPlacement {
  position?: math.Vector3,
  onSurface?: boolean,
}

export function draggedModels (data: unknown): AssetEntry[] {
  const payload = data as { type: string, data: ContentAssetDrag };
  const entries: AssetEntry[] = [];

  if (payload?.type === CONTENT_ASSET_PAYLOAD && sceneWorkspace.current && !sceneWorkspace.busy) {
    for (const id of payload.data.ids) {
      const entry = assetLibrary.entry(id);

      if (entry?.kind !== 'model' || entry.deletedAt) {
        return [];
      }
      entries.push(entry);
    }
  }

  return entries;
}

// Each placement owns its editable hierarchy and resources. The payload is a fresh IndexedDB copy.
function assignInstanceIds (scene: spec.JSONScene): void {
  const ids = new Map<string, string>();

  for (const table of [scene.items, scene.components, scene.materials, scene.geometries, scene.textures, scene.images, scene.animations]) {
    for (const definition of table ?? []) {
      ids.set(definition.id!, generateGUID());
    }
  }
  function rewrite (value: unknown): void {
    if (!value || typeof value !== 'object') {
      return;
    }
    const object = value as Record<string, unknown>;

    for (const [key, field] of Object.entries(object)) {
      if ((key === 'id' || key === 'parentId') && typeof field === 'string') {
        object[key] = ids.get(field) ?? field;
      } else {
        rewrite(field);
      }
    }
  }

  rewrite(scene);
}

interface PreparedModel {
  asset: AssetModel,
  scene: Scene,
}

async function prepareModel (entry: AssetEntry): Promise<PreparedModel> {
  const asset = await assetLibrary.model(entry);

  assignInstanceIds(asset.scene);
  asset.scene.items[0].name = entry.name;
  const scene = await AssetManager.loadScene(asset.scene, { env: 'editor' });

  return { asset, scene };
}

function insertModel (document: SceneDocument, model: PreparedModel, target: ModelPlacement, position: math.Vector3): VFXItem {
  const { composition, serializer, scene } = document;
  const { sceneRoot } = composition;
  const cache = sceneRoot.sourceScene!.objectsDataCache;
  const data = model.asset.scene;
  const root = data.items[0];
  const parent = target.parent ?? sceneRoot;
  const baseName = root.name;
  let suffix = 2;

  while (parent.children.some(child => child.name === root.name)) {
    root.name = baseName + ' ' + suffix++;
  }
  for (const item of data.items) {
    item.duration = composition.getDuration();
  }
  for (const table of [data.items, data.components, data.materials, data.geometries, data.animations, data.textures, data.images]) {
    for (const definition of table ?? []) {
      const id = definition.id!;

      cache.set(id, model.scene.objectsDataCache.get(id)!);
    }
  }
  scene.images.push(...data.images);
  scene.textures!.push(...data.textures!);
  scene.materials.push(...data.materials);
  scene.geometries.push(...data.geometries);
  scene.animations.push(...data.animations);
  if (!scene.plugins.includes('model')) {
    scene.plugins.push('model');
  }

  const objects = instantiateItems([{ id: root.id }], sceneRoot);
  const instance = objects.get(root.id) as VFXItem;

  for (const object of objects.values()) {
    serializer.id(object);
    if (object instanceof MeshComponent) {
      object.lightmapTexelSize = model.asset.settings.lightmapTexelSize;
    }
  }
  serializer.modelAssets.set(instance, model.asset.id);
  instance.setParent(parent);
  instance.transform.setPosition(position.x, position.y - (target.onSurface ? model.asset.bounds.min[1] : 0), position.z);
  if (target.folderId) {
    const hierarchy = document.editor.hierarchy ??= { folders: [], itemFolders: {} };

    hierarchy.itemFolders[root.id] = target.folderId;
  }

  return instance;
}

export async function placeModels (entries: AssetEntry[], target: ModelPlacement = {}): Promise<boolean> {
  const document = sceneWorkspace.current;

  if (!document || sceneWorkspace.busy || !entries.length) {
    return false;
  }
  const models: PreparedModel[] = [];

  try {
    for (const entry of entries) {
      models.push(await prepareModel(entry));
    }
  } catch (error) {
    sceneWorkspace.report(error);

    return false;
  }
  if (sceneWorkspace.current !== document || target.parent && !document.composition.items.includes(target.parent)) {
    return false;
  }

  return editSceneStructure(document, models.length === 1 ? 'Place ' + entries[0].name : 'Place models', () => {
    const placed: VFXItem[] = [];
    const position = target.position?.clone() ?? new math.Vector3();

    for (let index = 0; index < models.length; index++) {
      const model = models[index];

      if (index > 0) {
        position.x += models[index - 1].asset.bounds.max[0] - model.asset.bounds.min[0];
      }
      placed.push(insertModel(document, model, target, position));
    }
    EditorSelection.setObjects(placed);
  });
}
