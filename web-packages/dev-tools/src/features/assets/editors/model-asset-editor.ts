import type { Engine } from '@galacean/effects';
import type { Control } from '@galacean/effects-plugin-gui';
import { EditorWindow } from '../../../framework/windows/editor-window';
import { append, expand } from '../../../ui/controls/layout';
import { EditorIconButton } from '../../../ui/icons/control-icons';
import { placeModels } from '../../scene/operations/place-models';
import { sceneWorkspace } from '../../scene/scene-workspace';
import { SceneViewportPanel } from '../../scene/viewport/scene-viewport-panel';
import { assetLibrary } from '../asset-library';
import type { AssetEntry, AssetModel } from '../model/asset-types';
import { MaterialPreviewViewport } from '../preview/material-preview-widget';
import { modelPreview, type ModelPlayback, type ModelPreviewRenderer } from '../preview/model-preview';
import { texturePreviewCache } from '../preview/texture-preview-cache';
import { reimportContentAsset, revealContentAsset } from './asset-editor-registry';
import { AssetEditorLayout } from './asset-editor-layout';

export class ModelAssetEditor extends EditorWindow {
  protected override dockingRole = 'document' as const;
  private layout!: AssetEditorLayout;
  private viewport!: MaterialPreviewViewport;
  private addButton!: EditorIconButton;
  private preview?: ModelPreviewRenderer;
  private displayed?: AssetModel;
  private readonly playback: ModelPlayback = { clip: 0, time: 0 };

  constructor (private readonly windowId: string, private readonly asset: string, private readonly project: string) {
    super();
    this.title = 'Model Editor';
    this.initialSize.set(1120, 720);
    this.tabIcon = 'mesh';
  }

  override get layoutId (): string {
    return this.windowId;
  }

  protected override createContent (engine: Engine): Control {
    this.layout = new AssetEditorLayout(engine, () => ({
      browse: () => revealContentAsset(this.asset),
      reimport: () => reimportContentAsset(this.asset),
      close: () => this.close(),
      busy: assetLibrary.busy,
    }));
    this.addButton = append(this.layout.toolbar, new EditorIconButton(engine, 'mesh', 'Add to Scene'));
    this.addButton.on('pressed', () => {
      const entry = assetLibrary.entry(this.asset)!;

      void placeModels([entry]).then(placed => {
        if (placed) {
          EditorWindow.getWindow(SceneViewportPanel).frameSelection();
        }
      });
    });
    this.viewport = append(this.layout.viewport, expand(new MaterialPreviewViewport(engine, false)));
    this.viewport.source = request => {
      const entry = assetLibrary.entry(this.asset);

      if (entry && !entry.deletedAt) {
        request.realtime = request.realtime && !!this.preview?.duration;
        this.preview = modelPreview(this, entry, request, this.playback);

        return this.preview;
      }
    };

    return this.layout;
  }

  override update (dt: number): void {
    const entry = assetLibrary.entry(this.asset);

    if (!entry || entry.deletedAt || this.project !== assetLibrary.projectId) {
      this.close();

      return;
    }
    this.title = entry.name + ' — Model Editor';
    this.addButton.disabled = !sceneWorkspace.current || sceneWorkspace.busy || assetLibrary.busy;
    const model = this.preview?.model;

    if (model && this.displayed !== model) {
      this.displayed = model;
      this.rebuild(entry, model);
    }
    if (this.viewport.realtime && this.preview?.duration) {
      this.playback.time = (this.playback.time + dt) % this.preview.duration;
    }
    this.layout.footer.text = assetLibrary.pathText(entry.id) + '    ·    ' + (this.preview?.statistics || 'Loading preview…');
  }

  private rebuild (entry: AssetEntry, model: AssetModel): void {
    const sheet = this.layout.inspector;
    const { scene, settings, bounds } = model;
    const dimensions: string[] = [];

    for (let axis = 0; axis < 3; axis++) {
      dimensions.push(Number((bounds.max[axis] - bounds.min[axis]).toPrecision(4)).toString());
    }
    sheet.clear();
    const info = sheet.section('model', 'Model Information');

    info.readOnly('Meshes', () => String(scene.geometries.length));
    info.readOnly('Dimensions', () => dimensions.join(' × '));
    info.readOnly('Textures', () => String(scene.textures!.length));
    const materials = sheet.section('materials', 'Material Slots');

    for (const [index, material] of scene.materials.entries()) {
      materials.readOnly('Element ' + index, () => material.name || 'Material ' + (index + 1));
    }
    this.playback.clip = 0;
    this.playback.time = 0;
    if (scene.animations.length) {
      const playback = sheet.section('animation', 'Animation Preview');
      const names: string[] = [];

      for (const clip of scene.animations) {
        names.push(clip.name || 'Clip ' + (names.length + 1));
      }
      playback.choice('Active Clip', { read: () => this.playback.clip, write: index => {
        this.playback.clip = index;
        this.playback.time = 0;
      } }, names);
      playback.boolean('Play', { read: () => this.viewport.realtime, write: value => {
        this.viewport.realtime = value;
      } });
      playback.number('Time', { read: () => this.playback.time, write: time => {
        this.viewport.realtime = false;
        this.playback.time = Math.min(time, this.preview!.duration);
      } }, { min: 0, precision: 3, step: 0.01, suffix: 's' });
      playback.readOnly('Duration', () => this.preview!.duration.toFixed(3) + ' s');
    }
    const source = sheet.section('source', 'Import Settings');

    source.readOnly('Source File', () => entry.sourceName!);
    source.readOnly('Uniform Scale', () => String(settings.scale));
    source.readOnly('Lightmap Texel Size', () => String(settings.lightmapTexelSize));
    if (/\.fbx$/i.test(entry.sourceName!)) {
      source.readOnly('FBX in Centimeters', () => settings.fbxCentimeters ? 'Yes' : 'No');
    }
    source.readOnly('Animations', () => String(scene.animations.length));
    source.readOnly('Import Lights', () => settings.lights ? 'Yes' : 'No');
    sheet.filter(this.layout.search.text);
  }

  override dispose (): void {
    texturePreviewCache.clear(this);
    super.dispose();
  }
}
