import type { Camera, Engine, Renderer, SceneRendering, math } from '@galacean/effects';
import { spec, addItem, removeItem, PLAYER_OPTIONS_ENV_EDITOR } from '@galacean/effects';
import type { LightComponent } from '../plugin/light-component';
import type { MeshComponent } from '../plugin/mesh-component';
import type { SkyboxComponent } from '../plugin/skybox-component';
import { Box3, Vector2 } from './math';
import type { Matrix4, Vector3 } from './math';
import { PGlobalState } from './common';
import type { CompositionCache } from './cache';
import { ReflectionProbeCapture } from './reflection-probe-capture';
import { ReflectionProbes } from './reflection-probes';
import type { ShadowCascadeCount, ShadowResolution, SoftShadowQuality } from './shadow-options';
import { WebGLHelper } from '../utility/plugin-helper';

type Box3 = math.Box3;

export interface ModelRenderSettings extends spec.RenderSettings {
  /**
   * DevTools 场景视口相对于显示分辨率的渲染比例。
   * @hidden
   */
  renderScale?: number,
  /** 指定主光的组件引用。留空时自动选择最亮的可见平行光。 */
  sun?: spec.DataPath,
  supportsMainLightShadows?: boolean,
  mainLightShadowmapResolution?: ShadowResolution,
  shadowDistance?: number,
  shadowCascadeCount?: ShadowCascadeCount,
  /** Cumulative split positions in ascending order, normalized to the shadow range. */
  cascade2Split?: number,
  cascade3Split?: readonly [number, number],
  cascade4Split?: readonly [number, number, number],
  /** Fraction of the shadow distance over which the last cascade fades out. */
  cascadeBorder?: number,
  shadowDepthBias?: number,
  shadowNormalBias?: number,
  supportsSoftShadows?: boolean,
  softShadowQuality?: SoftShadowQuality.Low | SoftShadowQuality.Medium | SoftShadowQuality.High,
  reflectionProbeBlending?: boolean,
  reflectionProbeBoxProjection?: boolean,
  reflectionProbeRotation?: boolean,
  reflectionBounces?: number,
}

/**
 * 场景参数接口，初始化场景对象时使用
 */
export interface PSceneOptions {
  /**
   * 合成名称
   */
  componentName: string,
  /**
   * 渲染器
   */
  renderer: Renderer,
  sceneRendering: SceneRendering,
  /**
   * 场景缓存
   */
  sceneCache: CompositionCache,
  /**
   * 运行时环境
   */
  runtimeEnv?: string,
  /**
   * 兼容模式
   */
  compatibleMode?: string,
  /**
   * 是否可视化包围盒
   */
  visBoundingBox?: boolean,
  /**
   * 是否动态排序
   */
  enableDynamicSort?: boolean,
  /**
   * 是否渲染天空盒
   */
  renderSkybox: boolean,
  /**
   * 每个物体参与着色的附加灯数目上限
   */
  maxAdditionalLightsCount?: number,
  renderSettings?: ModelRenderSettings,
  /** @internal */
  sun?: LightComponent,
  /**
   * 最大骨骼数目
   */
  maxJointCount: number,
}

/**
 * 场景状态接口，每次场景管理器 Tick 时都会生成
 */
export interface PSceneStates {
  /**
   * 时间间隔
   */
  deltaSeconds: number,
  /**
   * 相机对象
   */
  camera: Camera,
  /**
   * 相机位置
   */
  cameraPosition: Vector3,
  /**
   * 相机矩阵
   */
  viewMatrix: Matrix4,
  /**
   * 逆相机矩阵
   */
  inverseViewMatrix: Matrix4,
  /**
   * 投影矩阵
   */
  projectionMatrix: Matrix4,
  /**
   * 相机投影矩阵
   */
  viewProjectionMatrix: Matrix4,
  /**
   * 画布大小
   */
  winSize: Vector2,
  /**
   * 场景半径
   */
  sceneRadius: number,
  // for shadow
  shadowMapSizeInv?: Vector2,
  lightViewMatrix?: Matrix4,
  lightProjectionMatrix?: Matrix4,
  lightViewProjectionMatrix?: Matrix4,
  /**
   * 灯光对象列表
   */
  lightList: LightComponent[],
  /**
   * 每个物体参与着色的附加灯数目上限
   */
  maxLightCount: number,
  /**
   * 最大骨骼数目
   */
  maxJointCount: number,
  /**
   * 天空盒对象
   */
  skybox?: SkyboxComponent,
  reflectionProbes?: ReflectionProbes,
}

