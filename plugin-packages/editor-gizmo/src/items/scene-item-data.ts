import { generateGUID, spec } from '@galacean/effects';
import { createUnlitShaderData } from '@galacean/effects-plugin-model';
import { createBoxData, createPlaneData } from '../geometry/primitives';

export type SpineData = Pick<spec.SpineComponent, 'renderer' | 'trackMatte'> & {
  options: spec.PluginSpineOption & { startSize?: number },
  resource?: spec.SpineComponent['resource'] & { cache?: object, editorResourceID?: string },
  cache?: object,
};

export interface SceneItemOptions {
  type: spec.ItemType,
  label: string,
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
    components.push(component(spec.DataType.CameraController, { enabled: entry.cameraEnabled ?? true, options: { fov: 60, near: 0.1, far: 100, clipMode: spec.CameraClipMode.portrait } }));
  } else if (entry.type === spec.ItemType.light) {
    components.push(component(spec.DataType.LightComponent, { lightType: spec.LightType.point, color: { r: 1, g: 1, b: 1 }, intensity: 1, range: 10 }));
  } else if (entry.type === spec.ItemType.mesh || entry.type === spec.ItemType.effect) {
    const mesh = entry.type === spec.ItemType.mesh;
    const geometry = createSurfaceGeometry(mesh);
    const shader = mesh && entry.includeBuiltinShaders === false ? undefined : createUnlitShaderData();

    if (shader && !mesh) {
      // EffectComponent does not apply the model material's shader macros.
      shader.id = generateGUID();
      shader.name = 'Unlit Effect Shader';
      shader.fragment = '#define MATERIAL_UNLIT 1\n#define MATERIAL_METALLICROUGHNESS 1\n' + shader.fragment;
    }
    const material: spec.MaterialData = { id: generateGUID(), name: entry.label + ' Material', dataType: spec.DataType.Material,
      shader: { id: shader?.id ?? spec.BuiltinObjectGUID.UnlitShader }, stringTags: { RenderType: spec.RenderType.Opaque, RenderFace: spec.RenderFace.Front },
      macros: [], ints: {}, floats: { ZWrite: 1, ZTest: 1 }, vector4s: {}, colors: { _BaseColorFactor: { r: 1, g: 1, b: 1, a: 1 } }, textures: {} };

    objects.push(geometry, material);
    if (shader) { objects.push(shader); }
    const surface = { geometry: { id: geometry.id }, materials: [{ id: material.id }] };

    components.push(mesh ? component(spec.DataType.MeshComponent, {
      ...surface, interaction: { type: spec.ModelBoundingType.box, center: [0, 0, 0], size: [1, 1, 1] },
    }) : component(spec.DataType.EffectComponent, { ...surface, _priority: 0 }));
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
  } else if (entry.type === spec.ItemType.tree) {
    components.push(component(spec.DataType.TreeComponent));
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
    components, children: [], transform: { position: { x: 0, y: 0, z: entry.type === spec.ItemType.camera ? 8 : 0 },
      eulerHint: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, size: { x: text ? 4 : 1, y: 1 }, anchor: { x: 0, y: 0 } } } };
}

/** Pack the shared primitives using the same vertex semantics as loaded models. */
function createSurfaceGeometry (mesh: boolean): spec.GeometryData {
  const { points, normals, uvs, indices } = mesh ? createBoxData() : createPlaneData();
  const attributes = new Float32Array([...points, ...normals, ...uvs]);
  const faces = new Uint16Array(indices);
  const bytes = new Uint8Array(attributes.byteLength + faces.byteLength);

  bytes.set(new Uint8Array(attributes.buffer));
  bytes.set(new Uint8Array(faces.buffer), attributes.byteLength);
  const vertexCount = points.length / 3;
  const channel = (semantic: spec.VertexBufferSemantic, offset: number, dimension: number) => ({
    semantic, format: spec.VertexFormatType.Float32, offset: offset * Float32Array.BYTES_PER_ELEMENT, dimension,
  });

  return {
    id: generateGUID(), name: mesh ? 'Box' : 'Plane', dataType: spec.DataType.Geometry, mode: spec.GeometryType.TRIANGLES,
    vertexData: { vertexCount, channels: [
      channel(spec.VertexBufferSemantic.Position, 0, 3),
      channel(spec.VertexBufferSemantic.Normal, points.length, 3),
      channel(spec.VertexBufferSemantic.Uv, points.length + normals.length, 2),
    ] },
    indexFormat: spec.IndexFormatType.UInt16, indexOffset: attributes.byteLength,
    subMeshes: [{ offset: 0, vertexCount, indexCount: indices.length }],
    buffer: btoa(String.fromCharCode(...Array.from(bytes))),
  };
}
