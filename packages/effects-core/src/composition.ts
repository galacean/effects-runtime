import * as spec from '@galacean/effects-specification';
import { Vector4 } from '@galacean/effects-math/es/core/vector4';
import type { Ray } from '@galacean/effects-math/es/core/ray';
import type { Matrix4 } from '@galacean/effects-math/es/core/matrix4';
import type { Asset } from './asset';
import { Camera } from './camera';
import type { Component, PostProcessVolume } from './components';
import { CompositionComponent, UpdateModes } from './components';
import { setRayFromCamera } from './math';
import { PluginSystem } from './plugin-system';
import type { InputServer } from './input-server';
import type { Region } from './plugins';
import { PlayState } from './plugins';
import { SceneRendering } from './render';
import type { Scene } from './scene';
import { TextureLoadAction, Texture } from './texture';
import type { Constructor, Disposable, LostHandler } from './utils';
import { assertExist } from './utils';
import { VFXItem } from './vfx-item';
import type { CompositionEvent } from './events';
import { EventEmitter } from './events';
import { SceneTicking } from './composition/scene-ticking';
import type { Engine } from './engine';
import { PLAYER_OPTIONS_ENV_EDITOR } from './constants';

/**
 * 合成统计信息
 */
export interface CompositionStatistic {
  loadStart: number,
  /**
   * 加载耗时
   */
  loadTime: number,
  /**
   * Shader 编译耗时
   */
  compileTime: number,
  /**
   * 从加载到渲染第一帧的时间（含 Shader 编译）
   */
  firstFrameTime: number,
}

/**
 * 合成消息对象
 */
export interface MessageItem {
  /**
   * 元素 ID
   */
  id: string,
  /**
   * 元素名称
   */
  name: string,
  /**
   * 消息阶段（2：开始，1：结束）
   */
  phrase: typeof spec.MESSAGE_ITEM_PHRASE_BEGIN | typeof spec.MESSAGE_ITEM_PHRASE_END,
  /**
   * 合成 ID
   */
  compositionId: string,
}

/**
 * 合成命中测试选项。
 */
export interface CompositionHitTestOptions {
  /**
   * 命中测试返回结果的最大数量。
   */
  maxCount?: number,
  /**
   * @param region
   * @returns
   */
  stop?: (region: Region) => boolean,
  /**
   * @param item
   * @returns
   */
  skip?: (item: VFXItem) => boolean,
}

/**
 * 创建合成时的配置。
 */
export interface CompositionProps {
  /**
   * 合成播放完成后是否保留以便再次使用。
   */
  reusable?: boolean,
  /**
   * 合成的基础渲染顺序。
   */
  baseRenderOrder?: number,
  /**
   * 合成的初始播放速度。
   */
  speed?: number,
  /**
   * @param message
   * @returns
   */
  onItemMessage?: (message: MessageItem) => void,
}

/**
 * 合成抽象类：核心对象，通常一个场景只包含一个合成，可能会有多个合成。
 * 合成中包含了相关的 Item 元素，支持对 Item 元素的创建、更新和销毁。
 * 也负责 Item 相关的动画播放控制，和持有场景渲染数据。
 */
export class Composition extends EventEmitter<CompositionEvent<Composition>> implements Disposable, LostHandler {
  /**
   * 合成中组件的生命周期调度器。
   */
  sceneTicking = new SceneTicking();
  /**
   * 场景渲染对象登记
   */
  sceneRendering = new SceneRendering();
  editorTransform = new Vector4(1, 1, 0, 0);
  /**
   * 是否卸载纹理贴图，就是将纹理贴图大小设置为1x1
   */
  textureOffloaded: boolean;
  /*
   * 场景中视频的播放进度
   */
  videoState: (number | undefined)[];
  /**
   * 播放完成后是否需要再使用，是的话生命周期结束后不会自动 dispose
   * @deprecated
   */
  reusable: boolean;
  /**
   * 鼠标和触屏处理系统
   */
  readonly event?: InputServer;
  /**
   * 当前合成名称
   */
  readonly name: string;
  /**
   * 用于保存与当前合成相关的插件数据
   */
  readonly loaderData: Record<string, any> = {};
  /**
   * 场景加载和首帧渲染时间
   */
  readonly statistic: CompositionStatistic;
  /**
   * 合成对应的 URL，无来源地址时为空字符串
   */
  readonly url: string;
  /**
   * @internal
   * 合成根元素
   */
  readonly root: VFXItem;
  /**
   * 合成场景根元素
   */
  readonly sceneRoot: VFXItem;
  /**
   * @internal
   * 插件元素根元素
   */
  readonly pluginRoot: VFXItem;
  /**
   * 合成的相机对象
   */
  readonly camera: Camera;
  /**
   * 是否开启后处理
   */
  postProcessingEnabled = false;
  /**
   * 合成中消息元素创建/销毁时触发的回调
   */
  onItemMessage?: (message: MessageItem) => void;
  /**
   * 销毁状态位
   */
  protected destroyed = false;
  protected rootComposition: CompositionComponent;
  private hasPlayed = false;
  private _renderOrder = 0;
  private _interactive = true;

