import type { SkeletonData, TextureAtlas } from '@esotericsoftware/spine-core';
import { AnimationState, AnimationStateData, Physics, Skeleton } from '@esotericsoftware/spine-core';
import type {
  BinaryAsset, Engine, HitTestTriangleParams, Maskable, Renderer, Texture,
} from '@galacean/effects';
import {
  decimalEqual, DrawPass, effectsClass, HitTestType, math, PLAYER_OPTIONS_ENV_EDITOR,
  RendererComponent, spec, UpdateModes,
} from '@galacean/effects';
import { SlotGroup } from './slot-group';
import {
  createSkeletonData, getAnimationDuration, getAnimationList, getSkeletonFromBuffer,
  getSkinList, readAtlasData,
} from './utils';

const { Box3, Vector2, Vector3 } = math;

export interface BoundsData {
  x: number,
  y: number,
  width: number,
  height: number,
}

export interface SpineBaseData {
  atlas: TextureAtlas,
  skeletonData: SkeletonData,
}

export interface SpineResource {
  atlas: {
    bins: BinaryAsset,
    source: [start: number, length?: number],
  },
  skeleton: {
    bins: BinaryAsset,
    source: [start: number, length?: number],
  },
  images: Texture[],
  skeletonType: spec.skeletonFileType,
  // 编辑器缓存资源
  cache?: SpineBaseData,
  // 编辑器资源缓存ID
  editorResourceID?: string,
}

export interface SpineDataCache extends SpineBaseData {
  skinList?: string[],
  animationList?: string[],
  // 编辑器资源缓存ID
  editorResourceID?: string,
}

interface SpineResourceData extends Omit<SpineResource, 'atlas' | 'skeleton' | 'images'> {
  atlas: {
    bins: spec.DataPath,
    source: [start: number, length?: number],
  },
  skeleton: {
    bins: spec.DataPath,
    source: [start: number, length?: number],
  },
  images: spec.DataPath[],
}

interface SpineComponentData extends Omit<spec.SpineComponent, 'resource'> {
  resource?: SpineResourceData,
  cache?: SpineDataCache,
}

/** @internal */
enum AnimationListMode {
  Once,
  Loop,
  LoopEnd,
}

/**
 * Spine 组件
 * @since 2.0.0
 */
@effectsClass(spec.DataType.SpineComponent)
export class SpineComponent extends RendererComponent implements Maskable {
  /** @internal */
  updateMode = UpdateModes.EveryUpdate;
  startSize: number;
  /**
   * 根据相机计算的缩放比例
   */
  scaleFactor: number;
  /**
   * 大小计算规则：
   * 1 : 相机逆投影 + 固定画布大小
   * 0 ：除以包围盒大小
   */
  resizeRule: number;
  /**
   * 当前骨架对应的皮肤列表
   */
  skinList: string[];
  /**
   * 当前骨架对应的动画列表
   */
  animationList: string[];
  /**
   * png 是否预乘 alpha
   */
  pma: boolean;
  rendererOptions: NonNullable<spec.SpineComponent['renderer']>;
  options: spec.PluginSpineOption;

  resource: SpineResource;
  cache: SpineDataCache;

  private content: SlotGroup | null;
  private skeleton: Skeleton;
  private state: AnimationState;
  private animationStateData: AnimationStateData;
  private activeAnimation: string[];
  private animationListMode: AnimationListMode;
  private skeletonData: SkeletonData;
  /**
   * aabb 包围盒与 skeleton 原点的距离
   */
  private offset = new Vector2();
  /**
   * aabb 包围盒的宽度与高度
   */
  private size = new Vector2();

  constructor (engine: Engine) {
    super(engine);
  }

