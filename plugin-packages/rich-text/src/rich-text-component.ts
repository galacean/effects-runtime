/* eslint-disable @typescript-eslint/no-unsafe-declaration-merging */
import type { Engine, IRichTextComponent } from '@galacean/effects';
import {
  assertExist, math, effectsClass, spec, MaskableGraphic, applyMixins, TextStyle,
  TextComponentBase,
} from '@galacean/effects';
import { resolveCanvasSize } from './canvas-utils';
import { RichTextLayout } from './rich-text-layout';
import { RichTextStyle } from './rich-text-style';
import {
  createRichTextLayoutResult,
  type RichTextEditingLayout,
  type RichTextLayoutResult,
} from './rich-text-layout-result';
import { drawUnderlines, getVisibleUnderlineBounds, layoutUnderlines, resolveUnderlineStyle, type RichTextUnderline } from './rich-text-underline';
import { generateProgram } from './rich-text-parser';
import { toRGBA } from './color-utils';
import { RichTextStrategyFactory } from './strategies/rich-text-factory';
import type {
  RichWrapStrategy, RichOverflowStrategy, RichHorizontalAlignStrategy,
  RichVerticalAlignStrategy, RichLine, HorizontalAlignResult, VerticalAlignResult, OverflowResult, RichTextTextureInfo,
} from './strategies/rich-text-interfaces';
import { scaleLinesToFit } from './strategies/rich-text-interfaces';

export type { RichTextCharacterBox, RichTextEditingLayout } from './rich-text-layout-result';

/** 富文本标记解析后，供换行和绘制使用的单个样式片段。 */
export interface RichTextOptions {
  text: string,
  /** 在可见文本中的 UTF-16 起始偏移，供布局结果映射。 */
  textOffset?: number,
  fontSize: number,
  fontFamily?: string,
  fontWeight?: spec.TextWeight,
  fontStyle?: spec.FontStyle,
  fontColor?: spec.vec4,
  /** 片段启用下划线时的样式；解析时已填入显式线色或继承的文字颜色。 */
  /** @ts-expect-error */
  underlineStyle?: spec.RichTextUnderlineStyle,
  isNewLine: boolean,
}

/** 以逻辑像素更新富文本的内容和排版约束。 */
export interface RichTextLayoutProperties {
  text?: string,
  fontSize?: number,
  lineHeight?: number,
  letterSpace?: number,
  maxTextWidth?: number,
  maxTextHeight?: number,
  autoResize?: spec.TextSizeMode,
  wrapEnabled?: boolean,
}

interface CharDetail {
  char: string,
  x: number,
  width: number,
}

interface RichCharInfo {
  offsetX: number[],
  richOptions: RichTextOptions[],
  width: number,
  lineHeight: number,
  offsetY: number,
  chars: CharDetail[][],
}

/** @ts-expect-error MaskableGraphic 暂时沿用旧版必填的 renderer。 */
export interface RichTextComponent extends TextComponentBase { }

let seed = 0;

/**
 * 富文本组件类
 */
@effectsClass(spec.DataType.RichTextComponent)
export class RichTextComponent extends MaskableGraphic implements IRichTextComponent {
  isDirty = true;
  text: string = '';
  textStyle: TextStyle;
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D | null;
  textLayout: RichTextLayout;

  processedTextOptions: RichTextOptions[] = [];
  private richTextStyle: RichTextStyle;
  /** 仅在编辑器消费期间保留的最终布局，避免播放期常驻逐字坐标。 */
  private _resolvedLayout: RichTextLayoutResult | undefined;
  private _retainEditingLayout = false;

