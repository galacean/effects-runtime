import type {
  Engine, HitTestBoxParams, HitTestCustomParams, HitTestSphereParams, Renderer,
} from '@galacean/effects';
import {
  DrawPass, HitTestType, Behaviour, RendererComponent, Texture, VFXItem, effectsClass, spec, AnimationClip, math,
  ArrowComponent, BillboardComponent, PLAYER_OPTIONS_ENV_EDITOR,
} from '@galacean/effects';
import type {
  ModelItemBounding, ModelLightComponentData,
  ModelMeshComponentData, ModelSkyboxComponentData, AnimationComponentData,
} from '../index';
import type { PSceneManager, Ray, Vector2 } from '../runtime';
import { PLight, PMesh, PSkybox, Vector3 } from '../runtime';
import { SKYBOX_RENDER_GROUP } from '../runtime/skybox-renderer-feature';
import { RayIntersectsBoxWithRotation } from '../utility';
import { getSceneManager } from './model-plugin';

/**
 * 插件 Mesh 组件类，支持 3D Mesh 渲染能力
 * @since 2.0.0
 */
@effectsClass(spec.DataType.MeshComponent)
export class ModelMeshComponent extends RendererComponent {
  /** @hidden */
  drawModes: DrawPass = DrawPass.Default | DrawPass.Wireframe;
  /**
   * 内部 Mesh 对象
   */
  content: PMesh;
  /**
   * 参数
   */
  data?: ModelMeshComponentData;
  /**
   * 包围盒
   */
  bounding?: ModelItemBounding;
  /**
   * 场景管理器
   */
  sceneManager?: PSceneManager;
  /**
   * morph 动画权重
   */
  morphWeights: number[] = [];

  private firstUpdate = true;

  /**
   * 构造函数，只保存传入参数，不在这里创建内部对象
   * @param engine - 引擎
   * @param data - Mesh 参数
   */
  constructor (engine: Engine, data?: ModelMeshComponentData) {
    super(engine);
    if (data) {
      this.fromData(data);
    }
  }

  /**
   * 组件开始，需要创建内部对象，更新父元素信息和添加到场景管理器中
   */
  override onStart (): void {
    this.sceneManager = getSceneManager(this);
    this.createContent();
    this.priority = this.item.renderOrder;
    this.sceneManager?.addItem(this.content);
    if (this.item.parentId && this.item.parent) {
      this.content.updateParentInfo(this.item.parentId, this.item.parent);
    }
    this.setVisible(true);
    this.item.getHitTestParams = this.getHitTestParams;
  }

  /**
   * 组件更新，更新内部对象状态
   * @param dt - 更新间隔
   */
  override onUpdate (dt: number): void {
    if (this.sceneManager) {
      this.content.build(this.sceneManager);

      if (this.firstUpdate) {
        this.materials = this.content.subMeshes.map(subMesh => subMesh.getEffectsMaterial());
        this.firstUpdate = false;
      }
    }

    this.content.update();
  }

  /**
   * 组件晚更新，晚更新内部对象状态
   * @param dt - 更新间隔
   */
  override onLateUpdate (dt: number): void {
    this.content.lateUpdate();
  }

  /**
   * 组件渲染，需要检查可见性
   * @param renderer - 渲染器
   * @returns
   */
  override render (renderer: Renderer) {
    if ((renderer.renderingData.drawPass & this.drawModes) === 0 || !this.getVisible() || !this.sceneManager) {
      return;
    }

    this.maskProcessor.applyMasks(renderer, this);
    this.content.render(this.sceneManager, renderer);
  }

  override onDisable (): void {
    super.onDisable();
    if (this.content) {
      for (const subMesh of this.content.subMeshes) {
        subMesh.releaseWireframe();
      }
    }
  }

  /**
   * 组件销毁，需要重场景管理器中删除
   */
  override onDestroy (): void {
    this.sceneManager?.removeItem(this.content);
    this.sceneManager = undefined;
    this.content?.dispose();
  }

