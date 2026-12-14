import { spec } from '@galacean/effects';
import type { MenuAction } from '../../../ui/controls/menu';
import type { EditorIcon } from '../../../ui/icons/control-icons';
import type { SceneItemOptions } from '../factories/scene-item-factory';
import type { SceneItemPlacement } from '../operations/scene-item-operations';
import { SceneItemOperations } from '../operations/scene-item-operations';
import { sceneWorkspace } from '../scene-workspace';
import { SCENE_ITEM_DESCRIPTORS } from './scene-item-palette';

const categoryIcons: Record<string, EditorIcon> = {
  Basic: 'cube', '2D': 'sprite', Effects: 'particle', '3D': 'mesh', Media: 'video', Advanced: 'settings',
};

export function createItemActions (target?: SceneItemPlacement): MenuAction[] {
  const document = sceneWorkspace.current;
  const enabled = !!document && !sceneWorkspace.busy && !document.restoring;
  const entries = SCENE_ITEM_DESCRIPTORS.filter(entry => entry.creatable !== false);
  const createAction = (entry: SceneItemOptions, icon: EditorIcon): MenuAction => ({
    label: entry.label, icon,
    action: () => {
      if (document !== sceneWorkspace.current) { return; }
      const operations = new SceneItemOperations(document!);

      if (entry.type === spec.ItemType.skybox) { return operations.createSkybox(target); }
      operations.create(entry, target);
    },
  });

  return [...new Set(entries.map(entry => entry.group))].map(group => ({
    label: group, icon: categoryIcons[group], enabled,
    children: entries.filter(entry => entry.group === group).map(entry => {
      if ('menu' in entry) {
        return {
          label: entry.menu.label, icon: entry.icon,
          children: entry.menu.presets.map(preset => createAction(preset, preset.icon ?? entry.icon)),
        };
      }

      return createAction(entry, entry.icon);
    }),
  }));
}
