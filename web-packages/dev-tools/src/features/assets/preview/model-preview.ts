import type { Composition, GPUFramebuffer, Scene, VFXItem } from '@galacean/effects';
import { AssetManager, Material, Texture, math, spec } from '@galacean/effects';
import { AnimationComponent, LightComponent } from '@galacean/effects-plugin-model';
import { EditorRuntimeSession } from '../../../platform/effects-runtime/editor-runtime-session';
import { assetLibrary } from '../asset-library';
import type { AssetEntry, AssetModel } from '../model/asset-types';
import { AssetPreviewRenderer } from './asset-preview-renderer';
import type { MaterialPreviewRequest } from './material-preview';
import { defaultMaterialPreview, frameMaterialPreview, type MaterialPreviewSettings } from './material-preview-settings';
import { PreviewScene } from './preview-scene';
import { texturePreviewCache } from './texture-preview-cache';

export interface ModelPlayback {
  clip: number,
  time: number,
}

/** Apply the requested pose and shading before each view renders into its own target. */
class ModelPreviewInstance {
  readonly root: VFXItem;
  readonly resourceBytes: number = 0;
  private player?: AnimationComponent;
  private clip = 0;
  private lit = true;
  private readonly materials: Material[] = [];

  constructor (composition: Composition, scene: Scene, bounds: AssetModel['bounds']) {
    const root = scene.instantiate(composition);
    const box = new math.Box3(math.Vector3.fromArray(bounds.min), math.Vector3.fromArray(bounds.max));
    const { center, radius } = box.getBoundingSphere(new math.Sphere());
    const scale = 1 / radius;

    this.root = root;
    root.transform.setPosition(-center.x * scale, -center.y * scale, -center.z * scale);
    root.transform.setScale(scale, scale, scale);
    for (const item of root.getDescendants()) {
      for (const component of item.components) {
        if (component instanceof LightComponent) {
          // Asset previews use the same studio lights regardless of the imported light rig.
          component.enabled = false;
        } else if (component instanceof AnimationComponent) {
          this.player = component;
          // Sample the requested pose before child renderers cache their world matrices.
          component.animation = -1;
        }
      }
    }
    // Imported geometry uses base64 buffers. Count the decoded bytes and base-level RGBA textures.
    for (const geometry of scene.jsonScene.geometries) {
      if (geometry.buffer) {
        this.resourceBytes += geometry.buffer.length * 3 / 4;
      }
    }
    for (const asset of root.sceneAssets ?? []) {
      if (asset instanceof Texture) {
        this.resourceBytes += asset.width * asset.height * 4;
      } else if (asset instanceof Material && asset.shader.shaderData.id === spec.BuiltinObjectGUID.PBRShader && !asset.isMacroEnabled('MATERIAL_UNLIT')) {
        this.materials.push(asset);
      }
    }
    root.setParent(composition.sceneRoot);
  }

  update (view: MaterialPreviewSettings, clip: number, time: number): void {
    const player = this.player;

    if (player?.isActiveAndEnabled) {
      if (this.clip !== clip) {
        // A new clip may not animate every node the previous clip touched.
        for (const item of player.item.getDescendants()) {
          item.transform.fromData(item.definition.transform);
        }
        this.clip = clip;
      }
      player.clips[clip].sampleAnimation(player.item, time);
    }
    if (this.lit !== view.lit) {
      this.lit = view.lit;
      for (const material of this.materials) {
        if (this.lit) {
          material.disableMacro('MATERIAL_UNLIT');
        } else {
          material.enableMacro('MATERIAL_UNLIT');
        }
      }
    }
  }
}

/** One prepared model per project asset version, shared by its thumbnail and editor. */
class ModelPreviewAsset {
  readonly views = new Set<ModelPreviewRenderer>();
  model?: AssetModel;
  statistics = '';
  error?: string;
  animated = false;
  private source?: Scene;
  private loadRequest?: Promise<void>;
  private scene?: PreviewScene;
  private instance?: ModelPreviewInstance;

  constructor (readonly key: string, readonly entry: AssetEntry) {}

  get realtimeThumbnail (): boolean {
    return this.animated && assetLibrary.preferences.realtimeThumbnails;
  }

  private get inEditor (): boolean {
    for (const view of this.views) {
      if (view.playback) {
        return true;
      }
    }

    return false;
  }

  request (): void {
    this.loadRequest ??= this.load();
  }

