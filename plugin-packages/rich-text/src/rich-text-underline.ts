import type { spec, TextStyle } from '@galacean/effects';
import { canvasPool } from '@galacean/effects';
import { toRGBA } from './color-utils';
import type { RichTextDrawRun } from './rich-text-layout-result';
import type { HorizontalAlignResult, VerticalAlignResult, RichLine, RichTextTextureInfo, VerticalBounds } from './strategies/rich-text-interfaces';

/** @ts-expect-error */
type RichTextUnderlineStyle = spec.RichTextUnderlineStyle;
/** @ts-expect-error */
type RichTextUnderlineMeasure = spec.RichTextUnderlineMeasure;

/** 已对齐的下划线绘制数据，尺寸为逻辑像素。 */
export interface RichTextUnderline {
  lineIndex: number,
  readonly x: number,
  readonly y: number,
  width: number,
  height: number,
  color: TextStyle['textColor'],
  /** @ts-expect-error */
  style: spec.RichTextUnderlineLineStyle,
  skipInk: boolean,
}

/** 根据整层配置和片段标签解析下划线样式。 */
export function resolveUnderlineStyle (
  enabled: boolean, defaultStyle: RichTextUnderlineStyle = {}, context: Record<string, string | undefined>,
): RichTextUnderlineStyle | undefined {
  // 与颜色、字号一样，同名标签以内层值为准。
  if (context.u === 'false' || (!enabled && !('u' in context))) { return; }

  const underline = { ...defaultStyle };
  const { underlinestyle, underlinethickness, underlineoffset, underlinecolor, underlineskipink } = context;

  if (underlinestyle === 'solid' || underlinestyle === 'dotted' || underlinestyle === 'wavy') {
    underline.style = underlinestyle;
  }
  if (underlinethickness) {
    underline.thickness = parseMeasure(underlinethickness);
  }
  if (underlineoffset) {
    underline.offset = parseMeasure(underlineoffset);
  }
  if (underlinecolor) {
    underline.color = underlinecolor === 'auto' ? undefined : toRGBA(underlinecolor);
  }
  if (underlineskipink === 'true' || underlineskipink === 'false') {
    underline.skipInk = underlineskipink === 'true';
  }

  return underline;
}

/** 将标签中的 `2px` 或 `-5%` 解析为度量值。格式不匹配时返回 `undefined`，使用自动度量。 */
function parseMeasure (value: string): RichTextUnderlineMeasure | undefined {
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+))(px|%)$/.exec(value);

  if (match) { return { value: Number(match[1]), unit: match[2] === '%' ? 'percent' : 'px' }; }
}

/** 生成帧坐标系下的下划线，合并同一行内首尾相接且最终样式一致的线段。 */
export function layoutUnderlines (
  lines: RichLine[], horizontal: HorizontalAlignResult, vertical: VerticalAlignResult, contentScale: number,
): readonly RichTextUnderline[] {
  const underlines: RichTextUnderline[] = [];

  lines.forEach((line, lineIndex) => {
    line.richOptions.forEach((options, i) => {
      if (!options.underlineStyle || !line.chars[i]?.length) { return; }
      const start = line.offsetX[i] ?? 0;
      const width = (line.offsetX[i + 1] ?? line.width) - start;
      const underline = createUnderline(
        options.underlineStyle, options.fontSize, lineIndex,
        (horizontal.lineOffsets[lineIndex] ?? 0) + start,
        vertical.lineYOffsets[lineIndex] ?? 0, width, contentScale,
      );

      if (!underline) { return; }
      const last = underlines[underlines.length - 1];

      if (last && last.lineIndex === underline.lineIndex && Math.abs(last.x + last.width - underline.x) < 1e-5 && last.y === underline.y &&
        last.height === underline.height && last.style === underline.style && last.skipInk === underline.skipInk &&
        last.color.every((channel, i) => channel === underline.color[i])) {
        last.width += underline.width;
      } else {
        underlines.push(underline);
      }
    });
  });

  return underlines;
}

