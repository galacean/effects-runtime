import type { Engine } from '@galacean/effects';
import { math, ViewFlags, ViewMode } from '@galacean/effects';
import type { Control } from '@galacean/effects-plugin-gui';
import { VSeparator } from '@galacean/effects-plugin-gui';
import { rulerConfig, selectionSnapConfig } from '@galacean/effects-plugin-editor-gizmo';
import type { PivotType, ShapePrimitive, ViewportTool } from '@galacean/effects-plugin-editor-gizmo';
import { EditorIconButton, type EditorIcon } from '../../../ui/icons/control-icons';
import { EditorToolbar, EditorViewportSplitButton, EditorViewportToggleButton } from '../../../ui/controls/toolbar';
import { EditorMenuButton, type MenuAction } from '../../../ui/controls/menu';
import { append, place } from '../../../ui/controls/layout';
import { editorBox, editorColors } from '../../../ui/theme/control-theme';
import { setTooltip } from '../../../ui/controls/tooltip';
import { createItemActions } from '../ui/create-item-menu';
import type { SceneGizmo } from './scene-gizmo';
import { BUFFER_VIEW_MODES, PRIMARY_VIEW_MODES, SCENE_3D_TOOLS, SCENE_DRAWING_TOOLS, SCENE_SHAPE_TOOLS, SCENE_TOOLS, SCENE_VIEW_MODES } from './scene-tools';
import type { SceneTool } from './scene-tools';

export interface SceneToolbarOptions {
  gizmo?: SceneGizmo,
  is2DMode: boolean,
  showGrid: boolean,
  showFPS: boolean,
  set2DMode(value: boolean): void,
  setViewMode(mode: ViewMode): void,
  toggleMeshEdges(): void,
  setShowGrid(value: boolean): void,
  setShowFPS(value: boolean): void,
  resetView(): void,
}

class SceneShapeToolButton extends EditorViewportSplitButton {
  shape: ShapePrimitive = 'rect';

  constructor (engine: Engine, options: () => SceneToolbarOptions, actions: () => MenuAction[]) {
    super(engine, new EditorViewportToggleButton(engine, SCENE_TOOLS.rect.icon,
      () => SCENE_SHAPE_TOOLS.includes(options().gizmo?.tool as ShapePrimitive),
      value => { if (value) { options().gizmo?.setTool(this.shape); } }), actions);
    setTooltip(this.primary, () => {
      const tool = SCENE_TOOLS[this.shape];

      return tool.label + (tool.shortcut ? ` (${tool.shortcut})` : '');
    });
    setTooltip(this.dropdown, 'Shape tools');
  }
}

type ToolbarGroup = { controls: Control[], separator: VSeparator };

export class SceneToolbar extends EditorToolbar {
  private readonly add: EditorMenuButton;
  private readonly tools = new Map<SceneTool, EditorViewportToggleButton>();
  private readonly tools3D = new Map<ViewportTool, EditorViewportToggleButton>();
  private readonly space: EditorViewportSplitButton;
  private readonly pivotMenu: EditorViewportSplitButton;
  private readonly shapes: SceneShapeToolButton;
  private readonly snap: EditorViewportSplitButton;
  private readonly rotationSnap: EditorViewportSplitButton;
  private readonly scaleSnap: EditorViewportSplitButton;
  private readonly camera: EditorMenuButton;
  private readonly viewMode: EditorMenuButton;
  private readonly zoom: EditorMenuButton;
  private readonly show: EditorMenuButton;
  private readonly more: EditorMenuButton;
  private readonly groups: ToolbarGroup[];
  private layoutState = '';