  /** 返回布局管线产出的字符坐标；Legacy 富文本不支持编辑布局。 */
  getEditingLayout (): RichTextEditingLayout {
    if (this.textLayout.useLegacyRichText) {
      return { width: this.textLayout.width, height: this.textLayout.height, characters: [] };
    }
    this._retainEditingLayout = true;
    // 正常渲染后会释放逐字布局；进入编辑态时按需重建一次。
    if (!this._resolvedLayout) { this.isDirty = true; }
    this.ensureLayout();
    const resolved = this._resolvedLayout;

    return {
      width: resolved?.width ?? this.textLayout.width,
      height: resolved?.height ?? this.textLayout.height,
      characters: resolved?.characters ?? [],
    };
  }

  /** 编辑结束后释放逐字布局；下次进入编辑态再按需重建。 */
  releaseEditingLayout (): void {
    this._retainEditingLayout = false;
    this._resolvedLayout = undefined;
  }

  /** 批量更新基础属性；尺寸仍由排版回写，不改变元素的 scale。 */
  setLayoutProperties (properties: RichTextLayoutProperties): void {
    if (this.textLayout.useLegacyRichText) { return; }
    const { text, fontSize, ...layoutProperties } = properties;
    const { maxTextWidth, maxTextHeight, lineHeight, letterSpace } = layoutProperties;

    if ([fontSize, maxTextWidth, maxTextHeight, lineHeight, letterSpace]
      .some(value => value !== undefined && !Number.isFinite(value))
      || (fontSize !== undefined && fontSize <= 0)
      || (maxTextWidth !== undefined && maxTextWidth <= 0)
      || (maxTextHeight !== undefined && maxTextHeight <= 0)
      || (lineHeight !== undefined && lineHeight < 0)) {
      return;
    }

    if (text !== undefined) { this.text = text; }
    if (fontSize !== undefined) { this.textStyle.fontSize = fontSize; }
    Object.assign(this.textLayout, layoutProperties);
    this.isDirty = true;
  }

  /** 完成排版和纹理刷新，不开启编辑字符几何收集。 */
  ensureLayout (): void {
    this.updateTexture();
  }

  /** @deprecated Use for legacy mode*/
  private singleLineHeight: number = 1.571;
  /** @deprecated Use for legacy mode*/
  private size: math.Vector2 | null = null;
  /** @deprecated Use for legacy mode*/
  private initialized: boolean = false;
  /** @deprecated Use for legacy mode*/
  private canvasSize: math.Vector2 | null = null;

  private richWrapStrategy: RichWrapStrategy;
  private richOverflowStrategy: RichOverflowStrategy;
  private richHorizontalAlignStrategy: RichHorizontalAlignStrategy;
  private richVerticalAlignStrategy: RichVerticalAlignStrategy;

  protected readonly SCALE_FACTOR = 0.11092565;
  protected readonly ALPHA_FIX_VALUE = 1 / 255;

  constructor (engine: Engine) {
    super(engine);
    this.name = 'MRichText' + seed++;

    this.initTextBase(engine);

    // 延迟初始化策略，等到textLayout被赋值后再初始化
    this.richWrapStrategy = RichTextStrategyFactory.createWrapStrategy();
    this.richOverflowStrategy = RichTextStrategyFactory.createOverflowStrategy(spec.TextOverflow.display);
    this.richHorizontalAlignStrategy = RichTextStrategyFactory.createHorizontalAlignStrategy();
    this.richVerticalAlignStrategy = RichTextStrategyFactory.createVerticalAlignStrategy();
  }

  override onUpdate (dt: number): void {
    super.onUpdate(dt);
    this.updateTexture();
  }

  override onDestroy (): void {
    super.onDestroy();
    this.disposeTextTexture();
  }

