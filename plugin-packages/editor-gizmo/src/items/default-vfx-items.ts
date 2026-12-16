/* eslint-disable @typescript-eslint/no-extraneous-class */
import {
  AssetManager, CameraController, type Component, type Composition, CompositionComponent,
  type Constructor, EffectComponent, FrameComponent, getClass, InteractComponent, Material, math,
  ParticleSystem, PostProcessVolume, ShapeComponent, spec, SpriteComponent, TextComponent,
  type Texture, TimelineAsset, VertexElementType, type VFXItem,
} from '@galacean/effects';
import {
  fetchUnlitShaderCode, ModelLightComponent, ModelMeshComponent, ModelSkyboxComponent, ModelTreeComponent,
} from '@galacean/effects-plugin-model';
import { AudioComponent, AudioPlayer, VideoComponent } from '@galacean/effects-plugin-multimedia';
import { RichTextComponent } from '@galacean/effects-plugin-rich-text';
import { createPrimitiveGeometry, PrimitiveType } from '../geometry/primitives';
import type { SpineData } from './scene-item-data';
import { VFXItemFactory } from './vfx-item-factory';

type ItemCreator<Args extends unknown[] = []> = (
  composition: Composition, parent?: VFXItem | null, name?: string, ...args: Args
) => VFXItem;

function defineItem<Args extends unknown[] = []> (
  type: spec.ItemType,
  defaultName: string,
  initialize?: (item: VFXItem, composition: Composition, ...args: Args) => void,
): ItemCreator<Args> {
  return (composition, parent = null, name = defaultName, ...args) =>
    VFXItemFactory.createWithInitializer(composition, parent, name, item => {
      item.type = type;
      initialize?.(item, composition, ...args);
    });
}

function componentData<T extends spec.DataType> (component: Component, dataType: T) {
  return { id: component.getInstanceId(), dataType, item: { id: component.item.getInstanceId() } };
}

/** 特效和模型使用独立的几何与材质，以便单独编辑和释放。 */
function createSurface (item: VFXItem, primitive: PrimitiveType) {
  const geometry = createPrimitiveGeometry(item.engine, primitive, {});
  const { vertexShaderCode, fragmentShaderCode } = fetchUnlitShaderCode();
  const material = Material.create(item.engine, { shader: { vertex: vertexShaderCode, fragment: fragmentShaderCode } });

  // 编辑器几何使用的属性名与运行时着色器的顶点语义不同。
  const attributes = [
    ['a_Position', VertexElementType.Position],
    ['a_Normal', VertexElementType.Normal],
    ['a_UV1', VertexElementType.TexCoord0],
  ] as const;

  for (const [name, kind] of attributes) {
    const view = geometry.getVertexBuffer(name);

    if (view) {
      geometry.setVerticesBuffer({ ...view, kind });
    }
  }
  material.enableMacro('MATERIAL_UNLIT');
  material.enableMacro('MATERIAL_METALLICROUGHNESS');
  material.setColor('_BaseColorFactor', new math.Color(1, 1, 1, 1));

  return { geometry: { id: geometry.getInstanceId() }, materials: [{ id: material.getInstanceId() }] };
}

/** 创建内置类型 VFXItem，默认挂到目标合成的场景根节点。 */
export class DefaultVFXItems {
  /** 按元素类型创建。天空盒需要传入环境纹理，预合成默认使用空时间轴。 */
  static createByType (
    composition: Composition,
    type: spec.ItemType,
    parent: VFXItem | null = null,
    name?: string,
    environment?: Texture,
  ): VFXItem {
    if (type === spec.ItemType.skybox) {
      return DefaultVFXItems.createSkybox(composition, parent, name, environment);
    }

    return creators[type](composition, parent, name);
  }

  /** 错误元素占位，不挂载组件。 */
  static readonly createBase = defineItem(spec.ItemType.base, 'NewBase');

  /** 创建空元素。 */
  static readonly createEmpty = defineItem(spec.ItemType.null, 'NewVFXItem');

  /** 创建节点。 */
  static readonly createNode = defineItem(spec.ItemType.node, 'NewNode');

  /** 创建插件元素，可在名称后传入需要挂载的组件类型。 */
  static readonly createPlugin = defineItem(spec.ItemType.plugin, 'NewPlugin', (item, composition, ...types: Constructor<Component>[]) => {
    for (const type of types) {
      item.addComponent(type);
    }
  });

  /** 创建画板。 */
  static readonly createFrame = defineItem(spec.ItemType.null, 'NewFrame', item => item.addComponent(FrameComponent));

  /** 创建形状元素。 */
  static readonly createShapeItem = defineItem(spec.ItemType.shape, 'NewShape', item => item.addComponent(ShapeComponent));