  override fromData (data: SpineComponentData) {
    super.fromData(data);
    if (data.resource !== undefined) {
      this.resource = {
        ...data.resource,
        atlas: {
          ...data.resource.atlas,
          bins: this.findObject<BinaryAsset>(data.resource.atlas.bins),
        },
        skeleton: {
          ...data.resource.skeleton,
          bins: this.findObject<BinaryAsset>(data.resource.skeleton.bins),
        },
        images: data.resource.images.map(image => this.findObject<Texture>(image)),
      };
    }
    if (data.cache !== undefined) {
      this.cache = { ...data.cache };
    }
    this.options = data.options;
    this.rendererOptions = {
      renderMode: spec.RenderMode.MESH,
      ...data.renderer || {},
    };
    this.item.getHitTestParams = this.getHitTestParams.bind(this);

    // 兼容编辑器逻辑
    if (!this.resource || !Object.keys(this.resource).length) {
      return;
    }
    const { images: textures, skeletonType, atlas: atlasOptions, skeleton: skeletonOptions, editorResourceID } = this.resource;

    // 编辑器缓存解析资源，不再解析
    if (this.cache) {
      return;
    }
    const [start, bufferLength] = atlasOptions.source;
    const atlasBuffer = bufferLength ? new Uint8Array(atlasOptions.bins.buffer, start, bufferLength) : new Uint8Array(atlasOptions.bins.buffer, start);
    const atlas = readAtlasData(atlasBuffer, textures);

    const skBuffer = skeletonOptions.bins.buffer;
    const [skelStart, skelBufferLength] = skeletonOptions.source;
    const skeletonBuffer = skelBufferLength ? skBuffer.slice(skelStart, skelStart + skelBufferLength) : skBuffer.slice(skelStart);
    const skeletonFile = getSkeletonFromBuffer(skeletonBuffer, skeletonType);
    const skeletonData = createSkeletonData(atlas, skeletonFile, skeletonType);

    this.cache = {
      atlas, skeletonData,
    };
    if (editorResourceID) {
      this.cache.editorResourceID = editorResourceID;
    }
  }

  override onAwake () {
    if (!this.cache) {
      return;
    }
    this.initContent(this.cache.atlas, this.cache.skeletonData, this.options);
    // @ts-expect-error
    this.startSize = this.options.startSize;

    this.updatePose(0);
    this.updateContent();
    this.resize();
  }

  override onUpdate (dt: number) {
    if (this.skeleton && this.updateMode === UpdateModes.EveryUpdate) {
      this.updatePose(dt / 1000);
      this.updateContent();
    }
  }

  /** @internal */
  setAnimationTime (time: number): void {
    if (!this.skeleton) {
      return;
    }
    const deltaTime = time - this.skeleton.time;

    if (this.activeAnimation.length <= 1) {
      this.updatePose(deltaTime);
    } else if (deltaTime < 0) {
      this.replayAnimationList(time);
    } else {
      this.advanceAnimationList(deltaTime);
    }
    this.updateContent();
  }

  private replayAnimationList (time: number): void {
    const { state, skeleton } = this;
    const listeners = state.listeners;

    // 重放队列时不向外补发途经的动作和关键帧事件。
    state.listeners = [];
    try {
      state.clearTrack(0);
      skeleton.setToSetupPose();
      skeleton.time = 0;
      this.queueAnimationList();
      this.advanceAnimationList(time);
    } finally {
      state.listeners = listeners;
    }
  }

  private advanceAnimationList (remaining: number): void {
    let current = this.state.getCurrent(0);

    while (current?.next) {
      const speed = this.state.timeScale * current.timeScale;
      const delay = Math.max(0, current.next.delay - current.trackTime);

      if (speed <= 0 || delay > remaining * speed) {
        break;
      }
      const step = delay / speed;

      // Spine 在 apply 后的下一次 update 才会切换动作。
      if (!current.isNextReady()) {
        this.updatePose(step);
      }
      this.state.update(0);
      remaining -= step;
      current = this.state.getCurrent(0);
    }
    this.updatePose(remaining);
  }

  private updatePose (deltaTime: number): void {
    this.state.update(deltaTime);
    if (deltaTime < 0) {
      // 回跳时同步参与混合的动作，避免事件时间轴将回跳当作循环。
      for (const track of this.state.tracks) {
        for (let entry = track; entry; entry = entry.mixingFrom) {
          entry.setAnimationLast(entry.getAnimationTime());
        }
      }
    }
    this.state.apply(this.skeleton);
    this.skeleton.update(deltaTime);
    this.skeleton.updateWorldTransform(Physics.update);
  }

