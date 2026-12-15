import type { Engine, InputEventMouseButton, Texture2DArray } from '@galacean/effects';
import { MouseButton } from '@galacean/effects';
import { Control } from '@galacean/effects-plugin-gui';
import type { LightmapGIData } from '@galacean/effects-plugin-model';
import { EditorMenu } from '../../../ui/controls/menu';
import { setTooltip } from '../../../ui/controls/tooltip';
import { editorColors, EDITOR_FONT_SIZE, EDITOR_SMALL_FONT_SIZE, getEditorFont } from '../../../ui/theme/control-theme';
import { openLightmap } from '../editors/asset-editor-registry';
import { imageTexturePreview, TexturePresentation, type TexturePreview } from './texture-preview';

export enum LightmapCoefficient {
  L0 = 0,
  L1Y = 1,
  L1Z = 2,
  L1X = 3,
}

export class LightmapAtlas {
  readonly texture: Texture2DArray;
  readonly layers: number;
  readonly pages: number;
  readonly width: number;
  readonly height: number;

  constructor (readonly data: LightmapGIData) {
    this.texture = data.lightmap.lightTexture!;
    this.layers = data.usesSphericalHarmonics ? 4 : 1;
    this.pages = this.texture.getLayers() / this.layers;
    this.width = this.texture.getWidth();
    this.height = this.texture.getHeight();
  }

  image (page: number, coefficient = LightmapCoefficient.L0, exposure = 0): TexturePreview {
    const preview = imageTexturePreview({ texture: this.texture });

    preview.layer = page * this.layers + coefficient;
    if (coefficient === LightmapCoefficient.L0) {
      preview.exposure = exposure;
    }

    return preview;
  }
}

/** Created only for rows mounted by the inspector. */
export class LightmapThumbnail extends Control {
  static readonly size = 64;
  private readonly presentation: TexturePresentation;
  private readonly preview: TexturePreview;

  constructor (engine: Engine, private readonly atlas: LightmapAtlas, private readonly page: number) {
    super(engine);
    this.presentation = new TexturePresentation(engine);
    this.preview = atlas.image(page);
    this.setCustomMinimumSize(0, LightmapThumbnail.size);
    this.defaultCursorShape = 'pointer';
    setTooltip(this, `Lightmap_${page} · ${atlas.width} × ${atlas.height} px\nDouble-click to open the texture editor.`);
  }

  override update (dt: number): void {
    if (this.visibleInHierarchy) {
      this.presentation.update(this.preview, undefined, LightmapThumbnail.size * 2);
    }
    super.update(dt);
  }

  override draw (): void {
    const side = Math.min(this.height, this.width);
    const scale = side / Math.max(this.atlas.width, this.atlas.height);
    const w = this.atlas.width * scale, h = this.atlas.height * scale;

    this.fillRect(0, 0, side, side, editorColors.input);
    this.presentation.draw(this, (side - w) / 2, (side - h) / 2, w, h);
    this.drawRect(0, 0, side, side, this.hasPoint(this.getLocalMousePosition()) ? editorColors.primaryHover : editorColors.outline);
    if (this.width >= side + 92) {
      this.drawText(side + 8, side / 2 - 17, `${this.atlas.width} × ${this.atlas.height}`, EDITOR_FONT_SIZE, editorColors.foreground, getEditorFont(this.engine));
      this.drawText(side + 8, side / 2 + 2, 'RGB16F', EDITOR_SMALL_FONT_SIZE, editorColors.muted, getEditorFont(this.engine, EDITOR_SMALL_FONT_SIZE));
    }
  }

  override onMouseDown (event: InputEventMouseButton): void {
    if (event.buttonIndex === MouseButton.Left && event.doubleClick) {
      openLightmap(this.page);
      event.accept();
    } else if (event.buttonIndex === MouseButton.Right) {
      const menu = new EditorMenu(this.engine);

      menu.setActions([{ label: 'View Lightmap', icon: 'texture', action: () => openLightmap(this.page) }]);
      menu.onPopup('popupClosed', () => menu.dispose());
      menu.show(this, event.globalPosition);
      event.accept();
    }
  }

  override onDestroy (): void {
    this.presentation.dispose();
    super.onDestroy();
  }
}
