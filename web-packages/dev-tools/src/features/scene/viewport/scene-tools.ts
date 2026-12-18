import { ViewMode } from '@galacean/effects';
import type { ShapePrimitive, ViewportTool } from '@galacean/effects-plugin-editor-gizmo';
import type { EditorIcon } from '../../../ui/icons/control-icons';

export type SceneTool = 'transform' | 'hand' | 'brush' | 'pen' | ShapePrimitive | 'text' | 'frame';

export const SCENE_TOOLS: Record<SceneTool, { label: string, icon: EditorIcon, shortcut?: string }> = {
  transform: { label: 'Select', icon: 'toolSelect', shortcut: 'V / W' },
  hand: { label: 'Pan', icon: 'hand', shortcut: 'H' },
  pen: { label: 'Pen', icon: 'toolPen', shortcut: 'P' },
  brush: { label: 'Brush', icon: 'toolBrush', shortcut: 'B' },
  rect: { label: 'Rectangle', icon: 'toolRectangle', shortcut: 'R' },
  ellipse: { label: 'Ellipse', icon: 'toolEllipse', shortcut: 'O' },
  polygon: { label: 'Polygon', icon: 'toolPolygon' },
  star: { label: 'Star', icon: 'toolStar' },
  text: { label: 'Text', icon: 'toolText', shortcut: 'T' },
  frame: { label: 'Frame', icon: 'toolFrame', shortcut: 'A' },
};

export const SCENE_SHAPE_TOOLS: ShapePrimitive[] = ['rect', 'ellipse', 'polygon', 'star'];

export const SCENE_DRAWING_TOOLS = (['pen', ...SCENE_SHAPE_TOOLS, 'text', 'frame'] as SceneTool[])
  .map(tool => ({ tool, ...SCENE_TOOLS[tool] }));

export const SCENE_3D_TOOLS: Record<ViewportTool, { label: string, icon: EditorIcon, shortcut: string }> = {
  translate: { label: 'Move', icon: 'transform', shortcut: 'W' },
  rotate: { label: 'Rotate', icon: 'toolRotate', shortcut: 'E' },
  scale: { label: 'Scale', icon: 'toolScale', shortcut: 'R' },
  camera: { label: 'Pan', icon: 'hand', shortcut: 'Q' },
};

interface ViewModeEntry {
  label: string,
  icon?: EditorIcon,
  altDigit?: number,
}

export const PRIMARY_VIEW_MODES = [ViewMode.Lit, ViewMode.Unlit, ViewMode.Wireframe, ViewMode.Clay];
export const BUFFER_VIEW_MODES = [
  ViewMode.BaseColor, ViewMode.WorldNormal, ViewMode.Metallic, ViewMode.Roughness,
  ViewMode.MaterialAO, ViewMode.Opacity, ViewMode.Emissive, ViewMode.UV,
];

export const SCENE_VIEW_MODES: Record<ViewMode, ViewModeEntry> = {
  [ViewMode.Lit]: { label: 'Lit', icon: 'viewportLit', altDigit: 4 },
  [ViewMode.Unlit]: { label: 'Unlit', icon: 'viewportUnlit', altDigit: 3 },
  [ViewMode.Wireframe]: { label: 'Wireframe', icon: 'viewportWireframe', altDigit: 2 },
  [ViewMode.Clay]: { label: 'Clay', icon: 'viewportClay' },
  [ViewMode.BaseColor]: { label: 'Base Color' },
  [ViewMode.WorldNormal]: { label: 'World Normal' },
  [ViewMode.Metallic]: { label: 'Metallic' },
  [ViewMode.Roughness]: { label: 'Roughness' },
  [ViewMode.MaterialAO]: { label: 'Material AO' },
  [ViewMode.Opacity]: { label: 'Opacity' },
  [ViewMode.Emissive]: { label: 'Emissive' },
  [ViewMode.UV]: { label: 'UV' },
};