  /** 创建图片元素。 */
  static readonly createSprite = defineItem(spec.ItemType.sprite, 'NewSprite', item => item.addComponent(SpriteComponent));

  /** 创建图片生成器。 */
  static readonly createImageGenerator = defineItem(spec.ItemType.sprite, 'NewImageGenerator', item => {
    item.addComponent(SpriteComponent);
    item.definition.content = { generatorType: 'image' };
  });

  /** 创建视频生成器。 */
  static readonly createVideoGenerator = defineItem(spec.ItemType.sprite, 'NewVideoGenerator', item => {
    item.addComponent(SpriteComponent);
    item.definition.content = { generatorType: 'video' };
  });

  /** 创建文本元素。 */
  static readonly createText = defineItem(spec.ItemType.text, 'NewText', item => item.addComponent(TextComponent));

  /** 创建富文本元素。 */
  static readonly createRichText = defineItem(spec.ItemType.richtext, 'NewRichText', item => item.addComponent(RichTextComponent));

  /** 创建视频元素。 */
  static readonly createVideo = defineItem(spec.ItemType.video, 'NewVideo', item => item.addComponent(VideoComponent));

  /** 创建音频元素，可在创建时传入音频，也可稍后调用 setAudioSource。 */
  static readonly createAudio = defineItem(spec.ItemType.audio, 'NewAudio', (item, composition, source?: AudioBuffer | HTMLAudioElement) => {
    item.addComponent(AudioComponent).audioPlayer = new AudioPlayer(item.engine, source);
  });

  /** 创建粒子系统。 */
  static readonly createParticle = defineItem(spec.ItemType.particle, 'NewParticle', (item, composition) => {
    const particle = item.addComponent(ParticleSystem);

    item.duration = composition.getDuration() || 5;
    particle.fromData({
      ...componentData(particle, spec.DataType.ParticleSystem),
      options: {
        maxCount: 100, looping: true,
        startLifetime: [spec.ValueType.CONSTANT, 2],
        startSize: [spec.ValueType.CONSTANT, 0.15],
        startColor: [spec.ValueType.RGBA_COLOR, [1, 1, 1, 1]],
      },
      emission: { rateOverTime: [spec.ValueType.CONSTANT, 10], bursts: [] },
      positionOverLifetime: { startSpeed: [spec.ValueType.CONSTANT, 0.5] },
      renderer: { renderMode: spec.RenderMode.BILLBOARD, anchor: [0, 0] },
    });
  });

  /** 创建点击交互区域。 */
  static readonly createInteract = defineItem(spec.ItemType.interact, 'NewInteract', item => {
    const interact = item.addComponent(InteractComponent);
    const content: spec.InteractContent = {
      options: { type: spec.InteractType.CLICK, behavior: spec.InteractBehavior.NONE },
    };

    // 点击检测仍会读取元素的原始 content。
    item.fromData({
      id: item.getInstanceId(), dataType: spec.DataType.VFXItemData, name: item.name, type: item.type,
      duration: item.duration, endBehavior: item.endBehavior, components: [{ id: interact.getInstanceId() }], content,
    });
    interact.fromData({ ...componentData(interact, spec.DataType.InteractComponent), ...content });
  });

  /** 创建相机，默认启用控制器以更新合成视角。 */
  static readonly createCamera = defineItem(spec.ItemType.camera, 'NewCamera', item => {
    const camera = item.addComponent(CameraController);

    item.setPosition(0, 0, 8);
    camera.fromData({
      ...componentData(camera, spec.DataType.CameraController),
      enabled: true,
      options: { fov: 60, near: 0.1, far: 100, clipMode: spec.CameraClipMode.portrait },
    });
  });

  /** 创建点光源。 */
  static readonly createLight = defineItem(spec.ItemType.light, 'NewLight', item => {
    const light = item.addComponent(ModelLightComponent);

    light.fromData({
      ...componentData(light, spec.DataType.LightComponent),
      lightType: spec.LightType.point, color: { r: 1, g: 1, b: 1, a: 1 }, intensity: 1, range: 10,
    });
  });

  /** 创建模型节点树。 */
  static readonly createTree = defineItem(spec.ItemType.tree, 'NewTree', item => item.addComponent(ModelTreeComponent));

  /** 创建单位立方体网格。 */
  static readonly createMesh = defineItem(spec.ItemType.mesh, 'NewMesh', item => {
    const mesh = item.addComponent(ModelMeshComponent);

    mesh.fromData({
      ...componentData(mesh, spec.DataType.MeshComponent),
      ...createSurface(item, PrimitiveType.Box),
      interaction: { type: spec.ModelBoundingType.box, center: [0, 0, 0], size: [1, 1, 1] },
    });
  });

