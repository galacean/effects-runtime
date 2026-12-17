import type { Composition, ViewFlags, ViewMode } from '@galacean/effects';
import { ShapeComponent, VFXItem, math, spec } from '@galacean/effects';
import {
  Editor,
  type Editor2D,
  type Editor3D,
  type ViewportCameraState,
  GizmoViewportUtils,
  HandGizmoTool,
  ItemCreateGizmoTool,
  ItemCreateType,
  MoveGizmoTool,
  PenEditMode,
  ShapeEditMode,
  EffectsEditMode,
  createTextEditMode,
  getItemViewBox,
  isPlayerItemVisible,
  isEditableTextItem,
  resizeSelectionConfig,
  rulerConfig,
  penConfig,
  shapeConfig,
  selectionPreviewConfig,
  selectionSnapConfig,
  viewportNavigationConfig,
} from '@galacean/effects-plugin-editor-gizmo';
import type { GizmoActionLifecycleEvent, HandleMirrorMode, RulerGizmo, ShapePrimitive } from '@galacean/effects-plugin-editor-gizmo';
import { UICanvas } from '@galacean/effects-plugin-gui';
import { EditorSelection } from '../../../framework/selection/editor-selection';
import { editorColors } from '../../../ui/theme/control-theme';
import type { SceneDocument } from '../document/scene-document';
import { sameData } from '../serialization/scene-values';
import { sceneWorkspace } from '../scene-workspace';
import type { SceneBrushSettings } from './scene-brush-settings';
import { SceneBrushTool } from './scene-brush-tool';
import { SceneGeometryTools } from './scene-geometry-tools';
import type { SceneTool } from './scene-tools';

type CameraView = {
  position: math.Vector3,
  rotation: math.Quaternion,
  viewport: math.Matrix4,
};

interface CameraDisplay {
  renderMode: ViewMode,
  renderFlags: ViewFlags,
}

/** 将 Scene 的工具、面板选区和相机视图接入共享的 2D/3D 编辑能力。 */
export class SceneGizmo {
  private readonly editor: Editor;
  readonly handler: Editor2D;
  readonly handler3D: Editor3D;
  /** 当前场景的标尺 Gizmo，供场景快捷键和宿主持久化使用。 */
  get ruler (): RulerGizmo { return this.handler.getGizmoManager().get('ruler')!; }
  readonly brush: SceneBrushTool;
  readonly geometry: SceneGeometryTools;
  tool: SceneTool = 'transform';
  pathLasso = false;
  penMirrorMode: HandleMirrorMode = 'angle-length';

  private syncingSelection = false;
  private is2D = false;
  private visible = true;
  private readonly initialView: CameraView;
  private readonly initial2DView: CameraView;
  private readonly initial3DView: ViewportCameraState;
  private view2D: CameraView;
  private readonly sceneDisplay: CameraDisplay;
  private suspended3DDisplay?: CameraDisplay;
  private readonly unsubscribeSelection: () => void;
  private readonly unsubscribeWorkspace: () => void;
  private readonly unsubscribeRulerStart: () => void;
  private readonly unsubscribeRulerCommit: () => void;
  private readonly unsubscribeShapeInput: () => void;
  private releaseRulerState?: () => void;
  private rulerDocument?: SceneDocument;