  /**
   * 反序列化，记录传入参数
   * @param data - 组件参数
   */
  override fromData (data: ModelMeshComponentData): void {
    super.fromData(data);
    this.data = {
      ...data,
      materials: [],
    };

    this.data.rootBone = data.rootBone ? this.findObject(data.rootBone, VFXItem) : undefined;
    this.data.geometry = this.findObject(data.geometry);

    if (data.materials) {
      for (let i = 0; i < data.materials.length; i++) {
        this.data.materials[i] = this.findObject(data.materials[i]);
      }
    }
  }

  /**
   * 创建内部对象
   */
  createContent () {
    if (this.data) {
      const bounding = this.data.interaction;

      this.bounding = bounding && JSON.parse(JSON.stringify(bounding));

      this.content = new PMesh(this.engine, this.item.name, this.data, this, this.item.parentId);
    }
  }

  /**
   * 设置当前 Mesh 的可见性。
   * @param visible - true：可见，false：不可见
   */
  setVisible (visible: boolean) {
    this.content?.onVisibleChanged(visible);
  }

  /**
   * 获取当前 Mesh 的可见性。
   */
  getVisible (): boolean {
    return this.content?.visible ?? false;
  }

  /**
   * 获取点击测试参数，根据元素包围盒进行相交测试，Mesh 对象会进行更加精确的点击测试
   * @param force - 是否强制进行点击测试
   * @returns 点击测试参数
   */
  getHitTestParams = (force?: boolean): HitTestBoxParams | HitTestSphereParams | HitTestCustomParams | undefined => {
    this.computeBoundingBox();
    const bounding = this.bounding;

    if (bounding && (force || Number.isInteger(bounding.behavior))) {
      const type = bounding.type;

      if (type === spec.ModelBoundingType.box) {
        if (this.content instanceof PMesh) {
          const mesh = this.content;
          const customHitTest: HitTestCustomParams = {
            behavior: bounding.behavior as number,
            type: HitTestType.custom,
            clipMasks:this.frameClipMasks,
            collect: function (ray: Ray, pointInCanvas: Vector2) {
              const result = mesh.hitTesting(ray.origin, ray.direction);

              return result;
            },
          };

          return customHitTest;
        } else {
          const worldMatrixData = this.transform.getWorldMatrix();
          const customHitTest: HitTestCustomParams = {
            behavior: bounding.behavior as number,
            type: HitTestType.custom,
            clipMasks:this.frameClipMasks,
            collect: function (ray: Ray, pointInCanvas: Vector2) {
              const result = RayIntersectsBoxWithRotation(ray, worldMatrixData, bounding);

              return result;
            },
          };

          return customHitTest;
        }
      } else if (type === spec.ModelBoundingType.sphere) {
        const pos = new Vector3();

        this.transform.assignWorldTRS(pos);
        const center = new Vector3();

        if (bounding.center) {
          center.setFromArray(bounding.center);
        }

        center.add(pos);

        return {
          type: type as unknown as HitTestType.sphere,
          behavior: bounding.behavior as number,
          radius: bounding.radius || 0,
          center,
          clipMasks:this.frameClipMasks,
        };
      }
    }
  };

  override getBoundingBox (out = new math.Box3()): math.Box3 {
    return this.content
      ? out.copyFrom(this.content.computeBoundingBox(this.transform.getWorldMatrix()))
      : out.makeEmpty();
  }

  /** 根据当前网格的几何边界更新交互碰撞盒。 */
  computeBoundingBox (): ModelItemBounding | undefined {
    if (this.content && this.content instanceof PMesh) {
      const bbox = this.getBoundingBox();
      const center = bbox.getCenter(new Vector3());
      const size = bbox.getSize(new Vector3());

      this.bounding = {
        behavior: this.bounding?.behavior,
        type: spec.ModelBoundingType.box,
        center: [center.x, center.y, center.z],
        size: [size.x, size.y, size.z],
      };

      return this.bounding;
    } else {
      return;
    }
  }
}

