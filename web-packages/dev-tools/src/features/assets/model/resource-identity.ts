import type { Engine, Scene } from '@galacean/effects';
import { Material, Shader, Sprite, Texture, spec } from '@galacean/effects';
import type { EditorAssetDatabase } from '../../../platform/effects-runtime/asset-database';
import { assetLibrary } from '../asset-library';
import type { ObjectAssetKind } from './asset-types';

export type ResourceKind = ObjectAssetKind | 'texture';
export type Resource = Material | Shader | Sprite | Texture;
export interface ResourceIdentity { id: string, kind: ResourceKind, name: string }

const DATA_KINDS: Record<string, ResourceKind> = { Material: 'material', Shader: 'shader', Sprite: 'sprite', Texture: 'texture' };
const BUILTIN_TEXTURES: Record<string, string> = {
  [spec.BuiltinObjectGUID.WhiteTexture]: 'White',
  [spec.BuiltinObjectGUID.EmptyTexture]: 'Transparent',
};

export function isContentResource (id: string, kind: ResourceKind): boolean {
  const entry = assetLibrary.entry(id);

  return entry?.kind === kind && entry.projectId === assetLibrary.projectId && !entry.deletedAt;
}

/** Resource identity comes from authored definitions and explicit built-ins, never the live object table. */
export function resourceIdentity (engine: Engine, resource: string | Resource, scene?: Scene): ResourceIdentity | undefined {
  const id = typeof resource === 'string' ? resource : resource.definition.id || (resource instanceof Texture && resource.source?.id) || resource.getInstanceId();
  const entry = assetLibrary.entry(id);

  if (entry) {
    return entry.kind !== 'folder' && entry.kind !== 'scene' && entry.kind !== 'model' && isContentResource(id, entry.kind) ? { id, kind: entry.kind, name: entry.name } : undefined;
  }
  if (BUILTIN_TEXTURES[id]) {
    return { id, kind: 'texture', name: BUILTIN_TEXTURES[id] };
  }
  const { assetServer } = engine;
  const data = scene ? assetServer.withSceneData(scene.objectsDataCache, () => assetServer.findEffectsObjectData(id)) : assetServer.findEffectsObjectData(id);
  const kind = data && DATA_KINDS[data.dataType];

  return kind ? { id, kind, name: (data as { name?: string }).name || data.dataType + ' ' + id.slice(0, 8) } : undefined;
}

export function isResource (value: unknown): value is Resource {
  return value instanceof Material || value instanceof Shader || value instanceof Sprite || value instanceof Texture;
}

export function isPersistentResource (value: unknown, engine: Engine, kind?: ResourceKind, scene?: Scene): value is Resource {
  if (!isResource(value) || value.engine !== engine || !value.isRegistered || value instanceof Texture && value.isDestroyed) {
    return false;
  }
  const actual = value instanceof Material ? 'material' : value instanceof Shader ? 'shader' : value instanceof Sprite ? 'sprite' : 'texture';

  return (!kind || kind === actual) && resourceIdentity(engine, value, scene)?.kind === actual;
}

export function resourceCandidates (engine: Engine, kind: ResourceKind, scene?: Scene): ResourceIdentity[] {
  const database: Partial<EditorAssetDatabase> | undefined = engine.assetServer.database;
  const ids = new Set([...assetLibrary.entries.map(entry => entry.id), ...database?.getEffectsObjectDataIds?.() ?? [],
    ...Array.from(scene?.objectsDataCache?.keys() ?? []), ...Object.keys(BUILTIN_TEXTURES)]);

  return Array.from(ids).map(id => resourceIdentity(engine, id, scene)).filter((entry): entry is ResourceIdentity => entry?.kind === kind);
}
