import { generateGUID, spec } from '@galacean/effects';
import {
  AreaLightType, BakeMode, createUnlitShaderData, getGeometryDataFromPropsList, getPBRShaderData,
  REFLECTION_PROBE_COMPONENT, ReflectionProbeClearFlags, ReflectionProbeMode, ReflectionProbeRefreshMode,
  ReflectionProbeResolution, ReflectionProbeTimeSlicingMode, type LightComponentOptions, type ModelLightType, type ReflectionProbeOptions,
} from '@galacean/effects-plugin-model';
import { createPrimitiveGeometryProps, PrimitiveType, type PrimitiveGeometryOptions } from '../geometry/primitives';

export type SpineData = Pick<spec.SpineComponent, 'renderer' | 'trackMatte'> & {
  options: spec.PluginSpineOption & { startSize?: number },
  resource?: spec.SpineComponent['resource'] & { cache?: object, editorResourceID?: string },
  cache?: object,
};

export interface SceneItemOptions {
  type: spec.ItemType,
  label: string,
  /** Mesh presets use a PBR material. */
  primitive?: PrimitiveType,
  lightType?: ModelLightType,
  reflectionProbe?: boolean,
  cameraEnabled?: boolean,
  /** A loaded scene already supplies built-in shaders through the model plugin. */
  includeBuiltinShaders?: boolean,
  /** Required for skybox items. */
  environmentTexture?: spec.DataPath,
  frame?: boolean,
  generatorType?: 'image' | 'video',
  audio?: HTMLAudioElement | AudioBuffer,
  spine?: SpineData,
}

const primitiveSizes: Record<PrimitiveType, PrimitiveGeometryOptions> = {
  [PrimitiveType.Box]: { width: 1, height: 1, depth: 1 },
  [PrimitiveType.Sphere]: { radius: 0.5, widthSegments: 32, heightSegments: 16 },
  [PrimitiveType.Cylinder]: { radius: 0.5, height: 1, radialSegments: 32 },
  [PrimitiveType.Cone]: { radius: 0.5, height: 1, radialSegments: 32 },
  [PrimitiveType.Plane]: { width: 10, height: 10, widthSegments: 10, heightSegments: 10, horizontal: true },
  [PrimitiveType.Torus]: { radius: 0.375, tube: 0.125, radialSegments: 16, tubularSegments: 48 },
};

