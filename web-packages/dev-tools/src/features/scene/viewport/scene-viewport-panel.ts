import type { GizmoActionLifecycleEvent, GizmoDataChange, TransformActionEvent } from '@galacean/effects-plugin-editor-gizmo';
import type { Engine, VFXItem } from '@galacean/effects';
import { InputEventKey, InputEventMouseButton, InputEventMouseMotion, MouseButton, ViewFlags, ViewMode, math } from '@galacean/effects';
import { Control, FocusMode } from '@galacean/effects-plugin-gui';
import { GizmoViewportUtils } from '@galacean/effects-plugin-editor-gizmo';
import { editorPanel, menuItem } from '../../../framework/registry/editor-registry';
import { EditorSelection } from '../../../framework/selection/editor-selection';
import { EditorWindow } from '../../../framework/windows/editor-window';
import { EditorRuntimeSession } from '../../../platform/effects-runtime/editor-runtime-session';
import { append, column, expand, screenPosition } from '../../../ui/controls/layout';
import { EditorMenu } from '../../../ui/controls/menu';
import { EditorPointerInteraction } from '../../../ui/controls/pointer-interaction';
import { editorColors, EDITOR_COMPACT_FONT_SIZE, EDITOR_FONT, EDITOR_FONT_SIZE, getEditorFont } from '../../../ui/theme/control-theme';
import { TexturePresentation, imageTexturePreview } from '../../assets/preview/texture-preview';
import { isModelFile } from '../../assets/importers/model-files';
import { sceneWorkspace } from '../scene-workspace';
import { draggedModels, placeModels } from '../operations/place-models';
import { sceneEditCommands } from '../operations/scene-edit-commands';
import { createItemActions } from '../ui/create-item-menu';
import { SceneGizmo } from './scene-gizmo';
import { PRIMARY_VIEW_MODES, SCENE_DRAWING_TOOLS, SCENE_VIEW_MODES } from './scene-tools';
import { SceneToolbar } from './scene-toolbar';
import { SceneViewportInput } from './scene-viewport-input';
import { createBrushSettings, SceneBrushSettingsBar } from './scene-brush-settings';
import { SceneToolSettingsBar } from './scene-tool-settings-bar';

const lightingWarningColor = new math.Color(1, 0, 0, 1);

function drawLightingWarning (control: Control, count: number): void {
  const x = 40;
  const size = EDITOR_COMPACT_FONT_SIZE;
  const font = getEditorFont(control.engine, size);
  const drawLine = (y: number, text: string, color: math.Color) => {
    control.drawText(x + 1, y + 1, text, size, math.Color.BLACK, font);
    control.drawText(x, y, text, size, color, font);
  };

  drawLine(45, `LIGHTING NEEDS TO BE REBUILT (${count} unbuilt ${count === 1 ? 'object' : 'objects'})`, lightingWarningColor);
  drawLine(65, 'Choose Build > Build Lighting Only, then click Apply Now', math.Color.WHITE);
}

@editorPanel()
export class SceneViewportPanel extends EditorWindow {
  private _is2DMode = false;
  private gizmo?: SceneGizmo;
  private input?: SceneViewportInput;
  private viewport?: SceneViewport;
  private gridOverride?: boolean;
  private showFPS = false;
  private frameTimeMS = 0;
  private pendingFit = false;
  private pendingSelectionFit = false;
  private updatingInput = false;
  private editingAction = false;
  private releaseCanceledAction?: () => void;
  private transformTargets?: VFXItem[];
  private context?: EditorMenu;
  private readonly brushSettings = createBrushSettings();
  private brushSettingsBar?: SceneBrushSettingsBar;
  private toolSettingsBar?: SceneToolSettingsBar;

  private get showGrid (): boolean {
    return this.gridOverride ?? (this.is2DMode || sceneWorkspace.current?.editor.showGrid !== false);
  }

