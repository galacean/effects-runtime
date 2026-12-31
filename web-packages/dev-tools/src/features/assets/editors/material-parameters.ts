import { math, spec } from '@galacean/effects';
import type { PropertyGroup, PropertyOptions } from '../../../ui/property-editor/property-sheet';

export interface MaterialProperty {
  name: string,
  label: string,
  type: string,
  fallback?: string,
  toggle?: boolean,
  hdr?: boolean,
  range?: [number, number],
  allowGreater?: boolean,
  defaultColor?: spec.ColorData,
  requiresTexture?: string,
  requiresToggle?: string,
}

interface MaterialValues {
  stringTags: Record<string, string>,
  getFloat(name: string): number | null,
  getInt(name: string): number | null,
  getColor(name: string): spec.ColorData | null,
  getVector4(name: string): spec.Vector4Data | null,
  getTexture(name: string): unknown,
}

export interface MaterialFields {
  values: MaterialValues,
  edit(update: (data: spec.MaterialData) => void): void,
  texture(group: PropertyGroup, label: string, name: string): void,
}

interface MaterialSection { title: string, properties: MaterialProperty[] }

export const pbrSections: MaterialSection[] = [
  { title: 'Surface', properties: [
    { name: '_BaseColorFactor', label: 'Base Color', type: 'Color' },
    { name: '_BaseColorSampler', label: 'Base Color Map', type: '2D' },
    { name: '_MetallicFactor', label: 'Metallic', type: 'Float', range: [0, 1], fallback: '1' },
    { name: '_RoughnessFactor', label: 'Roughness', type: 'Float', range: [0, 1] },
    { name: '_MetallicRoughnessSampler', label: 'Metallic / Roughness Map', type: '2D' },
  ] },
  { title: 'Normal & Occlusion', properties: [
    { name: '_NormalSampler', label: 'Normal Map', type: '2D' },
    { name: '_NormalScale', label: 'Normal Strength', type: 'Float', range: [0, 2], allowGreater: true, fallback: '1', requiresTexture: '_NormalSampler' },
    { name: '_OcclusionSampler', label: 'Occlusion Map', type: '2D' },
    { name: '_OcclusionStrength', label: 'Occlusion Strength', type: 'Float', range: [0, 1], fallback: '1', requiresTexture: '_OcclusionSampler' },
  ] },
  { title: 'Emission', properties: [
    { name: '_EmissiveFactor', label: 'Emissive Color', type: 'Color', defaultColor: { r: 0, g: 0, b: 0, a: 1 } },
    { name: '_EmissiveIntensity', label: 'Emissive Intensity', type: 'Float', range: [0, 10], allowGreater: true, fallback: '1' },
    { name: '_EmissiveSampler', label: 'Emissive Map', type: '2D' },
  ] },
  { title: 'Rendering', properties: [
    { name: 'AlphaClip', label: 'Alpha Clipping', type: 'Float', toggle: true },
    { name: '_AlphaCutoff', label: 'Alpha Cutoff', type: 'Float', range: [0, 1], requiresToggle: 'AlphaClip' },
    { name: '_ReceiveShadows', label: 'Receive Shadows', type: 'Float', toggle: true, fallback: '1' },
    { name: '_SpecularAA', label: 'Specular Anti-Aliasing', type: 'Float', toggle: true },
    { name: 'ZWrite', label: 'Depth Write', type: 'Float', toggle: true, fallback: '1' },
    { name: 'ZTest', label: 'Depth Test', type: 'Float', toggle: true, fallback: '1' },
  ] },
];

export function buildRenderOptions (group: PropertyGroup, { values, edit }: MaterialFields, options: PropertyOptions,
  defaultType = spec.RenderType.Opaque, defaultFace = spec.RenderFace.Front): void {
  const renderTypes = [spec.RenderType.Opaque, spec.RenderType.Transparent];
  const renderFaces = [spec.RenderFace.Front, spec.RenderFace.Back, spec.RenderFace.Both];

  group.choice('Surface Type', { read: () => Math.max(0, renderTypes.indexOf((values.stringTags.RenderType ?? defaultType) as spec.RenderType)),
    write: index => edit(data => { data.stringTags.RenderType = renderTypes[index]; }) }, ['Opaque', 'Transparent'], options);
  group.choice('Render Face', { read: () => Math.max(0, renderFaces.indexOf((values.stringTags.RenderFace ?? defaultFace) as spec.RenderFace)),
    write: index => edit(data => { data.stringTags.RenderFace = renderFaces[index]; }) }, ['Front', 'Back', 'Both'], options);
}

export function buildMaterialInputs (group: PropertyGroup, properties: MaterialProperty[], { values, edit, texture }: MaterialFields, options: PropertyOptions = {}): void {
  for (const property of properties) {
    const { name, label, type, requiresTexture, requiresToggle } = property;
    const active = requiresTexture || requiresToggle ? { ...options, enabled: () => (options.enabled?.() ?? true)
      && (!requiresTexture || !!values.getTexture(requiresTexture)) && (!requiresToggle || values.getFloat(requiresToggle) === 1) } : options;

    if (type === 'Float') {
      const binding = { read: () => values.getFloat(name) ?? (Number(property.fallback) || 0),
        write: (value: number) => edit(data => { data.floats[name] = value; }) };

      if (property.toggle) {
        group.boolean(label, { read: () => binding.read() !== 0, write: value => binding.write(value ? 1 : 0) }, active);
      } else if (property.range) {
        group.slider(label, binding, { min: property.range[0], max: property.range[1], allowGreater: property.allowGreater }, active);
      } else {
        group.number(label, binding, {}, active);
      }
    } else if (type === 'Int') {
      group.number(label, { read: () => values.getInt(name) ?? (Number(property.fallback) || 0),
        write: value => edit(data => { data.ints[name] = Math.round(value); }) }, { precision: 0, step: 1 }, active);
    } else if (type === 'Color') {
      group.color(label, { read: () => {
        const { r, g, b, a } = values.getColor(name) ?? property.defaultColor ?? math.Color.WHITE;

        return new math.Color(r, g, b, a);
      }, write: ({ r, g, b, a }) => edit(data => { data.colors[name] = { r, g, b, a }; }) }, active);
    } else if (type === 'Vector') {
      group.vector(label, { read: () => {
        const value = values.getVector4(name);

        return value ? [value.x, value.y, value.z, value.w] : [1, 1, 0, 0];
      }, write: ([x, y, z, w]) => edit(data => { data.vector4s[name] = { x, y, z, w }; }) }, 4, active);
    } else if (type === '2D') {
      texture(group, label, name);
    }
  }
}

export function buildPBRMaterialPanel (group: PropertyGroup, fields: MaterialFields, options: PropertyOptions = {}): void {
  for (const { title, properties } of pbrSections) {
    const section = group.group(title, title, title === 'Surface');

    if (title === 'Rendering') { buildRenderOptions(section, fields, options); }
    buildMaterialInputs(section, properties, fields, options);
  }
}
