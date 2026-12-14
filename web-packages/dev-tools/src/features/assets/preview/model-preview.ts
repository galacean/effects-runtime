import type { Composition, GPUFramebuffer, Scene, VFXItem } from '@galacean/effects';
import { AssetManager, Material, math, spec } from '@galacean/effects';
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

/** One live hierarchy per editor or thumbnail collection. Cached images keep their own targets. */
export class ModelPreviews {
  private preview?: PreviewScene;
  private root?: VFXItem;
  private player?: AnimationComponent;
  private clip = 0;
  private lit = true;
  private readonly materials: Material[] = [];

  get (entry: AssetEntry, request: MaterialPreviewRequest, playback?: ModelPlayback): ModelPreviewRenderer {
    const width = request.width ?? 128;
    const height = request.height ?? 128;
    const key = entry.id + ':' + entry.updatedAt;
    const version = JSON.stringify([request.view, width, height, playback?.clip, request.realtime ? undefined : playback?.time]);
    const preview = texturePreviewCache.render(this, key, version, () => {
      const view = request.view ?? defaultMaterialPreview();

      frameMaterialPreview(view);

      return new ModelPreviewRenderer(this, width, height, entry, view, playback);
    }, request) as ModelPreviewRenderer;

    preview.resize(width, height);

    return preview;
  }

  private mount (composition: Composition, scene: Scene, bounds: AssetModel['bounds']): void {
    this.unmount();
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
          this.clip = 0;
        }
      }
    }
    this.lit = true;
    for (const asset of root.sceneAssets ?? []) {
      if (asset instanceof Material && asset.shader.shaderData.id === spec.BuiltinObjectGUID.PBRShader && !asset.isMacroEnabled('MATERIAL_UNLIT')) {
        this.materials.push(asset);
      }
    }
    root.setParent(composition.sceneRoot);
  }

  draw (scene: Scene, bounds: AssetModel['bounds'], target: GPUFramebuffer, view: MaterialPreviewSettings, clip: number, time: number): void {
    this.preview ??= new PreviewScene(EditorRuntimeSession.previewEngine);
    this.preview.render(target, view, composition => {
      if (this.root?.sourceScene !== scene) {
        this.mount(composition, scene, bounds);
      }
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
    });
  }

  unmount (scene?: Scene): void {
    if (scene && this.root?.sourceScene !== scene) {
      return;
    }
    this.root?.dispose();
    this.root = undefined;
    this.player = undefined;
    this.materials.length = 0;
  }

  clear (): void {
    texturePreviewCache.clear(this);
    this.preview?.dispose();
    this.preview = undefined;
  }
}

export class ModelPreviewRenderer extends AssetPreviewRenderer {
  model?: AssetModel;
  statistics = '';
  private scene?: Scene;
  private loadedError?: string;

  constructor (private readonly previews: ModelPreviews, width: number, height: number, entry: AssetEntry,
    private readonly view: MaterialPreviewSettings, private readonly playback?: ModelPlayback) {
    super(EditorRuntimeSession.previewEngine, width, height);
    void this.load(entry);
  }

  private async load (entry: AssetEntry): Promise<void> {
    try {
      const model = await assetLibrary.model(entry);

      if (this.disposed) {
        return;
      }
      const scene = await AssetManager.loadScene(model.scene, { env: 'editor', autoplay: false });

      if (this.disposed) {
        scene.dispose();

        return;
      }
      this.model = model;
      this.scene = scene;
      let vertices = 0, triangles = 0;

      for (const geometry of model.scene.geometries) {
        vertices += geometry.vertexData.vertexCount;
        for (const part of geometry.subMeshes) {
          triangles += Math.floor((part.indexCount ?? part.vertexCount) / 3);
        }
      }
      this.statistics = triangles.toLocaleString() + (triangles === 1 ? ' triangle' : ' triangles') + '  |  ' + vertices.toLocaleString() + ' vertices';
    } catch (error) {
      this.loadedError = error instanceof Error ? error.message : String(error);
    }
    texturePreviewCache.invalidate(this);
  }

  get duration (): number {
    return this.model?.scene.animations[this.playback?.clip ?? 0]?.duration ?? 0;
  }

  protected override draw (time: number): void {
    if (!this.scene || !this.model) {
      this.error = this.loadedError;

      return;
    }
    this.previews.draw(this.scene, this.model.bounds, this.target, this.view, this.playback?.clip ?? 0, this.playback?.time ?? time);
  }

  protected override release (): void {
    if (this.scene) {
      this.previews.unmount(this.scene);
      this.scene.dispose();
    }
  }
}