/**
 * 场景管理类，如果存在 Model 插件中的元素才会创建
 */
export class PSceneManager {
  compName = '';
  renderSettings?: ModelRenderSettings;
  /** 当前合成指定的主光实例。 @hidden */
  sun?: LightComponent;
  readonly reflectionProbes = new ReflectionProbes(this);
  readonly meshList: MeshComponent[] = [];
  readonly lightList: LightComponent[] = [];
  private readonly skyboxes: SkyboxComponent[] = [];
  enableDynamicSort = false;
  renderSkybox = false;
  tickCount = 0;
  lastTickSecond = -1;
  sceneAABBCache = new Box3();
  /** 主方向光和环境光不占附加灯名额。 */
  maxLightCount = 4;
  maxJointCount = 0;
  sceneStates: PSceneStates;
  sceneRendering: SceneRendering;
  private renderer: Renderer;
  private _reflectionProbeCapture?: ReflectionProbeCapture;
  private sceneCache?: CompositionCache;

  constructor (engine: Engine) {
    this.renderer = engine.renderer;
  }

  get skybox (): SkyboxComponent | undefined {
    return this.skyboxes[this.skyboxes.length - 1];
  }

  get reflectionProbeCapture (): ReflectionProbeCapture {
    return this._reflectionProbeCapture ??= new ReflectionProbeCapture(this, this.renderer);
  }

  /**
   * 初始化场景管理器，设置全局状态
   * @param opts - 场景参数
   */
  initial (opts: PSceneOptions) {
    this.dispose();
    this.tickCount = 0;
    this.lastTickSecond = -1;
    this.compName = opts.componentName;
    this.renderer = opts.renderer;
    this.sceneRendering = opts.sceneRendering;
    this.sceneCache = opts.sceneCache;
    this.enableDynamicSort = opts.enableDynamicSort === true;
    this.renderSkybox = opts.renderSkybox;
    this.renderSettings = opts.renderSettings;
    this.sun = opts.sun;
    this.maxJointCount = opts.maxJointCount;
    this.maxLightCount = Math.max(0, Math.min(8, Math.floor(opts.maxAdditionalLightsCount ?? 4)));
    this.initGlobalState(opts);
  }

  private initGlobalState (opts: PSceneOptions) {
    const capability = this.renderer.engine.displayServer.renderingDevice.gpuCapability;
    const globalState = PGlobalState.getInstance();

    globalState.reset();
    globalState.isWebGL2 = capability.level === 2;
    globalState.runtimeEnv = opts.runtimeEnv ?? PLAYER_OPTIONS_ENV_EDITOR;
    globalState.compatibleMode = opts.compatibleMode ?? 'gltf';
    globalState.visBoundingBox = opts.visBoundingBox ?? false;
  }

  dispose (): void {
    this.meshList.length = 0;
    this.lightList.length = 0;
    this.sun = undefined;
    this.skyboxes.length = 0;
    this.reflectionProbes.clear();
    this._reflectionProbeCapture?.dispose();
    this._reflectionProbeCapture = undefined;
    this.sceneCache = undefined;
    if (this.sceneStates) {
      this.sceneStates.skybox = undefined;
    }
  }

  addLight (light: LightComponent): void {
    addItem(this.lightList, light);
  }

  removeLight (light: LightComponent): void {
    removeItem(this.lightList, light);
  }

  addMesh (mesh: MeshComponent): void {
    addItem(this.meshList, mesh);
  }

  removeMesh (mesh: MeshComponent): void {
    removeItem(this.meshList, mesh);
  }

  addSkybox (skybox: SkyboxComponent): void {
    addItem(this.skyboxes, skybox);
    if (this.sceneStates) { this.sceneStates.skybox = this.skybox; }
  }

  removeSkybox (skybox: SkyboxComponent): void {
    removeItem(this.skyboxes, skybox);
    if (this.sceneStates) { this.sceneStates.skybox = this.skybox; }
  }

