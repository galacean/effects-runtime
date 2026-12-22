import { math, MouseButton, MouseButtonMask } from '@galacean/effects';
import type { Engine, InputEventKey, InputEventMouseButton, InputEventMouseMotion } from '@galacean/effects';
import { Button, ButtonDrawMode, Control, FocusMode, HSlider, VBoxContainer } from '@galacean/effects-plugin-gui';
import { append, expand } from '../../../ui/controls/layout';
import { EditorMenuButton, type MenuAction } from '../../../ui/controls/menu';
import { EditorToolbar } from '../../../ui/controls/toolbar';
import { checkerboard } from '../../../ui/controls/checkerboard';
import { editorBox, editorColors as C, EDITOR_FONT_SIZE, setEditorFont, getEditorFont } from '../../../ui/theme/control-theme';
import { setTooltip } from '../../../ui/controls/tooltip';
import { TexturePresentation, type TextureDisplay, type TexturePreview } from './texture-preview';

export interface PreviewImage { preview: TexturePreview, width: number, height: number }
export interface ImagePreviewRect { x: number, y: number, width: number, height: number }

class TextureChannelButton extends Button {
  constructor (engine: Engine, channel: number, private readonly display: TextureDisplay) {
    super(engine, 'RGBA'[channel]); this.toggleMode = true;
    const color = new math.Color(channel === 0 || channel === 3 ? 1 : 0, channel === 1 || channel === 3 ? 1 : 0, channel === 2 || channel === 3 ? 1 : 0, 1);
    const off = editorBox(C.dropdown, 0, 4), hover = editorBox(C.hover, 0, 4);

    const checked = editorBox(new math.Color(color.r, color.g, color.b, .8), 0, 4), checkedHover = editorBox(color, 0, 4);

    for (const box of [off, hover, checked, checkedHover]) { box.setContentMargins(8, 4, 8, 4); }
    this.setThemeStyleBoxOverride('normal', off); this.setThemeStyleBoxOverride('hover', hover);
    this.setThemeStyleBoxOverride('pressed', checked); this.setThemeStyleBoxOverride('hoverPressed', checkedHover);
    setEditorFont(this, 16, 'bold');
    this.setThemeStyleBoxOverride('focus', editorBox(C.clear, 0, 4, C.primary));
    this.on('toggled', pressed => { this.display.channels[channel] = pressed ? 1 : 0; this.refreshColors(); });
    setTooltip(this, ['Red Channel', 'Green Channel', 'Blue Channel', 'Alpha Channel'][channel]);
    this.setPressedNoSignal(!!display.channels[channel]); this.refreshColors();
  }
  override getDrawMode (): ButtonDrawMode {
    if (this.disabled || !this.enabledInHierarchy) { return ButtonDrawMode.Disabled; }
    const hovered = this.isHovered() || this.isPressing();

    return this.buttonPressed ? hovered ? ButtonDrawMode.HoverPressed : ButtonDrawMode.Pressed : hovered ? ButtonDrawMode.Hover : ButtonDrawMode.Normal;
  }
  private refreshColors (): void {
    const foreground = this.buttonPressed ? new math.Color(0, 0, 0, 1) : C.foreground;

    for (const state of ['fontColor', 'fontFocusColor', 'fontHoverColor', 'fontPressedColor', 'fontHoverPressedColor']) { this.setThemeColorOverride(state, foreground); }
  }
}

enum ZoomMode {
  Manual,
  Fit,
  Fill,
}

const minZoom = 1 / 64;
const maxZoom = 16;
const zoomSteps = 8;

export class ImagePreviewViewport extends VBoxContainer {
  private zoomMode = ZoomMode.Fit;
  private readonly zoomSlider?: HSlider;
  zoom = 1;
  offset = new math.Vector2();
  readonly display: TextureDisplay = { channels: [1, 1, 1, 1], desaturate: false };
  background: 'checker' | 'dark' | 'light' = 'checker';
  border = true;
  source: () => PreviewImage | undefined = () => undefined;
  overlay?: (canvas: Control, rect: ImagePreviewRect) => void;
  readonly canvas: ImageCanvas;
  private readonly zoomButton: EditorMenuButton;

