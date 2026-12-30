import type { Engine } from './engine';
import { Composition } from './composition';
import { PLAYER_OPTIONS_ENV_EDITOR } from './constants';
import type { SceneLoadOptions } from './scene';
import { Scene } from './scene';
import { addItem, removeItem, logger } from './utils';
import { EngineServer } from './engine-server';
import { effectsClass } from './decorators';

/** Schedules and unloads the compositions owned by an engine. */
@effectsClass('SceneServer')
export class SceneServer extends EngineServer {
  private disposed = false;
  private readonly _compositions: Composition[] = [];
  private readonly _activeCompositions: Composition[] = [];

  constructor (engine: Engine) {
    super(engine, 200);
  }

  private readonly resizeCameras = (): void => {
    const { width, height } = this.engine.canvas;

    for (const composition of this.compositions) {
      composition.camera.aspect = width / height;
    }
  };

  override onInit (): void {
    this.engine.on('resize', this.resizeCameras);
  }

  get compositions (): Composition[] {
    return this._compositions.sort((a, b) => a.getIndex() - b.getIndex());
  }

  /** 已激活的合成，暂停后仍参与更新和渲染。 */
  get activeCompositions (): readonly Composition[] {
    return this._activeCompositions.sort((a, b) => a.getIndex() - b.getIndex());
  }

  addComposition (composition: Composition) {
    if (this.engine.disposed) {
      return;
    }
    addItem(this._compositions, composition);
  }

  /** @internal */
  activateComposition (composition: Composition) {
    addItem(this._activeCompositions, composition);
  }

  removeComposition (composition: Composition) {
    removeItem(this._compositions, composition);
    removeItem(this._activeCompositions, composition);
  }

  /** Resolve source options and apply the options supplied for this composition. */
  assembleSceneLoadOptions (url: Scene.LoadType, options: SceneLoadOptions = {}) {
    let source: Scene.LoadType = url;

    if (Scene.isURL(url)) {
      source = url.url;
      options = { ...options, ...url.options };
    }

    return { source, options: source instanceof Scene ? { ...source.options, ...options } : options };
  }

  async loadScene (scene: Scene.LoadType, options: SceneLoadOptions = {}): Promise<Composition> {
    const { engine } = this;
    const last = performance.now();
    const asyncShaderCompile = engine.displayServer.renderingDevice.gpuCapability?.detail?.asyncShaderCompile;
    const compositionIndex = this.compositions.length;

    const { source, options: sceneOptions } = this.assembleSceneLoadOptions(scene, options);
    const assetManager = engine.assetServer.createAssetManager(sceneOptions);

    const loadedScene = await assetManager.loadScene(source, engine.renderer);
    const composition = this.createComposition(loadedScene, sceneOptions);

    composition.setIndex(compositionIndex);
    const compileStart = performance.now();

    await new Promise(resolve => {
      engine.displayServer.renderingDevice.getShaderLibrary()?.compileAllShaders(() => resolve(null));
    });

    const compileTime = performance.now() - compileStart;

    engine.ticker?.start();

    const compositionName = composition.name;
    const firstFrameTime = performance.now() - last;

    composition.statistic.compileTime = compileTime;
    composition.statistic.firstFrameTime = firstFrameTime;
    logger.info(`First frame [${compositionName}]: ${firstFrameTime.toFixed(4)}ms.`);
    logger.info(`Shader ${asyncShaderCompile ? 'async' : 'sync'} compile [${compositionName}]: ${compileTime.toFixed(4)}ms.`);

    return composition;
  }

  private createComposition (scene: Scene, options: SceneLoadOptions = {}): Composition {
    const { engine } = this;
    const composition = new Composition(engine, {
      ...options,
    }, scene);

    // TODO 目前编辑器会每帧调用 loadScene, 在这编译会导致闪帧，待编辑器渲染逻辑优化后移除。
    if (engine.env !== PLAYER_OPTIONS_ENV_EDITOR) {
      engine.assetServer.createShaderVariant();
    }

    return composition;
  }

  override onUpdate (deltaTime: number): void {
    for (const composition of this.activeCompositions) {
      composition.sceneTicking.update.tick(deltaTime);
    }
  }

  override onLateUpdate (deltaTime: number): void {
    for (const composition of this.activeCompositions) {
      composition.sceneTicking.lateUpdate.tick(deltaTime);
    }
  }

  override onFixedUpdate (deltaTime: number): void {
    for (const composition of this.activeCompositions) {
      composition.sceneTicking.fixedUpdate.tick(deltaTime);
    }
  }

  override onLateFixedUpdate (deltaTime: number): void {
    for (const composition of this.activeCompositions) {
      composition.sceneTicking.lateFixedUpdate.tick(deltaTime);
    }
  }

  override onBeforeExit (): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.engine.off('resize', this.resizeCameras);
    for (const composition of this.compositions.slice()) {
      composition.dispose();
    }
    this.compositions.length = 0;
  }
}