  private updateContent (): void {
    if (this.content) {
      this.content.update();
      this.materials.length = this.content.meshGroups.length;
      for (let i = 0; i < this.materials.length; i++) {
        this.materials[i] = this.content.meshGroups[i].mesh.material;
      }
    }
  }

  override render (renderer: Renderer) {
    if ((renderer.renderingData.drawPass & DrawPass.Default) === 0 || !this.content) {
      return;
    }

    this.updateMaterialSize();
    this.maskProcessor.applyMasks(renderer, this);
    this.content.render(renderer);
  }

  drawStencilMask (maskRef: number): void {
    if (!this.isActiveAndEnabled) {
      return;
    }
    if (!this.content) {
      return;
    }

    this.updateMaterialSize();
    const worldMatrix = this.content.transform.getWorldMatrix();

    this.content.meshGroups.forEach(spineMesh => {
      const mesh = spineMesh.mesh;

      mesh.worldMatrix = worldMatrix;

      this.maskProcessor.drawStencilGeometry(this.engine.renderer, mesh.geometry, worldMatrix, mesh.material, maskRef);
    });
  }

  private updateMaterialSize (): void {
    const size = this.startSize * this.scaleFactor;

    for (const spineMesh of this.content?.meshGroups ?? []) {
      spineMesh.mesh.material.setVector2('_Size', new Vector2(size, size));
    }
  }

  override onDestroy () {
    if (this.item.endBehavior === spec.EndBehavior.destroy && this.state) {
      this.state.clearListeners();
      this.state.clearTracks();
    }
  }

  private initContent (atlas: TextureAtlas, skeletonData: SkeletonData, spineOptions: spec.PluginSpineOption) {
    const activeAnimation = typeof spineOptions.activeAnimation === 'string' ? [spineOptions.activeAnimation] : spineOptions.activeAnimation;

    this.skeleton = new Skeleton(skeletonData);
    this.skeletonData = skeletonData;
    this.animationStateData = new AnimationStateData(this.skeletonData);
    this.animationStateData.defaultMix = spineOptions.mixDuration || 0;
    this.skinList = getSkinList(skeletonData);
    this.animationList = getAnimationList(skeletonData);
    this.resizeRule = spineOptions.resizeRule;
    this.setSkin(spineOptions.activeSkin || (this.skinList.length ? this.skinList[0] : 'default'));
    this.state = new AnimationState(this.animationStateData);

    if (activeAnimation.length === 1) {
      // 兼容旧JSON，根据时长计算速度
      if (isNaN(spineOptions.speed as number)) {
        const speed = Number((getAnimationDuration(this.skeletonData, activeAnimation[0]) / this.item.duration).toFixed(2));

        this.setAnimation(activeAnimation[0], speed);
      } else {
        this.setAnimation(activeAnimation[0], spineOptions.speed);
      }
    } else {
      spineOptions.loopEnd ? this.setAnimationListLoopEnd(activeAnimation, spineOptions.speed) : this.setAnimationList(activeAnimation, spineOptions.speed);
    }

    this.cache = {
      ...this.cache,
      skinList: this.skinList,
      animationList: this.animationList,
    };
    this.pma = atlas.pages[0].pma;
    this._priority = this.item.renderOrder;
    this.content = new SlotGroup(this.skeleton.drawOrder, {
      listIndex: this.item.renderOrder,
      meshName: this.name,
      transform: this.transform,
      pma: this.pma,
      engine: this.engine,
    });
  }

  override getBoundingBox (out = new Box3()): math.Box3 {
    const bounds = this.getBounds();
    const scale = this.startSize * this.scaleFactor;

    if (!bounds || !Number.isFinite(scale) || bounds.width < 0 || bounds.height < 0) {
      return out.makeEmpty();
    }
    const { x, y, width, height } = bounds;

    return out.setFromCenterAndSize(
      new Vector3((x + width / 2) * scale, (y + height / 2) * scale, 0),
      new Vector3(width * Math.abs(scale), height * Math.abs(scale), 0),
    );
  }