/**
 * 插件天空盒组件类，支持 3D 天空盒渲染能力
 * @since 2.0.0
 */
@effectsClass(spec.DataType.SkyboxComponent)
export class ModelSkyboxComponent extends RendererComponent {
  private billboard?: BillboardComponent;

  /**
   * 内部天空盒对象
   */
  content: PSkybox;
  /**
   * 天空盒参数
   */
  data?: ModelSkyboxComponentData;
  /** Shared background, reflection and irradiance resource. */
  environmentTexture?: Texture;
  /** Linear intensity applied when displaying an HDR background. */
  backgroundIntensity = 1;
  /**
   * 场景管理器
   */
  sceneManager?: PSceneManager;

  /**
   * 构造函数，只保存传入参数，不在这里创建内部对象
   * @param engine - 引擎
   * @param data - Mesh 参数
   */
  constructor (engine: Engine, data?: ModelSkyboxComponentData) {
    super(engine);
    if (data) {
      this.fromData(data);
    }
  }

  /**
   * 创建本次进入场景时使用的天空盒数据
   */
  override onAwake (): void {
    this.createContent();
    this.priority = this.item.renderOrder;
    this.setVisible(true);
    if (this.engine.env === PLAYER_OPTIONS_ENV_EDITOR) {
      this.billboard = this.item.addComponent(BillboardComponent);
      this.billboard.isVisualizationComponent = true;
      this.billboard.icon = 'skybox';
    }
  }

  override onEnable (): void {
    this.item.composition?.sceneRendering.addRenderer(this, SKYBOX_RENDER_GROUP);
    this.sceneManager = getSceneManager(this);
    this.sceneManager?.addItem(this.content);
  }

  override onDisable (): void {
    this.sceneManager?.removeItem(this.content);
    this.sceneManager = undefined;
    this.item.composition?.sceneRendering.removeRenderer(this, SKYBOX_RENDER_GROUP);
  }

  override render (renderer: Renderer) {
    const scene = this.sceneManager;

    if (!scene || scene.skybox !== this.content || !this.getVisible() || !this.content.renderable) { return; }

    this.material = this.content.build(scene).material;
    this.maskProcessor.applyMasks(renderer, this);
    this.content.render(scene, renderer);
  }

  override onDestroy (): void {
    this.billboard?.dispose();
    this.billboard = undefined;
    this.content?.dispose();
  }

  override fromData (data: ModelSkyboxComponentData): void {
    super.fromData(data);
    this.environmentTexture = this.findObject(data.environmentTexture, Texture);
    this.backgroundIntensity = data.backgroundIntensity ?? 1;

    this.data = {
      ...data,
      environmentTexture: this.environmentTexture,
    };
    if (this.content) {
      this.content.setSource(this.data);
      this.sceneManager?.configureSkybox(this.content);
    }
  }

  createContent () {
    this.content = new PSkybox(this.item.name, this.data, this);
  }

  /**
   * 设置当前可见性。
   * @param visible - true：可见，false：不可见
   */
  setVisible (visible: boolean) {
    this.content?.onVisibleChanged(visible);
  }

  /**
   * 获取当前可见性。
   */
  getVisible (): boolean {
    return this.content?.visible ?? false;
  }
}

/**
 * 插件灯光组件类，支持 3D 灯光能力
 * @since 2.0.0
 */
@effectsClass(spec.DataType.LightComponent)
export class ModelLightComponent extends Behaviour {
  private billboard?: BillboardComponent;
  private arrow?: ArrowComponent;

  /**
   * 内部灯光对象
   */
  content: PLight;
  /**
   * 参数
   */
  data?: ModelLightComponentData;

  /**
   * 构造函数，只保存传入参数，不在这里创建内部对象
   * @param engine - 引擎
   * @param data - Mesh 参数
   */
  constructor (engine: Engine, data?: ModelLightComponentData) {
    super(engine);
    if (data) {
      this.fromData(data);
    }
  }