  constructor (engine: Engine, lightmapToolbar?: Control) {
    super(engine);
    this.setThemeConstantOverride('separation', 0);
    const toolbar = new EditorToolbar(engine, 28);
    const channels = lightmapToolbar ?? toolbar;

    for (let channel = 0; channel < (lightmapToolbar ? 3 : 4); channel++) {
      append(channels, new TextureChannelButton(engine, channel, this.display));
    }
    if (lightmapToolbar) {
      this.display.channels[3] = 0;
      this.background = 'dark';
      this.canvas = append(this, expand(new ImageCanvas(engine, this)));
      toolbar.label('Zoom');
      const slider = this.zoomSlider = append(toolbar, expand(new HSlider(engine), true, false));

      slider.minValue = Math.log2(minZoom);
      slider.maxValue = Math.log2(maxZoom);
      slider.step = 1 / (zoomSteps * 2);
      slider.scrollable = false;
      slider.on('valueChanged', value => this.setZoom(2 ** value));
      setTooltip(slider, 'Zoom');
    }
    append(this, toolbar);
    this.zoomButton = append(toolbar, new EditorMenuButton(engine, 'Fit', () => this.zoomActions()));
    this.zoomButton.showArrow = true;
    this.zoomButton.iconName = 'viewportZoom';
    this.zoomButton.themeTypeVariation = 'EditorViewportMenu';
    setTooltip(this.zoomButton, 'Image zoom');
    const options = append(toolbar, new EditorMenuButton(engine, '', () => this.viewActions()));

    options.iconName = 'view';
    options.showArrow = true;
    options.themeTypeVariation = 'EditorViewportMenu';
    setTooltip(options, 'View options');
    if (!lightmapToolbar) {
      this.canvas = append(this, expand(new ImageCanvas(engine, this)));
    }
  }

  private zoomActions (): MenuAction[] {
    const actions: MenuAction[] = [];

    for (const percent of [25, 50, 100, 200, 400]) {
      actions.push({
        label: percent + '%', checked: this.zoomMode === ZoomMode.Manual && Math.abs(this.zoom * 100 - percent) < .1,
        action: () => this.setZoom(percent / 100),
      });
    }
    const fit = { label: this.zoomSlider ? 'Scale To Fit' : 'Fit', shortcut: 'F', checked: this.zoomMode === ZoomMode.Fit, action: () => this.reset() };

    if (this.zoomSlider) {
      actions.push({ label: '', separator: true }, fit, {
        label: 'Scale To Fill', checked: this.zoomMode === ZoomMode.Fill, action: () => this.zoomMode = ZoomMode.Fill,
      });
    } else {
      actions.unshift(fit);
    }

    return actions;
  }

  private viewActions (): MenuAction[] {
    const actions: MenuAction[] = [
      { label: 'Desaturate', checked: this.display.desaturate, action: () => this.display.desaturate = !this.display.desaturate },
      { label: 'Draw Border', checked: this.border, action: () => this.border = !this.border },
    ];

    if (this.zoomSlider) {
      actions.push({ label: 'Sampling Mode', children: [
        { label: 'Default', checked: !this.display.nearest, action: () => this.display.nearest = false },
        { label: 'Nearest-Point Sampling', checked: this.display.nearest, action: () => this.display.nearest = true },
      ] });
    } else {
      for (const value of ['checker', 'dark', 'light'] as const) {
        actions.push({ label: value === 'checker' ? 'Checkered' : value === 'dark' ? 'Dark' : 'Light',
          checked: this.background === value, action: () => this.background = value });
      }
    }

    return actions;
  }

  reset (): void {
    this.zoomMode = ZoomMode.Fit;
    this.offset.set(0, 0);
  }

  setZoom (zoom: number, x = 0, y = 0): void {
    this.zoomMode = ZoomMode.Manual;
    this.offset.set(x, y);
    this.zoom = zoom;
  }

  zoomAt (steps: number, x: number, y: number): void {
    let zoom: number;

    if (this.zoomSlider) {
      const log = Math.log2(this.zoom) + steps / zoomSteps;
      const step = this.zoomSlider.step;

      zoom = Math.max(minZoom, Math.min(maxZoom, 2 ** (Math.round(log / step) * step)));
    } else {
      zoom = Math.max(.01, Math.min(32, this.zoom * Math.pow(1.18, steps)));
    }
    this.setZoom(zoom, x - (x - this.offset.x) * zoom / this.zoom, y - (y - this.offset.y) * zoom / this.zoom);
  }

