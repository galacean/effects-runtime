import { generateGUID, spec } from '@galacean/effects';
import { PrimitiveType, createPrimitiveGeometryProps, type PrimitiveGeometryOptions } from '@galacean/effects-plugin-editor-gizmo';
import {
  AreaLightType, BakeMode, REFLECTION_PROBE_COMPONENT, ReflectionProbeClearFlags, ReflectionProbeMode,
  ReflectionProbeRefreshMode, ReflectionProbeResolution, ReflectionProbeTimeSlicingMode, getGeometryDataFromPropsList,
  type LightComponentOptions, type ModelLightType, type ReflectionProbeOptions,
} from '@galacean/effects-plugin-model';
import { defaultSkyboxOptions } from './default-skybox';

export type SceneItemOptions = { label: string } & (
  | { type: spec.ItemType.null, reflectionProbe?: boolean }
  | { type: spec.ItemType.mesh, primitive: PrimitiveType }
  | { type: spec.ItemType.light, lightType: ModelLightType }
  | { type: Exclude<spec.ItemType, spec.ItemType.mesh | spec.ItemType.light | spec.ItemType.null> }
);

const primitiveSizes: Record<PrimitiveType, PrimitiveGeometryOptions> = {
  [PrimitiveType.Box]: { width: 1, height: 1, depth: 1 },
  [PrimitiveType.Sphere]: { radius: 0.5, widthSegments: 32, heightSegments: 16 },
  [PrimitiveType.Cylinder]: { radius: 0.5, height: 1, radialSegments: 32 },
  [PrimitiveType.Cone]: { radius: 0.5, height: 1, radialSegments: 32 },
  [PrimitiveType.Plane]: { width: 1, height: 1 },
  [PrimitiveType.Torus]: { radius: 0.375, tube: 0.125, radialSegments: 16, tubularSegments: 48 },
};

type Data = spec.EffectsObjectData & Record<string, any>;

export function createSceneItemData (entry: SceneItemOptions, duration: number): { item: Data, objects: Data[] } {
  const id = generateGUID(), objects: Data[] = [];
  const component = (dataType: spec.DataType, data: Record<string, any> = {}) => {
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
    components.push(component(spec.DataType.AudioComponent, { options: { playbackRate: 1, volume: 1, muted: false } }));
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
    components.push(component(spec.DataType.CameraController, { enabled: false, options: { fov: 60, near: 0.1, far: 100, clipMode: spec.CameraClipMode.portrait } }));
  } else if (entry.type === spec.ItemType.light) {
    const { lightType } = entry;
    const light: LightComponentOptions = {
      lightType, color: { r: 1, g: 1, b: 1, a: 1 }, intensity: 1,
    };

    if (lightType === spec.LightType.point || lightType === spec.LightType.spot || lightType === AreaLightType.Rectangle) {
      light.range = 10;
      position.z = 2;
    }
    if (lightType === AreaLightType.Rectangle) {
      light.lightBakeMode = BakeMode.Static;
      light.areaSize = { x: 1, y: 1 };
    }
    if (lightType === spec.LightType.spot) {
      light.innerConeAngle = Math.PI / 12;
      light.outerConeAngle = Math.PI / 6;
    }
    components.push(component(spec.DataType.LightComponent, light));
  } else if (entry.type === spec.ItemType.mesh) {
    const props = createPrimitiveGeometryProps(entry.primitive, primitiveSizes[entry.primitive]);
    const geometry = getGeometryDataFromPropsList([props])!;
    const material: spec.MaterialData = {
      id: generateGUID(), name: entry.label + ' Material', dataType: spec.DataType.Material,
      shader: { id: spec.BuiltinObjectGUID.PBRShader },
      stringTags: { RenderType: spec.RenderType.Opaque, RenderFace: entry.primitive === PrimitiveType.Plane ? spec.RenderFace.Both : spec.RenderFace.Front },
      macros: [], ints: {}, floats: { ZWrite: 1, ZTest: 1, _MetallicFactor: 0, _RoughnessFactor: 0.65 },
      vector4s: {}, colors: { _BaseColorFactor: { r: 0.8, g: 0.8, b: 0.8, a: 1 } }, textures: {},
    };

    geometry.name = entry.label + ' Geometry';
    geometry.subMeshes[0].vertexCount = geometry.vertexData.vertexCount;
    objects.push(geometry, material);
    components.push(component(spec.DataType.MeshComponent, { geometry: { id: geometry.id }, materials: [{ id: material.id }] }));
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
    components.push(component(spec.DataType.SkyboxComponent, defaultSkyboxOptions));
  } else if (entry.type === spec.ItemType.interact) {
    components.push(component(spec.DataType.InteractComponent, interaction));
  } else if (entry.type === spec.ItemType.postProcessVolume) {
    components.push(component(spec.DataType.PostProcessVolume));
  } else if (entry.type === spec.ItemType.composition) {
    const timeline = { id: generateGUID(), dataType: spec.DataType.TimelineAsset, tracks: [] };

    objects.push(timeline);
    components.push(component(spec.DataType.CompositionComponent, { sceneBindings: [], timelineAsset: { id: timeline.id } }));
  } else if (entry.type !== spec.ItemType.null && entry.type !== spec.ItemType.tree) {
    throw new Error('Unsupported scene item type: ' + entry.type);
  }
  const text = entry.type === spec.ItemType.text || entry.type === spec.ItemType.richtext;

  return { objects, item: { id, dataType: spec.DataType.VFXItemData, name: entry.label, type: entry.type,
    ...(entry.type === spec.ItemType.interact ? { content: interaction } : {}),
    duration: Math.max(0.001, duration), delay: 0, endBehavior: spec.EndBehavior.freeze, visible: true,
    components, children: [], transform: { position,
      eulerHint: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, size: { x: text ? 4 : 1, y: 1 }, anchor: { x: 0, y: 0 } } } };
}