  get is2DMode (): boolean { return this._is2DMode; }
  set is2DMode (value: boolean) {
    if (this._is2DMode !== value) {
      this.input?.reset();
      this._is2DMode = value;
      this.gizmo?.set2DMode(value);
    }
  }
  @menuItem('Window/Scene')
  static showWindow (): void { EditorWindow.getWindow(SceneViewportPanel).open(); }
  constructor () { super(); this.title = 'Scene'; this.open(); }
  override get layoutId (): string { return 'Scene'; }
  protected override createContent (engine: Engine): Control {
    const root = column(engine);
    const toolbar = new SceneToolbar(engine, () => ({
      gizmo: this.gizmo, is2DMode: this.is2DMode, showGrid: this.showGrid, showFPS: this.showFPS,
      set2DMode: value => {
        this.is2DMode = value;
        this.viewport?.grabFocus();
      },
      setShowGrid: value => this.gridOverride = value, setShowFPS: value => this.showFPS = value,
      setViewMode: mode => this.setViewMode(mode), toggleMeshEdges: () => this.toggleMeshEdges(),
      resetView: () => this.gizmo?.resetView(),
    }));

    append(root, toolbar);
    this.viewport = append(root, expand(new SceneViewport(engine, this)));
    this.brushSettingsBar = append(this.viewport, new SceneBrushSettingsBar(engine, this.brushSettings));
    this.brushSettingsBar.visible = false;
    this.toolSettingsBar = append(this.viewport, new SceneToolSettingsBar(engine, () => this.is2DMode ? this.gizmo : undefined,
      () => this.viewport?.grabFocus(), () => this.finishToolEditing()));
    this.toolSettingsBar.visible = false;
    this.context = new EditorMenu(engine);

    return root;
  }
  override update (dt: number): void {
    this.title = 'Scene' + (sceneWorkspace.current?.dirty ? ' *' : '');
    if (dt > 0 && Number.isFinite(dt)) {
      this.frameTimeMS = this.frameTimeMS ? this.frameTimeMS * .9 + dt * 100 : dt * 1000;
    }
    const composition = EditorRuntimeSession.player.getCompositions()[0];

    if (composition !== this.gizmo?.composition) {
      this.viewport?.cancelPointerInteraction();
      this.releaseCanceledAction?.();
      this.input?.dispose();
      this.gizmo?.dispose();
      this.input = undefined;
      this.gizmo = undefined;
      if (composition) {
        const source = sceneWorkspace.sourceURL;

        const importedModel = !!source && isModelFile(new URL(source, location.href).pathname);

        if (importedModel) {
          this.is2DMode = false;
        }
        this.gizmo = new SceneGizmo(composition, this.brushSettings);
        this.gizmo.set2DMode(this.is2DMode);
        const onCanceledAction = (event: { canceled?: boolean }): void => {
          const document = sceneWorkspace.current;

          // Per-frame validation can cancel after an automatic viewport resize, outside input dispatch.
          if (event.canceled && !this.updatingInput && document?.composition === composition) {
            this.editingAction = false;
            this.transformTargets = undefined;
            document.cancel();
            document.setScopeActive(this, false);
          }
        };
        const releases = [this.gizmo.handler.on('actionupdate', onCanceledAction), this.gizmo.handler3D.on('actioncommit', onCanceledAction)];

        this.releaseCanceledAction = () => releases.forEach(release => release());
        this.input = new SceneViewportInput(composition.engine, event => this.handleShortcut(event), cursor => {
          if (this.viewport) {
            this.viewport.defaultCursorShape = cursor;
          }
        });
        this.input.focus(this.viewport?.hasFocus() ?? false);
        // 3D 场景从保存的相机视角打开，导入的模型仍按包围盒取景。
        this.pendingFit = this.is2DMode || importedModel;
      }
    }
    this.gizmo?.setVisible(!!this.viewport?.visibleInHierarchy);
    if (this.gizmo) { this.gizmo.handler3D.grid.visible = this.showGrid; }
    this.gizmo?.update();
    if (this.brushSettingsBar) {
      this.brushSettingsBar.visible = this.is2DMode && this.gizmo?.tool === 'brush';
    }
    this.toolSettingsBar?.refresh();
  }
  protected override onDisable (): void {
    this.brushSettingsBar?.closePopup();
    this.toolSettingsBar?.closePopup();
    this.viewport?.cancelPointerInteraction();
    this.flushEdits(); this.input?.reset(); this.gizmo?.setVisible(false);
    EditorRuntimeSession.player?.container?.style.setProperty('--scene-text-edit-visibility', 'hidden');
  }
  override flushEdits (): void {
    const { input, gizmo } = this;

    if (this.updatingInput || !input || !gizmo) {
      return;
    }
    if (this.is2DMode && gizmo.tool === 'brush') {
      input.reset();
      gizmo.brush.cancel();
      sceneWorkspace.current?.setScopeActive(this, false);

      return;
    }
    if (input.hasActivePointer || gizmo.handler.getActiveEditMode().id !== 'default-selection') {
      this.observePointer(() => {
        input.finish();
        gizmo.handler.resetEditMode();
      });
      gizmo.geometry.flush();
    }
    this.transformTargets = undefined;
    sceneWorkspace.current?.setScopeActive(this, false);
  }
  override onUndoRedo (): void {
    if (!this.updatingInput) {
      this.input?.reset();
    }
    this.gizmo?.refreshSelection();
  }
  frameAll (): void { this.pendingFit = true; }
  frameSelection (): void { this.open(); this.pendingSelectionFit = true; }
  prepareViewport (): void {
    const viewport = this.viewport;
    const player = EditorRuntimeSession.player, container = player.container;

    if (!container || !viewport?.visibleInHierarchy || viewport.width < 1 || viewport.height < 1) {
      return;
    }
    viewport.updatePresentation();
    this.brushSettingsBar?.layoutForViewport(viewport.width);
    this.toolSettingsBar?.layoutForViewport(viewport.width);
    const origin = screenPosition(viewport), width = Math.floor(viewport.width), height = Math.floor(viewport.height);

    container.style.left = Math.floor(origin.x) + 'px'; container.style.top = Math.floor(origin.y) + 'px';
    const renderScale = sceneWorkspace.current?.modelRenderSettings?.renderScale ?? 1;
    const pixelRatio = viewport.engine.displayServer.pixelRatio * renderScale;
    const resized = container.style.width !== width + 'px' || container.style.height !== height + 'px' || player.engine.displayServer.pixelRatio !== pixelRatio;

    player.engine.displayServer.pixelRatio = pixelRatio;
    if (resized) {
      container.style.width = width + 'px';
      container.style.height = height + 'px';
      player.resize();
    }
    if (this.gizmo) {
      if (this.pendingSelectionFit) {
        this.gizmo.frameSelection();
        this.pendingSelectionFit = this.pendingFit = false;
      } else if (this.pendingFit) {
        this.pendingFit = !this.gizmo.frameAll();
      }
    }
    container.style.setProperty('--scene-text-edit-visibility', viewport.hasFocus() ? 'visible' : 'hidden');
  }
  dropModels (point: math.Vector2, data: unknown): void {
    const models = draggedModels(data);
    const gizmo = this.gizmo;
    const viewport = this.viewport;

    if (!gizmo || !viewport || !models.length) {
      return;
    }
    viewport.grabFocus();
    const { origin, direction } = gizmo.composition.getHitTestRay(point.x * 2 / viewport.width - 1, 1 - point.y * 2 / viewport.height);

    if (this.is2DMode) {
      const position = origin.clone().add(direction.clone().multiply(-origin.z / direction.z));

      void placeModels(models, { position });

      return;
    }
    const hit = gizmo.handler3D.hitTestItem(point);

    if (hit) {
      void placeModels(models, { position: hit.position, onSurface: true });

      return;
    }
    const camera = gizmo.handler3D.viewportCamera.state!;
    const target = new math.Vector3().copyFrom(camera.target);
    const distance = -origin.y / direction.y;
    // Near the horizon the ground intersection can be behind the camera or outside the view volume.
    const ground = distance > 0 && distance < gizmo.composition.camera.far;
    const depth = ground ? distance : origin.distance(target);

    void placeModels(models, { position: origin.clone().add(direction.clone().multiply(depth)), onSurface: ground });
  }

