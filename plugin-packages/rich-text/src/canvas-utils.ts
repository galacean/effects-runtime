import type { OverflowBounds, OverflowResult, VerticalBounds } from './strategies/rich-text-interfaces';

/** 以现有画布中心为锚，求两侧各需要扩展的长度。 */
export function getCanvasPadding (size: number, start: number, end: number): number {
  return Math.max(0, -start, end - size);
}

/** 将帧内的绘制区间平移到文字画布坐标系，收集超出上下边缘的区间。 */
export function getVerticalOverflowBounds (
  paintBounds: readonly VerticalBounds[], canvasHeight: number, renderOffsetY: number,
): VerticalBounds[] | undefined {
  if (!paintBounds.length) { return; }
  const overflowBounds: VerticalBounds[] = [];

  for (const bounds of paintBounds) {
    const top = bounds.top + renderOffsetY;
    const bottom = bounds.bottom + renderOffsetY;

    if (top < 0 || bottom > canvasHeight) { overflowBounds.push({ top, bottom }); }
  }

  return overflowBounds.length ? overflowBounds : undefined;
}

/** 按文字画布选取采样倍率，用同一份像素留白确定纹理和实际显示的画布。 */
export function resolveCanvasSize (
  bounds: OverflowBounds, preferredFontScale: number, maxCanvasSize: number, flipY: boolean,
): OverflowResult {
  const { canvasWidth, canvasHeight, renderOffsetX, renderOffsetY, verticalOverflowBounds } = bounds;
  const fontScale = Math.min(preferredFontScale, maxCanvasSize / Math.max(canvasWidth, canvasHeight, 1));
  const physicalW = Math.min(maxCanvasSize, Math.max(1, Math.ceil(canvasWidth * fontScale)));
  const basePhysicalH = Math.min(maxCanvasSize, Math.max(1, Math.ceil(canvasHeight * fontScale)));
  const paddingPx = verticalOverflowBounds ? getVerticalPaddingPx(verticalOverflowBounds, basePhysicalH, fontScale, maxCanvasSize) : 0;
  const paddingY = paddingPx > 0 ? paddingPx / fontScale : 0;

  return {
    canvasWidth,
    canvasHeight: canvasHeight + 2 * paddingY,
    renderOffsetX,
    renderOffsetY: renderOffsetY + paddingY,
    textureInfo: { physicalW, physicalH: basePhysicalH + 2 * paddingPx, fontScale, flipY },
  };
}

/** 在设备可容纳的范围内对称留白，返回单侧的物理像素数。 */
function getVerticalPaddingPx (
  bounds: readonly VerticalBounds[], physicalH: number, fontScale: number, maxCanvasSize: number,
): number {
  const maxPaddingPx = Math.floor((maxCanvasSize - physicalH) / 2);

  if (maxPaddingPx <= 0 || !(fontScale > 0)) { return 0; }
  let paddingPx = 0;

  for (const { top, bottom } of bounds) {
    const topPx = top * fontScale;
    const bottomPx = bottom * fontScale;

    if (bottomPx <= -maxPaddingPx || topPx >= physicalH + maxPaddingPx) { continue; }
    paddingPx = Math.max(paddingPx, getCanvasPadding(physicalH, topPx, bottomPx));
  }

  return Math.min(maxPaddingPx, Math.ceil(paddingPx));
}