  getHitTestParams (force?: boolean): HitTestTriangleParams | void {
    if (!force || this.engine.env !== PLAYER_OPTIONS_ENV_EDITOR) {
      return;
    }
    const box = this.getBoundingBox();

    if (box.isEmpty()) {
      return;
    }
    const wm = this.transform.getWorldMatrix();
    const p0 = wm.transformPoint(box.min.clone());
    const p1 = wm.transformPoint(new Vector3(box.max.x, box.min.y, 0));
    const p2 = wm.transformPoint(box.max.clone());
    const p3 = wm.transformPoint(new Vector3(box.min.x, box.max.y, 0));

    return {
      type: HitTestType.triangle,
      triangles: [{ p0, p1, p2 }, { p0, p1: p2, p2: p3 }],
      clipMasks: this.frameClipMasks,
      backfaceCulling: false,
      behavior: spec.InteractBehavior.NOTIFY,
    };
  }

  /**
   * 设置单个动画
   * @param animation - 动画名
   * @param speed - 播放速度
   */
  setAnimation (animation: string, speed?: number) {
    if (!this.skeleton || !this.state) {
      throw new Error('Set animation before skeleton create.');
    }
    if (!this.animationList.length) {
      throw new Error('animationList is empty, check your spine file.');
    }
    const loop = this.item.endBehavior === spec.EndBehavior.restart;

    this.state.setEmptyAnimation(0);
    if (!this.animationList.includes(animation)) {
      console.warn(`Animation ${JSON.stringify(animation)} not exists in animationList: ${this.animationList}, set to ${this.animationList[0]}.`);

      this.state.setAnimation(0, this.animationList[0], loop);
      this.activeAnimation = [this.animationList[0]];
    } else {
      this.state.setAnimation(0, animation, loop);
      this.activeAnimation = [animation];
    }

    if (speed !== undefined && !Number.isNaN(speed)) {
      this.setSpeed(speed);
    }
  }

  /**
   * 设置播放一组动画
   * @param animationList - 动画名列表
   * @param speed - 播放速度
   */
  setAnimationList (animationList: string[], speed?: number) {
    this.playAnimationList(animationList, false, speed);
  }

  /**
   * 设置播放一组动画，循环播放最后一个
   * @param animationList - 动画名列表
   * @param speed - 播放速度
   * @since 1.6.0
   */
  setAnimationListLoopEnd (animationList: string[], speed?: number) {
    this.playAnimationList(animationList, true, speed);
  }

  private playAnimationList (animationList: string[], loopEnd: boolean, speed?: number): void {
    if (!this.skeleton || !this.state) {
      throw new Error('Set animation before skeleton create.');
    }
    if (!this.animationList.length) {
      throw new Error('animationList is empty, please check your setting.');
    }
    if (animationList.length === 1) {
      this.setAnimation(animationList[0], speed);

      return;
    }
    this.activeAnimation = animationList.slice();
    this.animationListMode = loopEnd
      ? AnimationListMode.LoopEnd
      : this.item.endBehavior === spec.EndBehavior.restart ? AnimationListMode.Loop : AnimationListMode.Once;
    if (animationList.length > 0) {
      this.queueAnimationList();
    }

    if (speed !== undefined && !isNaN(speed)) {
      this.setSpeed(speed);
    }
  }

  private queueAnimationList (append = false): void {
    const { state, activeAnimation, animationListMode } = this;
    const first = append
      ? state.addAnimation(0, activeAnimation[0], false)
      : state.setAnimation(0, activeAnimation[0], false);
    let entry = first;
    let cycleDelay = first.delay;
    let maxDuration = first.animationEnd;

    for (let i = 1; i < activeAnimation.length; i++) {
      const loop = animationListMode === AnimationListMode.LoopEnd && i === activeAnimation.length - 1;

      entry = state.addAnimation(0, activeAnimation[i], loop, loop ? entry.animationEnd : 0);
      cycleDelay += entry.delay;
      maxDuration = Math.max(maxDuration, entry.animationEnd);
    }
    if (animationListMode === AnimationListMode.Loop && maxDuration > 0) {
      // 混合使整组动作同时开始时，等最长的动作播完再接下一轮。
      if (append && decimalEqual(cycleDelay, 0)) {
        first.delay = maxDuration;
      }
      // 末动作开始时接上下一轮，清空轨道时不会重新入队。
      entry.listener = { start: () => this.queueAnimationList(true) };
    }
  }