  constructor (readonly composition: Composition, brushSettings: SceneBrushSettings) {
    const { renderMode, renderFlags } = composition.camera;

    this.sceneDisplay = { renderMode, renderFlags };
    this.initialView = this.captureView();
    this.initial2DView = {
      position: new math.Vector3(0, 0, Math.max(Math.abs(composition.camera.position.z), 1)),
      rotation: new math.Quaternion(),
      viewport: new math.Matrix4(),
    };
    this.view2D = this.initial2DView;

    const canvas = composition.pluginRoot.getComponent(UICanvas) ?? composition.pluginRoot.addComponent(UICanvas);

    canvas.order = Number.MAX_SAFE_INTEGER;
    this.editor = new Editor(composition.engine);
    this.editor.rootItem.setActive(false);
    this.editor.rootItem.setParent(canvas.item);
    this.handler = this.editor.editor2D;
    this.handler3D = this.editor.editor3D;
    this.initial3DView = {
      ...this.handler3D.viewportCamera.state!,
      target: { x: 0, y: 0, z: 0 },
      up: { x: 0, y: 1, z: 0 },
    };
    this.handler3D.viewportCamera.setState(this.initial3DView);
    this.brush = new SceneBrushTool(this.handler, brushSettings);
    this.geometry = new SceneGeometryTools(composition, this.handler, (kind, continueCreate, finish = true) => {
      if (kind === 'pen' && !finish) {
        this.editPath();
        if (continueCreate) { this.appendPath(); }
      } else {
        this.setTool('transform');
        if (kind === 'text') { this.editText(); }
      }
    });
    this.handler.setActiveTool(new MoveGizmoTool(this.handler));
    this.unsubscribeWorkspace = sceneWorkspace.subscribeDocument(document => this.bindRulerDocument(document));
    this.bindRulerDocument(sceneWorkspace.current);
    const configs = this.handler.getConfigManager();
    const rgba = (color: math.Color): number => parseInt(color.toHexString().slice(1), 16);

    configs.set(viewportNavigationConfig, { scrollWheelZoom: true });
    configs.set(penConfig, { initialStrokeColor: rgba(editorColors.primaryHover) });
    configs.set(shapeConfig, { initialStrokeColor: rgba(editorColors.primaryHover) });
    configs.set(resizeSelectionConfig, { nameTextColor: 0xC8C8C8FF, sizeTextColor: 0xC8C8C8FF });
    configs.set(rulerConfig, {
      enabled: false,
      rulerBackgroundColor: rgba(editorColors.toolbar),
      rulerTextColor: rgba(editorColors.foreground),
      rulerGridColor: rgba(editorColors.hover),
      guideColor: rgba(editorColors.primaryHover),
      selectedGuideColor: rgba(editorColors.dropTarget),
      guidePositionTextColor: rgba(editorColors.foregroundHover),
      guidePositionBackgroundColor: rgba(editorColors.primaryPress),
    });
    this.unsubscribeSelection = this.handler.getSelection().on('selectionchange', () => this.syncToPanels());
    const recordText = (event: { itemId: string }): void => {
      const item = this.composition.items.find(item => item.getInstanceId() === event.itemId);

      if (item) { sceneWorkspace.recordText(item); }
    };

    this.handler.on('textinput', recordText);
    this.handler.on('richtextinput', recordText);
    this.unsubscribeRulerStart = this.handler.on('actionstart', this.onRulerActionStart);
    this.unsubscribeRulerCommit = this.handler.on('actioncommit', this.onRulerActionCommit);
    this.unsubscribeShapeInput = this.handler.on('shapeinput', () => this.editPath());
    EditorSelection.addSelectionListener(this.syncFromPanels);
    this.syncFromPanels();
  }

  get scale (): number {
    return GizmoViewportUtils.getViewScale(this.composition.engine);
  }

  get selectedItems (): VFXItem[] {
    return this.handler.getSelection().getSelectedPlayerItems();
  }

  refreshSelection (): void { this.syncFromPanels(); }

  get canEditText (): boolean {
    const items = this.selectedItems;

    return items.length === 1 && isEditableTextItem(items[0]);
  }

  get canEditPath (): boolean {
    return this.selectedItems.length === 1 && this.selectedItems[0].getComponent(ShapeComponent)?.shape.type === spec.ShapePrimitiveType.Custom;
  }

  get canEditChildren (): boolean { return this.selectedItems.length === 1 && this.selectedItems[0].children.length > 0; }

  get editingPath (): boolean { return this.handler.getActiveEditMode() instanceof PenEditMode; }