/** 以片段的实际宽度和行基线生成线段，`y` 为基准顶边。宽度或线粗为零时跳过。 */
function createUnderline (
  underlineStyle: RichTextUnderlineStyle | undefined, fontSize: number,
  lineIndex: number, x: number, baseline: number, width: number, contentScale: number,
): RichTextUnderline | undefined {
  if (!underlineStyle?.color || !(width > 0)) { return; }
  /** 将线粗或偏移换算成逻辑像素。偏移可为负值，负线粗回退到默认值。 */
  const resolveMeasure = (measure: RichTextUnderlineMeasure | undefined, fallback: number, allowNegative: boolean) => {
    if (!measure || !Number.isFinite(measure.value) || (!allowNegative && measure.value < 0)) { return fallback; }
    // 当前字号已应用内容倍率，只有显式 px 需要在这里换算。
    if (measure.unit === 'px') { return measure.value * contentScale; }
    if (measure.unit === 'percent') { return fontSize * measure.value / 100; }

    return fallback;
  };

  const height = resolveMeasure(underlineStyle.thickness, 0.05 * fontSize, false);
  const y = baseline + resolveMeasure(underlineStyle.offset, 0.08 * fontSize, true);
  const style = underlineStyle.style === 'wavy' || underlineStyle.style === 'dotted' ? underlineStyle.style : 'solid';

  if (height > 0 && Number.isFinite(y) && Number.isFinite(height)) {
    return { lineIndex, x, y, width, height, color: underlineStyle.color, style, skipInk: underlineStyle.skipInk === true };
  }
}

/** 仅将可见线段的几何边界交给溢出策略。 */
export function getVisibleUnderlineBounds (lines: readonly RichTextUnderline[]): VerticalBounds[] {
  return lines.filter(line => line.color[3] > 0).map(getUnderlineBounds);
}

/** 返回线段的纵向绘制边界，波浪线的范围包含振幅和描边。 */
function getUnderlineBounds (line: RichTextUnderline): VerticalBounds {
  // 波浪中心线的振幅等于线粗，绘制边界要涵盖波峰和波谷。
  const amplitude = line.style === 'wavy' ? line.height : 0;

  return { top: line.y - amplitude, bottom: line.y + line.height + amplitude };
}

/** 应用溢出策略返回的偏移，将线段转换到画布坐标系。 */
export function toCanvasUnderlines (
  lines: readonly RichTextUnderline[], renderOffsetX: number, renderOffsetY: number,
): readonly RichTextUnderline[] {
  if (!renderOffsetX && !renderOffsetY) { return lines; }

  return lines.map(line => ({ ...line, x: line.x + renderOffsetX, y: line.y + renderOffsetY }));
}

type InkFreeInterval = [start: number, end: number];

/** 在已绘制的字形上画下划线，按需测量字形避让区间。 */
export function drawUnderlines (
  context: CanvasRenderingContext2D, runs: readonly RichTextDrawRun[], lines: readonly RichTextUnderline[],
  textureInfo: RichTextTextureInfo,
): void {
  if (lines.length === 0) { return; }
  const { fontScale, flipY } = textureInfo;
  const needsInkMask = lines.some(line => line.skipInk) &&
    runs.some(run => run.fontColor[3] > 0 && run.fontColor[3] < 1);
  const intervals = needsInkMask
    ? measureUnderlinesWithInkMask(context, runs, lines, textureInfo)
    : measureUnderlineIntervals(context, lines, fontScale, flipY);

  paintUnderlines(context, lines, fontScale, intervals);
}

/** 用不透明字形测量避让区间，保持最终纹理上的文字透明度。 */
function measureUnderlinesWithInkMask (
  context: CanvasRenderingContext2D, runs: readonly RichTextDrawRun[], lines: readonly RichTextUnderline[],
  { fontScale: scale, flipY }: RichTextTextureInfo,
): (InkFreeInterval[] | undefined)[] {
  const { width, height } = context.canvas;
  const mask = canvasPool.getCanvasAndContext(width, height);
  const maskContext = mask.context;
  const scaleY = flipY ? scale : -scale;

  maskContext.save();
  try {
    maskContext.setTransform(scale, 0, 0, scaleY, 0, flipY ? 0 : height);
    maskContext.fillStyle = '#000';
    for (const run of runs) {
      if (run.fontColor[3] <= 0) { continue; }
      maskContext.font = `${run.fontStyle} ${run.fontWeight} ${run.fontSize}px ${run.fontFamily}`;
      run.glyphs.forEach(glyph => maskContext.fillText(glyph.char, glyph.x, glyph.baselineY));
    }

    return measureUnderlineIntervals(maskContext, lines, scale, flipY);
  } finally {
    maskContext.restore();
    canvasPool.releaseCanvasAndContext(mask);
  }
}

/** 按线段顺序返回可绘制的水平区间。`undefined` 表示整段可画，空数组表示整段避让。 */
function measureUnderlineIntervals (
  context: CanvasRenderingContext2D, lines: readonly RichTextUnderline[], scale: number, flipY: boolean,
): (InkFreeInterval[] | undefined)[] {
  return lines.map(line => line.skipInk ? getInkFreeIntervals(context, line, scale, flipY) : undefined);
}