  mouse (event: InputEventMouseButton | InputEventMouseMotion): void {
    if (!this.gizmo) {
      return;
    }
    this.updatingInput = true;
    if (this.is2DMode && this.gizmo.tool === 'brush') {
      try {
        this.input?.mouse(event);
        // Selection changes during commit must not reset the current input session.
        this.gizmo.brush.commitPendingStroke();
      } finally { this.updatingInput = false; }
      event.accept();

      return;
    }
    try {
      if (!(event instanceof InputEventMouseMotion) && event.isPressed() && this.viewport?.pointerActive && !this.input?.hasActivePointer) {
        this.transformTargets = undefined;
        sceneWorkspace.flushEdits();
        const document = sceneWorkspace.current;

        if (document && !sceneWorkspace.changingDocument) {
          document.begin('Select objects', false);
          document.setScopeActive(this, true);
        }
      }
      this.observePointer(() => this.input?.mouse(event));
      if (event instanceof InputEventMouseButton && event.canceled) {
        this.gizmo.geometry.discardPlacements();
      }
      this.gizmo.geometry.flush();
    } finally {
      this.finishInput();
      this.updatingInput = false;
    }
    event.accept();
  }
  key (event: InputEventKey): void {
    if (event.pressed && event.keycode === 'Escape' && this.viewport?.pointerActive && !this.gizmo?.editingPath) {
      this.viewport.cancelPointerInteraction();
      this.viewport.root?.cancelPointerInput();
      event.accept();

      return;
    }
    this.forwardPointerInput(() => this.input?.key(event)); this.gizmo?.geometry.flush();
  }

