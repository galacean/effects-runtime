import type { Control } from '@galacean/effects-plugin-gui';
import type { EditorDialog } from '../../ui/controls/dialog';
import { append } from '../../ui/controls/layout';
import { PropertySheet, propertyBinding } from '../../ui/property-editor/property-sheet';
import { assetLibrary } from '../assets/asset-library';
import { defaultModelSettings } from '../assets/importers/model-importer';
import type { ModelFiles } from '../assets/importers/model-files';
import type { AssetEntry } from '../assets/model/asset-types';
import { placeModels } from '../scene/operations/place-models';
import { sceneWorkspace } from '../scene/scene-workspace';

export async function showModelImport (dialog: EditorDialog, source: Control, models: File[], files: ModelFiles, folder: string,
  imported: (ids: string[]) => void, replacement?: AssetEntry): Promise<void> {
  const project = assetLibrary.projectId;
  const document = sceneWorkspace.current;
  const settings = replacement ? (await assetLibrary.model(replacement)).settings : { ...defaultModelSettings };
  const action = { place: false };

  if (project !== assetLibrary.projectId) {
    return;
  }
  const run = async () => {
    dialog.close();
    const ids = await assetLibrary.importModels(models, files, folder, settings, replacement?.id);

    if (ids?.length && project === assetLibrary.projectId) {
      imported(ids);
      if (action.place && document === sceneWorkspace.current) {
        const entries: AssetEntry[] = [];

        for (const id of ids) {
          entries.push(assetLibrary.entry(id)!);
        }
        await placeModels(entries);
      }
    }
  };

  dialog.show(source, replacement ? 'Reimport Model' : 'Model Import Options', body => {
    const sheet = append(body, new PropertySheet(body.engine, { change: (title, owner, edit) => edit(), finish: () => {} }));
    const info = sheet.section('source', 'Source');
    const names: string[] = [];

    for (const file of models) {
      names.push(file.name);
    }
    info.readOnly(models.length === 1 ? 'File' : 'Files (' + models.length + ')', () => names.join(', '));
    info.readOnly('Destination', () => assetLibrary.pathText(folder));
    const options = sheet.section('options', 'Import Settings');

    options.number('Uniform Scale', propertyBinding(settings, 'scale'), { min: 0.0001, step: 0.01, precision: 4 });
    options.number('Lightmap Texel Size', propertyBinding(settings, 'lightmapTexelSize'), { min: 0.001, max: 100, step: 0.001, precision: 3 },
      { tooltip: 'World units per texel when generating lightmap UVs. Smaller values give the model more detail.' });
    if (models.some(file => /\.fbx$/i.test(file.name))) {
      options.boolean('FBX in Centimeters', propertyBinding(settings, 'fbxCentimeters'), { tooltip: 'Convert FBX centimeters to meters before applying the uniform scale.' });
    }
    if (models.some(file => !/\.obj$/i.test(file.name))) {
      options.boolean('Import Animations', propertyBinding(settings, 'animations'));
      options.boolean('Import Lights', propertyBinding(settings, 'lights'));
    }
    if (!replacement && document) {
      options.boolean('Add to Scene', propertyBinding(action, 'place'), { tooltip: 'Place an instance in the current scene after import.' });
    }
    sheet.columnRatio = 0.46;
    sheet.setCustomMinimumSize(0, sheet.contentHeight);
    dialog.message(body, replacement ? 'Existing scene instances keep their edits.' :
      'Materials and textures are stored with each model.');
  }, [
    { label: 'Cancel', action: () => dialog.close() },
    { label: replacement ? 'Reimport' : models.length > 1 ? 'Import All' : 'Import', primary: true,
      enabled: () => settings.scale > 0 && settings.lightmapTexelSize > 0 && project === assetLibrary.projectId, action: run },
  ], 472);
}
