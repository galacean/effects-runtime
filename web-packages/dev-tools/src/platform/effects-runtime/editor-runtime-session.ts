import { Engine, Player, RenderingDevice } from '@galacean/effects';
import type { EditorAssetDatabase } from './asset-database';
import { EditorRenderingDevice } from './editor-rendering-device';
import { FileSystemAssetDatabase } from './file-system-asset-database';

export class EditorRuntimeSession {
  static player: Player;
  static assetDatabase?: EditorAssetDatabase;
  static device: EditorRenderingDevice;

  private static surface: HTMLCanvasElement;
  private static _previewEngine?: Engine;
  private static lastTime = 0;

  // Each engine has its own scene list and object registry, sharing only the WebGL context.
  private static onSurface<T> (canvas: HTMLCanvasElement, create: () => T): T {
    const createDevice = RenderingDevice.create;

    RenderingDevice.create = engine => engine.canvas === canvas ? EditorRenderingDevice.forSurface(engine, this.surface) : createDevice(engine);
    try {
      return create();
    } finally {
      RenderingDevice.create = createDevice;
    }
  }

  static get previewEngine (): Engine {
    if (!this._previewEngine) {
      const canvas = document.createElement('canvas');

      this._previewEngine = this.onSurface(canvas, () => Engine.create(canvas, {
        name: 'AssetPreview', env: 'editor', interactive: false, manualRender: true, ownsCanvas: false, doNotHandleContextLost: false,
      }));
    }

    return this._previewEngine;
  }

  static disposePreviewEngine (): void {
    this._previewEngine?.dispose();
    this._previewEngine = undefined;
  }

  static initialize (container: HTMLElement | null, surface: HTMLCanvasElement, createDatabase?: (engine: Engine) => EditorAssetDatabase): void {
    if (!container) { throw new Error('The scene viewport container is missing.'); }
    const canvas = document.createElement('canvas');

    canvas.style.visibility = 'hidden'; canvas.style.pointerEvents = 'none'; container.appendChild(canvas);
    this.surface = surface;
    this.player = this.onSurface(canvas, () => new Player({ canvas, interactive: true, env: 'editor', manualRender: true, doNotHandleContextLost: false }));
    this.device = this.player.engine.displayServer.renderingDevice as EditorRenderingDevice;
    this.player.engine.renderingServer.targetTexture = this.device.prepareSceneTarget();
    this.player.engine.inputServer.bindListeners(null);
    this.assetDatabase = createDatabase?.(this.player.engine) ?? new FileSystemAssetDatabase(this.player.engine);
    this.player.engine.assetServer.database = this.assetDatabase;
  }

  static render (time: number): void {
    const delta = this.lastTime ? Math.max(0, time - this.lastTime) : 0;

    this.lastTime = time;
    if (this.device.contextWasLost || this.device.gl.isContextLost()) { return; }
    this.device.prepareFrame();
    this.player.engine.renderingServer.targetTexture = this.device.prepareSceneTarget();
    this.player.tick(delta); this.device.resolveFramebuffer();
  }

  static resetClock (): void { this.lastTime = 0; }
}
