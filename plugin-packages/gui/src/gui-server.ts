import { EngineServer, effectsClass } from '@galacean/effects';
import type { Engine, InputEvent } from '@galacean/effects';
import { WindowRootControl } from './core/roots';
import { GUIRendererFeature } from './gui-renderer-feature';

/** Engine-level owner for the GUI window root and its runtime subscriptions. */
@effectsClass('GUIServer')
export class GUIServer extends EngineServer {
  windowRoot: WindowRootControl;
  private disposed = false;
  private rendererFeature: GUIRendererFeature;

  constructor (engine: Engine) {
    // Update after scenes. Scene canvases detach during onBeforeExit.
    super(engine, 300);
  }

  override onLateUpdate (deltaTime: number): void {
    this.windowRoot.update(deltaTime);
  }

  private readonly resizeWindowRoot = (): void => {
    const rect = this.engine.canvas.getBoundingClientRect();
    const width = rect.width || this.engine.canvas.width;
    const height = rect.height || this.engine.canvas.height;

    this.windowRoot.resize(width, height);
  };

  private readonly pushInput = (event: InputEvent): void => {
    if (!event.isAccepted()) {
      this.windowRoot.pushInput(event);
    }
  };

  override onInit (): void {
    const { engine } = this;

    this.windowRoot = new WindowRootControl(engine);
    this.rendererFeature = new GUIRendererFeature(this.windowRoot);
    engine.renderer.addRendererFeature(this.rendererFeature);
    engine.on('resize', this.resizeWindowRoot);
    engine.inputServer.on('input', this.pushInput);
    this.resizeWindowRoot();
  }

  override onDispose (): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.rendererFeature.active = false;
    this.engine.off('resize', this.resizeWindowRoot);
    this.engine.inputServer.off('input', this.pushInput);
    this.windowRoot.dispose();
  }
}