  /** @ts-expect-error MaskableGraphic 暂时沿用旧版必填的 renderer。 */
  override fromData (data: spec.RichTextComponentData): void {
    // @ts-expect-error MaskableGraphic 暂时沿用旧版必填的 renderer。
    super.fromData(data);
    const { interaction, options } = data;

    this.interaction = interaction;

    this.textStyle = new TextStyle(options);
    this.richTextStyle = new RichTextStyle(options);
    this.textLayout = new RichTextLayout(options);
    this.text = this.textLayout.useLegacyRichText
      ? (options.text ? options.text.toString() : ' ')
      : (options.text?.toString() ?? ' ');

    if (this.textLayout.useLegacyRichText) {
      this.textLayout.textVerticalAlign = spec.TextVerticalAlign.middle;
    }

    this.updateStrategies();
    // fromData 也可能用于历史恢复；此前已经渲染过的实例需要强制生成新纹理。
    this.isDirty = true;
    this.updateTexture();

    // 设置默认颜色（math.Color）
    this.material.setColor('_Color', new math.Color(1, 1, 1, 1));
  }

  /**
   * 根据布局配置更新策略实例
   */
  private updateStrategies (): void {
    const layout = this.textLayout;

    if (layout) {
      this.richWrapStrategy = RichTextStrategyFactory.createWrapStrategy(layout.wrapEnabled);
      this.richOverflowStrategy = RichTextStrategyFactory.createOverflowStrategy(layout.overflow);
    }
  }

  private generateTextProgram (text: string) {
    this.processedTextOptions = [];
    const useLegacy = this.textLayout.useLegacyRichText;
    let textOffset = 0;

    const program = generateProgram((text, context) => {
      const fontColor = context.color ? toRGBA(context.color) : undefined;
      const underlineStyle = useLegacy ? undefined : resolveUnderlineStyle(this.richTextStyle.underline, this.richTextStyle.underlineStyle, context);

      if (underlineStyle) { underlineStyle.color ??= fontColor ?? this.textStyle.textColor; }

      // 旧版布局保留换行占位空格。
      if (useLegacy && /^\n+$/.test(text)) {
        text = text.replace(/\n/g, '\n ');
      }
      const textArr = text.split('\n');

      textArr.forEach((text, index) => {
        if (index > 0) { textOffset++; }
        const options: RichTextOptions = {
          text,
          fontSize: this.textStyle.fontSize,
          isNewLine: false,
        };

        if (!useLegacy) { options.textOffset = textOffset; }
        if (index > 0) {
          options.isNewLine = true;
        }
        if ('b' in context) {
          options.fontWeight = spec.TextWeight.bold;
        }
        if ('i' in context) {
          options.fontStyle = spec.FontStyle.italic;
        }
        if ('size' in context && context.size) {
          // 沿用已导出场景的字号解析规则，保持原有排版。
          const size = parseInt(context.size, 10);

          if (useLegacy || (Number.isFinite(size) && size > 0)) {
            options.fontSize = size;
          }
        }
        if (fontColor) {
          options.fontColor = fontColor;
        }
        if (underlineStyle && text.length > 0) {
          options.underlineStyle = underlineStyle;
        }
        this.processedTextOptions.push(options);
        textOffset += text.length;
      });
    });

    program(text);
    if (!useLegacy && this.processedTextOptions.length === 0) {
      this.processedTextOptions.push({ text: '', textOffset: 0, fontSize: this.textStyle.fontSize, isNewLine: false });
    }
  }
  /**
   * 根据配置更新文本样式和布局
   */
  protected updateWithOptions (options: spec.RichTextContentOptions): void {
    this.textStyle = new TextStyle(options);
    this.richTextStyle = new RichTextStyle(options);
    this.textLayout = new RichTextLayout(options);
    this.text = this.textLayout.useLegacyRichText
      ? (options.text ? options.text.toString() : ' ')
      : (options.text?.toString() ?? ' ');
    // TextLayout 构造函数已经正确处理了 textVerticalAlign，这里不需要再设置
    if (this.textLayout.useLegacyRichText) {
      this.textLayout.textVerticalAlign = spec.TextVerticalAlign.middle;
    }
    this.updateStrategies();
    this.isDirty = true;
  }