  constructor (engine: Engine, private readonly options: () => SceneToolbarOptions) {
    super(engine, 32);
    this.add = this.menu('', 'plus', () => createItemActions());
    const move = this.tool('transform'), hand = this.tool('hand'), pen = this.tool('pen'), brush = this.tool('brush');
    const spatial = (Object.keys(SCENE_3D_TOOLS) as ViewportTool[]).map(tool => this.tool3D(tool));

    this.space = append(this, new EditorViewportSplitButton(engine, new EditorIconButton(engine, 'transformWorld'), () => this.spaceActions()));
    this.space.primary.on('pressed', () => this.options().gizmo?.handler3D.toggleSpace());
    this.pivotMenu = append(this, new EditorViewportSplitButton(engine, new EditorIconButton(engine, 'transformPivot'), () => this.pivotActions()));
    this.pivotMenu.primary.on('pressed', () => this.options().gizmo?.handler3D.togglePivot());

    this.shapes = append(this, new SceneShapeToolButton(engine, options, () => this.shapeActions()));
    const text = this.tool('text'), frame = this.tool('frame');

    const snap = new EditorViewportToggleButton(engine, 'magnet', () => !!this.options().gizmo?.snapping, value => {
      const gizmo = this.options().gizmo;

      if (gizmo) { gizmo.snapping = value; }
    });

    this.snap = append(this, new EditorViewportSplitButton(engine, snap, () => this.snapActions()));
    this.rotationSnap = this.snapControl('rotation', 'snapRotation', 'Rotation snapping');
    this.scaleSnap = this.snapControl('scale', 'snapScale', 'Scale snapping');
    this.camera = this.menu('2D', 'cameraActor', () => this.cameraActions());
    this.viewMode = this.menu('Lit', 'viewportLit', () => this.viewModeActions());
    this.zoom = this.menu('100%', 'viewportZoom', () => this.zoomActions());
    this.show = this.menu('', 'view', () => this.showActions());
    this.more = this.menu('', 'more', () => this.moreActions()); this.more.showArrow = false;
    this.groups = [[this.add], [move, hand], spatial, [this.space, this.pivotMenu], [pen, brush], [this.shapes, text, frame], [this.snap, this.rotationSnap, this.scaleSnap]].map(controls => {
      const separator = append(this, new VSeparator(engine));

      separator.setThemeStyleBoxOverride('separator', editorBox(editorColors.hover));

      return { controls, separator };
    });
    setTooltip(this.add, 'Add scene item');
    setTooltip(this.snap.primary, 'Snap to items and guides'); setTooltip(this.snap.dropdown, 'Snap distance');
    setTooltip(this.space.primary, 'Switch between world and local space (X)');
    setTooltip(this.space.dropdown, 'Transform space options');
    setTooltip(this.pivotMenu.primary, () => {
      const pivot = this.options().gizmo?.handler3D.pivotType;

      return (pivot === 'object-center' ? 'Active object' : pivot === 'world-origin' ? 'World origin' : 'Selection center') + ' pivot. Switch between selection center and active object (Z)';
    });
    setTooltip(this.pivotMenu.dropdown, 'Transform pivot options');
    setTooltip(this.camera, 'Camera and framing'); setTooltip(this.zoom, 'Canvas zoom');
    setTooltip(this.viewMode, 'View mode and mesh edges');
    setTooltip(this.show, 'View options'); setTooltip(this.more, 'More tools and shortcuts');
  }

  override getMinimumSize (): math.Vector2 { return new math.Vector2(150, 32); }

  override update (dt: number): void {
    const o = this.options(), gizmo = o.gizmo, disabled = !gizmo || !o.is2DMode;

    this.tools.forEach(button => { button.disabled = disabled; });
    this.tools3D.forEach(button => { button.disabled = !gizmo || o.is2DMode; });
    for (const control of [this.space, this.pivotMenu, this.rotationSnap, this.scaleSnap]) {
      control.primary.disabled = control.dropdown.disabled = !gizmo || o.is2DMode;
    }
    this.snap.primary.disabled = this.snap.dropdown.disabled = disabled;
    this.shapes.primary.disabled = this.shapes.dropdown.disabled = this.zoom.disabled = disabled;
    if (gizmo && SCENE_SHAPE_TOOLS.includes(gizmo.tool as ShapePrimitive)) { this.shapes.shape = gizmo.tool as ShapePrimitive; }
    this.shapes.primary.iconName = SCENE_TOOLS[this.shapes.shape].icon;
    this.camera.text = o.is2DMode ? '2D' : '3D';
    this.viewMode.disabled = !gizmo;
    const mode = SCENE_VIEW_MODES[gizmo?.composition.camera.renderMode ?? ViewMode.Lit];

    this.viewMode.text = mode.label;
    this.viewMode.iconName = mode.icon ?? 'viewportBuffers';
    this.snap.dropdown.text = (gizmo?.handler.getConfigManager().get(selectionSnapConfig).distance ?? 5) + ' px';
    this.rotationSnap.dropdown.text = gizmo ? gizmo.handler3D.snapSettings.rotation + '°' : '';
    this.scaleSnap.dropdown.text = gizmo ? String(gizmo.handler3D.snapSettings.scale) : '';
    this.space.primary.iconName = gizmo?.handler3D.space === 'local' ? 'transformLocal' : 'transformWorld';
    this.pivotMenu.primary.iconName = gizmo?.handler3D.pivotType === 'object-center' ? 'object' : gizmo?.handler3D.pivotType === 'world-origin' ? 'transformLocal' : 'transformPivot';
    this.zoom.text = Math.round((gizmo?.scale ?? 1) * 100) + '%';
    const state = [o.is2DMode, gizmo?.tool, gizmo?.handler3D.tool, this.snap.dropdown.text, this.rotationSnap.dropdown.text, this.scaleSnap.dropdown.text, this.zoom.text, this.viewMode.text].join(':');

    if (state !== this.layoutState) { this.layoutState = state; this.queueSort(); }
    super.update(dt);
  }