  get editingNodes (): boolean {
    const mode = this.handler.getActiveEditMode();

    return mode instanceof PenEditMode && mode.state === 'edit';
  }

  update (): void {
    // Restrict picking to authored items, including newly created scene objects.
    this.handler3D.selectableItems = new Set(this.composition.items.filter(item =>
      !!item.definition.id && item !== this.composition.sceneRoot && item !== this.composition.root,
    ));
    this.geometry.flush();
    if (this.handler.getActiveEditMode().id === 'default-selection' && ['pen', 'rect', 'ellipse', 'polygon', 'star'].includes(this.tool)) { this.tool = 'transform'; }
  }

  set2DMode (value: boolean): void {
    if (this.is2D !== value) {
      if (value) {
        // Release the temporary 3D camera before restoring the saved canvas view.
        this.editor.setMode('2d');
        this.restoreView(this.view2D);
      } else {
        this.handler.resetEditMode();
        this.view2D = this.captureView();
        this.restoreView(this.initialView);
      }
      this.is2D = value;
      this.setTool('transform');
    }
    this.editor.setMode(value ? '2d' : '3d');
    this.setVisible(this.visible);
  }

  setVisible (value: boolean): void {
    this.visible = value;
    const enabled2D = value && this.is2D;
    const enabled3D = value && !this.is2D;

    if (enabled3D && this.suspended3DDisplay) {
      Object.assign(this.composition.camera, this.suspended3DDisplay);
      this.suspended3DDisplay = undefined;
    } else if (!enabled3D && !this.suspended3DDisplay) {
      const { renderMode, renderFlags } = this.composition.camera;

      this.suspended3DDisplay = { renderMode, renderFlags };
      Object.assign(this.composition.camera, this.sceneDisplay);
    }

    if (!enabled2D && !this.handler.ignoreInteraction) {
      this.handler.resetEditMode();
    }
    const wasActive = this.editor.rootItem.isActive;

    this.editor.rootItem.setActive(value);
    this.handler.ignoreInteraction = !enabled2D;
    // Renderer features and camera updates also run outside the GUI tree.
    if (this.handler3D.enabled !== enabled3D) { this.handler3D.setActive(enabled3D); }
    if (enabled3D && !wasActive) { this.handler3D.grabFocus(true); }
  }

  setTool (tool: SceneTool): void {
    this.handler.resetEditMode();
    this.tool = tool;
    this.handler.setActiveTool(tool === 'brush' ? this.brush : tool === 'hand' ? new HandGizmoTool(this.handler) : new MoveGizmoTool(this.handler));
    if (tool === 'pen') {
      this.handler.setActiveEditMode(new PenEditMode(this.handler, this.geometry));
    } else if (['rect', 'ellipse', 'polygon', 'star'].includes(tool)) {
      this.handler.setActiveEditMode(new ShapeEditMode(this.handler, this.geometry, tool as ShapePrimitive));
    } else if (tool === 'text' || tool === 'frame') {
      const create = new ItemCreateGizmoTool(this.handler);

      create.createType = tool === 'text' ? ItemCreateType.TEXT : ItemCreateType.FRAME;
      this.handler.setActiveTool(create);
    }
    this.setPenMirrorMode(this.penMirrorMode); this.setPathLasso(this.pathLasso);
  }

  editPath (): void {
    if (!this.canEditPath) { return; }
    this.setTool('transform'); this.tool = 'pen';
    this.handler.setActiveEditMode(new PenEditMode(this.handler, this.geometry, 'edit'));
    this.setPenMirrorMode(this.penMirrorMode); this.setPathLasso(this.pathLasso);
  }

  appendPath (): void {
    const mode = this.handler.getActiveEditMode();

    if (mode instanceof PenEditMode) { mode.enterCreate(true); }
  }
  setPenMirrorMode (value: HandleMirrorMode): void {
    this.penMirrorMode = value;
    const mode = this.handler.getActiveEditMode();

    if (mode instanceof PenEditMode) { mode.setHandleMirrorMode(value); }
  }
  setPathLasso (value: boolean): void {
    this.pathLasso = value;
    const mode = this.handler.getActiveEditMode();

    if (mode instanceof PenEditMode) { mode.setLassoMode(value); }
  }

