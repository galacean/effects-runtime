import type { RichTextLayout } from '../../rich-text-layout';
import type { RichLine, RichOverflowStrategy, OverflowBounds } from '../rich-text-interfaces';

/**
 * Clip 溢出策略
 * 画布尺寸固定为帧尺寸，超出部分自然裁切
 * 不依赖对齐模式
 */
export class RichClippedOverflowStrategy implements RichOverflowStrategy {
  resolveCanvas (_lines: RichLine[], layout: RichTextLayout): OverflowBounds {
    return {
      canvasWidth: Math.max(1, Math.ceil(layout.maxTextWidth)),
      canvasHeight: Math.max(1, Math.ceil(layout.maxTextHeight)),
      renderOffsetX: 0,
      renderOffsetY: 0,
    };
  }
}