  override draw (): void {
    super.draw();
    this.drawLine(0, this.height - 1, this.width, this.height - 1, editorColors.recessed);
  }

  protected override sortChildren (): void {
    const { gizmo, is2DMode } = this.options();
    const tool = gizmo?.tool;
    const active = is2DMode ? tool && (SCENE_SHAPE_TOOLS.includes(tool as ShapePrimitive) ? this.shapes : this.tools.get(tool))
      : gizmo && this.tools3D.get(gizmo.handler3D.tool);
    const right = [this.camera, this.zoom, this.viewMode, this.show, this.more];
    const controls = [...this.groups.flatMap(group => group.controls), ...right];
    const visible = new Set(controls);

    for (const control of is2DMode ? [...this.tools3D.values(), this.space, this.pivotMenu, this.rotationSnap, this.scaleSnap, this.viewMode] : [...this.tools.values(), this.shapes, this.zoom, this.snap]) {
      visible.delete(control);
    }

    const groupWidth = (items: Control[]): number => items.filter(control => visible.has(control)).reduce((width, control) => width + this.controlWidth(control) + 4, -4);
    const totalWidth = (): number => {
      const left = this.groups.map(group => groupWidth(group.controls)).filter(width => width >= 0);

      return left.reduce((sum, width) => sum + width, 0) + Math.max(0, left.length - 1) * 12 + Math.max(0, groupWidth(right)) + 24;
    };
    // Collapse secondary actions first. Keep the active tool available at smaller widths.
    const collapse = [this.scaleSnap, this.rotationSnap, this.zoom, this.snap, this.tools.get('frame')!, this.tools.get('text')!,
      this.tools.get('brush')!, this.tools.get('pen')!, this.shapes, this.tools.get('hand')!, this.pivotMenu, this.space,
      ...Array.from(this.tools3D.values()).reverse(), this.add, this.show, this.viewMode];

    for (const control of [...collapse.filter(control => control !== active), ...(active ? [active] : [])]) {
      if (totalWidth() <= this.width) { break; }
      visible.delete(control);
    }
    controls.forEach(control => { control.visible = visible.has(control); });
    this.groups.forEach(group => { group.separator.visible = false; });
    let x = 8, hasPreviousGroup = false;

    for (const group of this.groups) {
      const items = group.controls.filter(control => control.visible);

      if (!items.length) { continue; }
      if (hasPreviousGroup) { group.separator.visible = true; place(group.separator, x + 5, 8, 1, 16); x += 12; }
      for (const control of items) {
        const width = this.controlWidth(control);

        place(control, x, 4, width, 24); x += width + 4;
      }
      x -= 4; hasPreviousGroup = true;
    }
    x = this.width - 8;
    for (const control of right.slice().reverse()) {
      if (!control.visible) { continue; }
      const width = this.controlWidth(control);

      x -= width; place(control, x, 4, width, 24); x -= 4;
    }
  }

  private controlWidth (control: Control): number { return Math.max(24, Math.ceil(control.getCombinedMinimumSize().x)); }

  private tool (tool: SceneTool): EditorViewportToggleButton {
    const entry = SCENE_TOOLS[tool];
    const button = append(this, new EditorViewportToggleButton(this.engine, entry.icon, () => this.options().gizmo?.tool === tool,
      value => { if (value) { this.options().gizmo?.setTool(tool); } }));

    button.themeTypeVariation = 'EditorViewportTool';
    this.tools.set(tool, button);
    setTooltip(button, entry.label + (entry.shortcut ? ` (${entry.shortcut})` : ''));

    return button;
  }

