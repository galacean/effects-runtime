import type { TextStyle } from '@galacean/effects';
import type { RichTextLayout } from '../rich-text-layout';
import type { RichTextOptions } from '../rich-text-component';

/**
 * 富文本字符详情
 */
export interface RichCharDetail {
  char: string,
  x: number,
  /** 可见文本 UTF-16 偏移。 */
  index: number,
}

/**
 * 富文本行信息
 */
export interface RichLine {
  richOptions: RichTextOptions[],
  offsetX: number[],
  width: number,
  lineHeight: number,
  offsetY: number,
  chars: RichCharDetail[][],
  lineAscent?: number,    // 行上升高度
  lineDescent?: number,   // 行下降高度
}

/**
 * 换行策略结果
 */
export interface WrapResult {
  lines: RichLine[],
  maxLineWidth: number,
  totalHeight: number,
  bboxTop?: number,         // 边界框顶部
  bboxBottom?: number,      // 边界框底部
  bboxHeight?: number,      // 边界框高度
}

/** 纵向绘制区间，单位为逻辑像素。 */
export interface VerticalBounds {
  top: number,
  bottom: number,
}

/** 画布的逻辑尺寸及帧到画布的坐标偏移。 */
export interface CanvasBounds {
  canvasWidth: number,
  canvasHeight: number,
  /** 渲染时叠加到所有 X 坐标的偏移（帧→画布坐标系补偿） */
  renderOffsetX: number,
  /** 渲染时叠加到所有 Y 坐标的偏移（帧→画布坐标系补偿） */
  renderOffsetY: number,
}

/** 文字画布及策略要求额外显示的范围。 */
export interface OverflowBounds extends CanvasBounds {
  /** 文字画布坐标系中的越界区间。保留分段，以便纹理受限时跳过不可达区间。 */
  verticalOverflowBounds?: readonly VerticalBounds[],
}

/** 本次纹理绘制的像素尺寸和坐标转换参数。 */
export interface RichTextTextureInfo {
  physicalW: number,
  physicalH: number,
  fontScale: number,
  flipY: boolean,
}

/** Overflow 阶段产出的最终画布尺寸、渲染偏移和绘制所需的纹理信息。 */
export interface OverflowResult extends CanvasBounds {
  textureInfo: RichTextTextureInfo,
}

/**
 * 水平对齐策略结果
 */
export interface HorizontalAlignResult {
  lineOffsets: number[], // 每行在帧坐标系中的水平偏移量
}

/**
 * 垂直对齐策略结果
 */
export interface VerticalAlignResult {
  baselineY: number,      // 第一行基线在帧坐标系中的 Y 坐标
  lineYOffsets: number[],  // 每行在帧坐标系中的垂直偏移量
}

/**
 * 富文本换行策略接口
 */
export interface RichWrapStrategy {
  computeLines (
    processedOptions: RichTextOptions[],
    context: CanvasRenderingContext2D,
    style: TextStyle,
    layout: RichTextLayout,
    letterSpace: number,
  ): WrapResult,
}

/**
 * 富文本溢出策略接口（画布解析）
 * 按文本框和对齐后的行度量确定文字画布尺寸及偏移。
 * visible 还返回装饰越界区间，供纹理尺寸计算使用。
 */
export interface RichOverflowStrategy {
  resolveCanvas (
    lines: RichLine[],
    layout: RichTextLayout,
    horizontalResult: HorizontalAlignResult,
    verticalResult: VerticalAlignResult,
    paintBounds: readonly VerticalBounds[],
  ): OverflowBounds,
}

/** 将行数据等比缩小以适配帧尺寸（display 模式使用），返回实际缩放倍率。 */
export function scaleLinesToFit (
  lines: RichLine[],
  contentWidth: number,
  contentHeight: number,
  frameWidth: number,
  frameHeight: number,
): number {
  const safeDiv = (a: number, b: number) =>
    Math.abs(b) > 1e-5 ? a / b : 1;

  const safeContentW = Math.max(1, contentWidth);
  const safeContentH = Math.max(1, contentHeight);

  // 只缩小不放大
  const s = Math.min(1,
    safeDiv(frameWidth, safeContentW),
    safeDiv(frameHeight, safeContentH)
  );

  // 浮点精度处理
  if (s > 0.9999) {
    return 1;
  }

  for (const line of lines) {
    line.width *= s;
    line.lineHeight *= s;
    if (line.offsetX) {
      for (let i = 0; i < line.offsetX.length; i++) { line.offsetX[i] *= s; }
    }
    for (const seg of (line.chars || [])) {
      for (const ch of seg) { ch.x *= s; }
    }
    // 创建新的 richOptions 数组，避免修改原始对象
    const originalOptions = line.richOptions || [];
    const newOptions = [];

    for (let i = 0; i < originalOptions.length; i++) {
      newOptions.push({
        ...originalOptions[i],
        fontSize: originalOptions[i].fontSize * s,
      });
    }

    line.richOptions = newOptions;
    if (line.lineAscent != null) { line.lineAscent *= s; }
    if (line.lineDescent != null) { line.lineDescent *= s; }
  }

  return s;
}

/**
 * 富文本水平对齐策略接口
 * 在帧坐标系中定位内容，不依赖溢出模式
 */
export interface RichHorizontalAlignStrategy {
  getHorizontalOffsets (
    lines: RichLine[],
    frameWidth: number,
    layout: RichTextLayout,
    style: TextStyle,
  ): HorizontalAlignResult,
}

/**
 * 富文本垂直对齐策略接口
 * 在帧坐标系中定位内容，不依赖溢出模式
 */
export interface RichVerticalAlignStrategy {
  getVerticalOffsets (
    lines: RichLine[],
    frameHeight: number,
    layout: RichTextLayout,
  ): VerticalAlignResult,
}