  /**
   * Composition 构造函数
   * @param engine - 引擎实例
   * @param props - composition 的创建参数
   * @param scene - 场景资源
   */
  constructor (
    public engine: Engine,
    props?: CompositionProps,
    private scene?: Scene,
  ) {
    super();

    const {
      reusable = false,
      speed = 1,
      baseRenderOrder = 0,
      onItemMessage,
    } = props ?? {};

    this.engine.sceneServer.addComposition(this);
    if (!scene) {
      this.activate();
    }

    let sourceContent: spec.CompositionData | undefined;

    if (scene) {
      this.postProcessingEnabled = scene.jsonScene.renderSettings?.postProcessingEnabled ?? false;

      sourceContent = scene.jsonScene.compositions[0];

      for (const composition of scene.jsonScene.compositions) {
        if (composition.id === scene.jsonScene.compositionId) {
          sourceContent = composition;
        }
      }

      assertExist(sourceContent);
    }

    this.root = new VFXItem(this.engine);
    this.root.name = 'root';
    this.root.composition = this;

    this.pluginRoot = new VFXItem(this.engine);
    this.pluginRoot.name = 'pluginRoot';
    this.pluginRoot.setParent(this.root);

    this.sceneRoot = new VFXItem(this.engine);
    this.sceneRoot.sourceScene = scene;
    if (sourceContent) {
      this.sceneRoot.definition.id = sourceContent.id;
      this.sceneRoot.name = sourceContent.name;
      this.sceneRoot.duration = sourceContent.duration;
      this.sceneRoot.endBehavior = sourceContent.endBehavior;
    }
    this.sceneRoot.setParent(this.root);
    PluginSystem.notifyCompositionCreating(this, scene);
    scene?.instantiate(this, this.sceneRoot);

    // 在实例化后设置 rootItem 的 name，避免 name 被覆盖
    this.sceneRoot.name = 'sceneRoot';

    this.rootComposition = this.sceneRoot.getComponent(CompositionComponent) ?? this.sceneRoot.addComponent(CompositionComponent);
    this.rootComposition.updateMode = UpdateModes.EveryUpdate;
    this.rootComposition.pause();
    this.rootComposition.on('end', () => {
      this.emit('end', { composition: this });
      if (this.shouldDispose()) {
        this.dispose();
      }
    });

    // Bind animation event
    this.sceneRoot.on('animationevent', eventData => {
      this.emit('animationevent', eventData);
    });

    this.renderOrder = baseRenderOrder;
    this.rootComposition.startTime = sourceContent?.startTime ?? 0;
    this.event = engine.inputServer;
    this.statistic = {
      loadStart: scene?.startTime ?? 0,
      loadTime: scene?.totalTime ?? 0,
      compileTime: 0,
      firstFrameTime: 0,
    };
    this.reusable = reusable;
    this.speed = speed;
    this.name = sourceContent?.name ?? 'New Composition';
    this.camera = new Camera(this.name, {
      ...sourceContent?.camera,
      aspect: this.width / this.height,
    });

    this.camera.engine = this.engine;

    this.url = scene?.url ?? '';
    this.interactive = true;

    if (onItemMessage) {
      this.onItemMessage = onItemMessage;
    }

    this.root.initializeHierarchy();
    this.root.beginPlay();
    PluginSystem.notifyCompositionCreated(this, scene);
  }

  /**
   * 合成运行时实例 ID，与 sceneRoot 的实例 ID 一致。
   */
  get id (): string {
    return this.sceneRoot.getInstanceId();
  }

  /**
   * 画布宽度
   */
  get width () {
    return this.engine.canvas.width;
  }

  /**
   * 画布高度
   */
  get height () {
    return this.engine.canvas.height;
  }