  private menu (text: string, icon: EditorIcon | undefined, actions: () => MenuAction[]): EditorMenuButton {
    const button = append(this, new EditorMenuButton(this.engine, text, actions));

    button.iconName = icon; button.showArrow = true; button.themeTypeVariation = 'EditorViewportMenu';

    return button;
  }

  private tool3D (tool: ViewportTool): EditorViewportToggleButton {
    const entry = SCENE_3D_TOOLS[tool];
    const button = append(this, new EditorViewportToggleButton(this.engine, entry.icon, () => this.options().gizmo?.handler3D.tool === tool,
      value => { if (value) { this.options().gizmo?.handler3D.setTool(tool); } }));

    button.themeTypeVariation = 'EditorViewportTool';
    this.tools3D.set(tool, button);
    setTooltip(button, `${entry.label} (${entry.shortcut})`);

    return button;
  }

  private tool3DAction (tool: ViewportTool): MenuAction {
    const o = this.options();

    return { ...SCENE_3D_TOOLS[tool], enabled: !!o.gizmo && !o.is2DMode, checked: o.gizmo?.handler3D.tool === tool,
      action: () => o.gizmo?.handler3D.setTool(tool) };
  }

  private snapControl (kind: 'rotation' | 'scale', icon: EditorIcon, title: string): EditorViewportSplitButton {
    const key = kind === 'rotation' ? 'rotationEnabled' : 'scaleEnabled';
    const toggle = new EditorViewportToggleButton(this.engine, icon,
      () => !!this.options().gizmo?.handler3D.snapSettings[key], value => {
        const settings = this.options().gizmo?.handler3D.snapSettings;

        if (settings) { settings[key] = value; }
      });
    const button = append(this, new EditorViewportSplitButton(this.engine, toggle, () => this.transformSnapActions(kind)));

    setTooltip(button.primary, title); setTooltip(button.dropdown, title + ' increment');

    return button;
  }

  private spaceActions (): MenuAction[] {
    const viewport = this.options().gizmo?.handler3D;

    return (['world', 'local'] as const).map(space => ({ label: space === 'world' ? 'World' : 'Local', icon: space === 'world' ? 'transformWorld' : 'transformLocal', checked: viewport?.space === space,
      action: () => viewport?.setTool(viewport.tool, space) }));
  }

  private pivotActions (): MenuAction[] {
    const viewport = this.options().gizmo?.handler3D;

    return ([['selection-center', 'Selection Center', 'transformPivot'], ['object-center', 'Active Object', 'object'], ['world-origin', 'World Origin', 'transformLocal']] as [PivotType, string, EditorIcon][])
      .map(([pivot, label, icon]) => ({ label, icon, checked: viewport?.pivotType === pivot, action: () => viewport?.setPivotType(pivot) }));
  }

  private toolAction (tool: SceneTool): MenuAction {
    const o = this.options();

    return { ...SCENE_TOOLS[tool], enabled: !!o.gizmo && o.is2DMode, checked: o.gizmo?.tool === tool, action: () => o.gizmo?.setTool(tool) };
  }

  private shapeActions (): MenuAction[] {
    return [{ label: 'Shapes', heading: true }, ...SCENE_SHAPE_TOOLS.map(tool => this.toolAction(tool))];
  }

  private snapActions (): MenuAction[] {
    const configs = this.options().gizmo?.handler.getConfigManager();

    return [{ label: 'Snap distance', heading: true }, ...[2, 5, 10, 20].map(distance => ({ label: distance + ' px', checked: configs?.get(selectionSnapConfig).distance === distance,
      action: () => configs?.set(selectionSnapConfig, { distance }) }))];
  }

  private transformSnapActions (kind: 'rotation' | 'scale'): MenuAction[] {
    const settings = this.options().gizmo?.handler3D.snapSettings;
    const rotation = kind === 'rotation', key = rotation ? 'rotationEnabled' : 'scaleEnabled';

    return [
      { label: rotation ? 'Rotation Snapping' : 'Scale Snapping', icon: rotation ? 'snapRotation' : 'snapScale', checked: !!settings?.[key], enabled: !!settings,
        action: () => { if (settings) { settings[key] = !settings[key]; } } },
      { label: 'Increment', heading: true },
      ...(rotation ? [5, 10, 15, 30, 45, 90] : [.1, .25, .5, 1]).map(value => ({ label: value + (rotation ? '°' : ''), checked: settings?.[kind] === value, enabled: !!settings,
        action: () => { if (settings) { settings[kind] = value; } } })),
    ];
  }

