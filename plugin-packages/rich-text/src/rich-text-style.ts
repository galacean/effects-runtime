import type { spec } from '@galacean/effects';

/** 策略富文本的全文默认样式，局部标签可覆盖。 */
export class RichTextStyle {
  underline: boolean;
  /** @ts-expect-error */
  underlineStyle?: spec.RichTextUnderlineStyle;

  constructor (options: spec.RichTextContentOptions) {
    // @ts-expect-error
    const { underline, underlineStyle } = options;

    this.underline = underline === true;
    this.underlineStyle = underlineStyle;
  }
}