  fitImage (image: PreviewImage): void {
    if (this.zoomMode === ZoomMode.Manual) {
      return;
    }
    const padding = this.zoomSlider ? 2 : 48;
    const max = this.zoomSlider && this.zoomMode === ZoomMode.Fit ? 1 : Infinity;

    this.zoom = Math.max(.01, Math.min(max, (this.canvas.width - padding) / image.width, (this.canvas.height - padding) / image.height));
    this.offset.set(0, 0);
  }

  override update (dt: number): void {
    const percent = Math.round(this.zoom * 100) + '%';
    const mode = this.zoomMode === ZoomMode.Fill ? 'Fill' : 'Fit';

    this.zoomButton.text = this.zoomMode === ZoomMode.Manual ? percent : this.zoomSlider ? `${mode} (${percent})` : mode;
    this.zoomSlider?.setValueNoSignal(Math.log2(this.zoom));
    super.update(dt);
  }
}

class ImageCanvas extends Control {
  private image?: PreviewImage;
  private readonly presentation: TexturePresentation;
  constructor (engine: Engine, private readonly viewport: ImagePreviewViewport) {
    super(engine); this.focusMode = FocusMode.All; this.presentation = new TexturePresentation(engine);
  }
  override update (dt: number): void {
    if (this.visibleInHierarchy) {
      this.image = this.viewport.source();
      const image = this.image;

      this.presentation.update(image?.preview, this.viewport.display, image?.preview.layer === undefined ? undefined : Math.max(image.width, image.height));
      if (image) {
        this.viewport.fitImage(image);
      }
    }
    super.update(dt);
  }
  override draw (): void {
    const v = this.viewport, image = this.image, graphics = this.engine.renderingServer.graphics;

    graphics.pushClipRect(0, 0, this.width, this.height); this.fillRect(0, 0, this.width, this.height, C.background);
    if (image) {
      const width = image.width * v.zoom, height = image.height * v.zoom;
      const x = (this.width - width) / 2 + v.offset.x, y = (this.height - height) / 2 + v.offset.y;

      if (v.background === 'checker') {
        const left = Math.max(0, x), top = Math.max(0, y);

        checkerboard(this, left, top, Math.max(0, Math.min(this.width, x + width) - left), Math.max(0, Math.min(this.height, y + height) - top), 12);
      } else { this.fillRect(x, y, width, height, v.background === 'dark' ? C.background : new math.Color(.7, .7, .7, 1)); }
      this.presentation.draw(this, x, y, width, height);
      if (v.border) { this.drawRect(x, y, width, height, C.foreground); }
      v.overlay?.(this, { x, y, width, height });
    } else { this.drawText(16, 16, 'Loading image...', EDITOR_FONT_SIZE, C.muted, getEditorFont(this.engine)); }
    graphics.popClipRect();
  }
  override onMouseDown (event: InputEventMouseButton): void {
    this.grabFocus();
    if (event.doubleClick && event.buttonIndex === MouseButton.Left) { this.viewport.reset(); }
    event.accept();
  }
  override onMouseMove (event: InputEventMouseMotion): void {
    if (event.buttonMask & (MouseButtonMask.Middle | MouseButtonMask.Right)) {
      const { zoom, offset } = this.viewport;

      this.viewport.setZoom(zoom, offset.x + event.relative.x, offset.y + event.relative.y);
      event.accept();
    }
  }
  override onMouseWheel (event: InputEventMouseButton): void {
    if (event.buttonIndex !== MouseButton.WheelUp && event.buttonIndex !== MouseButton.WheelDown) { return; }
    const steps = event.buttonIndex === MouseButton.WheelUp ? event.factor : -event.factor;

    this.viewport.zoomAt(steps, event.position.x - this.width / 2, event.position.y - this.height / 2);
    event.accept();
  }
  override onKeyDown (event: InputEventKey): void { if (event.physicalKeycode === 'KeyF') { this.viewport.reset(); event.accept(); } }
  override onDestroy (): void { this.presentation.dispose(); super.onDestroy(); }
}
