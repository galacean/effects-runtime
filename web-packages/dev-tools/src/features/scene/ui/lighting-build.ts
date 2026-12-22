import { loadBlob, type Engine, type spec } from '@galacean/effects';
import type { BakeOptions, BakeStatus, LightingBake, LightmapBaker } from '@galacean/effects-plugin-lightmap-baker';
import type { Label } from '@galacean/effects-plugin-gui';
import { Button, Control, MouseFilter, PanelContainer, ProgressBar, VerticalAlignment } from '@galacean/effects-plugin-gui';
import { editorCommands } from '../../../framework/commands/editor-commands';
import { blobDataURL } from '../../../platform/browser-files/blob-data-url';
import { downloadBlob } from '../../../platform/browser-files/file-dialog';
import { append, column, expand, label, row } from '../../../ui/controls/layout';
import type { MenuAction } from '../../../ui/controls/menu';
import { EditorPrimaryButton } from '../../../ui/controls/primary-button';
import { setTooltip } from '../../../ui/controls/tooltip';
import { EditorIconControl } from '../../../ui/icons/control-icons';
import { commandMenuItem } from '../../../ui/menus/command-menu-item';
import { editorBox, editorColors } from '../../../ui/theme/control-theme';
import type { SceneDocument } from '../document/scene-document';
import { sceneWorkspace } from '../scene-workspace';
import { type LightmapBakeSettings, LightmapSettingsDialog } from './lightmap-settings-dialog';

interface LightingJob {
  document: SceneDocument,
  revision: number,
  controller: AbortController,
  result?: LightingBake,
}

interface LightingPreview {
  document: SceneDocument,
  revision: number,
  options: LightmapBakeSettings,
  baker?: LightmapBaker,
  scheduledAt?: number,
  controller?: AbortController,
  error?: string,
}

function sceneBakeOptions (document: SceneDocument): BakeOptions {
  const { directional, bicubicFilter } = document.lightmapSettings;

  return {
    texelScale: document.lightmapTexelScale,
    directional, bicubicFilter,
    sourceGeometries: document.serializer.lighting?.originals,
  };
}

function atlasLabel (status: BakeStatus): string {
  return `${status.pages} ${status.pages === 1 ? 'page' : 'pages'} · ${status.width} × ${status.height}`;
}

function previewNeedsUpdate (preview: LightingPreview, options: LightmapBakeSettings): boolean {
  const { document, revision } = preview;

  return preview.options !== options || document.bakeRevision !== revision || document.editingContent
    || !document.composition.getPaused() || sceneWorkspace.changingDocument;
}

function currentDocument (): SceneDocument {
  sceneWorkspace.flushEdits();
  const document = sceneWorkspace.current!;

  document.commit(true);

  return document;
}

export class LightingBuild extends PanelContainer {
  readonly previewStatus: Label;
  private readonly settings: LightmapSettingsDialog;
  private job?: LightingJob;
  private preview?: LightingPreview;
  private readonly heading: Label;
  private readonly qualityLabel: Label;
  private readonly detail: Label;
  private readonly notice: Label;
  private readonly progress: ProgressBar;
  private readonly apply: Button;
  private readonly discard: Button;
  private readonly download: Button;

  constructor (engine: Engine) {
    super(engine);
    this.settings = new LightmapSettingsDialog(engine);
    this.previewStatus = label(engine, '', editorColors.accentBlue);
    this.previewStatus.visible = false;
    this.previewStatus.verticalAlignment = VerticalAlignment.Center;
    this.previewStatus.mouseFilter = MouseFilter.Pass;
    setTooltip(this.previewStatus, () => this.preview?.error ?? 'Lighting updates automatically. Only baked lighting is saved or exported.');
    this.visible = false;
    this.mouseFilter = MouseFilter.Stop;
    this.setAnchorMin(1, 1);
    this.setAnchorMax(1, 1);
    this.setOffsetMin(-392, -137);
    this.setOffsetMax(-16, -16);
    this.setThemeStyleBoxOverride('panel', editorBox(editorColors.panel, 14, 5, editorColors.hover));
    const body = append(this, column(engine, [], 7));

    const header = append(body, row(engine, [], 6));

    append(header, new EditorIconControl(engine, 'light'));
    this.heading = append(header, expand(label(engine, '', editorColors.foregroundHover), true, false));
    this.qualityLabel = append(header, label(engine, '', editorColors.foreground));
    this.detail = append(body, label(engine, ''));
    this.progress = append(body, new ProgressBar(engine));
    this.progress.showPercentage = false;
    this.progress.setCustomMinimumSize(0, 5);
    this.progress.setThemeStyleBoxOverride('background', editorBox(editorColors.input, 0, 2));
    this.progress.setThemeStyleBoxOverride('fill', editorBox(editorColors.primary, 0, 2));
    this.notice = append(body, label(engine, ''));
    const actions = append(body, row(engine, [], 8));

    this.download = append(actions, new Button(engine, 'Export JSON…'));
    this.download.on('pressed', () => editorCommands.execute('scene.export-baked'));
    setTooltip(this.download, 'Download this build without changing the open scene.');
    append(actions, expand(new Control(engine), true, false));
    this.apply = append(actions, new EditorPrimaryButton(engine, 'Apply Now'));
    this.apply.on('pressed', () => this.applyResult());
    setTooltip(this.apply, 'Apply the baked lighting to the scene. Save to keep the changes.');
    this.discard = append(actions, new Button(engine, 'Cancel'));
    this.discard.on('pressed', () => this.dismiss());
  }

