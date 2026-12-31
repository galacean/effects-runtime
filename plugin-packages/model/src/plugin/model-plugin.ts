import type { Scene, SceneLoadOptions, Composition, Engine, Renderer, RenderingData, SceneRendering } from '@galacean/effects';
import {
  VFXItem, Plugin, spec, Component, PLAYER_OPTIONS_ENV_EDITOR, effectsClass,
  Geometry, RendererFeature, ViewMode,
} from '@galacean/effects';
import {
  CompositionCache, PSceneManager, type ModelRenderSettings,
  UnlitShaderGUID, DEG2RAD, Vector3,
} from '../runtime';
import { MeshComponent } from './mesh-component';
import { LightComponent } from './light-component';
import { getPBRShaderData, fetchUnlitShaderCode, PluginHelper } from '../utility';
import { ModelRenderModeFeature } from './model-render-mode';
import { SkyboxRendererFeature } from '../runtime/skybox-renderer-feature';
import { LightData } from '../runtime/lighting';
import { MainLightShadowCasterPass, ShadowData } from '../runtime/main-light-shadow';
import { DirectionalShadowCulling } from '../runtime/shadow-culling';
import { ShadowCastingMode } from '../runtime/shadow-options';

const sceneManagers = new WeakMap<SceneRendering, PSceneManager>();

/** Built-in shader definition for loaded scenes and standalone model items. */
export function createUnlitShaderData (): spec.ShaderData {
  const code = fetchUnlitShaderCode();

  return {
    id: UnlitShaderGUID,
    name: 'Unlit Shader',
    dataType: spec.DataType.Shader,
    fragment: code.fragmentShaderCode,
    vertex: code.vertexShaderCode,
  };
}

/**
 * Model 插件类，负责支持播放器中的 3D 功能
 */
export class ModelPlugin extends Plugin {
  /**
   * 插件名称
   */
  override name = 'model';

  override onEngineCreated (engine: Engine): void {
    engine.renderer.addRendererFeature(new ModelRendererFeature());
    engine.renderer.addRendererFeature(new SkyboxRendererFeature());
    engine.renderer.addRendererFeature(new ModelRenderModeFeature());
  }

  /**
   * 整个 load 阶段都不会创建 GL 相关的对象，只创建 JS 对象
   * @param scene - 场景
   * @param options - 加载选项
   */
  override onAssetsLoadFinish (scene: Scene, options: SceneLoadOptions): void {
    const runtimeEnv = options.env ?? '';
    const compatibleMode = options.pluginData?.['compatibleMode'] ?? 'gltf';

    //
    PluginHelper.preprocessScene(scene, runtimeEnv, compatibleMode);
    // Add PBR and Unlit shader data
    const pbrShaderData = getPBRShaderData();
    const unlitShaderData = createUnlitShaderData();
    const objectsDataCache = scene.objectsDataCache ??= new Map();

    objectsDataCache.set(pbrShaderData.id, pbrShaderData);
    objectsDataCache.set(unlitShaderData.id, unlitShaderData);
  }

  /**
   * 创建 3D 场景管理器和缓存器
   * @param composition - 合成
   * @param scene - 场景
   */
  override onCompositionCreating (composition: Composition, scene?: Scene): void {
    const props = {
      id: 'ModelPluginItem',
      name: 'ModelPluginItem',
      duration: 9999999,
      endBehavior: spec.END_BEHAVIOR_FORWARD,
    } as unknown as spec.Item;
    const item = new VFXItem(composition.engine, props);

    const modelPluginComponent = item.addComponent(ModelPluginComponent);

    modelPluginComponent.sceneParams = scene ? {
      ...scene.options.pluginData,
      renderSettings: scene.jsonScene.renderSettings,
      runtimeEnv: scene.options.env ?? '',
    } : {};
    composition.addItem(item);
  }
}

/**
 * 插件组件类，实现特定的插件功能
 * @since 2.0.0
 * @internal
 */
@effectsClass(spec.DataType.ModelPluginComponent)
export class ModelPluginComponent extends Component {
  private runtimeEnv = PLAYER_OPTIONS_ENV_EDITOR;
  private compatibleMode = 'gltf';
  private renderSkybox = true;
  private visBoundingBox = false;
  private autoAdjustScene = false;
  /**
   * 渲染插件是否启用动态排序功能
   * 支持在渲染的时候对透明 Mesh 进行动态排序
   */
  private enableDynamicSort = false;
  /**
   * 合成缓存器
   */
  private cache: CompositionCache;
  /**
   * 场景管理器
   */
  scene: PSceneManager;

  sceneParams: Record<string, any>;

  /**
   * 构造函数，创建场景管理器
   * @param engine - 引擎
   */
  constructor (engine: Engine) {
    super(engine);
  }

  override onAwake (): void {
    this.cache = new CompositionCache(this.engine);
    this.scene = new PSceneManager(this.engine);
    this.initial(this.sceneParams);
    sceneManagers.set(this.scene.sceneRendering, this.scene);
  }

