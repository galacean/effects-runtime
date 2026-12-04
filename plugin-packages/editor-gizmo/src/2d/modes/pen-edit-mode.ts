import type { GizmoOwner } from '../gizmo-owner';
import type { GizmoTool } from '../gizmo-tool';
import { MoveGizmoTool } from '../gizmo-tools/move-gizmo-tool';
import { HandGizmoTool } from '../gizmo-tools/hand-gizmo-tool';
import { PenGizmo } from '../gizmos/shape/pen-gizmo';
import type { GeometryGizmoHost, HandleMirrorMode, PenToolState } from '../gizmos/shape/geometry';
import { createPenEditContext } from '../gizmos/shape/pen-edit-context';
import type { EditMode } from './edit-mode';

/** One mode for a new path, an appended subpath and existing Bezier nodes. */
export class PenEditMode implements EditMode {
  readonly id = 'pen';
  readonly dimension = 2;
  private gizmo?: PenGizmo;
  private editContext = createPenEditContext();
  private toolState: PenToolState;
  private preserveTarget: boolean;

  constructor (
    private readonly owner: GizmoOwner,
    private readonly host: GeometryGizmoHost,
    state: PenToolState = 'create',
    private readonly onStateChange?: () => void,
    private readonly onModeExit?: () => void,
  ) {
    this.toolState = state;
    this.preserveTarget = state === 'edit';
  }

  get state (): PenToolState { return this.toolState; }

  get lassoMode (): boolean { return this.editContext.lassoMode; }

  get handleMirrorMode (): HandleMirrorMode { return this.editContext.mirrorMode; }

  enterEdit (): void {
    if (this.toolState === 'edit') { return; }
    this.setState('edit', true);
  }

  enterCreate (preserveTarget = false): void {
    if (this.toolState === 'create' && this.preserveTarget === preserveTarget) { return; }
    this.setState('create', preserveTarget);
  }

  restartCreate (): void {
    this.setState('create', true, true);
  }

  private setState (state: PenToolState, preserveTarget: boolean, resetSelection = false): void {
    this.gizmo?.onCancel(`pen-${state}`);
    if (state === 'create') {
      this.editContext.lassoMode = false;
    }
    this.owner.getSnapManager().reset();
    this.toolState = state;
    this.preserveTarget = preserveTarget;
    if (resetSelection || !preserveTarget) {
      this.editContext.selected = undefined;
      this.editContext.selectedNodes.clear();
    }
    if (!preserveTarget) { this.owner.getSelection().commitSelectedItems([]); }
    this.owner.rebuildGizmos();
    this.owner.emit('editmodechange', this);
    this.onStateChange?.();
  }

  canRemainActiveForTool (tool: GizmoTool): boolean {
    return tool instanceof MoveGizmoTool || tool instanceof HandGizmoTool;
  }

  createGizmos (): PenGizmo[] {
    this.gizmo = new PenGizmo(this.owner, this.host, this.toolState, state => {
      if (state === 'create') {
        this.enterEdit();
      } else {
        this.owner.resetEditMode();
      }
    }, this.preserveTarget, this.editContext);
    this.gizmo.onUpdate();

    return [this.gizmo];
  }

  onExit (): void {
    this.gizmo?.onCancel('mode-exit');
    this.editContext = createPenEditContext();
    this.toolState = 'create';
    this.preserveTarget = false;
    this.onModeExit?.();
  }

  setHandleMirrorMode (mode: HandleMirrorMode): void {
    if (this.editContext.mirrorMode === mode) {
      return;
    }
    this.editContext.mirrorMode = mode;
    this.owner.emit('editmodechange', this);
  }

  setLassoMode (enabled: boolean): void {
    if (this.editContext.lassoMode === enabled) {
      return;
    }
    this.editContext.lassoMode = enabled;
    this.gizmo?.setLassoMode(enabled);
    this.owner.emit('editmodechange', this);
  }
}