  /**
   * 设置 Spine 播放的速度
   * @param speed - 速度
   */
  setSpeed (speed: number) {
    if (!this.state) {
      return;
    }

    this.state.timeScale = speed;
  }

  /**
   * 获取 Spine 播放的速度
   * @returns
   */
  getSpeed () {
    return this.state.timeScale || 1;
  }

  /**
   * 获取正在播放的动作列表
   * @returns
   */
  getActiveAnimation (): string[] {
    return this.activeAnimation;
  }

  /**
   * 获取当前 Spine 中的 AnimationState
   * @returns
   * @since 1.6.0
   */
  getAnimationState (): AnimationState {
    return this.state;
  }

  /**
   * 设置指定动画之间的融合时间，请在 `player.play` 之前进行设置
   * @param fromName - 淡出动作
   * @param toName - 淡入动作
   * @param duration - 融合时间
   */
  setMixDuration (fromName: string, toName: string, duration: number) {
    if (!this.animationStateData) {
      return;
    }
    this.animationStateData.setMix(fromName, toName, duration);
  }

  /**
   * 修改所有动作之间的融合时间，请在 `player.play` 之前进行设置
   * @param mixDuration - 融合时间
   */
  setDefaultMixDuration (mixDuration: number) {
    if (!this.state) {
      return;
    }
    this.animationStateData.defaultMix = mixDuration;
    if (this.state.tracks[0]) {
      this.state.tracks[0].mixDuration = mixDuration;
    }
  }

  /**
   * 动画循环时，移除最后一个动作切换到第一个动作的融合效果，请在 `player.play` 之前进行设置
   */
  deleteMixForLoop () {
    const last = this.activeAnimation[this.activeAnimation.length - 1];
    const first = this.activeAnimation[0];

    this.animationStateData.setMix(last, first, 0);
  }

  /**
   * 设置皮肤
   * @param skin - 要设置的皮肤
   */
  setSkin (skin: string) {
    if (!this.skeleton) {
      throw new Error('Set skin before skeleton create.');
    }
    if (!skin || (skin !== 'default' && !this.skinList.includes(skin))) {
      throw new Error(`skin ${skin} not exists in skinList: ${this.skinList}.`);
    }
    this.skeleton.setSkinByName(skin);
    this.skeleton.setToSetupPose();
  }

  // 根据初始包围盒对元素进行缩放 宽度缩放到1
  // 将缩放比例设置到当前scale
  resize () {
    const res = this.getBounds();

    if (!res || !this.item.composition) {
      return;
    }
    const { width } = res;
    let scaleFactor;

    if (this.resizeRule) {
      const camera = this.item.composition.camera;
      const { z } = this.transform.getWorldPosition();
      const { x: rx, y: ry } = camera.getInverseVPRatio(z);

      if (camera.clipMode === spec.CameraClipMode.portrait) {
        scaleFactor = rx / 1500;
      } else {
        scaleFactor = ry / 3248;
      }
    } else {
      scaleFactor = 1 / width;
    }
    this.scaleFactor = scaleFactor;
    this.transform.setScale(1, 1, this.transform.scale.z);
  }

  // 转换当前大小为旧缩放规则下的大小
  convertSizeToOldRule (): number {
    const res = this.getBounds();

    if (!res || !this.item.composition || !this.resizeRule) {
      return 1;
    }
    const { width } = res;
    const scaleFactor = this.scaleFactor;

    return this.startSize * scaleFactor * width;
  }

  getBounds (): BoundsData | undefined {
    if (!(this.state && this.skeleton)) {
      return;
    }
    this.skeleton.updateWorldTransform(Physics.update);
    this.skeleton.getBounds(this.offset, this.size);

    return {
      x: this.offset.x,
      y: this.offset.y,
      width: this.size.x,
      height: this.size.y,
    };
  }

}