  get renderer () {
    return this.engine.renderer;
  }

  /** 后处理渲染配置。 */
  get globalVolume (): PostProcessVolume | undefined {
    return this.sceneRendering.globalVolume;
  }

  set globalVolume (volume: PostProcessVolume | undefined) {
    this.sceneRendering.globalVolume = volume;
  }

  /**
   * 合成开始渲染的时间
   */
  get startTime () {
    return this.rootComposition.startTime;
  }

  /**
   * @deprecated 2.10.0 Please use `sceneRoot` instead
   */
  get rootItem () {
    return this.sceneRoot;
  }

  /**
   * 所有合成 Item 的根变换
   */
  get transform () {
    return this.sceneRoot.transform;
  }

  /**
   * 查询当前场景拥有的纹理，返回查询时的快照。
   */
  get textures () {
    return this.getSceneTextures();
  }

  /**
   * 获取合成中所有元素
   */
  get items (): VFXItem[] {
    return this.sceneRoot.getDescendants();
  }

  /**
   * 获取合成当前时间
   */
  get time () {
    return this.rootComposition.getTime();
  }

  /**
   * 合成内的元素否允许点击、拖拽交互
   * @since 1.6.0
   */
  get interactive (): boolean {
    return this._interactive;
  }

  set interactive (value: boolean) {
    this._interactive = !!value;
  }
  /**
   * 合成是否结束
   */
  get isEnded () {
    return this.rootComposition.isEnded;
  }

  /**
   * 动画播放速度
   */
  get speed () {
    return this.rootComposition.speed;
  }

  set speed (value: number) {
    this.rootComposition.speed = value;
  }

  /**
   * 合成渲染顺序，默认按升序渲染
   */
  get renderOrder (): number {
    return this._renderOrder;
  }

  set renderOrder (value: number) {
    this._renderOrder = value;
  }

  /**
   * 获取销毁状态
   */
  get isDestroyed (): boolean {
    return this.destroyed;
  }

  set viewportMatrix (matrix: Matrix4) {
    this.camera.setViewportMatrix(matrix);
  }

  get viewportMatrix () {
    return this.camera.getViewportMatrix();
  }

  /**
   * 获取合成的时长
   */
  getDuration () {
    return this.sceneRoot.duration;
  }

  /**
   * 重新开始合成
   */
  restart () {
    this.reset();
    this.setTime(0);
  }

  /**
   * 设置当前合成的渲染顺序
   * @param index - 序号，大的后绘制
   */
  setIndex (index: number) {
    this.renderOrder = index;
  }

  /**
   * 获取当前合成的渲染顺序
   * @returns
   */
  getIndex (): number {
    return this.renderOrder;
  }

  /**
   * 设置合成的动画速度
   * @param speed - 速度
   */
  setSpeed (speed: number) {
    this.speed = speed;
  }

  /**
   * 设置合成的可见性
   * @since 2.0.0
   * @param visible - 是否可见
   */
  setVisible (visible: boolean) {
    this.sceneRoot.setVisible(visible);
  }

  /**
   * 获取合成的动画速度
   * @returns
   */
  getSpeed () {
    return this.speed;
  }

  /**
   * 开始或恢复合成播放，并更新到当前播放位置。
   */
  play () {
    this.resume();
    // Evaluate the first frame at startTime, or keep the current playback position.
    this.setTime(Math.max(0, this.time - this.startTime));
  }

  /**
   * 暂停合成的播放
   */
  pause () {
    this.rootComposition.pause();
    this.emit('pause');
  }

  /**
   * @returns
   */
  getPaused () {
    return this.rootComposition.state !== PlayState.Playing;
  }

  /**
   * 恢复合成的播放
   */
  resume () {
    this.activate();
    this.rootComposition.play();
    if (this.isEnded && this.reusable) {
      this.restart();
    }
    const time = this.time;

    this.emit('play', { time });
  }

  /**
   * 跳转合成到指定时间播放
   * @param time - 相对 startTime 的时间
   */
  gotoAndPlay (time: number) {
    this.setTime(time);
    this.emit('goto', { time });
    this.resume();
  }

  /**
   * 跳转合成到指定时间并暂停
   * @param time - 相对 startTime 的时间
   */
  gotoAndStop (time: number) {
    this.setTime(time);
    this.emit('goto', { time });
    this.pause();
  }