  private finishToolEditing (): void {
    this.viewport?.grabFocus();
    for (const pressed of [true, false]) {
      const event = new InputEventKey();

      event.keycode = event.physicalKeycode = 'Escape'; event.pressed = pressed; this.key(event);
    }
  }
  cancelPointerInteraction (): void {
    this.observePointer(() => this.input?.reset());
    this.gizmo?.geometry.discardPlacements();
    this.transformTargets = undefined;
    this.editingAction = false;
    sceneWorkspace.current?.setScopeActive(this, false);
  }

  private observePointer (action: () => void): void {
    const document = sceneWorkspace.current;
    const gizmo = this.gizmo;

    if (!document || !gizmo || sceneWorkspace.changingDocument) {
      action();

      return;
    }
    const onAction = (phase: 'actionstart' | 'actionupdate' | 'actioncommit', listener: (event: GizmoActionLifecycleEvent | TransformActionEvent) => void): () => void =>
      this.is2DMode ? gizmo.handler.on(phase, listener) : gizmo.handler3D.on(phase, listener);
    const updatingInput = this.updatingInput;

    this.updatingInput = true;
    try {
      document.observeEditor('Select objects', () => {
        let changes: GizmoDataChange[] | undefined;
        let canceled = false;
        let canceledChanges: readonly GizmoDataChange[] | undefined;

        document.observeChanges('Transform selection', capture => {
          const mode = this.is2DMode ? gizmo.handler.getActiveEditMode().id : 'default-selection';

          if (this.transformTargets || mode !== 'default-selection' && mode !== 'effects-edit') {
            capture(this.transformTargets ?? gizmo.selectedItems);
          }
          const collect = (event: { changes?: readonly GizmoDataChange[], canceled?: boolean }) => {
            if (event.changes !== undefined) {
              changes ??= [];
              changes.push(...event.changes);
            }
            canceled ||= !!event.canceled;
            if (event.canceled) {
              canceledChanges = event.changes;
            }
          };
          const onStart = onAction('actionstart', event => {
            if ('changes' in event && event.changes !== undefined || 'transformType' in event) {
              this.editingAction = true;
            }
            if ('transformType' in event && !this.transformTargets) {
              const itemIds = 'itemIds' in event ? event.itemIds : undefined;

              this.transformTargets = itemIds ? gizmo.selectedItems.filter(item => itemIds.includes(item.getInstanceId())) : gizmo.selectedItems;
              capture(this.transformTargets);
            }
            collect(event);
          });
          const releases = [onStart, onAction('actionupdate', collect), onAction('actioncommit', event => {
            this.editingAction = false; collect(event);
          })];

          try { action(); } finally { releases.forEach(release => release()); }
        }, () => changes);
        if (canceled) {
          this.editingAction = false;
          document.cancel(canceledChanges);
        }
      });
    } catch (error) { sceneWorkspace.report(error); } finally { this.updatingInput = updatingInput; }
  }

  // Keyboard edits and modifier/boundary events use the same data and history observation.
  private forwardPointerInput (action: () => void): void {
    if (this.updatingInput || this.is2DMode && this.gizmo?.tool === 'brush') {
      action();

      return;
    }
    try { this.observePointer(action); } finally { this.finishInput(); }
  }

