import { MouseButton, ShapeComponent, spec, type InputEventMouseButton } from '@galacean/effects';
import { GestureCursorType } from '../cursor';
import { effectsEditModeConfig } from '../configs/builtin-configs';
import { Gizmo } from '../gizmo';
import { GizmoType } from '../gizmo-type';
import { isEditableTextItem, isEffectsPlayerItem } from '../items';
import { Vector2 } from '../../math';
import { EffectsEditMode } from '../modes/effects-edit-mode';
import { createTextEditMode } from '../modes/create-text-edit-mode';

/** 识别可编辑元素的双击，并进入对应的编辑模式。 */
export class EnterEditModeGizmo extends Gizmo {
  readonly type = GizmoType.ENTER_EDIT_MODE;

  /**
   * 双击当前选中的文本或动效元素时进入对应编辑模式。
   * @param event 鼠标按下事件
   */
  override onMouseDown (event: InputEventMouseButton): void {
    if (event.buttonIndex !== MouseButton.Left || !event.doubleClick) {
      return;
    }

    const selectedItems = this._owner.getSelection().getSelectedPlayerItems();
    const selectedItem = selectedItems.length === 1 ? selectedItems[0] : undefined;

    if (!selectedItem) {
      return;
    }

    const selection = this._owner.getSelection();
    const hitIds = selection.filterSelectedItems(
      selection.hitTest(new Vector2(event.position.x, event.position.y)),
    );

    if (!hitIds.includes(selectedItem.getInstanceId())) {
      return;
    }

    if (isEditableTextItem(selectedItem)) {
      this._owner.setActiveEditMode(createTextEditMode(this._owner, selectedItem, 'select'));
      this._owner.setCursor({
        type: GestureCursorType.TEXT,
        angle: 0,
      });
    } else if (
      selectedItem.type === spec.ItemType.shape
      && selectedItem.getComponent(ShapeComponent)?.shape?.type === spec.ShapePrimitiveType.Custom
    ) {
      this._owner.emit('shapeinput', selectedItem);
      this._owner.setCursor({
        type: GestureCursorType.PEN,
        angle: 0,
      });
    } else if (isEffectsPlayerItem(selectedItem)) {
      this._owner.setActiveEditMode(new EffectsEditMode(
        this._owner,
        selectedItem.getInstanceId(),
        this._owner.getConfigManager().get(effectsEditModeConfig),
      ));
    } else {
      return;
    }

    event.accept();
  }
}