  editChildren (): void {
    if (!this.canEditChildren) { return; }
    const item = this.selectedItems[0];

    this.setTool('transform');
    this.handler.setActiveEditMode(new EffectsEditMode(this.handler, item.getInstanceId()));
  }

  editText (): void {
    if (this.canEditText) {
      this.setTool('transform');
      this.handler.setActiveEditMode(createTextEditMode(this.handler, this.selectedItems[0], 'select'));
    }
  }

  zoomTo (scale: number): void {
    const size = this.getSize();

    this.handler.getViewportNavigation().zoomByFactor(scale / this.scale, size.multiply(0.5), 'wheel-zoom');
  }

  frameSelection (): void {
    if (this.is2D) { this.frameItems(this.selectedItems); } else { this.handler3D.viewportCamera.focusSelection(); }
  }

  frameAll (): boolean {
    return this.is2D ? this.frameItems(this.composition.items.filter(isPlayerItemVisible))
      : this.handler3D.viewportCamera.focusItems(this.handler3D.getSelectionCandidates());
  }

  resetView (): void {
    if (this.is2D) { this.restoreView(this.initial2DView); } else { this.handler3D.viewportCamera.setState(this.initial3DView); }
  }

  get snapping (): boolean {
    return this.is2D ? this.handler.getConfigManager().get(selectionSnapConfig).enabled
      : this.handler3D.snapSettings.rotationEnabled && this.handler3D.snapSettings.scaleEnabled;
  }

  set snapping (enabled: boolean) {
    if (this.is2D) { this.handler.getConfigManager().set(selectionSnapConfig, { enabled }); } else {
      this.handler3D.snapSettings.rotationEnabled = this.handler3D.snapSettings.scaleEnabled = enabled;
    }
  }

  get selectionInfo (): boolean {
    return this.handler.getConfigManager().get(resizeSelectionConfig).infoShowEnabled;
  }

  set selectionInfo (enabled: boolean) {
    this.handler.getConfigManager().set(resizeSelectionConfig, { infoShowEnabled: enabled });
  }

  get hoverHighlight (): boolean {
    return this.handler.getConfigManager().get(selectionPreviewConfig).preSelectedWidth > 0;
  }

  set hoverHighlight (enabled: boolean) {
    this.handler.getConfigManager().set(selectionPreviewConfig, { preSelectedWidth: enabled ? 2 : 0 });
  }

  dispose (): void {
    Object.assign(this.composition.camera, this.sceneDisplay);
    this.handler.resetEditMode(); this.geometry.dispose();
    EditorSelection.removeSelectionListener(this.syncFromPanels);
    this.unsubscribeSelection();
    this.unsubscribeWorkspace();
    this.unsubscribeRulerStart();
    this.unsubscribeRulerCommit();
    this.unsubscribeShapeInput();
    this.releaseRulerState?.();
    this.releaseRulerState = undefined;
    this.rulerDocument = undefined;
    this.editor.dispose();
  }

  /** 将标尺数据接入当前场景文档的编辑状态和历史记录。 */
  private bindRulerDocument (document?: SceneDocument): void {
    if (document === this.rulerDocument) {
      return;
    }
    this.releaseRulerState?.();
    this.releaseRulerState = undefined;
    this.rulerDocument = undefined;
    const manager = this.handler.getRulerManager();

    if (!document || document.composition !== this.composition) {
      manager.hydrate(undefined);

      return;
    }

    manager.hydrate(document.editor.rulerGuides);
    this.rulerDocument = document;
    this.releaseRulerState = document.registerEditorState({
      read: () => manager.snapshot(),
      restore: state => manager.hydrate(state),
      equal: sameData,
      valid: () => !this.handler.isDisposed && document.composition === this.composition,
    });
  }