  private finishInput (): void {
    if (!this.input?.hasActivePointer) {
      this.transformTargets = undefined;
    }
    sceneWorkspace.current?.setScopeActive(this, this.editingAction || !!this.viewport?.pointerActive || this.gizmo?.handler.getActiveEditMode().id === 'text-edit');
  }

  showContext (event: InputEventMouseButton): void {
    const viewport = this.viewport, composition = this.gizmo?.composition;

    if (!viewport || !composition || !this.context) {
      return;
    }
    const hits = composition.hitTest(event.position.x / viewport.width * 2 - 1, 1 - event.position.y / viewport.height * 2, true);
    const item = hits.filter(hit => hit.item.definition.id).at(-1)?.item;

    if (item && !EditorSelection.getSelectedObjects().includes(item)) {
      EditorSelection.select(item);
    }
    const editActions = sceneEditCommands.actions();

    if (this.is2DMode && this.gizmo?.ruler.hasSelectedGuide()) {
      editActions.push({ label: 'Delete Ruler', shortcut: 'Delete / Backspace', action: () => { this.gizmo?.ruler.deleteRuler(); } });
    }
    this.context.setActions([
      { label: 'Edit', heading: true }, ...editActions,
      { label: 'Scene', heading: true }, { label: 'Create', children: createItemActions() },
      { label: 'Select All', shortcut: 'Ctrl+A', action: () => sceneEditCommands.selectAll() },
      { label: 'Frame Selection', shortcut: 'F', enabled: !!this.gizmo?.selectedItems.length, action: () => this.frameSelection() },
    ]);
    this.context.show(viewport, event.globalPosition);
  }
  enter (position: math.Vector2): void { this.forwardPointerInput(() => this.input?.enter(position)); }
  leave (position: math.Vector2): void { this.forwardPointerInput(() => this.input?.leave(position)); }
  focus (focused: boolean): void {
    this.forwardPointerInput(() => this.input?.focus(focused));
    if (!focused) {
      this.gizmo?.geometry.discardPlacements();
    }
  }
  override dispose (): void { super.dispose(); this.context?.dispose(); this.input?.dispose(); this.gizmo?.dispose(); this.releaseCanceledAction?.(); this.input = undefined; this.gizmo = undefined; }
  drawBackground (control: Control): void {
    control.fillRect(0, 0, control.width, control.height, new math.Color(22 / 255, 24 / 255, 27 / 255, 1));
    if (!this.gizmo) {
      const text = 'Open a composition to start editing', size = control.measureText(text, EDITOR_FONT_SIZE, EDITOR_FONT);

      control.drawText((control.width - size.width) / 2, (control.height - size.lineHeight) / 2, text, EDITOR_FONT_SIZE, editorColors.muted, EDITOR_FONT);

      return;
    }
    if (!this.showGrid || !this.is2DMode) {
      return;
    }
    const translation = GizmoViewportUtils.getViewportTranslation(this.gizmo.composition.engine), scale = this.gizmo.scale;
    const spacing = 32 * scale * Math.pow(2, -Math.floor(Math.log2(scale)));
    const cx = control.width * (.5 + translation.x / 2), cy = control.height * (.5 - translation.y / 2);
    const grid = new math.Color(1, 1, 1, .05);

    for (let x = (cx % spacing + spacing) % spacing; x < control.width; x += spacing) { control.drawLine(x, 0, x, control.height, grid); }
    for (let y = (cy % spacing + spacing) % spacing; y < control.height; y += spacing) { control.drawLine(0, y, control.width, y, grid); }
    control.drawLine(0, cy, control.width, cy, new math.Color(.67, .27, .27, .35));
    control.drawLine(cx, 0, cx, control.height, new math.Color(.31, .59, .39, .35));
  }
  drawOverlay (control: Control): void {
    const unbuilt = sceneWorkspace.current?.unbuiltLightingCount;

    if (unbuilt) {
      drawLightingWarning(control, unbuilt);
    }
    if (this.is2DMode && this.gizmo?.tool === 'brush') {
      control.drawText(12, control.height - 26, 'Drag to draw · Space to pan · Esc to cancel · V to select', EDITOR_FONT_SIZE, editorColors.muted, EDITOR_FONT);
    }
    if (!this.showFPS) {
      return;
    }
    const ms = this.frameTimeMS, tint = ms > 50 ? new math.Color(.91, .43, .39, 1) : ms > 33.9 ? new math.Color(.96, .73, .44, 1) : new math.Color(.5, .79, .62, 1);

    [(ms > 0 ? 1000 / ms : 0).toFixed(2) + ' FPS', ms.toFixed(2) + ' ms'].forEach((text, index) => {
      control.drawText(control.width - control.measureText(text, EDITOR_FONT_SIZE, EDITOR_FONT).width - 16, 12 + index * 18, text, EDITOR_FONT_SIZE, tint, EDITOR_FONT);
    });
  }

