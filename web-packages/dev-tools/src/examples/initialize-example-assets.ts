import { generateGUID } from '@galacean/effects';
import type { AssetEntry, AssetScene } from '../features/assets/model/asset-types';
import { ASSET_ROOT } from '../features/assets/model/asset-types';
import { validateAssetWrite } from '../features/assets/storage/asset-write-validation';
import type { WorkspaceRepository } from '../features/assets/storage/workspace-repository';
import { DEFAULT_PROJECT_ID } from '../features/projects/project-types';
import { requestResult } from '../platform/browser-storage/indexeddb';
import { createDefaultDemoScene, studioName } from './scenes/default-scene';

const studioKey = 'exampleScene:material-studio';
const studioRevision = 5;

interface ExampleRecord {
  id: string,
  revision: number,
  updatedAt?: number,
}

/** Refresh only the installed example, retaining user changes and deletions. */
export async function initializeExampleAssets (storage: WorkspaceRepository): Promise<void> {
  const project = await storage.getProject(DEFAULT_PROJECT_ID);

  if (!project || project.deletedAt) {
    return;
  }
  const saved = await storage.setting<ExampleRecord>(studioKey, DEFAULT_PROJECT_ID);

  if (saved && saved.revision >= studioRevision) {
    return;
  }

  // 资源请求要在 IndexedDB 写事务之前完成。
  const scene = await createDefaultDemoScene();

  await storage.mutate(async stores => {
    const key = DEFAULT_PROJECT_ID + ':' + studioKey;
    const record = await requestResult<{ value: ExampleRecord } | undefined>(stores.workspace.get(key));
    const previous = record?.value;

    if (previous && previous.revision >= studioRevision) {
      return [];
    }

    const existing = await requestResult<AssetEntry[]>(stores.entries.index('projectId').getAll(DEFAULT_PROJECT_ID));
    const entries: AssetEntry[] = [], payloads: AssetScene[] = [];
    const now = Date.now();
    const uniqueName = (base: string, parentId: string, exceptId?: string): string => {
      let name = base, suffix = 1;

      while (existing.some(entry => entry.id !== exceptId && !entry.deletedAt && entry.parentId === parentId && entry.name.toLowerCase() === name.toLowerCase())) {
        name = base + '_' + suffix++;
      }

      return name;
    };

    let studio: AssetEntry | undefined;

    if (previous) {
      studio = existing.find(entry => entry.id === previous.id && entry.kind === 'scene' && !entry.deletedAt);
    } else {
      const folderKey = DEFAULT_PROJECT_ID + ':exampleScenesFolderId';
      const folderSetting = await requestResult<{ value: string } | undefined>(stores.workspace.get(folderKey));
      let folder = existing.find(entry => entry.kind === 'folder' && !entry.deletedAt &&
        (entry.id === folderSetting?.value || entry.parentId === ASSET_ROOT && entry.name.toLowerCase() === 'examples'));

      if (!folder) {
        folder = { id: generateGUID(), projectId: DEFAULT_PROJECT_ID, parentId: ASSET_ROOT, name: uniqueName('Examples', ASSET_ROOT), kind: 'folder', createdAt: now, updatedAt: now };
        entries.push(folder);
      }
      stores.workspace.put({ key: folderKey, value: folder.id });
      studio = { id: generateGUID(), projectId: DEFAULT_PROJECT_ID, parentId: folder.id, name: studioName, kind: 'scene', createdAt: now, updatedAt: now };
    }

    if (studio && (!previous || studio.updatedAt === previous.updatedAt)) {
      entries.push({ ...studio, name: uniqueName(studioName, studio.parentId, studio.id), updatedAt: now });
      payloads.push({ id: studio.id, kind: 'scene', scene, editor: { objects: {}, lightmapTexelScale: 2.05, showGrid: false } });
      stores.workspace.put({ key, value: { id: studio.id, revision: studioRevision, updatedAt: now } });
    } else {
      stores.workspace.put({ key, value: { ...previous, revision: studioRevision } });
    }

    const lastKey = DEFAULT_PROJECT_ID + ':lastSceneId';
    const last = await requestResult<{ value: string } | undefined>(stores.workspace.get(lastKey));

    if (studio && !last) {
      stores.workspace.put({ key: lastKey, value: studio.id });
    }
    await validateAssetWrite(stores, entries, payloads);
    for (const entry of entries) {
      stores.entries.put(entry);
    }
    for (const payload of payloads) {
      stores.payloads.put(payload);
    }

    return entries;
  }, DEFAULT_PROJECT_ID);
}