  private zoomActions (): MenuAction[] {
    const gizmo = this.options().gizmo;

    return [.25, .5, 1, 2, 4, 8, 16].map(scale => ({ label: scale * 100 + '%', checked: Math.abs((gizmo?.scale ?? 1) - scale) < .001, action: () => gizmo?.zoomTo(scale) }));
  }

  private cameraActions (): MenuAction[] {
    const o = this.options();

    return [
      { label: 'Camera', heading: true },
      { label: '2D', icon: 'scene', checked: o.is2DMode, action: () => o.set2DMode(true) },
      { label: '3D', icon: 'cube', checked: !o.is2DMode, action: () => o.set2DMode(false) },
      { label: 'Framing', heading: true },
      { label: 'Frame Selection', icon: 'viewportSelection', shortcut: 'F', enabled: !!o.gizmo?.selectedItems.length, action: () => o.gizmo?.frameSelection() },
      { label: 'Frame All', icon: 'viewportBounds', shortcut: 'Home', enabled: !!o.gizmo, action: () => o.gizmo?.frameAll() },
      { label: 'Reset View', icon: 'reset', action: o.resetView },
    ];
  }

  private viewModeActions (): MenuAction[] {
    const { gizmo, setViewMode, toggleMeshEdges } = this.options();
    const { renderMode, renderFlags } = gizmo!.composition.camera;
    const entries = (modes: ViewMode[]): MenuAction[] => {
      const actions: MenuAction[] = [];

      for (const mode of modes) {
        const { label, icon, altDigit } = SCENE_VIEW_MODES[mode];

        actions.push({ label, icon, shortcut: altDigit ? 'Alt+' + altDigit : undefined,
          checked: renderMode === mode, action: () => setViewMode(mode) });
      }

      return actions;
    };

    return [
      { label: 'View Mode', heading: true },
      ...entries(PRIMARY_VIEW_MODES),
      { label: 'Buffer Visualization', icon: 'viewportBuffers', checked: BUFFER_VIEW_MODES.includes(renderMode), children: () => entries(BUFFER_VIEW_MODES) },
      { label: 'Advanced', heading: true },
      { label: 'Mesh Edges', icon: 'viewportMeshEdges', shortcut: 'Alt+9', checked: (renderFlags & ViewFlags.MeshEdges) !== 0,
        enabled: renderMode !== ViewMode.Wireframe, action: toggleMeshEdges },
    ];
  }

  private showActions (): MenuAction[] {
    const o = this.options(), g = o.gizmo;
    const actions: MenuAction[] = [
      { label: o.is2DMode ? 'Canvas' : 'Viewport', heading: true },
      { label: 'Grid', icon: 'viewportGrid', checked: o.showGrid, enabled: !!g, action: () => o.setShowGrid(!o.showGrid) },
    ];

    if (o.is2DMode && g) {
      const configs = g.handler.getConfigManager();
      const rulerEnabled = configs.get(rulerConfig).enabled;

      actions.push(
        { label: 'Rulers', icon: 'viewportRuler', checked: rulerEnabled, action: () => configs.set(rulerConfig, { enabled: !rulerEnabled }) },
        { label: 'Selection', heading: true },
        { label: 'Selection Info', icon: 'viewportSelection', checked: g.selectionInfo, action: () => g.selectionInfo = !g.selectionInfo },
        { label: 'Hover Highlight', icon: 'viewportHover', checked: g.hoverHighlight, action: () => g.hoverHighlight = !g.hoverHighlight },
      );
    }
    actions.push(
      { label: 'Performance', heading: true },
      { label: 'Show FPS', icon: 'viewportFPS', checked: o.showFPS, action: () => o.setShowFPS(!o.showFPS) },
    );

    return actions;
  }