  /**
   * 跳到指定时间点（不做任何播放行为）
   * @param time - 相对 startTime 的时间
   */
  setTime (time: number) {
    this.activate();
    this.rootComposition.setTime(time + this.startTime);
  }

  addItem (item: VFXItem) {
    item.setParent(this.sceneRoot);
  }

  /**
   * 获取合成上某一类型的组件
   * @since 2.6.0
   * @param classConstructor - 要获取的组件类型
   * @returns 查询结果中符合类型的第一个组件
   */
  getComponent<T extends Component> (classConstructor: Constructor<T>): T {
    return this.sceneRoot.getComponent(classConstructor);
  }

  /**
   * 重置状态函数
   */
  protected reset () {
    this.rootComposition.resetEndState();
  }

  private shouldDispose () {
    return this.isEnded && this.sceneRoot.endBehavior === spec.EndBehavior.destroy && !this.reusable;
  }

  /** @internal Take ownership of assets created when loading scene data. */
  addSceneAssets (assets: Iterable<Asset>): void {
    this.sceneRoot.addSceneAssets(assets);
  }

  /**
   * 通过名称获取元素
   * @param name - 元素名称
   * @returns 元素对象
   */
  getItemByName (name: string) {
    return this.sceneRoot.find(name);
  }

  /**
   * 获取指定位置和相机连成的射线
   * @param x
   * @param y
   * @returns
   */
  getHitTestRay (x: number, y: number): Ray {
    const { x: a, y: b, z: c, w: d } = this.editorTransform;

    return setRayFromCamera((x - c) / a, (y - d) / b, this.camera);
  }

  /**
   * 获取 engine 对象
   * @returns
   * @deprecated 2.9.0 Please use composition.engine instead.
   */
  getEngine () {
    return this.renderer?.engine;
  }

  /**
   * Item 求交测试，返回求交结果列表，x 和 y 是归一化到[-1, 1]区间的值，x 向右，y 向上
   * @param x - 鼠标或触点的 x，已经归一化到[-1, 1]
   * @param y - 鼠标或触点的 y，已经归一化到[-1, 1]
   * @param force - 是否强制求交，没有交互信息的 Item 也要进行求交测试
   * @param options - 最大求交数和求交时的回调
   */
  hitTest (x: number, y: number, force?: boolean, options?: CompositionHitTestOptions): Region[] {
    if (this.isDestroyed || !this.hasPlayed || !this.interactive) {
      return [];
    }
    const regions: Region[] = [];
    const ray = this.getHitTestRay(x, y);
    // 所有命中的元素共享同一个 hitPositions 数组，保持与原有行为一致
    const hitPositions: Region['hitPositions'] = [];

    this.sceneRoot.hitTest(ray, x, y, regions, hitPositions, force, options);

    return regions;
  }

  /**
   * InteractItem 生命周期开始时的调用
   * @param item - 交互元素
   * @param type - 交互类型
   */
  addInteractiveItem (item: VFXItem, type: spec.InteractType) {
    if (type === spec.InteractType.MESSAGE) {
      this.onItemMessage?.({
        name: item.name,
        phrase: spec.MESSAGE_ITEM_PHRASE_BEGIN,
        id: item.id,
        compositionId: this.id,
      });
      item.emit('message', {
        name: item.name,
        phrase: spec.MESSAGE_ITEM_PHRASE_BEGIN,
        id: item.id,
      });

      return item.id;
    }
  }

  /**
   * InteractItem 生命周期结束时的调用
   * @param item - 交互元素
   * @param type - 交互类型
   */
  removeInteractiveItem (item: VFXItem, type: spec.InteractType) {
    // MESSAGE ITEM 的结束行为
    if (type === spec.InteractType.MESSAGE) {
      this.onItemMessage?.({
        name: item.name,
        phrase: spec.MESSAGE_ITEM_PHRASE_END,
        id: item.id,
        compositionId: this.id,
      });
      item.emit('message', {
        name: item.name,
        phrase: spec.MESSAGE_ITEM_PHRASE_END,
        id: item.id,
      });
    }
  }

  /**
   * 销毁 Item
   * @internal
   * @param item - 需要销毁的 item
   */
  destroyItem (item: VFXItem) {
    // 预合成元素销毁时销毁其中的item
    // if (item.type !== spec.ItemType.composition) {
    // this.content.removeItem(item);
    // 预合成中的元素移除
    // this.refContent.forEach(content => content.removeItem(item));
    // removeItem(this.items, item);
    // }
  }