  /**
   * 更新文本
   * @returns
   */
  protected updateTexture (flipY = true): void {
    if (!this.isDirty || !this.context || !this.canvas || !this.textStyle || !this.textLayout) {
      return;
    }

    const layout = this.textLayout;
    const useLegacy = layout.useLegacyRichText === true;

    this.singleLineHeight = useLegacy ? 1.571 : 1.0;

    // 根据useLegacyRichText字段来判断使用哪种渲染模式
    if (useLegacy) {
      layout.frame = undefined;
      this._resolvedLayout = undefined;
      this.updateTextureLegacy(flipY);
    } else {
      this.updateTextureWithStrategies(flipY);
    }
  }

  /**
   * 解析富文本
   */
  private updateTextureLegacy (flipY: boolean) {
    if (!this.isDirty || !this.context || !this.canvas || !this.textStyle) {
      return;
    }

    const legacyScaleFactor = 0.1;

    this.generateTextProgram(this.text);
    let width = 0, height = 0;
    const layout = this.textLayout;
    const { textStyle } = this;
    const { overflow, letterSpace = 0 } = layout;
    const context = this.context;

    const charsInfo: Omit<RichCharInfo, 'chars'>[] = [];
    const fontHeight = textStyle.fontSize * textStyle.fontScale;
    let charInfo: Omit<RichCharInfo, 'chars'> = {
      richOptions: [],
      offsetX: [],
      width: 0,
      lineHeight: fontHeight * this.singleLineHeight,
      offsetY: fontHeight * (this.singleLineHeight - 1) / 2,
    };

    // 遍历解析后的文本选项
    this.processedTextOptions.forEach(options => {
      const { text, isNewLine, fontSize } = options;

      if (isNewLine) {
        charsInfo.push(charInfo);
        width = Math.max(width, charInfo.width);
        charInfo = {
          richOptions: [],
          offsetX: [],
          width: 0,
          lineHeight: fontHeight * this.singleLineHeight,
          offsetY: fontHeight * (this.singleLineHeight - 1) / 2,
        };
        height += charInfo.lineHeight;
      }

      context.font = `${options.fontWeight || textStyle.textWeight} 10px ${options.fontFamily || textStyle.fontFamily}`;
      const textMetrics = context.measureText(text);
      let textWidth = textMetrics.width;

      if (textMetrics.actualBoundingBoxLeft !== undefined && textMetrics.actualBoundingBoxRight !== undefined) {
        const actualWidth = textMetrics.actualBoundingBoxLeft + textMetrics.actualBoundingBoxRight;

        if (actualWidth > 0) {
          textWidth = Math.max(textWidth, actualWidth);
        }
      }

      const textHeight = fontSize * this.singleLineHeight * textStyle.fontScale;

      if (textHeight > charInfo.lineHeight) {
        height += textHeight - charInfo.lineHeight;
        charInfo.lineHeight = textHeight;
        charInfo.offsetY = fontSize * textStyle.fontScale * (this.singleLineHeight - 1) / 2;
      }

      charInfo.offsetX.push(charInfo.width);
      charInfo.width += (textWidth <= 0 ? 0 : textWidth) * fontSize * legacyScaleFactor * textStyle.fontScale + text.length * letterSpace;
      charInfo.richOptions.push(options);
    });

    charsInfo.push(charInfo);
    width = Math.max(width, charInfo.width);
    height += charInfo.lineHeight;

    // 存储最后一行的字符信息，并且更新最终的宽度和高度用于确定canvas尺寸
    if (width === 0 || height === 0) {
      this.isDirty = false;

      return;
    }

    if (this.size === undefined || this.size === null) {
      this.size = this.item.transform.size.clone();
    }
    const { x = 1, y = 1 } = this.size;

    if (!this.initialized) {
      this.canvasSize = !this.canvasSize ? new math.Vector2(width, height) : this.canvasSize;
      const { x: canvasWidth, y: canvasHeight } = this.canvasSize;

      this.item.transform.size.set(
        x * canvasWidth * legacyScaleFactor * legacyScaleFactor,
        y * canvasHeight * legacyScaleFactor * legacyScaleFactor
      );
      this.size = this.item.transform.size.clone();
      this.initialized = true;
    }

    assertExist(this.canvasSize);
    const { x: canvasWidth, y: canvasHeight } = this.canvasSize;

    layout.width = canvasWidth / textStyle.fontScale;
    layout.height = canvasHeight / textStyle.fontScale;

    this.renderToTexture(canvasWidth, canvasHeight, flipY, context => {
      if (charsInfo.length === 0) {
        return;
      }

      let charsLineHeight = layout.getOffsetY(textStyle, charsInfo.length, fontHeight * this.singleLineHeight, textStyle.fontSize);

      charsInfo.forEach((charInfo, index) => {
        const { richOptions, offsetX, width } = charInfo;
        let charWidth = width;
        let offset = offsetX;

        if (overflow === spec.TextOverflow.display) {
          if (width > canvasWidth) {
            const canvasScale = canvasWidth / width;

            charWidth *= canvasScale;
            offset = offsetX.map(x => x * canvasScale);
          }
        }

        const x = layout.getOffsetX(textStyle, charWidth);

        if (index > 0) {
          charsLineHeight += charInfo.lineHeight - charInfo.offsetY;
        }

        richOptions.forEach((options, index) => {
          const { fontScale, textColor, fontFamily: textFamily, textWeight, fontStyle: richStyle } = textStyle;
          const { text, fontSize, fontColor = textColor, fontFamily = textFamily, fontWeight = textWeight, fontStyle = richStyle } = options;
          let textSize = fontSize;

          if (overflow === spec.TextOverflow.display) {
            if (width > canvasWidth) {
              textSize /= width / canvasWidth;
            }
          }

          const strOffsetX = offset[index] + x;

          // fix bug 1/255
          context.font = `${fontStyle} ${fontWeight} ${textSize * fontScale}px ${fontFamily}`;
          const [r, g, b, a] = fontColor;

          context.fillStyle = `rgba(${r}, ${g}, ${b}, ${a})`;

          context.fillText(text, strOffsetX, charsLineHeight);
        });
      });
    });

    // 与 toDataURL() 两种方式都需要像素读取操作
    this.isDirty = false;
  }

