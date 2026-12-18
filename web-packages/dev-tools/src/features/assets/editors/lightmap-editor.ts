import { VFXItem, type Engine } from '@galacean/effects';
import type { Control } from '@galacean/effects-plugin-gui';
import { MeshComponent, type LightmapGIData } from '@galacean/effects-plugin-model';
import { EditorSelection } from '../../../framework/selection/editor-selection';
import { EditorWindow } from '../../../framework/windows/editor-window';
import { EditorComboBox } from '../../../ui/controls/combo-box';
import { append, expand, row } from '../../../ui/controls/layout';
import { NumberEdit } from '../../../ui/controls/number-edit';
import { setTooltip } from '../../../ui/controls/tooltip';
import { EditorIconButton } from '../../../ui/icons/control-icons';
import { editorColors } from '../../../ui/theme/control-theme';
import type { SceneDocument } from '../../scene/document/scene-document';
import { sceneWorkspace } from '../../scene/scene-workspace';
import { ImagePreviewViewport } from '../preview/image-preview-viewport';
import { LightmapAtlas, LightmapCoefficient } from '../preview/lightmap-preview';
import { AssetEditorLayout } from './asset-editor-layout';

const coefficients = [
  { label: 'L0 · Irradiance', value: LightmapCoefficient.L0 },
  { label: 'L1 · Y', value: LightmapCoefficient.L1Y },
  { label: 'L1 · Z', value: LightmapCoefficient.L1Z },
  { label: 'L1 · X', value: LightmapCoefficient.L1X },
];

function dataSize (bytes: number): string {
  return bytes < 1048576 ? (bytes / 1024).toFixed(1) + ' KiB' : (bytes / 1048576).toFixed(2) + ' MiB';
}

export class LightmapEditor extends EditorWindow {
  protected override dockingRole = 'document' as const;
  private layout: AssetEditorLayout;
  private viewport: ImagePreviewViewport;
  private atlas: LightmapAtlas;
  private page: NumberEdit;
  private previous: EditorIconButton;
  private next: EditorIconButton;
  private exposure: NumberEdit;
  private layer: EditorComboBox<LightmapCoefficient>;
  private coefficient = LightmapCoefficient.L0;
  private mesh?: MeshComponent;

  constructor (private readonly windowId: string, private readonly document: SceneDocument) {
    super();
    this.title = 'Lightmaps';
    this.tabIcon = 'texture';
    this.initialSize.set(1120, 720);
  }

  override get layoutId (): string {
    return this.windowId;
  }

  protected override createContent (engine: Engine): Control {
    this.layout = new AssetEditorLayout(engine, () => ({ readOnly: true, close: () => this.close() }));
    const bar = this.layout.toolbar;
    const channels = append(bar, row(engine, [], 2));

    this.viewport = append(this.layout.viewport, expand(new ImagePreviewViewport(engine, channels)));
    bar.separator();
    bar.label('Exposure Bias');
    this.exposure = append(bar, new NumberEdit(engine));
    this.exposure.minimum = -10;
    this.exposure.maximum = 10;
    this.exposure.step = 1;
    this.exposure.precision = 0;
    this.exposure.suffix = ' EV';
    this.exposure.value = 0;
    this.exposure.setCustomMinimumSize(80, 22);
    this.exposure.changed = value => {
      this.exposure.value = Math.round(value);
      this.refreshImage();
    };
    setTooltip(this.exposure, 'Adjust only the HDR preview. Drag or double-click to edit.');
    bar.separator();
    bar.label('Page');
    this.previous = append(bar, new EditorIconButton(engine, 'chevronLeft'));
    this.page = append(bar, new NumberEdit(engine));
    this.next = append(bar, new EditorIconButton(engine, 'chevronRight'));
    this.page.minimum = 1;
    this.page.step = 1;
    this.page.precision = 0;
    this.page.setCustomMinimumSize(80, 22);
    this.page.changed = value => this.showPage(Math.round(value) - 1);
    this.previous.on('pressed', () => this.showPage(this.page.value - 2));
    this.next.on('pressed', () => this.showPage(this.page.value));
    setTooltip(this.previous, 'Previous page');
    setTooltip(this.next, 'Next page');
    setTooltip(this.page, 'Drag or double-click to enter a page number.');
    this.layer = append(bar, new EditorComboBox(engine, coefficients, () => this.coefficient, value => {
      this.coefficient = value;
      this.refreshImage();
    }));
    this.layer.setCustomMinimumSize(142, 22);
    setTooltip(this.layer, 'L0 shows HDR lighting. L1 shows the encoded directional coefficients.');
    this.setAtlas(this.document.displayedLightmap!.lightData!);

    return this.layout;
  }