  lost (e: Event): void {
    // GPU 资源由引擎统一 rebuild，合成仅保留纯 JS 运行时状态，此处无需处理。
  }

  /**
   * 上下文恢复后的空操作。
   * GPU 资源已由引擎统一重建，视频纹理会在下次渲染时自然更新，不自动重新播放。
   */
  restore (): void {
  }

  /**
   * 合成对象销毁
   */
  dispose (): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;

    this.sceneTicking.setTicking(false);
    this.root.dispose();
    this.sceneTicking.clear();

    this.scene?.dispose();
    this.scene = undefined;

    this.sceneRendering.clear();
    PluginSystem.notifyCompositionDestroy(this);

    this.renderer.engine.sceneServer.removeComposition(this);

    if (this.engine.env === PLAYER_OPTIONS_ENV_EDITOR) {
      return;
    }

    this.renderer.clear({
      stencilAction: TextureLoadAction.clear,
      clearStencil: 0,
      depthAction: TextureLoadAction.clear,
      clearDepth: 1,
      colorAction: TextureLoadAction.clear,
      clearColor: [0, 0, 0, 0],
    });
  }

  /**
   * 编辑器使用的 transform 修改方法
   * @internal
   * @param scale - 缩放比例
   * @param dx - x偏移量
   * @param dy - y偏移量
   */
  setEditorTransform (scale: number, dx: number, dy: number) {
    this.editorTransform.set(scale, scale, dx, dy);
  }

  /**
   * 合成整体在水平方向移动 x 像素，垂直方向移动 y 像素
   */
  translateByPixel (x: number, y: number) {
    if (!this.renderer) {
      console.warn('Renderer not assigned. Operation aborted.');

      return;
    }
    this.sceneRoot.translateByPixel(x, y);
  }

  /**
   * 设置合成在画布上的像素位置
   * Tips:
   *  - 坐标原点在 canvas 左上角，x 正方向水平向右， y 正方向垂直向下
   *  - 设置后会覆盖原有的位置信息
   * @param x - x 坐标
   * @param y - y 坐标
   */
  setPositionByPixel (x: number, y: number) {
    if (!this.renderer) {
      console.warn('Renderer not assigned. Operation aborted.');

      return;
    }
    this.sceneRoot.setPositionByPixel(x, y);
  }

  /**
   * 设置合成在 3D 坐标轴上相对当前的位移
   */
  translate (x: number, y: number, z: number) {
    this.sceneRoot.translate(x, y, z);
  }

  /**
   * 设置合成在 3D 坐标轴上相对原点的位移
   */
  setPosition (x: number, y: number, z: number) {
    this.sceneRoot.setPosition(x, y, z);
  }

  /**
   * 设置合成在 3D 坐标轴上相对当前的旋转（角度）
   */
  rotate (x: number, y: number, z: number) {
    this.sceneRoot.rotate(x, y, z);
  }

  /**
   * 设置合成在 3D 坐标轴上的相对原点的旋转（角度）
   */
  setRotation (x: number, y: number, z: number) {
    this.sceneRoot.setRotation(x, y, z);
  }
  /**
   * 设置合成在 3D 坐标轴上相对当前的缩放
   */
  scale (x: number, y: number, z: number) {
    this.sceneRoot.scale(x, y, z);
  }

  /**
   * 设置合成在 3D 坐标轴上的缩放
   */
  setScale (x: number, y: number, z: number) {
    this.sceneRoot.setScale(x, y, z);
  }

  /**
   * 卸载贴图纹理方法，减少内存
   * @deprecated
   */
  offloadTexture () {
    if (!this.textureOffloaded) {
      this.getSceneTextures().forEach(texture => texture.offloadData());
      this.textureOffloaded = true;
    }
  }

  /**
   * 重新加载纹理
   * @deprecated
   */
  async reloadTexture () {
    if (this.textureOffloaded) {
      await Promise.all(this.getSceneTextures().map(texture => texture.reloadData()));
      this.textureOffloaded = false;
    }
  }

  private activate () {
    if (!this.hasPlayed) {
      this.hasPlayed = true;
      this.engine.sceneServer.activateComposition(this);
    }
  }

  private getSceneTextures (): Texture[] {
    const textures: Texture[] = [];

    for (const item of [this.root, ...this.root.getDescendants()]) {
      item.sceneAssets?.forEach(asset => {
        if (asset instanceof Texture) {
          textures.push(asset);
        }
      });
    }

    return textures;
  }
}