  /**
   * 使用策略管线路径的渲染方法
   *
   * 管线顺序：
   * 1. Wrap        → 换行与度量
   * 2. SizeMode    → 根据 autoResize 回写帧尺寸
   * 3. ContentScale → 内容缩放（仅 display 模式）
   * 4. Alignment   → 在帧坐标系中对齐（不依赖 overflow）
   * 5. Overflow    → 画布解析：确定最终画布尺寸与渲染偏移（不依赖对齐模式）
   * 6. Render      → 绘制
   */
  private updateTextureWithStrategies (flipY: boolean): void {
    if (!this.isDirty || !this.context || !this.canvas) {
      return;
    }

    this.updateStrategies();

    // 解析富文本
    this.generateTextProgram(this.text);
    const layout = this.textLayout;
    const { letterSpace = 0 } = layout;
    const context = this.context;

    if (!context) {
      return;
    }

    // autoWidth 模式下先去掉宽度约束，避免内容被提前换行
    if (layout.autoResize === spec.TextSizeMode.autoWidth) {
      layout.maxTextWidth = Number.MAX_SAFE_INTEGER;
    }

    // ── 步骤 1: 换行策略（逻辑坐标系，fontScale 不参与排版）──
    const wrap = (options: RichTextOptions[]) =>
      this.richWrapStrategy.computeLines(options, context, this.textStyle, layout, letterSpace);
    const wrapResult = wrap(this.processedTextOptions);

    // ── 步骤 2: SizeMode → 帧尺寸（逻辑单位）──
    // fontScale 不参与排版，全部在逻辑坐标系中完成。
    let frameW: number;
    let frameH: number;

    switch (layout.autoResize) {
      case spec.TextSizeMode.autoWidth: {
        let width = wrapResult.maxLineWidth;

        // 空文本和纯换行沿用占位空格的自动宽度，实际行和插入点仍使用原文。
        if (!width && this.processedTextOptions.every(run => !run.text)) {
          const placeholders = this.processedTextOptions.map(run => ({
            ...run, text: !this.text || run.isNewLine ? ' ' : '',
          }));

          width = wrap(placeholders).maxLineWidth;
        }
        frameW = Math.max(1, width || 0);
        frameH = Math.max(1, wrapResult.totalHeight || 0);

        break;
      }
      case spec.TextSizeMode.autoHeight:
        frameW = layout.maxTextWidth;
        frameH = Math.max(1, wrapResult.totalHeight || 0);

        break;
      case spec.TextSizeMode.fixed:
      default:
        frameW = layout.maxTextWidth;
        frameH = layout.maxTextHeight;

        break;
    }

    layout.maxTextWidth = frameW;
    layout.maxTextHeight = frameH;

    // ── 步骤 3: 内容缩放（display 模式缩小以适配帧，其他模式跳过）──
    let contentScale = 1;

    if (layout.overflow === spec.TextOverflow.display) {
      const contentW = Math.max(1, wrapResult.maxLineWidth || 0);
      const contentH = Math.max(1, wrapResult.totalHeight || 0);

      contentScale = scaleLinesToFit(wrapResult.lines, contentW, contentH, frameW, frameH);
    }

    // ── 步骤 4: 对齐（在帧坐标系中，不依赖 overflow 模式）──
    const horizontalAlignResult = this.richHorizontalAlignStrategy.getHorizontalOffsets(
      wrapResult.lines,
      frameW,
      layout,
      this.textStyle,
    );

    const verticalAlignResult = this.richVerticalAlignStrategy.getVerticalOffsets(
      wrapResult.lines,
      frameH,
      layout,
    );

    const underlines = layoutUnderlines(wrapResult.lines, horizontalAlignResult, verticalAlignResult, contentScale);

    // ── 步骤 5: 溢出 / 画布解析（不依赖对齐模式枚举）──
    const overflowResult = this.resolveOverflow(
      wrapResult.lines, horizontalAlignResult, verticalAlignResult, underlines, flipY,
    );

    // 组件显示尺寸使用逻辑单位。
    this.item.transform.size.set(
      overflowResult.canvasWidth * this.SCALE_FACTOR * this.SCALE_FACTOR,
      overflowResult.canvasHeight * this.SCALE_FACTOR * this.SCALE_FACTOR
    );

    // 统一回写布局属性（逻辑单位）
    layout.width = overflowResult.canvasWidth;
    layout.height = overflowResult.canvasHeight;
    layout.frame = {
      x: overflowResult.renderOffsetX, y: overflowResult.renderOffsetY,
      width: frameW, height: frameH,
    };
    // ── 步骤 6: 使用最终画布坐标生成绘制数据并更新纹理 ──
    const layoutResult = createRichTextLayoutResult(
      wrapResult.lines,
      horizontalAlignResult,
      verticalAlignResult,
      overflowResult,
      this.textStyle,
      underlines,
    );

    this._resolvedLayout = this._retainEditingLayout ? layoutResult : undefined;

    const { textureInfo } = overflowResult;
    const { physicalW, physicalH } = textureInfo;

    this.renderToTexture(physicalW, physicalH, textureInfo.flipY, context => {
      this.drawTextWithStrategies(context, layoutResult, textureInfo);
    });

    this.isDirty = false;
  }