  private setViewMode (mode: ViewMode): void {
    this.gizmo!.composition.camera.renderMode = mode;
    this.viewport?.grabFocus();
  }

  private toggleMeshEdges (): void {
    const camera = this.gizmo!.composition.camera;

    if (camera.renderMode !== ViewMode.Wireframe) {
      camera.renderFlags ^= ViewFlags.MeshEdges;
      this.viewport?.grabFocus();
    }
  }

  private handleViewShortcut (event: InputEventKey): void {
    if (event.ctrlPressed || event.metaPressed || event.shiftPressed) {
      return;
    }
    if (event.physicalKeycode === 'Digit9') {
      if (!event.echo) {
        this.toggleMeshEdges();
      }
      event.accept();

      return;
    }
    for (const mode of PRIMARY_VIEW_MODES) {
      const { altDigit } = SCENE_VIEW_MODES[mode];

      if (altDigit && event.physicalKeycode === 'Digit' + altDigit) {
        this.setViewMode(mode);
        event.accept();

        return;
      }
    }
  }

  private handleShortcut (event: InputEventKey): void {
    const gizmo = this.gizmo;

    if (gizmo && !this.is2DMode && event.altPressed) {
      this.handleViewShortcut(event);

      return;
    }
    if (!gizmo || event.echo || event.altPressed) {
      return;
    }
    if (this.is2DMode && !gizmo.handler.isMouseButtonPressed()
      && gizmo.handler.getActiveEditMode().id !== 'text-edit'
      && this.deleteSelectedRulerShortcut(gizmo, event)) {
      return;
    }
    const isEscape = (event.physicalKeycode || event.keycode).toLowerCase() === 'escape';

    if (this.is2DMode && isEscape && gizmo.ruler.cancelInteraction()) {
      event.accept();

      return;
    }
    if (!this.input?.hasActivePointer && !gizmo.handler.isMouseButtonPressed() && !gizmo.editingPath && gizmo.handler.getActiveEditMode().id !== 'text-edit' && sceneEditCommands.shortcut(event)) {
      return;
    }
    if (event.ctrlPressed || event.metaPressed) {
      return;
    }
    if (gizmo.handler.getActiveEditMode().id === 'text-edit' && event.physicalKeycode !== 'Escape') {
      return;
    }
    if (!this.is2DMode) {
      if (event.physicalKeycode === 'Home' && !this.input?.hasActivePointer) {
        gizmo.frameAll(); event.accept();
      }

      return;
    }
    if (gizmo.editingPath && ['Escape', 'Enter', 'Delete', 'Backspace'].includes(event.physicalKeycode || event.keycode)) {
      return;
    }
    if (event.physicalKeycode === 'Escape') {
      if (gizmo.tool !== 'transform') {
        gizmo.setTool('transform');
      } else if (gizmo.handler.getActiveEditMode().id !== 'default-selection') {
        gizmo.handler.resetEditMode();
      } else {
        EditorSelection.clear();
      }
    } else if (gizmo.handler.isMouseButtonPressed()) {
      return;
    } else if (event.physicalKeycode === 'KeyV' || event.physicalKeycode === 'KeyW') {
      gizmo.setTool('transform');
    } else if (event.physicalKeycode === 'KeyH') {
      gizmo.setTool('hand');
    } else if (event.physicalKeycode === 'KeyB') {
      gizmo.setTool('brush');
    } else if (event.physicalKeycode === 'KeyF') {
      gizmo.frameSelection();
    } else if (event.physicalKeycode === 'Home') {
      gizmo.frameAll();
    } else if (event.physicalKeycode === 'Enter' && gizmo.canEditText) {
      gizmo.editText();
    } else if (event.physicalKeycode === 'Enter' && gizmo.canEditPath) {
      gizmo.editPath();
    } else {
      const drawing = SCENE_DRAWING_TOOLS.find(entry => entry.shortcut && event.physicalKeycode === 'Key' + entry.shortcut);

      if (!drawing) {
        return;
      }
      gizmo.setTool(drawing.tool);
    }
    event.accept();
  }