  actions (): MenuAction[] {
    return [
      { label: 'Lighting', heading: true },
      { ...commandMenuItem('scene.build-lighting'), icon: 'light' },
      { label: 'Lighting Quality', children: this.settings.qualityActions(this) },
      { label: 'Lighting Data', children: [
        { label: 'Baked', checked: !this.preview, action: () => this.stopPreview() },
        { label: 'Preview', checked: !!this.preview, enabled: editorCommands.canExecute('scene.build-lighting'), action: () => this.startPreview() },
      ] },
      { label: 'Lightmap Settings…', icon: 'settings', enabled: !!sceneWorkspace.current, action: () => this.settings.open(this) },
      { label: '', separator: true },
      { ...commandMenuItem('scene.export-baked'), icon: 'export' },
    ];
  }

  private startPreview (): void {
    if (this.preview) {
      return;
    }
    const document = currentDocument();

    this.preview = { document, revision: document.bakeRevision, options: this.settings.previewOptions, scheduledAt: 0 };
    this.previewStatus.visible = true;
  }

  private stopPreview (): void {
    const preview = this.preview;

    if (!preview) {
      return;
    }
    preview.controller?.abort();
    preview.baker?.dispose();
    this.preview = undefined;
    this.previewStatus.visible = false;
    if (preview.document === sceneWorkspace.current) {
      preview.document.displayLighting();
    }
  }

  private updatePreview (preview: LightingPreview): void {
    if (preview.document !== sceneWorkspace.current) {
      this.stopPreview();
    } else if (previewNeedsUpdate(preview, this.settings.previewOptions)) {
      preview.controller?.abort();
      preview.controller = undefined;
      preview.revision = preview.document.bakeRevision;
      preview.options = this.settings.previewOptions;
      preview.scheduledAt = performance.now() + 500;
    } else if (preview.scheduledAt !== undefined && performance.now() >= preview.scheduledAt) {
      preview.scheduledAt = undefined;
      preview.error = undefined;
      preview.controller = new AbortController();
      void this.bakePreview(preview, preview.controller.signal);
    }
    this.previewStatus.text = preview.error ? 'Lighting preview unavailable' : preview.controller ? 'Updating lighting preview…' : 'Lighting preview';
  }

  private async bakePreview (preview: LightingPreview, signal: AbortSignal): Promise<void> {
    const { document } = preview;
    const current = () => !signal.aborted && document === sceneWorkspace.current && !previewNeedsUpdate(preview, this.settings.previewOptions);
    const display = (bake: LightingBake) => {
      if (current()) {
        document.displayLighting(bake);
      }
    };

    try {
      const { LightmapBaker } = await import('@galacean/effects-plugin-lightmap-baker');

      if (signal.aborted) {
        return;
      }
      preview.baker ??= new LightmapBaker();
      const result = await preview.baker.bake(document.composition, {
        ...preview.options, ...sceneBakeOptions(document), signal,
        onPreview: display,
      });

      display(result);
    } catch (error) {
      if (current()) {
        // A scene can temporarily have no receivers while editing. Retry on the next edit.
        document.displayLighting();
        preview.error = error instanceof Error ? error.message : String(error);
      }
    }
    if (!signal.aborted) {
      preview.controller = undefined;
    }
  }