  /** 溢出策略给出逻辑边界，再按设备纹理上限确定最终尺寸与偏移。 */
  private resolveOverflow (
    lines: RichLine[], horizontal: HorizontalAlignResult, vertical: VerticalAlignResult,
    underlines: readonly RichTextUnderline[], flipY: boolean,
  ): OverflowResult {
    const bounds = this.richOverflowStrategy.resolveCanvas(
      lines, this.textLayout, horizontal, vertical, getVisibleUnderlineBounds(underlines),
    );

    return resolveCanvasSize(bounds, this.textStyle.fontScale, this.getMaxCanvasSize(), flipY);
  }

  /**
   * 仅消费布局管线生成的最终字形位置，不参与编辑器坐标收集。
   */
  private drawTextWithStrategies (
    context: CanvasRenderingContext2D,
    layoutResult: RichTextLayoutResult,
    textureInfo: RichTextTextureInfo,
  ): void {
    context.scale(textureInfo.fontScale, textureInfo.fontScale);
    layoutResult.drawRuns.forEach(run => {
      context.font = `${run.fontStyle} ${run.fontWeight} ${run.fontSize}px ${run.fontFamily}`;
      const [r, g, b, a] = run.fontColor;

      context.fillStyle = `rgba(${r}, ${g}, ${b}, ${a})`;
      run.glyphs.forEach(glyph => context.fillText(glyph.char, glyph.x, glyph.baselineY));
    });
    drawUnderlines(context, layoutResult.drawRuns, layoutResult.underlines, textureInfo);
  }