  /** 标尺选中时优先消费删除快捷键，避免被场景元素删除命令截获。 */
  private deleteSelectedRulerShortcut (gizmo: SceneGizmo, event: InputEventKey): boolean {
    if (event.ctrlPressed || event.metaPressed) {
      return false;
    }
    const code = (event.physicalKeycode || event.keycode).toLowerCase();

    if (code !== 'delete' && code !== 'backspace') {
      return false;
    }
    if (!gizmo.ruler.hasSelectedGuide()) {
      return false;
    }
    gizmo.ruler.deleteRuler();
    event.accept();

    return true;
  }
}

class SceneViewport extends Control {
  private readonly pointerInteraction = new EditorPointerInteraction(this, () => { this.pressedAt = undefined; this.dragDistance = 0; this.panel.cancelPointerInteraction(); });
  private readonly presentation: TexturePresentation;
  private readonly releaseCommands: () => void;
  private pressedAt?: math.Vector2;
  private dragDistance = 0;
  get pointerActive (): boolean { return this.pointerInteraction.active; }
  cancelPointerInteraction (): void { this.pointerInteraction.cancel(); }
  constructor (engine: Engine, private readonly panel: SceneViewportPanel) {
    super(engine); this.focusMode = FocusMode.All;
    this.presentation = new TexturePresentation(engine);
    this.releaseCommands = sceneEditCommands.bind(this);
  }
  updatePresentation (): void {
    this.presentation.update(imageTexturePreview({ texture: () => EditorRuntimeSession.device.sceneTexture, flipY: true }), undefined, Math.max(this.width, this.height) * window.devicePixelRatio);
  }
  override draw (): void {
    const graphics = this.engine.renderingServer.graphics;

    graphics.pushClipRect(0, 0, this.width, this.height);
    this.panel.drawBackground(this); this.presentation.draw(this, 0, 0, this.width, this.height); this.panel.drawOverlay(this);
    graphics.popClipRect();
  }
  protected override canDropData (position: math.Vector2, data: unknown): boolean {
    return draggedModels(data).length > 0;
  }
  protected override dropData (position: math.Vector2, data: unknown): void {
    this.panel.dropModels(position, data);
  }
  override onMouseDown (event: InputEventMouseButton): void {
    this.grabFocus(); this.pointerInteraction.begin(event); this.pressedAt = event.position.clone(); this.dragDistance = 0; this.panel.mouse(event);
  }
  override onMouseMove (event: InputEventMouseMotion): void {
    if (this.pointerInteraction.active && !this.pointerInteraction.move(event)) {
      event.accept();

      return;
    }
    if (this.pressedAt) {
      this.dragDistance = Math.max(this.dragDistance, event.position.clone().subtract(this.pressedAt).length());
    }
    this.panel.mouse(event);
  }
  override onMouseUp (event: InputEventMouseButton): void {
    const button = this.pointerInteraction.buttonIndex;

    if (!this.pointerInteraction.end(event)) {
      event.accept();

      return;
    }
    this.panel.mouse(event);
    if (this.pressedAt && this.dragDistance < 5 && button === MouseButton.Right && !event.canceled) {
      this.panel.showContext(event);
    }
    this.pressedAt = undefined;
  }
  override onMouseWheel (event: InputEventMouseButton): void { this.panel.mouse(event); }
  override onMouseEnter (position: math.Vector2): void { this.panel.enter(position); }
  override onMouseLeave (): void { this.panel.leave(this.getLocalMousePosition()); }
  override onGotFocus (): void { this.panel.focus(true); }
  override onLostFocus (): void { this.panel.focus(false); }
  override onKeyDown (event: InputEventKey): void { this.panel.key(event); }
  override onKeyUp (event: InputEventKey): void { this.panel.key(event); }
  override onDestroy (): void { this.pointerInteraction.cancel(); this.releaseCommands(); this.presentation.dispose(); super.onDestroy(); }
}