  private async load (): Promise<void> {
    try {
      const model = await assetLibrary.model(this.entry);

      if (!this.views.size) {
        return;
      }
      const scene = await AssetManager.loadScene(model.scene, { env: 'editor', autoplay: false });

      if (!this.views.size) {
        scene.dispose();

        return;
      }
      this.model = model;
      this.source = scene;
      this.animated = !!model.scene.animations[0]?.duration;
      let vertices = 0, triangles = 0;

      for (const geometry of model.scene.geometries) {
        vertices += geometry.vertexData.vertexCount;
        for (const part of geometry.subMeshes) {
          triangles += Math.floor((part.indexCount ?? part.vertexCount) / 3);
        }
      }
      this.statistics = triangles.toLocaleString() + (triangles === 1 ? ' triangle' : ' triangles') + '  |  ' + vertices.toLocaleString() + ' vertices';
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error);
    }
    for (const view of this.views) {
      if (!view.hasStaticThumbnail) {
        texturePreviewCache.invalidate(view);
      }
    }
  }

  draw (target: GPUFramebuffer, view: MaterialPreviewSettings, clip: number, time: number): void {
    const editor = this.inEditor;

    if (editor || this.realtimeThumbnail) {
      this.scene ??= new PreviewScene(EditorRuntimeSession.previewEngine);
    }
    const scene = this.scene ?? modelPreviews.staticScene;

    try {
      scene.render(target, view, composition => {
        this.instance ??= new ModelPreviewInstance(composition, this.source!, this.model!.bounds);
        this.instance.update(view, clip, time);
      });
    } finally {
      // A failed draw must not leave its model attached to the shared thumbnail scene.
      if (!editor) {
        this.cacheThumbnail();
      }
    }
  }

  cacheThumbnail (): void {
    if (!this.instance) {
      return;
    }
    if (this.realtimeThumbnail) {
      modelPreviews.retain(this, this.instance.resourceBytes);
    } else {
      this.release();
    }
  }

  release (): void {
    this.instance?.root.dispose();
    this.instance = undefined;
    this.scene?.dispose();
    this.scene = undefined;
    this.source?.dispose();
    this.source = undefined;
    this.model = undefined;
    this.loadRequest = undefined;
  }
}

class ModelPreviews {
  private readonly assets = new Map<string, ModelPreviewAsset>();
  private readonly recent = new Map<ModelPreviewAsset, number>();
  private readonly maxInstances = 8;
  private readonly maxResourceBytes = 64 * 1024 * 1024;
  private _staticScene?: PreviewScene;

  get staticScene (): PreviewScene {
    return this._staticScene ??= new PreviewScene(EditorRuntimeSession.previewEngine);
  }

  get (owner: object, entry: AssetEntry, request: MaterialPreviewRequest, playback?: ModelPlayback): ModelPreviewRenderer {
    const width = request.width ?? 128;
    const height = request.height ?? 128;
    const key = entry.projectId + ':' + entry.id + ':' + entry.updatedAt;
    const version = JSON.stringify([request.view, width, height, playback?.clip, request.realtime ? undefined : playback?.time]);
    const preview = texturePreviewCache.render(owner, key, version, () => {
      const view = request.view ?? defaultMaterialPreview();
      let asset = this.assets.get(key);

      if (!asset) {
        asset = new ModelPreviewAsset(key, entry);
        this.assets.set(key, asset);
      }
      if (playback) {
        this.recent.delete(asset);
      }
      frameMaterialPreview(view);

      return new ModelPreviewRenderer(asset, width, height, view, playback);
    }, request) as ModelPreviewRenderer;

    preview.resize(width, height);
    if (!assetLibrary.preferences.realtimeThumbnails && this.recent.delete(preview.asset)) {
      preview.asset.release();
    }

    return preview;
  }

  // Only thumbnail resources count towards the budget. An open editor pins its model.
  retain (asset: ModelPreviewAsset, size: number): void {
    const cached = this.recent.delete(asset);

    this.recent.set(asset, size);
    if (cached) {
      return;
    }
    let bytes = 0;

    for (const value of this.recent.values()) {
      bytes += value;
    }
    for (const [oldest, cost] of this.recent) {
      if (oldest === asset || this.recent.size <= this.maxInstances && bytes <= this.maxResourceBytes) {
        break;
      }
      this.recent.delete(oldest);
      bytes -= cost;
      oldest.release();
    }
  }

  remove (view: ModelPreviewRenderer): void {
    const { asset } = view;

    asset.views.delete(view);
    if (asset.views.size === 0) {
      this.recent.delete(asset);
      this.assets.delete(asset.key);
      asset.release();
      if (this.assets.size === 0) {
        this._staticScene?.dispose();
        this._staticScene = undefined;
      }
    } else if (view.playback) {
      asset.cacheThumbnail();
    }
  }
}

export const modelPreviews = new ModelPreviews();

export class ModelPreviewRenderer extends AssetPreviewRenderer {
  private revision = assetLibrary.revision;

  constructor (readonly asset: ModelPreviewAsset, width: number, height: number,
    private readonly view: MaterialPreviewSettings, readonly playback?: ModelPlayback) {
    super(EditorRuntimeSession.previewEngine, width, height);
    asset.views.add(this);
  }

  get model (): AssetModel | undefined {
    return this.asset.model;
  }

  get statistics (): string {
    return this.asset.statistics;
  }

  get hasStaticThumbnail (): boolean {
    return this.ready && !this.playback && !this.asset.animated;
  }

  get duration (): number {
    return this.model?.scene.animations[this.playback?.clip ?? 0]?.duration ?? 0;
  }

  get supportsRealtime (): boolean {
    return this.playback ? this.duration > 0 : this.asset.realtimeThumbnail;
  }

  isStale (): boolean {
    if (this.revision === assetLibrary.revision) {
      return false;
    }
    this.revision = assetLibrary.revision;
    const { entry } = this.asset;
    const current = assetLibrary.entry(entry.id);

    return current?.updatedAt !== entry.updatedAt || current.projectId !== entry.projectId;
  }

  override render (time: number): void {
    if (!this.model) {
      // Keep displaying the previous thumbnail while an evicted model reloads.
      this.asset.request();
      this.error = this.asset.error;

      return;
    }
    super.render(time);
  }

  protected override draw (time: number): void {
    this.asset.draw(this.target, this.view, this.playback?.clip ?? 0, this.playback?.time ?? time);
  }

  protected override release (): void {
    modelPreviews.remove(this);
  }
}