  private readonly onRulerActionStart = (event: GizmoActionLifecycleEvent): void => {
    if (!this.isRulerEvent(event)) {
      return;
    }
    const document = this.rulerDocument;

    if (document && !document.restoring) {
      document.begin('Edit rulers');
    }
  };

  private readonly onRulerActionCommit = (event: GizmoActionLifecycleEvent): void => {
    if (!this.isRulerEvent(event)) {
      return;
    }
    const document = this.rulerDocument;

    if (!document || document.restoring) {
      return;
    }
    // 键盘/菜单删除也会先发送 actionstart；begin 在已有事务时是幂等的。
    document.begin('Edit rulers');
    const guides = this.handler.getRulerManager().snapshot();
    const current = document.editor.rulerGuides;

    // 空参考线保持可选字段的缺省表示，取消空操作时不会凭空制造 dirty 历史。
    if (!sameData(current ?? { horizontal: [], vertical: [] }, guides)) {
      if (guides.horizontal.length || guides.vertical.length) {
        document.editor.rulerGuides = guides;
      } else {
        delete document.editor.rulerGuides;
      }
    }
    document.commit();
  };

  private isRulerEvent (event: GizmoActionLifecycleEvent): boolean {
    return event.source.type === 'ruler';
  }

  private readonly syncFromPanels = (): void => {
    if (this.syncingSelection || this.handler.isDisposed) {
      return;
    }
    this.syncingSelection = true;
    try {
      const items = EditorSelection.getSelectedObjects().filter((object): object is VFXItem =>
        object instanceof VFXItem && object.composition === this.composition,
      );

      if (!this.handler.isMouseButtonPressed()) { this.handler.resetEditMode(); }
      this.handler.getSelection().commitSelectedItems(items.map(item => item.getInstanceId()));
    } finally {
      this.syncingSelection = false;
    }
  };

  private syncToPanels (): void {
    if (this.syncingSelection) {
      return;
    }
    this.syncingSelection = true;
    try {
      EditorSelection.setObjects(this.selectedItems);
    } finally {
      this.syncingSelection = false;
    }
  }

  private getSize (): math.Vector2 {
    return GizmoViewportUtils.getContainerSize(this.composition.engine.canvas.parentElement!);
  }

  private frameItems (items: VFXItem[]): boolean {
    const size = this.getSize();
    const boxes = items.map(item => getItemViewBox(item, size)).filter(box =>
      !box.isEmpty() && [...box.min.toArray(), ...box.max.toArray()].every(Number.isFinite),
    );

    if (!boxes.length || size.x < 96 || size.y < 96) {
      return false;
    }
    const minX = Math.min(...boxes.map(box => box.min.x));
    const minY = Math.min(...boxes.map(box => box.min.y));
    const maxX = Math.max(...boxes.map(box => box.max.x));
    const maxY = Math.max(...boxes.map(box => box.max.y));
    const center = new math.Vector2((minX + maxX) / 2, (minY + maxY) / 2);
    const target = size.clone().multiply(0.5);
    const factor = Math.min((size.x - 80) / Math.max(maxX - minX, 1), (size.y - 80) / Math.max(maxY - minY, 1));
    const navigation = this.handler.getViewportNavigation();

    navigation.zoomByFactor(factor, center, 'wheel-zoom');
    navigation.panByViewDelta(target.subtract(center), size.multiply(0.5), 'hand-pan');

    return true;
  }

  private captureView (): CameraView {
    const camera = this.composition.camera;

    return { position: camera.position.clone(), rotation: camera.getQuat(), viewport: camera.getViewportMatrix().clone() };
  }

  private restoreView (view: CameraView): void {
    const camera = this.composition.camera;

    camera.position = view.position.clone();
    camera.setQuat(view.rotation.clone());
    camera.setViewportMatrix(view.viewport);
  }
}