  private setAtlas (data: LightmapGIData): void {
    this.atlas = new LightmapAtlas(data);
    this.page.maximum = this.atlas.pages;
    this.page.suffix = ` / ${this.atlas.pages}`;
    this.layer.visible = data.usesSphericalHarmonics;
    this.coefficient = LightmapCoefficient.L0;
    this.viewport.reset();
    this.onSelectionChange();
  }

  showPage (index: number): void {
    this.page.value = index + 1;
    this.previous.disabled = index === 0;
    this.next.disabled = index === this.atlas.pages - 1;
    this.title = `Lightmap_${index} — Texture Editor`;
    this.refreshImage();
  }

  private refreshImage (): void {
    const { width, height, pages } = this.atlas;
    const preview = this.atlas.image(this.page.value - 1, this.coefficient, this.exposure.value);

    this.exposure.enabled = this.coefficient === LightmapCoefficient.L0;
    this.viewport.source = () => ({ preview, width, height });
    this.layout.footer.text = `${this.document.name}   /   Lightmap_${this.page.value - 1}    ·    ${width} × ${height}    ·    RGB16F    ·    Page ${this.page.value} of ${pages}`;
  }

  override onSelectionChange (): void {
    const selected = EditorSelection.getSelectedObjects()[0];
    const mesh = selected instanceof VFXItem ? selected.getComponent(MeshComponent) : undefined;

    this.mesh = mesh?.getLightmapBinding().lightmap?.lightData === this.atlas.data ? mesh : undefined;
    this.buildInspector();
  }

  private buildInspector (): void {
    const sheet = this.layout.inspector;
    const { width, height, pages, layers, data } = this.atlas;
    const pageBytes = width * height * layers * 3 * Uint16Array.BYTES_PER_ELEMENT;

    sheet.clear();
    const info = sheet.section('texture', 'Texture Information', true, 'texture');

    info.readOnly('Dimensions', () => `${width} × ${height}`);
    info.readOnly('Displayed', () => `${Math.round(width * this.viewport.zoom)} × ${Math.round(height * this.viewport.zoom)}`);
    info.readOnly('Format', () => 'RGB16F');
    info.readOnly('Page Size', () => dataSize(pageBytes));
    info.readOnly('Total Size', () => dataSize(pageBytes * pages));
    const lighting = sheet.section('lightmap', 'Lightmap', true, 'light');

    lighting.readOnly('Atlas Pages', () => String(pages));
    lighting.readOnly('Directional', () => data.usesSphericalHarmonics ? 'Yes' : 'No');
    lighting.readOnly('Layers Per Page', () => String(layers));
    lighting.readOnly('Meshes', () => String(data.getUserCount()));
    this.viewport.overlay = undefined;
    if (this.mesh) {
      const mesh = this.mesh;
      const { lightmapSliceIndex, lightmapUvScale: uv } = mesh.getLightmapBinding();
      const selection = sheet.section('selection', 'Selected Mesh', true, 'mesh');

      selection.readOnly('Name', () => mesh.item.name);
      selection.readOnly('Dimensions', () => `${Math.round(uv.z * width)} × ${Math.round(uv.w * height)}`);
      selection.button('Lightmap', `Lightmap_${lightmapSliceIndex}`, () => this.showPage(lightmapSliceIndex), 'texture');
      this.viewport.overlay = (canvas, rect) => {
        if (this.page.value === lightmapSliceIndex + 1) {
          canvas.drawRect(rect.x + rect.width * uv.x, rect.y + rect.height * uv.y, rect.width * uv.z, rect.height * uv.w, editorColors.dropTarget);
        }
      };
    }
  }

  override update (): void {
    const data = this.document.displayedLightmap?.lightData;

    if (sceneWorkspace.current !== this.document || !data?.lightmap.lightTexture) {
      this.close();

      return;
    }
    if (this.atlas.texture !== data.lightmap.lightTexture) {
      this.setAtlas(data);
      this.showPage(Math.min(this.page.value, this.atlas.pages) - 1);
    }
  }
}
