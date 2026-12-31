import type { Keyframe, spec } from '@galacean/effects';
import type { RulerGuides } from '@galacean/effects-plugin-editor-gizmo';

export interface SequenceChannelEditorData {
  group: string,
  axis: number,
  defaultValue: number,
  source: string,
  keys: (Keyframe & { tangentMode: 'auto' | 'user' | 'break' })[],
}
export interface SequenceEditorData {
  timelineId: string,
  version?: number,
  sections: Record<string, SequenceChannelEditorData[]>,
  /** Retain an explicit editing mode when position has no runtime curve. */
  positions?: Record<string, { mode: 'path' | 'separated', source: string }>,
}
export interface SceneFolder { id: string, name: string, parentId?: string }
export interface SceneHierarchyData { folders: SceneFolder[], itemFolders: Record<string, string> }
export interface UnbuiltLightingObject {
  id: string,
  /** Inputs at the last build, or null for an object added since then. */
  baked: string | null,
}
export interface LightmapSettings {
  directional: boolean,
  bicubicFilter: boolean,
  specularIntensity: number,
}
export interface SceneEditorData {
  showGrid?: boolean,
  lightmap?: LightmapSettings,
  objects: Record<string, Record<string, any>>,
  sequences?: Record<string, SequenceEditorData>,
  hierarchy?: SceneHierarchyData,
  rulerGuides?: RulerGuides,
  lightmapTexelScale?: number,
  unbuiltLighting?: UnbuiltLightingObject[],
}
export interface SceneMetadata { id: string, name: string, updatedAt: number, parentId?: string, projectId?: string }
export interface StoredScene extends SceneMetadata { scene: spec.JSONScene, editor: SceneEditorData }
