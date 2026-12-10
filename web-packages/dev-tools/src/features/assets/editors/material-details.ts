import type { Material, Scene } from '@galacean/effects';
import { Texture, spec } from '@galacean/effects';
import { propertyLabel } from '../../../ui/property-editor/default-object-details';
import type { PropertyGroup } from '../../../ui/property-editor/property-sheet';
import { assetLibrary } from '../asset-library';
import { updatePBRMaterialMacros } from '../model/pbr-material';
import { isPersistentResource } from '../model/resource-identity';
import { applyMaterialData } from '../runtime/apply-material-data';
import { openContentAsset } from './asset-editor-registry';
import { buildMaterialInputs, buildPBRMaterialPanel, buildRenderOptions, pbrSections } from './material-parameters';
import type { MaterialFields, MaterialProperty } from './material-parameters';

export type { MaterialProperty } from './material-parameters';

export function materialProperties (source: string | undefined, data: { floats?: object, ints?: object, colors?: object, vector4s?: object, textures?: object }): MaterialProperty[] {
  if (source) {
    return source.split('\n').flatMap(line => {
      const match = line.match(/\s*(\s*\[[^\]]+\]\s*)*([^\s([\]]+)\s*\(\s*"(.+?)"\s*,\s*(.+?)\s*\)\s*=\s*(.+)\s*/);

      if (!match || line.includes('[HideInInspector]')) { return []; }
      const range = match[4].match(/\(\s*([-\d.]+)\s*,\s*([-\d.]+)\s*\)/);

      const label = match[2] === '_MainTex' && match[3].startsWith('_') ? 'Texture' : propertyLabel(match[3]);

      return [{ name: match[2], label, type: range ? 'Float' : match[4], fallback: match[5],
        toggle: line.includes('[Toggle]'), hdr: line.includes('[HDR]'), range: range ? [Number(range[1]), Number(range[2])] as [number, number] : undefined }];
    });
  }

  return [
    ...Object.keys(data.floats ?? {}).map(name => ({ name, type: 'Float' })),
    ...Object.keys(data.ints ?? {}).map(name => ({ name, type: 'Int' })),
    ...Object.keys(data.colors ?? {}).map(name => ({ name, type: 'Color' })),
    ...Object.keys(data.vector4s ?? {}).map(name => ({ name, type: 'Vector' })),
    ...Object.keys(data.textures ?? {}).map(name => ({ name, type: '2D' })),
  ].map(property => ({ ...property, label: propertyLabel(property.name.replace(/^_/, '')) }));
}

export function materialSearchTerms (material: Material, skipColor = false, scene?: Scene): string[] {
  if (!isPersistentResource(material, material.engine, 'material', scene)) { return ['Default']; }

  const parameters = material.shader?.shaderData.id === spec.BuiltinObjectGUID.PBRShader
    ? pbrSections.flatMap(section => [section.title, ...section.properties.map(property => property.label)])
    : materialProperties(material.shader?.shaderData.properties, material.toData())
      .filter(property => !skipColor || property.name !== '_Color').map(property => property.label);

  return ['Surface Type', 'Render Face', material.name ?? '', ...parameters];
}

export function buildMaterialProperties (group: PropertyGroup, material: Material, skipColor = false, scene?: Scene): void {
  if (!isPersistentResource(material, material.engine, 'material', scene)) { return; }
  const contentAsset = assetLibrary.entry(material.definition.id || material.getInstanceId());
  const options = { enabled: () => contentAsset?.kind !== 'material' };
  const isPBR = material.shader?.shaderData.id === spec.BuiltinObjectGUID.PBRShader;
  const edit: MaterialFields['edit'] = update => {
    const data = material.toData();

    update(data);
    if (isPBR) { updatePBRMaterialMacros(data); }
    applyMaterialData(material, data);
  };
  const fields: MaterialFields = {
    values: material, edit,
    texture: (section, label, name) => section.reference(label, {
      read: () => material.getTexture(name),
      write: texture => edit(data => {
        if (texture instanceof Texture) {
          data.textures[name] = { ...data.textures[name], texture: texture as unknown as spec.DataPath };
        } else if (!texture) {
          delete data.textures[name];
        }
      }),
    }, 'Texture', !options.enabled()),
  };

  if (contentAsset?.kind === 'material') { group.button('Source Asset', 'Edit Material', () => { openContentAsset(contentAsset.id); }, 'materialAsset'); }
  if (isPBR) {
    buildPBRMaterialPanel(group, fields, options);
  } else {
    const properties = materialProperties(material.shader?.shaderData.properties, material.toData());

    buildRenderOptions(group, fields, options, spec.RenderType.Transparent, spec.RenderFace.Both);
    buildMaterialInputs(group, properties.filter(property => !skipColor || property.name !== '_Color'), fields, options);
  }
}