  override onAwake (): void {
    if (this.engine.env !== PLAYER_OPTIONS_ENV_EDITOR) { return; }
    this.billboard = this.item.addComponent(BillboardComponent);
    this.billboard.isVisualizationComponent = true;
    this.updateVisualization();
  }

  override onEnable (): void {
    this.updateArrowColor();
  }

  override onDisable (): void {
    this.updateArrowColor();
  }

  private updateArrowColor (): void {
    if (!this.arrow || !this.data) { return; }
    if (!this.enabled) {
      this.arrow.color.set(135 / 255, 116 / 255, 50 / 255);

      return;
    }
    const color = this.content?.color ?? new math.Vector3(this.data.color.r, this.data.color.g, this.data.color.b);

    this.arrow.color.set(math.Color.linearToGamma(color.x), math.Color.linearToGamma(color.y), math.Color.linearToGamma(color.z));
  }

  private updateVisualization (): void {
    if (!this.billboard || !this.data) { return; }
    this.billboard.icon = 'light-' + this.data.lightType;
    if (this.data.lightType === spec.LightType.directional || this.data.lightType === spec.LightType.spot) {
      this.arrow ??= this.item.addComponent(ArrowComponent);
      this.arrow.isVisualizationComponent = true;
      this.updateArrowColor();
    } else {
      this.arrow?.dispose();
      this.arrow = undefined;
    }
  }

  override onApplyAnimationProperties (): void {
    this.updateVisualization();
  }

  /** 组件开始时创建运行时对象并添加到场景管理器。 */
  override onStart (): void {
    this.createContent();
    const scene = getSceneManager(this);

    scene?.addItem(this.content);
    this.setVisible(true);
  }

  /**
   * 组件更新，更新内部对象状态
   * @param dt - 更新间隔
   */
  override onUpdate (dt: number): void {
    this.content.update();
    this.updateArrowColor();
  }

  /**
   * 组件销毁
   */
  override onDestroy (): void {
    this.billboard?.dispose();
    this.arrow?.dispose();
    this.billboard = undefined;
    this.arrow = undefined;
    if (this.content) {
      getSceneManager(this)?.removeItem(this.content);
      this.content.dispose();
    }
  }

  /**
   * 反序列化，记录传入参数
   * @param data - 组件参数
   */
  override fromData (data: ModelLightComponentData): void {
    super.fromData(data);

    this.data = data;
    this.updateVisualization();
  }

  /**
   * 创建内部对象
   */
  createContent () {
    if (this.data) {
      const lightData = this.data;

      this.content = new PLight(this.item.name, lightData, this);
    }
  }

  /**
   * 设置当前可见性。
   * @param visible - true：可见，false：不可见
   */
  setVisible (visible: boolean) {
    this.content?.onVisibleChanged(visible);
  }

  /**
   * 获取当前 Mesh 的可见性。
   */
  getVisible (): boolean {
    return this.content?.visible ?? false;
  }
}

/**
 * 插件动画组件类，支持 3D 动画能力
 * @since 2.0.0
 */
@effectsClass(spec.DataType.AnimationComponent)
export class AnimationComponent extends Behaviour {
  /**
   * 参数
   */
  data?: AnimationComponentData;

  elapsedTime = 0;
  animation = -1;
  clips: ModelAnimationClip[] = [];
  /**
   * 构造函数，只保存传入参数，不在这里创建内部对象
   * @param engine - 引擎
   */
  constructor (engine: Engine) {
    super(engine);
  }

  /**
   * 组件开始，需要创建内部对象和添加到场景管理器中
   */
  override onStart (): void {
    this.elapsedTime = 0;
  }

  /**
   * 组件更新，更新内部对象状态
   * @param dt - 更新间隔
   */
  override onUpdate (dt: number): void {
    this.elapsedTime += dt * 0.001;
    if (this.animation >= 0 && this.animation < this.clips.length) {
      this.clips[this.animation].sampleAnimation(this.item, this.elapsedTime);
    }
  }