  /** 更新合成相机和场景状态。 */
  tick (deltaTime: number, camera: Camera): void {
    this.sceneStates = {
      deltaSeconds: deltaTime,
      camera,
      cameraPosition: camera.worldPosition,
      viewMatrix: camera.getViewMatrix(),
      inverseViewMatrix: camera.getInverseViewMatrix(),
      projectionMatrix: camera.getProjectionMatrix(),
      viewProjectionMatrix: camera.getViewProjectionMatrix(),
      winSize: new Vector2(this.renderer.getWidth(), this.renderer.getHeight()),
      sceneRadius: 1,
      lightList: this.lightList,
      maxLightCount: this.maxLightCount,
      maxJointCount: this.maxJointCount,
      skybox: this.skybox,
      reflectionProbes: this.reflectionProbes,
    };

    if (this.enableDynamicSort) {
      this.dynamicSortMeshes(this.sceneStates);
    }

    this.tickCount += 1;
    this.lastTickSecond += deltaTime;
  }

  /**
   * 动态调整 Mesh 渲染优先级
   * 主要是为了和 Tiny 渲染对齐，正常渲染不进行调整
   * @param states - 场景中的状态数据
   */
  dynamicSortMeshes (states: PSceneStates) {
    const meshComponents = this.meshList.slice();
    const priorityList = meshComponents.map(mesh => mesh.priority);

    priorityList.sort((a, b) => a - b);

    // 按照 Tiny 排序算法，对 Mesh 对象进行排序
    // 将透明和不透明物体拆开，从而渲染正确
    const viewMatrix = states.viewMatrix;

    meshComponents.sort((a: MeshComponent, b: MeshComponent) => {
      const atransparent = WebGLHelper.isTransparentMesh(a);
      const btransparent = WebGLHelper.isTransparentMesh(b);

      if (atransparent && btransparent) {
        const aposition = a.transform.getWorldPosition();
        const bposition = b.transform.getWorldPosition();
        const anewPos = viewMatrix.transformPoint(aposition);
        const bnewPos = viewMatrix.transformPoint(bposition);

        if (anewPos.z === bnewPos.z) { return a.priority - b.priority; } else { return anewPos.z - bnewPos.z; }
      } else if (atransparent) {
        return 1;
      } else if (btransparent) {
        return -1;
      } else {
        return a.priority - b.priority;
      }
    });

    let prePriority = -99999;

    // 重新赋值渲染优先级
    for (let i = 0; i < meshComponents.length; i++) {
      const mesh = meshComponents[i];
      const priority = priorityList[i];

      if (prePriority < priority) {
        prePriority = priority;
        mesh.priority = priority;
      } else {
        prePriority += 0.1;
        mesh.priority = prePriority;
      }
    }
  }

  queryMesh (parentId: string): MeshComponent | undefined {
    for (let i = this.meshList.length - 1; i >= 0; i--) {
      const mesh = this.meshList[i];

      if (mesh.item.parentId === parentId && !mesh.forceRenderingOff) {
        return mesh;
      }
    }
  }

  getSceneAABB (sceneBox = new Box3()): Box3 {
    const localBox = new Box3();

    for (const mesh of this.meshList) {
      mesh.getBoundingBox(localBox);
      sceneBox.union(localBox.applyMatrix4(mesh.transform.getWorldMatrix()));
    }

    return sceneBox;
  }

  printDebugInfo () {
    console.info('@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@');
    console.info('@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@');
    this.meshList.forEach((mesh, index) => {
      console.info('Mesh: ', index, mesh);
    });
    console.info('Camera: ', this.sceneStates?.camera);
    this.lightList.forEach((light, index) => {
      console.info('Light: ', index, light);
    });
    console.info('@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@');
    console.info('@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@');
  }

  /**
   * 获取渲染器
   * @returns
   */
  getRenderer (): Renderer {
    return this.renderer;
  }

  /**
   * 获取场景中缓存
   * @returns
   */
  getSceneCache (): CompositionCache {
    return this.sceneCache as CompositionCache;
  }

  /**
   * 获取灯光数目
   */
  get lightCount (): number {
    return this.lightList.length;
  }

  /**
   * 获取参与着色的灯光数目
   */
  get shaderLightCount (): number {
    let direct = 0;
    let hasMain = false;

    for (const light of this.lightList) {
      if (light.getVisible() && light.intensity > 0 && !light.isAreaLight && light.lightType !== spec.LightType.ambient) {
        direct++;
        hasMain ||= light.lightType === spec.LightType.directional;
      }
    }

    return Math.min(this.maxLightCount + Number(hasMain), direct);
  }
}