  /**
   * 组件后更新，合成相机和场景管理器更新
   * @param dt - 更新间隔
   */
  override onLateUpdate (dt: number): void {
    const composition = this.item.composition as Composition;

    if (this.autoAdjustScene && this.scene.tickCount == 1) {
      // 自动计算场景中的相机位置
      // 更加相机的具体参数，计算出合适的相机观察位置
      // 但只会在第一帧进行更新，主要是用于测试使用
      const cameraObject = composition.camera;
      const viewMatrix = cameraObject.getViewMatrix();
      const cameraDirection = new Vector3(0, 0, 1).applyQuaternion(viewMatrix.getTransform().rotation);
      const cameraFov = cameraObject.fov ?? 45;
      const cameraAspect = cameraObject.aspect ?? 1.0;
      //
      const sceneAABB = this.scene.getSceneAABB();
      const newAABB = sceneAABB.clone().applyMatrix4(viewMatrix);
      const newSize = newAABB.getSize(new Vector3()).multiply(0.5);
      const newWidth = newSize.x;
      const newHeight = newSize.y;
      const finalHeight = newHeight * Math.max(newWidth / newHeight / cameraAspect, 1.0);
      const center = sceneAABB.getCenter(new Vector3());
      const offset = finalHeight / Math.tan(cameraFov * 0.5 * DEG2RAD);
      const position = center.clone().add(cameraDirection.clone().multiply(offset + newSize.z));

      composition.camera.position = position;
    }

    this.scene.tick(dt, composition.camera);
  }

  /**
   * 组件销毁，同时销毁场景管理器和缓存器
   */
  override onDestroy (): void {
    sceneManagers.delete(this.scene.sceneRendering);
    this.scene.dispose();
    // @ts-expect-error
    this.scene = null;
    this.cache.dispose();
    // @ts-expect-error
    this.cache = null;
  }

  /**
   * 组件初始化，初始化场景管理器并更新合成相机
   * @param sceneParams - 场景参数
   */
  initial (sceneParams: Record<string, any>) {
    this.runtimeEnv = sceneParams['runtimeEnv'] ?? this.runtimeEnv;
    this.compatibleMode = sceneParams['compatibleMode'] ?? this.compatibleMode;
    this.renderSkybox = sceneParams['renderSkybox'] ?? this.renderSkybox;
    this.visBoundingBox = sceneParams['visBoundingBox'] ?? this.visBoundingBox;
    this.autoAdjustScene = sceneParams['autoAdjustScene'] ?? this.autoAdjustScene;
    this.enableDynamicSort = sceneParams['enableDynamicSort'] ?? this.enableDynamicSort;

    const composition = this.item.composition as Composition;
    const settings: ModelRenderSettings | undefined = sceneParams['renderSettings'];
    let sun: LightComponent | undefined;
    let maxJointCount = 0;

    for (const item of [composition.sceneRoot, ...composition.items]) {
      if (settings?.sun && !sun) {
        for (const component of item.components) {
          if (component instanceof LightComponent && component.definition.id === settings.sun.id) {
            sun = component;

            break;
          }
        }
      }
      const geometry = item.getComponent(MeshComponent)?.geometry;

      if (geometry instanceof Geometry) {
        const { boneNames } = geometry.getSkinProps();

        if (boneNames) {
          maxJointCount = Math.max(maxJointCount, boneNames.length);
        }
      }
    }

    this.scene.initial({
      componentName: `${composition.id}`,
      renderer: this.engine.renderer,
      sceneRendering: composition.sceneRendering,
      sceneCache: this.cache,
      runtimeEnv: this.runtimeEnv,
      compatibleMode: this.compatibleMode,
      visBoundingBox: this.visBoundingBox,
      enableDynamicSort: this.enableDynamicSort,
      renderSkybox: this.renderSkybox,
      renderSettings: settings,
      sun,
      maxAdditionalLightsCount: sceneParams['maxAdditionalLightsCount'],
      maxJointCount,
    });
  }
}

/**
 * 获取场景管理器，从合成中查找
 * @param component
 * @returns
 */
export function getSceneManager (component?: Component): PSceneManager | undefined {
  return getCompositionSceneManager(component?.item?.composition);
}

export function getCompositionSceneManager (composition?: Composition | null): PSceneManager | undefined {
  return composition ? sceneManagers.get(composition.sceneRendering) : undefined;
}

class ModelRendererFeature extends RendererFeature {
  private pass: MainLightShadowCasterPass;
  private readonly shadowCulling = new DirectionalShadowCulling();

  override create (renderer: Renderer): void {
    this.pass = new MainLightShadowCasterPass(renderer);
  }

  override onCameraPostCull (renderer: Renderer, data: RenderingData): void {
    const scene = sceneManagers.get(data.scene!);

    if (!scene) {
      return;
    }

    const { camera } = data.cameraData!;
    const lighting = LightData.getOrCreate(data, scene);
    const { detail } = renderer.engine.displayServer.renderingDevice.gpuCapability;

    if (!detail.readableDepthStencilTextures || (camera.renderMode !== ViewMode.Lit && camera.renderMode !== ViewMode.Clay)) {
      return;
    }

    const shadow = this.shadowCulling.setup(camera, lighting, detail.maxTextureSize, scene.renderSettings);

    if (!shadow) {
      return;
    }

    const candidates: MeshComponent[] = [];

    // 视锥外的网格也可能向当前视图投射阴影。
    for (const object of data.scene!.renderers) {
      if (object instanceof MeshComponent && object.shadowCastingMode !== ShadowCastingMode.Off) {
        candidates.push(object);
      }
    }

    if (candidates.length) {
      this.shadowCulling.cullShadowCasters(renderer, data.cullResults!, shadow, candidates);
      data.frameData.create(ShadowData).mainLightShadow = shadow;
    }
  }

  override addRenderPasses (renderer: Renderer, data: RenderingData): void {
    if (data.frameData.contains(ShadowData)) {
      const shadow = data.frameData.get(ShadowData).mainLightShadow!;

      if (this.pass.setup(data.cullResults!, shadow)) {
        renderer.enqueuePass(this.pass);
      }
    }
  }

  override dispose (): void {
    this.pass.dispose();
  }
}