  /** 使用已加载的环境纹理创建天空盒。缺少纹理时抛出异常。 */
  static readonly createSkybox = defineItem(spec.ItemType.skybox, 'NewSkybox', (item, composition, environment?: Texture) => {
    if (!environment) {
      throw new Error('A skybox requires an environment texture.');
    }
    const skybox = item.addComponent(ModelSkyboxComponent);

    skybox.fromData({
      ...componentData(skybox, spec.DataType.SkyboxComponent),
      renderable: true, intensity: 1, reflectionsIntensity: 1,
      environmentTexture: { id: environment.getInstanceId() },
    });
  });

  /** 创建 Spine 元素，需先引入 Spine 插件。 */
  static readonly createSpine = defineItem(spec.ItemType.spine, 'NewSpine', (item, composition, data?: SpineData) => {
    const SpineComponent: Constructor<Component> | undefined = getClass(spec.DataType.SpineComponent);

    if (!SpineComponent) {
      throw new Error('Import the Spine plugin before creating a Spine item.');
    }
    const spine = item.addComponent(SpineComponent);
    const props = {
      ...data,
      options: { activeSkin: 'default', activeAnimation: [], spine: 0, resizeRule: 0, startSize: 1, ...data?.options },
      ...componentData(spine, spec.DataType.SpineComponent),
    };

    item.duration = composition.getDuration() || 5;
    spine.fromData(props);
  });

  /** 创建带有单位平面的特效元素。 */
  static readonly createEffect = defineItem(spec.ItemType.effect, 'NewEffect', item => {
    const effect = item.addComponent(EffectComponent);

    effect.fromData({
      ...componentData(effect, spec.DataType.EffectComponent),
      ...createSurface(item, PrimitiveType.Plane),
      _priority: item.renderOrder,
    });
  });

  /** 创建后处理体积。 */
  static readonly createPostProcessVolume = defineItem(spec.ItemType.postProcessVolume, 'NewPostProcessVolume',
    item => item.addComponent(PostProcessVolume));

  /** 创建空预合成。 */
  static readonly createComposition = defineItem(spec.ItemType.composition, 'NewComposition', (item, composition) => {
    const component = item.addComponent(CompositionComponent);
    const timeline = new TimelineAsset(item.engine);

    item.duration = composition.getDuration() || 5;
    component.fromData({
      ...componentData(component, spec.DataType.CompositionComponent),
      timelineAsset: { id: timeline.getInstanceId() }, sceneBindings: [],
    });
  });

  /** 从动效地址或场景数据加载并创建预合成。 */
  static async createEffects (
    composition: Composition,
    effects: string | spec.JSONScene,
    parent: VFXItem | null = null,
    name = 'NewEffects',
  ): Promise<VFXItem> {
    const scene = await AssetManager.loadScene(effects, { autoplay: false });
    const vfxItem = scene.instantiate(composition);

    vfxItem.name = name;
    vfxItem.type = spec.ItemType.composition;
    vfxItem.getComponent(CompositionComponent).endBehavior = vfxItem.endBehavior;
    vfxItem.setParent(parent ?? composition.sceneRoot);

    return vfxItem;
  }
}

const creators: Record<Exclude<spec.ItemType, spec.ItemType.skybox>, ItemCreator> = {
  [spec.ItemType.base]: DefaultVFXItems.createBase,
  [spec.ItemType.sprite]: DefaultVFXItems.createSprite,
  [spec.ItemType.particle]: DefaultVFXItems.createParticle,
  [spec.ItemType.null]: DefaultVFXItems.createEmpty,
  [spec.ItemType.interact]: DefaultVFXItems.createInteract,
  [spec.ItemType.plugin]: DefaultVFXItems.createPlugin,
  [spec.ItemType.camera]: DefaultVFXItems.createCamera,
  [spec.ItemType.composition]: DefaultVFXItems.createComposition,
  [spec.ItemType.spine]: DefaultVFXItems.createSpine,
  [spec.ItemType.mesh]: DefaultVFXItems.createMesh,
  [spec.ItemType.tree]: DefaultVFXItems.createTree,
  [spec.ItemType.text]: DefaultVFXItems.createText,
  [spec.ItemType.light]: DefaultVFXItems.createLight,
  [spec.ItemType.effect]: DefaultVFXItems.createEffect,
  [spec.ItemType.shape]: DefaultVFXItems.createShapeItem,
  [spec.ItemType.postProcessVolume]: DefaultVFXItems.createPostProcessVolume,
  [spec.ItemType.node]: DefaultVFXItems.createNode,
  [spec.ItemType.video]: DefaultVFXItems.createVideo,
  [spec.ItemType.audio]: DefaultVFXItems.createAudio,
  [spec.ItemType.richtext]: DefaultVFXItems.createRichText,
};
