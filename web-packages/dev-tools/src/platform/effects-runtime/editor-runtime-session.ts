import type { Engine } from '@galacean/effects';
import { Player, RenderingDevice } from '@galacean/effects';
import type { EditorAssetDatabase } from './asset-database';
import { EditorRenderingDevice } from './editor-rendering-device';
import { FileSystemAssetDatabase } from './file-system-asset-database';

export class EditorRuntimeSession {
  static player: Player;
  static assetDatabase?: EditorAssetDatabase;
  static device: EditorRenderingDevice;

  private static lastTime = 0;

  static initialize (container: HTMLElement | null, surface: HTMLCanvasElement, createDatabase?: (engine: Engine) => EditorAssetDatabase): void {
    if (!container) { throw new Error('The scene viewport container is missing.'); }
    const canvas = document.createElement('canvas');

    canvas.style.visibility = 'hidden'; canvas.style.pointerEvents = 'none'; container.appendChild(canvas);
    const createDevice = RenderingDevice.create;

    RenderingDevice.create = engine => engine.canvas === canvas ? EditorRenderingDevice.forSurface(engine, surface) : createDevice(engine);
    try {
      this.player = new Player({ canvas, interactive: true, env: 'editor', manualRender: true, doNotHandleContextLost: false });
    } finally { RenderingDevice.create = createDevice; }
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