  /**
   * 组件销毁
   */
  override onDestroy (): void {

  }

  /**
   * 反序列化，记录传入参数
   * @param data - 组件参数
   */
  override fromData (data: AnimationComponentData): void {
    super.fromData(data);
    this.data = data;
    //
    this.name = data.name ?? '<empty>';
    this.animation = data.animation ?? -1;
    this.clips = [];
    data.animationClips.forEach(clipData => {
      const clipObj = new ModelAnimationClip(this.engine);
      const animationClip = this.findObject<AnimationClip>(clipData);

      clipObj.setFromAnimationClip(animationClip);
      this.clips.push(clipObj);
    });
  }
}

class ModelAnimationClip extends AnimationClip {
  path2Node: Record<string, VFXItem> = {};

  override sampleAnimation (vfxItem: VFXItem, time: number) {
    const duration = this.duration;
    const life = Math.max(0, time) % duration;

    for (const curve of this.positionCurves) {
      const value = curve.keyFrames.getValue(life % this.duration);
      const target = this.getTargetItem(vfxItem, curve.path);

      target?.transform.setPosition(value.x, value.y, value.z);
    }

    for (const curve of this.rotationCurves) {
      const value = curve.keyFrames.getValue(life % this.duration);
      const target = this.getTargetItem(vfxItem, curve.path);

      target?.transform.setQuaternion(value.x, value.y, value.z, value.w);
    }

    for (const curve of this.scaleCurves) {
      const value = curve.keyFrames.getValue(life % this.duration);
      const target = this.getTargetItem(vfxItem, curve.path);

      target?.transform.setScale(value.x, value.y, value.z);
    }

    for (const curve of this.floatCurves) {
      const value = curve.keyFrames.getValue(life % this.duration);
      const target = this.getTargetItem(vfxItem, curve.path);

      if (curve.className === 'ModelMeshComponent') {
        const component = target?.getComponent(ModelMeshComponent);

        if (component) {
          const properties = curve.property.split('.');

          setProperty(component, properties, value);
        } else {
          console.error('Can\'t find mesh component.');
        }
      } else {
        console.warn(`Ignore curve: className ${curve.className}.`);
      }
    }
  }

  setFromAnimationClip (clip: AnimationClip) {
    this.duration = clip.duration;
    this.positionCurves = clip.positionCurves.slice();
    this.rotationCurves = clip.rotationCurves.slice();
    this.scaleCurves = clip.scaleCurves.slice();
    this.floatCurves = clip.floatCurves.slice();
  }

  getTargetItem (rootItem: VFXItem, path: string) {
    if (this.path2Node[path]) {
      return this.path2Node[path];
    }

    const target = findAnimationTarget(rootItem, path);

    if (!target) {
      throw new Error(`Can't find path in tree ${rootItem.id}, ${path}.`);
    }
    this.path2Node[path] = target;

    return target;
  }
}

// A slash can be part of a glTF node name. Prefer the usual hierarchy, then
// try a longer name at this level if the remaining path does not resolve.
function findAnimationTarget (parent: VFXItem, path: string, start = 0): VFXItem | undefined {
  for (let end = path.indexOf('/', start); end !== -1; end = path.indexOf('/', end + 1)) {
    const name = path.slice(start, end);
    const child = parent.children.find(item => item.name === name);

    if (child) {
      const target = findAnimationTarget(child, path, end + 1);

      if (target) {
        return target;
      }
    }
  }
  const name = path.slice(start);

  return parent.children.find(item => item.name === name);
}

function setProperty<T> (obj: Object, properties: string[], value: T) {
  const len = properties.length;
  let current: any = obj;

  for (let i = 0; i < len - 1; i++) {
    const propName = properties[i];

    if (!(propName in current) || typeof current[propName] !== 'object') {
      console.error(`Invalid properties ${properties}.`);

      return;
    }
    current = current[propName];
  }

  current[properties[len - 1]] = value;
}
