import type { Engine, Scene, VFXItem } from '@galacean/effects';
import { AssetManager, Camera, SceneLoader, math, spec } from '@galacean/effects';
import { AnimationComponent, MeshComponent, PSceneManager } from '@galacean/effects-plugin-model';
import { EditorRuntimeSession } from '../../../platform/effects-runtime/editor-runtime-session';
import { assetLibrary } from '../asset-library';
import type { AssetEntry, AssetModel } from '../model/asset-types';
import { AssetPreviewRenderer } from './asset-preview-renderer';
import type { MaterialPreviewRequest } from './material-preview';
import { defaultMaterialPreview, frameMaterialPreview, type MaterialPreviewSettings } from './material-preview-settings';
import { texturePreviewCache } from './texture-preview-cache';

export interface ModelPlayback {
  clip: number,
  time: number,
}

export class ModelPreviewRenderer extends AssetPreviewRenderer {
  model?: AssetModel;
  statistics = '';
  private scene?: Scene;
  private root?: VFXItem;
  private meshes: MeshComponent[] = [];
  private player?: AnimationComponent;
  private readonly manager: PSceneManager;
  private loadedError?: string;

  constructor (engine: Engine, width: number, height: number, entry: AssetEntry, protected readonly view: MaterialPreviewSettings,
    private readonly playback?: ModelPlayback) {
    super(engine, width, height);
    this.manager = new PSceneManager(engine);
    this.manager.maxLightCount = 0;
    void this.load(entry);
  }

  private async load (entry: AssetEntry): Promise<void> {
    try {
      const model = await assetLibrary.model(entry);
      const scene = await AssetManager.loadScene(model.scene, { env: 'editor' });

      if (this.disposed) {
        return;
      }
      this.model = model;
      this.scene = scene;
    } catch (error) {
      this.loadedError = error instanceof Error ? error.message : String(error);
    }
    texturePreviewCache.invalidate(this);
  }

  private build (model: AssetModel, scene: Scene): void {
    const root = this.root = SceneLoader.instantiateItem(scene.jsonScene.items[0], this.engine, undefined, scene);
    const box = new math.Box3(math.Vector3.fromArray(model.bounds.min), math.Vector3.fromArray(model.bounds.max));
    const center = box.getCenter(new math.Vector3());
    const scale = 1 / box.getBoundingSphere(new math.Sphere()).radius;

    root.transform.setPosition(-center.x * scale, -center.y * scale, -center.z * scale);
    root.transform.setScale(...root.transform.scale.clone().multiply(scale).toArray());
    // Keep preview objects out of the document serializer and runtime asset picker.
    for (const asset of root.sceneAssets ?? []) {
      asset.unregisterObject();
    }
    for (const item of [root, ...root.getDescendants()]) {
      item.unregisterObject();
      for (const component of item.components) {
        if (component instanceof MeshComponent) {
          component.initialize();
          component.bindScene(this.manager);
          this.meshes.push(component);
        } else if (component instanceof AnimationComponent) {
          this.player = component;
          for (const clip of component.clips) {
            clip.unregisterObject();
          }
        }
        component.unregisterObject();
      }
    }
    let vertices = 0, triangles = 0;

    for (const geometry of model.scene.geometries) {
      vertices += geometry.vertexData.vertexCount;
      for (const part of geometry.subMeshes) {
        triangles += Math.floor((part.indexCount ?? part.vertexCount) / 3);
      }
    }
    this.statistics = triangles.toLocaleString() + (triangles === 1 ? ' triangle' : ' triangles') + '  |  ' + vertices.toLocaleString() + ' vertices';
    this.manager.tick(0, new Camera('Model Preview'));
    const { lighting } = this.manager.sceneStates;

    // Without a main light, mainColor references the shared Vector3.ZERO.
    lighting.mainColor = new math.Vector3(1.5, 1.5, 1.5);
    lighting.ambientColor.set(.25, .25, .25);
  }

  get duration (): number {
    return this.player?.clips[this.playback?.clip ?? 0]?.duration ?? 0;
  }

  private sample (player: AnimationComponent, time: number): void {
    const clip = this.playback?.clip ?? 0;

    if (player.animation !== clip) {
      // A new clip may not animate every node the previous clip touched.
      for (const item of player.item.getDescendants()) {
        item.transform.fromData(item.definition.transform);
      }
      player.animation = clip;
    }
    player.elapsedTime = this.playback?.time ?? time;
    player.onUpdate(0);
  }

  protected override draw (time: number, position: math.Vector3, light: math.Vector3): void {
    if (!this.scene || !this.model) {
      this.error = this.loadedError;

      return;
    }
    if (!this.root) {
      this.build(this.model, this.scene);
    }
    const states = this.manager.sceneStates;

    states.cameraPosition = position;
    states.lighting.mainDirection = light;
    if (this.player) {
      this.sample(this.player, time);
    }
    for (const mesh of this.meshes) {
      mesh.onUpdate();
      mesh.onLateUpdate();
      for (const material of mesh.materials) {
        if (material.shader.shaderData.id === spec.BuiltinObjectGUID.PBRShader) {
          if (this.view.lit) {
            material.disableMacro('MATERIAL_UNLIT');
          } else {
            material.enableMacro('MATERIAL_UNLIT');
          }
        }
      }
      mesh.render(this.renderer);
    }
  }

  protected override release (): void {
    this.root?.dispose();
    this.manager.dispose();
    this.scene?.dispose();
  }
}

export function modelPreview (owner: object, entry: AssetEntry, request: MaterialPreviewRequest, playback?: ModelPlayback): ModelPreviewRenderer {
  const engine = EditorRuntimeSession.player.engine;
  const width = request.width ?? 128;
  const height = request.height ?? 128;
  const key = entry.id + ':' + entry.updatedAt;
  const version = JSON.stringify([request.view, width, height, playback?.clip, request.realtime ? undefined : playback?.time]);
  const preview = texturePreviewCache.render(owner, key, version, () => {
    const view = request.view ?? defaultMaterialPreview();

    frameMaterialPreview(view);

    return new ModelPreviewRenderer(engine, width, height, entry, view, playback);
  }, request) as ModelPreviewRenderer;

  preview.resize(width, height);

  return preview;
}