  private unsupported (name: string): never {
    throw new Error(`RichTextComponent does not support ${name} at runtime.`);
  }

  /**
   * 该方法富文本组件不支持
   * @param value - 水平偏移距离
   * @returns
   */
  setShadowOffsetY (value: number): void {
    this.unsupported('setShadowOffsetY');
  }

  /**
   * 该方法富文本组件不支持
   * @param value - 模糊程度
   */
  setShadowBlur (value: number): void {
    this.unsupported('setShadowBlur');
  }

  /**
   * 该方法富文本组件不支持
   * @param value - 水平偏移距离
   */
  setShadowOffsetX (value: number): void {
    this.unsupported('setShadowOffsetX');
  }

  /**
   * 该方法富文本组件不支持
   * @param value - 阴影颜色
   */
  setShadowColor (value: spec.RGBAColorValue): void {
    this.unsupported('setShadowColor');
  }

  /**
   * 该方法富文本组件不支持
   * @param value - 外描边宽度
   * @returns
   */
  setOutlineWidth (value: number): void {
    this.unsupported('setOutlineWidth');
  }

  /**
   * 该方法富文本组件不支持
   * @param value - 是否自动设置宽度
   */
  setAutoWidth (value: boolean): void {
    this.unsupported('setAutoWidth');
  }

  /**
   * 设置策略富文本的全文下划线。局部标签可覆盖开关和样式；旧版富文本忽略此调用。
   * @param enabled - 全文下划线开关。关闭时，带 `<u>` 的片段仍可显示下划线。
   * @param style - 替换当前的全文默认样式。省略时清除先前设置，恢复实线、自动线粗与偏移、跟随字色，并关闭字形避让。
   */
  /** @ts-expect-error */
  setUnderline (enabled: boolean, style?: spec.RichTextUnderlineStyle): void {
    if (!this.richTextStyle || this.textLayout.useLegacyRichText) { return; }
    this.richTextStyle.underline = enabled;
    this.richTextStyle.underlineStyle = style;
    this.isDirty = true;
  }

  /** 设置默认字号；局部 size 标签保留自身字号。 */
  setFontSize (value: number): void {
    if (this.textLayout.useLegacyRichText) { return; }
    this.setLayoutProperties({ fontSize: value });
  }

  /**
   * @deprecated 2.8.0 本方法已废弃，请使用 setTextVerticalAlign 替代。
   */
  setTextBaseline (value: spec.TextBaseline): void {
    console.warn(
      'setTextBaseline 已废弃，请改用 setTextVerticalAlign。' +
      '本次调用将转调用 setTextVerticalAlign。'
    );

    this.setTextVerticalAlign(value as unknown as spec.TextVerticalAlign);
  }
}

applyMixins(RichTextComponent, [TextComponentBase]);