/** Build the same item and reference definitions for saved scenes and live editor items. */
export function createSceneItemData (entry: SceneItemOptions, duration: number): {
  item: spec.VFXItemData & { transform: spec.TransformData, visible: boolean },
  objects: spec.EffectsObjectData[],
} {
  const id = generateGUID(), objects: spec.EffectsObjectData[] = [];
  const component = (dataType: spec.DataType, data: Record<string, unknown> = {}) => {
    const result = { id: generateGUID(), dataType, item: { id }, enabled: true, ...data };

    objects.push(result);

    return { id: result.id };
  };
  const components: { id: string }[] = [];
  const position = { x: 0, y: 0, z: 0 };
  const renderer = { renderMode: spec.RenderMode.MESH, anchor: [0.5, 0.5] };
  const interaction = { options: { type: spec.InteractType.CLICK, behavior: spec.InteractBehavior.NONE } };
  const typography = { text: entry.label, fontFamily: 'sans-serif', fontSize: 40,
    textColor: entry.type === spec.ItemType.richtext ? [255, 255, 255, 1] : [1, 1, 1, 1],
    fontWeight: spec.TextWeight.normal, fontStyle: spec.FontStyle.normal, letterSpace: 0,
    textAlign: spec.TextAlignment.middle, textVerticalAlign: spec.TextVerticalAlign.middle, lineHeight: 40,
    textWidth: 200, textHeight: 50, maxTextWidth: 4, maxTextHeight: 1, wrapEnabled: false, useLegacyRichText: false };

  if (entry.type === spec.ItemType.sprite) {
    components.push(component(spec.DataType.SpriteComponent, { options: { startColor: [1, 1, 1, 1] }, renderer }));
  } else if (entry.type === spec.ItemType.video) {
    components.push(component(spec.DataType.VideoComponent, { options: { startColor: [1, 1, 1, 1], playbackRate: 1, volume: 1, muted: false, transparent: false }, renderer }));
  } else if (entry.type === spec.ItemType.audio) {
    const audio = entry.audio ? { id: generateGUID() } : undefined;

    if (audio) {
      const asset = { ...audio, dataType: 'DataAsset' as spec.DataType, data: entry.audio };

      objects.push(asset);
    }
    components.push(component(spec.DataType.AudioComponent, { options: { playbackRate: 1, volume: 1, muted: false, audio } }));
  } else if (entry.type === spec.ItemType.shape) {
    components.push(component(spec.DataType.ShapeComponent, { type: spec.ShapePrimitiveType.Rectangle, width: 1, height: 1, roundness: 0,
      fills: [{ type: spec.FillType.Solid, color: { r: 1, g: 1, b: 1, a: 1 } }], strokes: [] }));
  } else if (entry.type === spec.ItemType.text || entry.type === spec.ItemType.richtext) {
    components.push(component(entry.type === spec.ItemType.text ? spec.DataType.TextComponent : spec.DataType.RichTextComponent, { options: typography, renderer }));
  } else if (entry.type === spec.ItemType.particle) {
    components.push(component(spec.DataType.ParticleSystem, { options: { maxCount: 100, startLifetime: 2,
      startColor: [spec.ValueType.RGBA_COLOR, [1, 1, 1, 1]], startSize: 0.15, looping: true },
    emission: { rateOverTime: 10, bursts: [] }, positionOverLifetime: { startSpeed: 0.5 },
    renderer: { renderMode: spec.RenderMode.BILLBOARD, anchor: [0, 0] } }));
  } else if (entry.type === spec.ItemType.camera) {
    position.z = 8;
    components.push(component(spec.DataType.CameraController, { enabled: entry.cameraEnabled ?? true, options: { fov: 60, near: 0.1, far: 100, clipMode: spec.CameraClipMode.portrait } }));
  } else if (entry.type === spec.ItemType.light) {
    const { lightType = spec.LightType.point } = entry;
    const light: LightComponentOptions = {
      lightType, color: { r: 1, g: 1, b: 1, a: 1 }, intensity: 1,
    };

    if (lightType === spec.LightType.point || lightType === spec.LightType.spot || lightType === AreaLightType.Rectangle) {
      light.range = 10;
      position.z = entry.lightType === undefined ? 0 : 2;
    }
    if (lightType === AreaLightType.Rectangle) {
      light.lightBakeMode = BakeMode.Static;
      light.areaSize = { x: 1, y: 1 };
    }
    if (lightType === spec.LightType.spot) {
      light.innerConeAngle = Math.PI / 12;
      light.outerConeAngle = Math.PI / 6;
    }
    components.push(component(spec.DataType.LightComponent, { ...light }));
  } else if (entry.type === spec.ItemType.mesh || entry.type === spec.ItemType.effect) {
    const mesh = entry.type === spec.ItemType.mesh;
    const preset = mesh && entry.primitive !== undefined;
    const primitive = mesh ? entry.primitive ?? PrimitiveType.Box : PrimitiveType.Plane;
    const props = createPrimitiveGeometryProps(primitive, mesh ? primitiveSizes[primitive] : {});
    const geometry = getGeometryDataFromPropsList([props])!;
    const shaderId = preset ? spec.BuiltinObjectGUID.PBRShader : spec.BuiltinObjectGUID.UnlitShader;
    const baseColor = preset ? 0.8 : 1;
    let shader: spec.ShaderData | undefined;

    geometry.name = preset ? entry.label + ' Geometry' : PrimitiveType[primitive];
    geometry.subMeshes[0].vertexCount = geometry.vertexData.vertexCount;
    if (!mesh) {
      // EffectComponent does not apply the model material's shader macros.
      shader = createUnlitShaderData();
      shader.id = generateGUID();
      shader.name = 'Unlit Effect Shader';
      shader.fragment = '#define MATERIAL_UNLIT 1\n#define MATERIAL_METALLICROUGHNESS 1\n' + shader.fragment;
    } else if (entry.includeBuiltinShaders !== false) {
      shader = preset ? getPBRShaderData() : createUnlitShaderData();
    }
    const material: spec.MaterialData = {
      id: generateGUID(), name: entry.label + ' Material', dataType: spec.DataType.Material,
      shader: { id: shader?.id ?? shaderId },
      stringTags: {
        RenderType: spec.RenderType.Opaque,
        RenderFace: spec.RenderFace.Front,
      },
      macros: [], ints: {}, floats: { ZWrite: 1, ZTest: 1 }, vector4s: {}, textures: {},
      colors: { _BaseColorFactor: { r: baseColor, g: baseColor, b: baseColor, a: 1 } },
    };

    if (preset) {
      material.floats._MetallicFactor = 0;
      material.floats._RoughnessFactor = 0.65;
    }
    objects.push(geometry, material);
    if (shader) {
      objects.push(shader);
    }
    const surface = { geometry: { id: geometry.id }, materials: [{ id: material.id }] };

    if (preset) {
      components.push(component(spec.DataType.MeshComponent, surface));
    } else if (mesh) {
      components.push(component(spec.DataType.MeshComponent, {
        ...surface, interaction: { type: spec.ModelBoundingType.box, center: [0, 0, 0], size: [1, 1, 1] },
      }));
    } else {
      components.push(component(spec.DataType.EffectComponent, { ...surface, _priority: 0 }));
    }
  } else if (entry.type === spec.ItemType.null && entry.reflectionProbe) {
    components.push(component(REFLECTION_PROBE_COMPONENT, {
      mode: ReflectionProbeMode.Baked,
      size: { x: 10, y: 10, z: 10 },
      center: { x: 0, y: 0, z: 0 },
      intensity: 1,
      importance: 1,
      blendDistance: 1,
      boxProjection: false,
      bakedTexture: null,
      customBakedTexture: null,
      resolution: ReflectionProbeResolution.Size128,
      hdr: true,
      renderDynamicObjects: false,
      nearClipPlane: 0.3,
      farClipPlane: 1000,
      clearFlags: ReflectionProbeClearFlags.Skybox,
      backgroundColor: { r: 49 / 255, g: 77 / 255, b: 121 / 255, a: 0 },
      refreshMode: ReflectionProbeRefreshMode.OnAwake,
      timeSlicingMode: ReflectionProbeTimeSlicingMode.AllFacesAtOnce,
    } satisfies ReflectionProbeOptions));
  } else if (entry.type === spec.ItemType.skybox) {
    const environmentTexture = entry.environmentTexture;

    if (typeof environmentTexture?.id !== 'string' || !environmentTexture.id.trim()) {
      throw new Error('A skybox requires an environment texture reference.');
    }
    components.push(component(spec.DataType.SkyboxComponent, {
      renderable: true, intensity: 1, reflectionsIntensity: 1, backgroundIntensity: 1,
      environmentTexture,
    }));
  } else if (entry.type === spec.ItemType.spine) {
    components.push(component(spec.DataType.SpineComponent, {
      ...entry.spine,
      options: { activeSkin: 'default', activeAnimation: [], spine: 0, resizeRule: 0, startSize: 1, ...entry.spine?.options },
    }));
  } else if (entry.type === spec.ItemType.interact) {
    components.push(component(spec.DataType.InteractComponent, interaction));
  } else if (entry.type === spec.ItemType.postProcessVolume) {
    components.push(component(spec.DataType.PostProcessVolume));
  } else if (entry.type === spec.ItemType.composition) {
    const timeline = { id: generateGUID(), dataType: spec.DataType.TimelineAsset, tracks: [] };

    objects.push(timeline);
    components.push(component(spec.DataType.CompositionComponent, { sceneBindings: [], timelineAsset: { id: timeline.id } }));
  } else if (entry.type === spec.ItemType.null && entry.frame) {
    components.push(component(spec.DataType.FrameComponent));
  }
  const text = entry.type === spec.ItemType.text || entry.type === spec.ItemType.richtext;

  return { objects, item: { id, dataType: spec.DataType.VFXItemData, name: entry.label, type: entry.type,
    ...(entry.type === spec.ItemType.interact ? { content: interaction } : {}),
    ...(entry.generatorType ? { content: { generatorType: entry.generatorType } } : {}),
    duration: Math.max(0.001, duration), delay: 0, endBehavior: spec.EndBehavior.freeze, visible: true,
    components, children: [], transform: { position,
      eulerHint: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, size: { x: text ? 4 : 1, y: 1 }, anchor: { x: 0, y: 0 } } } };
}