/** 在线条绘制前读取字形像素，计算可绘制下划线的区间。 */
function getInkFreeIntervals (
  context: CanvasRenderingContext2D, line: RichTextUnderline, scale: number, flipY: boolean,
): InkFreeInterval[] | undefined {
  const { width, height } = context.canvas;
  const { top, bottom } = getUnderlineBounds(line);
  const left = Math.max(0, Math.floor(line.x * scale));
  const right = Math.min(width, Math.ceil((line.x + line.width) * scale));
  const topPx = top * scale;
  const bottomPx = bottom * scale;
  // getImageData 读取纹理像素，需补偿 Y 轴翻转。
  const firstY = Math.max(0, Math.floor(flipY ? topPx : height - bottomPx));
  const lastY = Math.min(height, Math.ceil(flipY ? bottomPx : height - topPx));

  if (right <= left || lastY <= firstY) { return; }
  const data = context.getImageData(left, firstY, right - left, lastY - firstY).data;
  const mask = new Uint8Array(right - left);
  // 按列记录字形覆盖，断开的线段与抗锯齿边缘留出间距。
  const gap = Math.ceil(Math.max(1, line.height * 0.35) * scale);

  for (let x = 0; x < mask.length; x++) {
    for (let y = 0; y < lastY - firstY; y++) {
      if (data[(y * mask.length + x) * 4 + 3] > 32) {
        mask.fill(1, Math.max(0, x - gap), Math.min(mask.length, x + gap + 1));

        break;
      }
    }
  }
  const intervals: InkFreeInterval[] = [];
  let start = 0;

  for (let x = 0; x <= mask.length; x++) {
    if (x < mask.length && !mask[x]) { continue; }
    if (start < x) { intervals.push([(start + left) / scale, (x + left) / scale]); }
    start = x + 1;
  }

  return intervals;
}

/** 在字形避让后的区间内绘制线条，点距和波形相位均以原线段起点为准。 */
function paintUnderlines (
  context: CanvasRenderingContext2D, lines: readonly RichTextUnderline[], scale: number, intervals: (InkFreeInterval[] | undefined)[],
): void {
  const viewWidth = context.canvas.width / scale;

  lines.forEach((line, i) => {
    const [r, g, b, a] = line.color;
    const { x, y, width, height, style } = line;
    const left = Math.max(0, x);
    const right = Math.min(viewWidth, x + width);

    if (left >= right) { return; }
    context.fillStyle = `rgba(${r}, ${g}, ${b}, ${a})`;
    if (style === 'solid' && !intervals[i]) {
      context.fillRect(x, y, width, height);

      return;
    }
    const { top, bottom } = getUnderlineBounds(line);

    context.save();
    context.beginPath();
    for (const [start, end] of intervals[i] ?? [[left, right]]) {
      const from = Math.max(left, start);
      const to = Math.min(right, end);

      if (from < to) { context.rect(from, top, to - from, bottom - top); }
    }
    context.clip();
    switch (style) {
      case 'solid':
        context.fillRect(x, y, width, height);

        break;
      case 'dotted':
        drawDottedUnderline(context, line, scale, left, right);

        break;
      case 'wavy':
        drawWavyUnderline(context, line, scale, left, right);

        break;
    }
    context.restore();
  });
}

/** 绘制落在可见范围内的圆点，每个圆点的直径等于线粗。 */
function drawDottedUnderline (
  context: CanvasRenderingContext2D, line: RichTextUnderline, scale: number, left: number, right: number,
): void {
  const { x, y, height } = line;
  const radius = height / 2;
  const step = Math.max(1 / scale, height * 2.2);
  const first = x + radius + Math.max(0, Math.floor((left - x - radius) / step)) * step;

  context.beginPath();
  for (let cx = first; cx - radius < right; cx += step) {
    context.moveTo(cx + radius, y + radius);
    context.arc(cx, y + radius, radius, 0, Math.PI * 2);
  }
  context.fill();
}

/** 沿线段的正弦中心线采样并描边，振幅和描边宽度均等于线粗。 */
function drawWavyUnderline (
  context: CanvasRenderingContext2D, line: RichTextUnderline, scale: number, left: number, right: number,
): void {
  const { x, y, height } = line;
  const period = Math.max(4 / scale, height * 5);
  const step = period / 12;
  /** 根据逻辑 X 坐标计算波浪中心线的 Y 坐标。 */
  const wave = (px: number) => y + height / 2 + height * Math.sin((px - x) / period * Math.PI * 2);

  context.strokeStyle = context.fillStyle;
  context.lineWidth = height;
  context.lineJoin = 'round';
  context.beginPath();
  context.moveTo(left - step, wave(left - step));
  for (let px = left; px < right + step; px += step) { context.lineTo(px, wave(px)); }
  context.lineTo(right + step, wave(right + step));
  context.stroke();
}
