import type {
  InputServer, SceneLoadOptions, Composition, MessageItem, Scene, AssetServer, AssetManager,
} from '@galacean/effects-core';
import { Engine, isWebGL2, assertExist, isArray, logger } from '@galacean/effects-core';
import * as THREE from 'three';
import { ThreeComposition } from './three-composition';
import { disposeThreeGeometries } from './three-geometry';
import type { RenderingDeviceThree } from './rendering-device-three';

export type ThreeDisplayObjectOptions = {
  width: number,
  height: number,
  event?: InputServer,
  camera?: THREE.Camera,
};

/**
 *
 * @example
 * ``` ts
 * const renderer = new THREE.WebGLRenderer({...});
 * const scene = new THREE.Scene();
 * const { width, height } = renderer.domElement.getBoundingClientRect();
 * const displayObject = new ThreeDisplayObject(renderer.getContext(), { width, height });
 *
 * await displayObject.loadScene(json);
 * scene.add(displayObject);
 * ```
 */
export class ThreeDisplayObject extends THREE.Group {
  compositions: ThreeComposition[] = [];
  camera?: THREE.Camera;
  engine: Engine;
  assetManager: AssetManager;
  env = '';

  readonly width: number;
  readonly height: number;

  get renderer () {
    return this.engine.renderer;
  }

  private baseCompositionIndex = 0;
  private assetServer: AssetServer;

  /**
   * @param context
   */
  constructor (
    context: WebGLRenderingContext | WebGL2RenderingContext,
    options: ThreeDisplayObjectOptions,
  ) {
    super();

    const { width, height, camera } = options;

    this.engine = new Engine(context.canvas as HTMLCanvasElement, {
      glType: isWebGL2(context) ? 'webgl2' : 'webgl',
      ownsCanvas: false,
      manualRender: true,
    });
    const device = this.engine.displayServer.renderingDevice as RenderingDeviceThree;

    device.setContext(context);
    device.threeGroup = this;
    device.threeCamera = camera;
    this.assetServer = this.engine.assetServer;
    this.width = width;
    this.height = height;
    this.camera = camera;
  }
  /**
   * 获取当前播放合成，如果是多个合成同时播放，返回第一个合成
   */
  get currentComposition () {
    return this.compositions[0];
  }

  /**
   * 加载动画资源
   * @param scene - 一个或一组 URL 或者通过 URL 请求的 JSONObject 或者 Scene 对象
   * @param options - 加载可选参数
   * @returns
   */
  async loadScene (scene: Scene.LoadType, options?: SceneLoadOptions): Promise<Composition>;
  async loadScene (scene: Scene.LoadType[], options?: SceneLoadOptions): Promise<Composition[]>;
  async loadScene (
    scene: Scene.LoadType | Scene.LoadType[],
    options?: SceneLoadOptions,
  ): Promise<Composition | Composition[]> {
    assertExist(this.renderer, 'Renderer is not exist, maybe the Player has been disabled or in gl \'debug-disable\' mode.');

    const last = performance.now();
    const scenes: Scene.LoadType[] = [];
    const compositions: Composition[] = [];
    const autoplayFlags: boolean[] = [];
    const autoplay = options?.autoplay ?? true;
    const baseOrder = this.baseCompositionIndex;

    if (isArray(scene)) {
      scenes.push(...scene);
    } else {
      scenes.push(scene);
    }

    await Promise.all(
      scenes.map(async (url, index) => {
        const { source, options: opts } = this.engine.sceneServer.assembleSceneLoadOptions(url, { autoplay, ...options });
        const assetManager = this.assetServer.createAssetManager(opts);

        const scene = await assetManager.loadScene(source, this.renderer);
        const composition = this.createComposition(scene, opts);

        autoplayFlags[index] = opts.autoplay ?? true;
        this.baseCompositionIndex += 1;
        composition.setIndex(baseOrder + index);
        compositions[index] = composition;
      }),
    );

    for (let i = 0; i < compositions.length; i++) {
      if (autoplayFlags[i]) {
        compositions[i].play();
      } else {
        compositions[i].pause();
      }
    }

    const compositionNames = compositions.map(composition => composition.name);
    const firstFrameTime = performance.now() - last;

    for (const composition of compositions) {
      composition.statistic.firstFrameTime = firstFrameTime;
    }
    logger.info(`First frame [${compositionNames}]: ${firstFrameTime.toFixed(4)}ms.`);

    return isArray(scene) ? compositions : compositions[0];
  }

  private createComposition (
    scene: Scene,
    options: SceneLoadOptions = {},
  ): Composition {
    const composition = new ThreeComposition(this.engine, {
      ...options,
      onItemMessage: (message: MessageItem) => {
        this.dispatchEvent({ type: 'message', message });
      },
    }, scene);

    composition.on('end', () => {
      this.dispatchEvent({ type: 'end', composition });
    });
    (this.engine.displayServer.renderingDevice as RenderingDeviceThree).setOptions({
      threeCamera: this.camera,
      threeGroup: this,
      composition,
    });

    this.compositions.push(composition);

    return composition;
  }

  dispose (): void {
    this.engine.dispose();
    disposeThreeGeometries(this.engine);
    this.compositions.length = 0;
    this.clear();
    this.removeFromParent();
  }

  pause () {
    this.dispatchEvent({ type: 'pause' });
    for (const composition of this.engine.sceneServer.activeCompositions) {
      composition.pause();
    }
  }

  resume () {
    this.dispatchEvent({ type: 'resume' });
    for (const composition of this.engine.sceneServer.activeCompositions) {
      composition.resume();
    }
  }

  /**
   * @param delta
   */
  update (delta: number) {
    const { activeCompositions } = this.engine.sceneServer;

    for (const composition of activeCompositions) {
      composition.sceneTicking.update.tick(delta);
    }
    for (const composition of activeCompositions) {
      composition.sceneTicking.lateUpdate.tick(delta);
    }
    this.engine.time.advance(delta);
    if (this.engine.time.onBeginPhysics()) {
      const dt = this.engine.time.physics.deltaTime * this.engine.speed;

      this.engine.onFixedUpdate(dt);
      this.engine.onLateFixedUpdate(dt);
    }
    for (const composition of activeCompositions) {
      composition.camera.updateMatrix();
      composition.sceneTicking.preRender.tick(0);
      (this.engine.displayServer.renderingDevice as RenderingDeviceThree).drawComposition(composition);
    }
  }
}