  private moreActions (): MenuAction[] {
    const o = this.options(), g = o.gizmo, enabled = !!g;
    const actions: MenuAction[] = [];
    const section = (label: string, entries: MenuAction[]): void => { if (entries.length) { actions.push({ label, heading: true }, ...entries); } };

    if (!this.add.visible) { section('Scene', [{ label: 'Add Item', icon: 'plus', children: () => createItemActions() }]); }
    section('Tools', o.is2DMode
      ? (['transform', 'hand', 'pen', 'brush'] as SceneTool[]).filter(tool => !this.tools.get(tool)?.visible).map(tool => this.toolAction(tool))
      : (Object.keys(SCENE_3D_TOOLS) as ViewportTool[]).filter(tool => !this.tools3D.get(tool)?.visible).map(tool => this.tool3DAction(tool)));
    const content: MenuAction[] = [];

    if (o.is2DMode) {
      if (!this.shapes.visible) { content.push({ label: 'Shapes', icon: SCENE_TOOLS[this.shapes.shape].icon, children: () => this.shapeActions() }); }
      for (const tool of ['text', 'frame'] as SceneTool[]) { if (!this.tools.get(tool)?.visible) { content.push(this.toolAction(tool)); } }
    }
    section('Create', content);
    const view: MenuAction[] = [];

    if (o.is2DMode && !this.snap.visible) {
      view.push({ label: 'Snapping', icon: 'magnet', checked: g?.snapping, enabled, action: () => { if (g) { g.snapping = !g.snapping; } } });
      view.push({ label: 'Snap Distance', icon: 'viewportRuler', enabled, children: () => this.snapActions() });
    }
    if (o.is2DMode && !this.zoom.visible) { view.push({ label: 'Zoom', icon: 'viewportZoom', enabled, children: () => this.zoomActions() }); }
    if (!o.is2DMode) {
      if (!this.viewMode.visible) {
        view.push({ label: 'View Mode', icon: this.viewMode.iconName, enabled, children: () => this.viewModeActions() });
      }
      if (!this.rotationSnap.visible) { view.push({ label: 'Rotation Snapping', icon: 'snapRotation', enabled, children: () => this.transformSnapActions('rotation') }); }
      if (!this.scaleSnap.visible) { view.push({ label: 'Scale Snapping', icon: 'snapScale', enabled, children: () => this.transformSnapActions('scale') }); }
      if (!this.space.visible) { view.push({ label: 'Transform Space', icon: this.space.primary.iconName, enabled, children: () => this.spaceActions() }); }
      if (!this.pivotMenu.visible) { view.push({ label: 'Transform Pivot', icon: this.pivotMenu.primary.iconName, enabled, children: () => this.pivotActions() }); }
    }
    if (!this.show.visible) { view.push({ label: 'View Options', icon: 'view', children: () => this.showActions() }); }
    section('View', view);
    if (actions.length) { actions.push({ label: '', separator: true }); }
    actions.push({ label: 'Keyboard Shortcuts', icon: 'viewportShortcuts', children: o.is2DMode ? [
      ...(['transform', 'hand', 'brush'] as SceneTool[]).map(tool => ({ ...SCENE_TOOLS[tool], enabled: false })),
      ...SCENE_DRAWING_TOOLS.filter(entry => entry.shortcut).map(entry => ({ ...entry, enabled: false })),
      { label: 'Frame Selection / All', icon: 'viewportBounds', shortcut: 'F / Home', enabled: false },
      { label: 'Pan', icon: 'hand', shortcut: 'Space + drag', enabled: false },
      { label: 'Multi-select', icon: 'viewportSelection', shortcut: 'Shift + click', enabled: false },
      { label: 'Delete Selected Guide', icon: 'viewportRuler', shortcut: 'Delete / Backspace', enabled: false },
      { label: 'Edit Nodes / Text', icon: 'toolEditNodes', shortcut: 'Enter / Double-click', enabled: false },
      { label: 'Exit Editing', icon: 'toolFinish', shortcut: 'Esc', enabled: false },
    ] : [
      ...Object.values(SCENE_3D_TOOLS).map(entry => ({ ...entry, enabled: false })),
      { label: 'World / Local', shortcut: 'X', enabled: false },
      { label: 'Center / Pivot', shortcut: 'Z', enabled: false },
      { label: 'Frame Selection / All', shortcut: 'F / Home', enabled: false },
      { label: 'Orbit', shortcut: 'Alt + left drag', enabled: false },
      { label: 'Pan', shortcut: 'Middle drag', enabled: false },
      { label: 'Look / Fly', shortcut: 'Right drag + WASD / QE', enabled: false },
      { label: 'Front / Right / Top', shortcut: '1 / 3 / 7', enabled: false },
      { label: 'Multi-select', shortcut: 'Shift + click', enabled: false },
      { label: 'Cancel Transform', shortcut: 'Esc', enabled: false },
    ] });

    return actions;
  }
}