  async build (): Promise<void> {
    const document = currentDocument();

    this.stopPreview();
    const job: LightingJob = { document, revision: document.bakeRevision, controller: new AbortController() };
    const { signal } = job.controller;
    const options = { ...this.settings.options, ...sceneBakeOptions(document) };

    this.job = job;
    this.heading.text = 'Building lighting';
    this.qualityLabel.text = this.settings.quality;
    this.detail.text = 'Preparing scene…';
    this.progress.visible = true;
    this.progress.ratio = 0;
    this.notice.visible = this.apply.visible = this.download.visible = false;
    this.discard.text = 'Cancel';
    this.visible = true;
    try {
      const { bakeLighting, BakePhase } = await import('@galacean/effects-plugin-lightmap-baker');
      const result = await bakeLighting(document.composition, {
        ...options, signal,
        onProgress: status => {
          if (signal.aborted) {
            return;
          }
          if (status.phase === BakePhase.Preparing) {
            this.detail.text = `Preparing UV2 · ${status.preparedMeshes} / ${status.totalMeshes} meshes`;

            return;
          }
          if (status.phase === BakePhase.BuildingBVH) {
            this.detail.text = `Building BVH…  ·  ${atlasLabel(status)}`;

            return;
          }
          const stage = status.phase === BakePhase.Indirect ? 'Indirect lighting' : `${status.bakedRays} / ${status.targetRays} rays`;

          this.progress.ratio = status.progress;
          this.detail.text = status.progress === 1 ? 'Finishing lightmap…'
            : `${Math.floor(status.progress * 100)}%  ·  ${stage}  ·  ${atlasLabel(status)}`;
        },
      });

      if (signal.aborted) {
        return;
      }
      job.result = result;
      this.heading.text = 'Lighting build completed';
      this.detail.text = `${result.meshes.length} ${result.meshes.length === 1 ? 'mesh' : 'meshes'}  ·  ${atlasLabel(result.status)}  ·  ${(result.status.elapsedMs / 1000).toFixed(1)} s`;
      this.progress.visible = false;
      this.notice.visible = this.apply.visible = this.download.visible = true;
      this.discard.text = 'Discard';
    } catch (error) {
      if (!signal.aborted) {
        this.dismiss();
        throw error;
      }
    }
  }

  private applyResult (): void {
    const job = this.job!;

    sceneWorkspace.flushEdits();
    job.document.commit(true);
    if (job.document.bakeRevision !== job.revision) {
      return;
    }
    job.document.applyLighting(job.result!);
    this.dismiss();
  }

  get canExport (): boolean {
    if (this.job) {
      return !!this.job.result && this.job.document.bakeRevision === this.job.revision;
    }

    const document = sceneWorkspace.current;

    return !!document?.hasBakedLighting || !!document?.scene.textures?.some(texture => 'faceSize' in texture);
  }

  async exportScene (): Promise<void> {
    const document = currentDocument();

    if (this.job && this.job.revision !== document.bakeRevision) {
      return;
    }
    document.validate();
    const scene = document.snapshot(this.job?.result).scene;
    const name = document.name.replace(/[/\\:*?"<>|]/g, '_');
    const bins: spec.BinaryFile[] = [];

    // Bundle geometry and environment binaries alongside the embedded lightmap.
    for (const bin of scene.bins ?? []) {
      const url = bin.url.startsWith('data:') ? bin.url : await blobDataURL(await loadBlob(bin.url));

      bins.push({ ...bin, url });
    }

    downloadBlob(new Blob([JSON.stringify({ ...scene, bins })], { type: 'application/json' }), name + '.json');
  }

  private dismiss (): void {
    this.job?.controller.abort();
    this.job = undefined;
    this.visible = false;
  }

  override update (delta: number): void {
    if (this.preview) {
      this.updatePreview(this.preview);
    }
    if (this.job && this.job.document !== sceneWorkspace.current) {
      this.dismiss();
    }
    if (this.job?.result) {
      const { document, revision } = this.job;

      this.apply.disabled = sceneWorkspace.busy || !document.composition.getPaused() || document.bakeRevision !== revision;
      this.download.disabled = !this.canExport;
      this.notice.text = document.bakeRevision === revision ? 'Apply the lighting, then save the scene to keep it.' : 'Scene changed. Discard this build and rebuild lighting.';
    }
    super.update(delta);
  }

  override dispose (): void {
    this.stopPreview();
    this.dismiss();
    this.settings.dispose();
    super.dispose();
  }
}
