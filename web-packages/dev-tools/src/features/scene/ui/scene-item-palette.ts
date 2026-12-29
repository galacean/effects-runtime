import { spec } from '@galacean/effects';
import { PrimitiveType } from '@galacean/effects-plugin-editor-gizmo';
import { AreaLightType, type ModelLightType } from '@galacean/effects-plugin-model';
import type { EditorIcon } from '../../../ui/icons/control-icons';
import type { SceneItemOptions } from '../factories/scene-item-factory';

type PresetItemType = spec.ItemType.mesh | spec.ItemType.light;

export type SceneItemDescriptor = {
  icon: EditorIcon,
  group: string,
  creatable?: boolean,
} & (
  | Exclude<SceneItemOptions, { type: PresetItemType }>
  | { type: PresetItemType, label: string, menu: { label: string, presets: (SceneItemOptions & { icon?: EditorIcon })[] } }
);

export const LIGHT_ICONS: Record<ModelLightType, EditorIcon> = {
  [spec.LightType.directional]: 'directionalLight',
  [spec.LightType.point]: 'light',
  [spec.LightType.spot]: 'spotLight',
  [AreaLightType.Rectangle]: 'rectLight',
  [spec.LightType.ambient]: 'skyLight',
};

function lightPreset (lightType: ModelLightType, label: string) {
  return { type: spec.ItemType.light, lightType, label, icon: LIGHT_ICONS[lightType] } as const;
}

export const SCENE_ITEM_DESCRIPTORS: SceneItemDescriptor[] = [
  { type: spec.ItemType.null, label: 'Empty Item', icon: 'cube', group: 'Basic' },
  { type: spec.ItemType.composition, label: 'Composition', icon: 'sequence', group: 'Basic' },
  { type: spec.ItemType.sprite, label: 'Sprite', icon: 'sprite', group: '2D' },
  { type: spec.ItemType.text, label: 'Text', icon: 'text', group: '2D' },
  { type: spec.ItemType.richtext, label: 'Rich Text', icon: 'text', group: '2D' },
  { type: spec.ItemType.shape, label: 'Shape', icon: 'sceneComponent', group: '2D' },
  { type: spec.ItemType.particle, label: 'Particle System', icon: 'particle', group: 'Effects' },
  { type: spec.ItemType.effect, label: 'Effect', icon: 'particle', group: 'Effects', creatable: false },
  { type: spec.ItemType.postProcessVolume, label: 'Post Process Volume', icon: 'postProcessVolume', group: 'Effects' },
  { type: spec.ItemType.mesh, label: 'Mesh', icon: 'mesh', group: '3D', menu: { label: 'Shapes', presets: [
    { type: spec.ItemType.mesh, primitive: PrimitiveType.Box, label: 'Cube', icon: 'cube' },
    { type: spec.ItemType.mesh, primitive: PrimitiveType.Sphere, label: 'Sphere', icon: 'previewSphere' },
    { type: spec.ItemType.mesh, primitive: PrimitiveType.Cylinder, label: 'Cylinder', icon: 'previewCylinder' },
    { type: spec.ItemType.mesh, primitive: PrimitiveType.Cone, label: 'Cone', icon: 'previewCone' },
    { type: spec.ItemType.mesh, primitive: PrimitiveType.Plane, label: 'Plane', icon: 'previewPlane' },
    { type: spec.ItemType.mesh, primitive: PrimitiveType.Torus, label: 'Torus', icon: 'previewTorus' },
  ] } },
  { type: spec.ItemType.light, label: 'Light', icon: 'light', group: '3D', menu: { label: 'Lights', presets: [
    lightPreset(spec.LightType.directional, 'Directional Light'),
    lightPreset(spec.LightType.point, 'Point Light'),
    lightPreset(spec.LightType.spot, 'Spot Light'),
    lightPreset(AreaLightType.Rectangle, 'Area Light'),
    lightPreset(spec.LightType.ambient, 'Ambient Light'),
  ] } },
  { type: spec.ItemType.camera, label: 'Camera', icon: 'cameraActor', group: '3D' },
  { type: spec.ItemType.null, reflectionProbe: true, label: 'Reflection Probe', icon: 'reflectionProbe', group: '3D' },
  { type: spec.ItemType.skybox, label: 'Skybox', icon: 'skybox', group: '3D' },
  { type: spec.ItemType.tree, label: 'Tree', icon: 'sources', group: '3D', creatable: false },
  { type: spec.ItemType.spine, label: 'Spine', icon: 'skeleton', group: 'Media', creatable: false },
  { type: spec.ItemType.video, label: 'Video', icon: 'video', group: 'Media' },
  { type: spec.ItemType.audio, label: 'Audio', icon: 'audio', group: 'Media' },
  { type: spec.ItemType.interact, label: 'Interaction', icon: 'hand', group: 'Advanced' },
  { type: spec.ItemType.node, label: 'Node', icon: 'cube', group: 'Advanced', creatable: false },
  { type: spec.ItemType.plugin, label: 'Plugin', icon: 'component', group: 'Advanced', creatable: false },
];
