import type { Control } from '@galacean/effects-plugin-gui';
import { marqueeSelectionStyle } from './editor-style';
import { toColor } from './math/color';

/** 根据拖拽起点和终点绘制矩形选区。 */
export function drawMarqueeSelection (
  control: Control, x1: number, y1: number, x2: number, y2: number,
  fillColor = marqueeSelectionStyle.fillColor,
  lineColor = marqueeSelectionStyle.lineColor,
  lineWidth = marqueeSelectionStyle.lineThickness,
): void {
  const x = Math.min(x1, x2), y = Math.min(y1, y2);
  const width = Math.abs(x2 - x1), height = Math.abs(y2 - y1);
  const fill = toColor(fillColor);

  if (fill.a > 0) {
    control.fillRect(x, y, width, height, fill);
  }
  control.drawRect(x, y, width, height, toColor(lineColor), lineWidth);
}
