import type { Asset, Composition, Scene, TextComponentBase } from '@galacean/effects';
import {
  CameraController, Component, CompositionComponent, EffectsObject, InteractComponent, MaskableGraphic, Material, ParticleSystem, ParticleSystemRenderer, PostProcessVolume, RendererComponent, ShapeComponent,
  SpriteComponent, TimelineAsset, TimelineClip, TrackAsset, VFXItem, effectsClassStore, math, spec,
} from '@galacean/effects';
import { UICanvas, UIControl } from '@galacean/effects-plugin-gui';
import type { AppliedLighting } from '@galacean/effects-plugin-lightmap-baker';
import { AnimationComponent, LightComponent, MeshComponent, ReflectionProbeComponent, SkyboxComponent } from '@galacean/effects-plugin-model';
import type { Resource, ResourceKind } from '../../assets/model/resource-identity';
import { isPersistentResource, isResource, resourceIdentity } from '../../assets/model/resource-identity';
import { applyMaterialData, applyMaterialSlot } from '../../assets/runtime/apply-material-data';
import type { SceneEditorData } from '../document/scene-types';
import type { Data } from './scene-values';
import { jsonData, patchData, sameData } from './scene-values';
import { readShapeComponentData } from './shape-component-data';

export interface ObjectState {
  object: EffectsObject,
  data: Data,
  extras: Data,
}

interface ObjectProperty { target: EffectsObject, path: string, materialIndex?: number }

function propertyField (data: Data, path: string): { parent: Data, key: string } | undefined {
  const keys = path.split('.'), key = keys.pop()!;

  for (const part of keys) {
    if (!data || typeof data !== 'object') {
      return;
    }
    data = data[part];
  }
  if (data && typeof data === 'object' && key in data) {
    return { parent: data, key };
  }
}

export function isTextComponent (object: EffectsObject): object is Component & TextComponentBase {
  return object instanceof Component && 'textStyle' in object && 'textLayout' in object && typeof (object as any).setText === 'function';
}

const TABLES = ['items', 'components', 'materials', 'shaders', 'geometries', 'textures', 'animations', 'miscs'] as const;
const TRANSIENT = new Set(['engine', 'item', 'guid', 'definition', 'id', 'name', 'type', 'duration', 'endBehavior', 'transform',
  'parent', 'parentId', 'children', 'components', 'composition', 'items', 'sceneBindings', 'sourceScene', 'timelineAsset', 'time', 'visible', 'enabled', 'isActive', 'active',
  'disposed', 'isRegistered', 'isAwakeCalled', 'isStartCalled', 'isEnableCalled', 'isEnabled', 'isDuringPlay', 'isEnded', 'isEndCalled', 'isVisualizationComponent',
  'isDirty', 'renderer', 'geometry', 'defaultGeometry', 'boundingBoxInfo', 'material', 'materials', 'canvas', 'context',
  'text', 'textStyle', 'textLayout', 'maxLineWidth', 'ALPHA_FIX_VALUE', 'eventEmitter', 'eventProcessor', 'maskProcessor',
  'frameClipMasks', 'control', 'controlNode', 'linkedItemTransform', 'linkedControl', 'syncingLocation', 'timelineDirty', 'cacheFlattenedTracks']);

function isRuntimeField (object: EffectsObject, key: string): boolean {
  return key.startsWith('_') || TRANSIENT.has(key) || object instanceof ParticleSystem || object instanceof TimelineClip ||
    object instanceof ParticleSystemRenderer || object instanceof ShapeComponent || object instanceof InteractComponent ||
    object instanceof VFXItem && key === 'props' ||
    object instanceof RendererComponent && ['forceRenderingOff', 'isRenderable', 'registeredScene'].includes(key) ||
    object instanceof CameraController && ['near', 'far', 'fov', 'clipMode'].includes(key) ||
    object instanceof MeshComponent && [
      'rootBone', 'probeAnchor', 'shadowCastingMode', 'receiveShadows', 'defaultMorphWeights', 'skin', 'morph',
      'subMeshes', 'bounding', 'isBuilt', 'visBoundingBox', 'lightmapBinding',
    ].includes(key) ||
    object instanceof ReflectionProbeComponent && [
      'sceneManager', 'capture', 'realtimeTexture', 'previousRefreshMode', 'refreshOnEnable',
      'requestId', 'completedFrame', 'targetTexture', 'billboard', 'bakedTexture', 'customBakedTexture',
    ].includes(key) ||
    object instanceof AnimationComponent && ['data', 'clips', 'elapsedTime'].includes(key) ||
    object instanceof LightComponent && [
      'data', 'shadows', 'shadowStrength', 'usePipelineSettings', 'shadowBias', 'shadowNormalBias', 'shadowNearPlane', 'softShadowQuality',
    ].includes(key) ||
    object instanceof SkyboxComponent && (key === 'data' || key === 'reflectionDecode' || key === 'skyboxDecode');
}

function editableValue (value: any, scene?: Scene, depth = 0, visited = new Set<object>()): any {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined;
  }
  if (typeof value === 'string' || typeof value === 'boolean' || value === null) {
    return value;
  }
  if (!value || depth > 4 || visited.has(value) || ArrayBuffer.isView(value)) {
    return undefined;
  }
  if (value instanceof EffectsObject) {
    if (value instanceof Component && value.isVisualizationComponent) { return undefined; }

    return isResource(value) && !isPersistentResource(value, value.engine, undefined, scene) ? undefined : { id: value.getInstanceId() };
  }
  if (typeof value !== 'object') {
    return undefined;
  }
  const keys = Object.keys(value);
  const vector = keys.length > 0 && keys.every(key => ['x', 'y', 'z', 'w', 'r', 'g', 'b', 'a'].includes(key));

  if (!vector && !Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype) {
    return undefined;
  }
  visited.add(value);
  const result = Array.isArray(value) ? value.map(entry => editableValue(entry, scene, depth + 1, visited)) : Object.fromEntries(keys
    .filter(key => !key.startsWith('_')).map(key => [key, editableValue(value[key], scene, depth + 1, visited)])
    .filter(([, entry]) => entry !== undefined));

  visited.delete(value);

  return result;
}

/** Keep vector instances and animation bindings when restoring editable arrays. */
function restoreEditableValue (current: unknown, next: unknown): unknown {
  if (Array.isArray(current) && Array.isArray(next)) {
    next.forEach((value, index) => { current[index] = restoreEditableValue(current[index], value); });
    current.length = next.length;

    return current;
  }
  if (current && next && typeof current === 'object' && typeof next === 'object'
    && !Array.isArray(current) && !Array.isArray(next) && !(current instanceof EffectsObject) && !(next instanceof EffectsObject)) {
    const fields = current as Record<string, unknown>;
    const plain = Object.getPrototypeOf(current) === Object.prototype || Object.getPrototypeOf(current) === null;

    if (plain) {
      for (const key of Object.keys(fields)) {
        if (!Object.prototype.hasOwnProperty.call(next, key)) {
          delete fields[key];
        }
      }
    }
    for (const [key, value] of Object.entries(next)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        continue;
      }
      const own = Object.prototype.hasOwnProperty.call(fields, key);

      if (plain || own) {
        fields[key] = restoreEditableValue(own ? fields[key] : undefined, value);
      }
    }

    return current;
  }

  return next;
}

export class SceneSerializer {
  lighting?: AppliedLighting;
  readonly modelAssets = new WeakMap<VFXItem, string>();
  private readonly ids = new Map<EffectsObject, string>();
  private readonly objects = new Map<string, EffectsObject>();
  private readonly defaultMaterials = new WeakMap<RendererComponent, Material[]>();

  constructor (readonly composition: Composition) { }

  private isPersistentResource (value: unknown, kind?: ResourceKind): value is Resource {
    return isPersistentResource(value, this.composition.engine, kind, this.composition.sceneRoot.sourceScene);
  }

  id (object: EffectsObject): string {
    const cached = this.ids.get(object);

    if (cached) {
      return cached;
    }
    const type = object instanceof UICanvas ? 'UICanvas' : this.componentType(object) ?? object.constructor.name;
    let id: string = object.definition.id || (object instanceof Component && object.item ? this.id(object.item) + ':' + type : object.getInstanceId());

    if (!isResource(object) && this.objects.get(id)?.isRegistered && this.objects.get(id) !== object) {
      id = object.getInstanceId();
    }
    this.ids.set(object, id); this.objects.set(id, object);

    return id;
  }

  reference (object: EffectsObject): { id: string } { return { id: this.id(object) }; }

  /** Keep default instances only for restoring live edits; they have no document identity. */
  private rememberDefaultMaterials (component: RendererComponent): void {
    const defaults = this.defaultMaterials.get(component) ?? [];

    component.materials.forEach((material, index) => {
      if (!this.isPersistentResource(material, 'material')) {
        defaults[index] = material;
      }
    });
    this.defaultMaterials.set(component, defaults);
  }

  private restoreMaterials (component: RendererComponent, references: ({ id: string } | null)[]): void {
    const defaults = this.defaultMaterials.get(component) ?? [];
    const count = references.length || defaults.length;
    const materials = component.materials.slice(0, count);

    for (let index = 0; index < count; index++) {
      const reference = references[index];

      if (reference) {
        const material = this.object(reference.id);

        if (!(material instanceof Material) || !this.isPersistentResource(material, 'material')) {
          throw new Error('The referenced material is no longer available: ' + reference.id);
        }
        materials[index] = material;
      } else if (defaults[index]?.isRegistered) {
        materials[index] = defaults[index];
      }
    }
    materials.forEach((material, index) => {
      if (component.materials[index] !== material) { applyMaterialSlot(component, index, material); }
    });
    component.materials.length = materials.length;
  }

  object (id: string): EffectsObject | undefined {
    const cached = this.objects.get(id);

    if (cached?.isRegistered) {
      return cached;
    }
    const { engine, sceneRoot } = this.composition;
    const { effectsObjectServer, assetServer } = engine;
    const scene = sceneRoot.sourceScene;
    const sceneData = scene?.objectsDataCache;
    let live: EffectsObject | undefined = effectsObjectServer.objectsCache[id];

    if (!live && resourceIdentity(engine, id, scene)) {
      if (sceneData?.has(id)) {
        const sceneAssets = new Set<Asset>();

        live = assetServer.withSceneData(sceneData, () =>
          effectsObjectServer.withDeserializationContext({ root: sceneRoot, idsMapping: new Map(), sceneAssets },
            () => effectsObjectServer.findObject<EffectsObject>({ id })));
        sceneRoot.addSceneAssets(sceneAssets);
      } else if (assetServer.findEffectsObjectData(id)) {
        live = effectsObjectServer.findObject<EffectsObject>({ id });
      }
    }
    if (live) {
      if (!this.ids.has(live)) {
        this.ids.set(live, id);
      }
      this.objects.set(id, live);
    }

    return live;
  }

  normalize<T> (value: T): T {
    const ids = new Map(Array.from(this.ids, ([object, id]) => [object.getInstanceId(), id] as const));
    const result = jsonData(value);
    const visit = (entry: any): void => {
      if (!entry || typeof entry !== 'object') {
        return;
      }
      if (Object.keys(entry).length === 1 && typeof entry.id === 'string') {
        entry.id = ids.get(entry.id) ?? entry.id;
      } else {
        Object.values(entry).forEach(visit);
      }
    };

    visit(result);

    return result;
  }

  sceneObjects (): EffectsObject[] {
    const result: EffectsObject[] = [];
    const timelineObjects = new Set<TimelineAsset | TrackAsset | TimelineClip>();
    const visit = (item: VFXItem): void => {
      if (item !== this.composition.sceneRoot && !item.definition.id) {
        return;
      }
      this.id(item); result.push(item);
      for (const component of item.components) {
        if (component.isVisualizationComponent) { continue; }
        this.id(component); result.push(component);
        if (component instanceof RendererComponent) {
          this.rememberDefaultMaterials(component);
        }
        const timeline = component instanceof CompositionComponent && component.timelineAsset;

        if (timeline) {
          timelineObjects.add(timeline);
          for (const track of timeline.flattenedTracks) {
            timelineObjects.add(track);
            track.getClips().forEach(clip => timelineObjects.add(clip));
          }
        }
      }
      item.children.forEach(visit);
    };

    visit(this.composition.sceneRoot);
    timelineObjects.forEach(object => { this.id(object); result.push(object); });
    for (const object of Object.values(this.composition.engine.effectsObjectServer.objectsCache)) {
      if (object.definition.id && !(object instanceof VFXItem) && !(object instanceof Component) &&
        !(object instanceof TimelineAsset) && !(object instanceof TrackAsset) && !(object instanceof TimelineClip) &&
        (!isResource(object) || this.isPersistentResource(object))) {
        this.id(object);
        result.push(object);
      }
    }

    return result;
  }

  bootstrap (scene: spec.JSONScene, editor?: SceneEditorData): void {
    const objects = this.sceneObjects();

    for (const object of objects) {
      if (object === this.composition.sceneRoot) {
        continue;
      }
      if (!(object instanceof VFXItem) && !(object instanceof Component) && !(object instanceof TimelineAsset) &&
        !(object instanceof TrackAsset) && !(object instanceof TimelineClip)) {
        continue;
      }
      if (object instanceof Component && !object.definition.id) {
        continue;
      }
      const data = this.structure(object);
      const fields = editor?.objects[data.id]?.fields;

      if (object instanceof CameraController && fields?.options) {
        data.options = { ...data.options, ...fields.options };
        this.apply({ object, data: { ...data, enabled: object.enabled }, extras: {} });
        delete fields.options;
      }

      // Older inspectors stored light edits as partial overrides of the component data.
      if (object instanceof LightComponent && fields?.data) {
        const overrides = fields.data;

        for (const key of ['lightType', 'intensity', 'range', 'innerConeAngle', 'outerConeAngle', 'followCamera']) {
          if (key in overrides) { data[key] = overrides[key]; }
        }
        if (overrides.color) { data.color = { ...data.color, ...overrides.color }; }
        this.apply({ object, data, extras: {} });
        delete fields.data;
      }

      if (!data.dataType) {
        continue;
      }

      if (object instanceof VFXItem && object.definition.refId) {
        const original = scene.compositions.find(entry => entry.id === object.definition.refId);

        if (original) {
          const id = this.id(object) + ':composition';

          data.refId = id;
          delete data.children;
          const composition = { ...jsonData(original), id, children: object.children.filter(child => child.definition.id).map(child => this.reference(child)),
            components: object.components.filter(component => component.definition.id).map(component => this.reference(component)) };
          const index = scene.compositions.findIndex(entry => entry.id === id);

          if (index < 0) {
            scene.compositions.push(composition);
          } else {
            scene.compositions[index] = composition;
          }
        }
      }
      if (data.dataType || object instanceof Component || object instanceof VFXItem) {
        this.put(scene, data, object);
      }
    }
    const root = scene.compositions.find(entry => entry.id === this.composition.sceneRoot.definition.id) ?? scene.compositions[0];

    root.children = this.composition.sceneRoot.children.filter(item => item.definition.id).map(item => this.reference(item));
    root.components = this.composition.sceneRoot.components.filter(component => component.definition.id).map(component => this.reference(component));
    scene.compositionId = root.id;
  }

  private structure (object: EffectsObject): Data {
    const data: Data = this.normalize(object.definition);

    data.id = this.id(object);
    data.dataType ??= this.componentType(object);
    if (object instanceof VFXItem) {
      data.components = object.components.filter(component => component.definition.id).map(component => this.reference(component));
      data.children = object.children.filter(child => child.definition.id).map(child => this.reference(child));
      if (object.parent && object.parent !== this.composition.sceneRoot) {
        data.parentId = this.id(object.parent);
      } else {
        delete data.parentId;
      }
      const interaction = this.syncInteractionContent(object);

      if (interaction) {
        data.content = interaction;
      }
    }
    if (object instanceof Component && object.item) {
      data.item = this.reference(object.item);
    }
    if (object instanceof CameraController) {
      const { near, far, fov, clipMode } = object;

      data.options = { ...data.options, near, far, fov, clipMode };
    }
    if (object instanceof CompositionComponent) {
      delete data.items;
      const timeline = object.timelineAsset;

      if (timeline) {
        data.timelineAsset = this.reference(timeline);
        data.sceneBindings = timeline.flattenedTracks.flatMap(track => {
          const target = object.getBinding(track);

          return target ? [{ key: this.reference(track), value: this.reference(target) }] : [];
        });
      }
    }
    if (object instanceof TimelineAsset) {
      data.tracks = object.tracks.map(track => this.reference(track));
    }
    if (object instanceof TrackAsset) {
      data.name = object.name;
      data.children = object.getChildTracks().map(track => this.reference(track));
      data.clips = object.getClips().map(clip => this.reference(clip));
    }
    if (object instanceof TimelineClip) {
      Object.assign(data, { name: object.name, start: object.start, duration: object.duration, endBehavior: object.endBehavior });
    }

    return data;
  }

  private componentType (object: EffectsObject): string | undefined {
    return object.definition.dataType ?? Object.keys(effectsClassStore).find(key => effectsClassStore[key] === object.constructor);
  }

  private syncInteractionContent (item: VFXItem): Data | undefined {
    const component = item.getComponent(InteractComponent);

    if (!component) {
      return;
    }
    const content = this.normalize(component.interactData);

    item.props.content = content;

    return content;
  }

  read (object: EffectsObject): ObjectState {
    if (isResource(object) && !this.isPersistentResource(object)) {
      throw new Error('Temporary resources cannot be serialized.');
    }
    if (object instanceof RendererComponent) {
      this.rememberDefaultMaterials(object);
    }
    const data = this.structure(object), extras: Data = { fields: {} };

    for (const [key, value] of Object.entries(object)) {
      if (object instanceof Material || isRuntimeField(object, key)) {
        continue;
      }
      const field = editableValue(value, this.composition.sceneRoot.sourceScene);

      if (field !== undefined) {
        extras.fields[key] = this.normalize(field);
      }
      if (key in data && field !== undefined && !['dataType', 'clips', 'tracks', 'options', 'renderer'].includes(key)) {
        data[key] = this.normalize(field);
      }
    }
    if (object instanceof VFXItem) {
      const { x, y, z } = object.transform.rotation;

      if (object.getComponent(MeshComponent)) {
        data.staticFlags = object.staticFlags;
      }
      Object.assign(data, { name: object.name, type: object.type, duration: object.duration, endBehavior: object.endBehavior,
        transform: { ...jsonData(object.definition.transform ?? {}), position: jsonData(object.transform.position),
          eulerHint: { x, y, z }, scale: jsonData(object.transform.scale),
          size: jsonData(object.transform.size), anchor: jsonData(object.transform.anchor) } });
      if (data.transform.quat) { data.transform.quat = jsonData(object.transform.quat); }
      extras.active = object.isActive;
      extras.renderOrder = object.renderOrder;
      extras.visible = object.isVisible;
      const modelAssetId = this.modelAssets.get(object);

      if (modelAssetId) {
        extras.modelAssetId = modelAssetId;
      }
    }
    if (object instanceof Component) {
      if (object.definition.id) {
        data.enabled = object.enabled;
      }
      extras.enabled = object.enabled;
    }
    if (object instanceof PostProcessVolume) {
      for (const key of ['bloom', 'vignette', 'tonemapping', 'colorAdjustments'] as const) {
        data[key] = jsonData(object[key]); extras.fields[key] = data[key];
      }
    }
    if (object instanceof AnimationComponent) { data.animation = object.animation; }
    if (object instanceof LightComponent) {
      data.lightBakeMode = object.lightBakeMode;
      if (object.lightType === spec.LightType.directional) {
        data.shadows = object.shadows;
        data.shadowStrength = object.shadowStrength;
        data.usePipelineSettings = object.usePipelineSettings;
        data.shadowBias = object.shadowBias;
        data.shadowNormalBias = object.shadowNormalBias;
        data.shadowNearPlane = object.shadowNearPlane;
        data.softShadowQuality = object.softShadowQuality;
      }
      if (object.isAreaLight) {
        data.areaSize = { x: object.areaSize.x, y: object.areaSize.y };
        data.range = object.range;
      }
    }
    if (object instanceof ReflectionProbeComponent) {
      data.mode = object.mode;
      data.refreshMode = object.refreshMode;
      data.importance = object.importance;
      data.bakedTexture = this.isPersistentResource(object.bakedTexture, 'texture') ? this.reference(object.bakedTexture) : null;
      data.customBakedTexture = this.isPersistentResource(object.customBakedTexture, 'texture') ? this.reference(object.customBakedTexture) : null;
    }
    if (object instanceof SkyboxComponent) { data.backgroundIntensity = object.backgroundIntensity; }
    if (object instanceof MeshComponent) {
      // Keep ordinary edits and their history independent of the generated UV buffers.
      const geometry = this.lighting?.originals.get(object) ?? object.geometry;
      const anchor = object.probeAnchor && this.composition.items.find(item => item.transform === object.probeAnchor);

      data.name = object.name;
      data.geometry = geometry && this.reference(geometry);
      data.rootBone = object.rootBone && this.reference(object.rootBone);
      data.shadowCastingMode = object.shadowCastingMode;
      data.receiveShadows = object.receiveShadows;
      data.reflectionProbeUsage = object.reflectionProbeUsage;
      data.probeAnchor = anchor ? this.reference(anchor) : null;
      data.interaction = object.interaction;
      data.morph = object.defaultMorphWeights && { weights: object.defaultMorphWeights };
    }
    if (object instanceof RendererComponent) {
      extras.priority = object.priority;
      const materials = object.materials.map(material => this.isPersistentResource(material, 'material') ? this.reference(material) : null);

      if (materials.some(Boolean)) {
        extras.materials = materials;
      }
      if (materials.length && materials.every(Boolean)) {
        data.materials = materials;
      } else {
        delete data.materials;
      }
    }
    if (object instanceof SpriteComponent) {
      const color = object.material.getColor('_Color') ?? object.color;

      data.options = { ...data.options, startColor: [color.r, color.g, color.b, color.a] };
      if (this.isPersistentResource(object.sprite, 'sprite')) {
        data.sprite = this.reference(object.sprite);
      } else {
        delete data.sprite;
      }
    }
    if (object instanceof MaskableGraphic) {
      extras.graphicColor = jsonData(object.material.getColor('_Color') ?? object.color);
    }
    if (isTextComponent(object)) {
      const style = object.textStyle, layout = object.textLayout as any;

      data.options = { ...data.options, text: object.text, fontFamily: style.fontFamily, fontSize: style.fontSize,
        fontWeight: style.textWeight, fontStyle: style.fontStyle, textColor: jsonData(style.textColor),
        textAlign: layout.textAlign, textVerticalAlign: layout.textVerticalAlign, autoResize: layout.autoResize,
        textWidth: layout.width, textHeight: layout.height, lineHeight: layout.lineHeight, letterSpace: layout.letterSpace,
        textOverflow: layout.overflow, maxTextWidth: layout.maxTextWidth, maxTextHeight: layout.maxTextHeight,
        wrapEnabled: layout.wrapEnabled, useLegacyRichText: layout.useLegacyRichText,
        outline: style.isOutlined ? { ...data.options?.outline, outlineWidth: style.outlineWidth, outlineColor: jsonData(style.outlineColor) } : undefined,
        shadow: style.hasShadow ? { ...data.options?.shadow, shadowColor: jsonData(style.shadowColor), shadowBlur: style.shadowBlur,
          shadowOffsetX: style.shadowOffsetX, shadowOffsetY: style.shadowOffsetY } : undefined };
    }
    if (object instanceof ShapeComponent) {
      const shape = this.normalize(readShapeComponentData(object));

      shape.id = data.id;
      shape.item = data.item;
      Object.assign(data, shape);
      for (const key of ['fillTrimPath', 'strokeTrimPath'] as const) {
        if (!object[key]) {
          delete data[key];
        }
      }
    }
    if (object instanceof UIControl && object.control) {
      const control = object.control;

      extras.layout = Object.fromEntries(['position', 'size', 'anchorMin', 'anchorMax', 'offsetMin', 'offsetMax', 'pivot']
        .map(key => [key, jsonData((control as any)[key])]));
    }
    if (object instanceof Material) {
      const definition = object.definition;

      object.definition = jsonData(definition);
      const material = object.toData();

      object.definition = definition;
      Object.assign(data, this.normalize(material));
      data.id = this.id(object);
      extras.material = Object.fromEntries(['floats', 'ints', 'vector4s', 'colors', 'textures', 'stringTags'].map(key => [key, data[key] ?? {}]));
    }

    return { object, data: jsonData(data), extras: jsonData(extras) };
  }

  capture (targets?: unknown[]): Map<EffectsObject, ObjectState> {
    const objects = new Set<EffectsObject>();
    const visit = (object: unknown): void => {
      if (!(object instanceof EffectsObject) || objects.has(object) || isResource(object) && !this.isPersistentResource(object)) {
        return;
      }
      if (object instanceof Component && object.isVisualizationComponent) { return; }
      objects.add(object);
      if (object instanceof VFXItem) {
        object.components.forEach(visit);
        object.children.forEach(visit);
      }
      if (object instanceof RendererComponent) {
        object.materials.forEach(visit);
      }
    };

    if (targets) {
      targets.forEach(visit);
    } else {
      this.sceneObjects().filter(object => object instanceof VFXItem || object instanceof Component).forEach(visit);
    }

    return new Map(Array.from(objects).filter(object => object !== this.composition.sceneRoot).map(object => [object, this.read(object)]));
  }

  readProperty (states: ReadonlyMap<EffectsObject, ObjectState>, property: ObjectProperty): unknown {
    const stop = property.target instanceof ShapeComponent && /^(fills|strokes)\.(\d+)\.gradientStops\.stops\.(\d+)\.(color|time)$/.exec(property.path);

    if (stop) {
      const data = states.get(property.target)?.data;
      const value = data?.[stop[1]]?.[Number(stop[2])]?.gradientStops?.[1]?.[Number(stop[3])];

      return value && (stop[4] === 'time' ? value[0] : { r: value[1], g: value[2], b: value[3], a: value[4] });
    }
    for (const { data, path } of this.propertySources(states, property)) {
      const field = propertyField(data, path);

      if (field) {
        return field.parent[field.key];
      }
    }
  }

  /** Animated values belong to the timeline, leaving the authored property unchanged. */
  preserveProperty (before: ReadonlyMap<EffectsObject, ObjectState>, after: ReadonlyMap<EffectsObject, ObjectState>, property: ObjectProperty): void {
    const previous = this.propertySources(before, property), current = this.propertySources(after, property);

    current.forEach(({ data, path }, index) => {
      const old = previous[index] && propertyField(previous[index].data, previous[index].path), next = propertyField(data, path);

      if (old && next) {
        next.parent[next.key] = jsonData(old.parent[old.key]);
        if (data.transform?.quat && path.startsWith('transform.eulerHint.')) {
          const { x, y, z } = data.transform.eulerHint;

          data.transform.quat = jsonData(math.Quaternion.fromEuler(new math.Euler(x, y, z)));
        }
      }
    });
  }

  private propertySources (states: ReadonlyMap<EffectsObject, ObjectState>, property: ObjectProperty): { data: Data, path: string }[] {
    const { target, path, materialIndex } = property;
    const sources: { data: Data, path: string }[] = [];
    const component = states.get(target);

    if (component && target instanceof MaskableGraphic && materialIndex === 0 && path === 'colors._Color') {
      sources.push({ data: component.extras, path: 'graphicColor' });
      if (target instanceof SpriteComponent) {
        sources.push({ data: component.data, path: 'options.startColor' });
      }
    }
    const object = materialIndex === undefined ? target : target instanceof RendererComponent ? target.materials[materialIndex] : undefined;
    const state = object && states.get(object);

    if (state) {
      const storedPath = object instanceof ShapeComponent ? path.replace(/^shape\./, '')
        : object instanceof VFXItem ? path.replace(/^transform\.rotation\./, 'transform.eulerHint.') : path;
      const stop = object instanceof ShapeComponent && /^(fills|strokes)\.(\d+)\.gradientStops\.stops\.(\d+)\.(color|time)$/.exec(path);

      sources.push({ data: state.extras, path: 'fields.' + path });
      if (stop) {
        for (const axis of stop[4] === 'time' ? [0] : [1, 2, 3, 4]) { sources.push({ data: state.data, path: `${stop[1]}.${stop[2]}.gradientStops.1.${stop[3]}.${axis}` }); }
      } else {
        sources.push({ data: state.data, path: storedPath });
      }
      if (object instanceof Material) {
        sources.push({ data: state.extras, path: 'material.' + path });
      }
    }

    return sources;
  }

  put (scene: spec.JSONScene, data: Data, object?: EffectsObject): void {
    const existing = TABLES.find(table => (scene[table] as Data[] | undefined)?.some(entry => entry.id === data.id));
    const table = existing ?? (object instanceof VFXItem ? 'items' : object instanceof Component ? 'components' :
      ({ Material: 'materials', Shader: 'shaders', Geometry: 'geometries', Texture: 'textures', AnimationClip: 'animations' } as Data)[data.dataType] ?? 'miscs');
    const entries: Data[] = (scene as any)[table] ??= [];
    const index = entries.findIndex(entry => entry.id === data.id);

    if (index < 0) {
      entries.push(jsonData(data));
    } else {
      entries[index] = jsonData(data);
    }
  }

  patch (scene: spec.JSONScene, editor: SceneEditorData, before: ObjectState, after: ObjectState): void {
    const table = TABLES.find(name => (scene[name] as Data[] | undefined)?.some(entry => entry.id === after.data.id));
    const current = table ? (scene[table] as Data[]).find(entry => entry.id === after.data.id)! : jsonData(before.data);

    if (after.data.dataType && !((after.object instanceof Material || after.object instanceof Component) && !after.object.definition.id)) {
      patchData(current, before.data, after.data);
      this.put(scene, current, after.object);
    }
    const extra = editor.objects[after.data.id] ??= {};

    patchData(extra, before.extras, after.extras);
    if (!Object.keys(extra).length) {
      delete editor.objects[after.data.id];
    }
    this.includeDependencies(scene, current);
    this.includeDependencies(scene, extra);
  }

  includeDependencies (scene: spec.JSONScene, value: any, visited = new Set<string>()): void {
    if (!value || typeof value !== 'object') {
      return;
    }
    if (Object.keys(value).length === 1 && typeof value.id === 'string') {
      const id = value.id;

      if (visited.has(id) || scene.compositions.some(entry => entry.id === id) || TABLES.some(table => (scene[table] as Data[] | undefined)?.some(entry => entry.id === id))) {
        return;
      }
      visited.add(id);
      const object = this.objects.get(id) ?? this.composition.engine.effectsObjectServer.objectsCache[id];

      if (object?.definition.id && object.definition.dataType && (!isResource(object) || this.isPersistentResource(object))) {
        const data = object instanceof Material ? this.read(object).data : this.normalize(object.definition);

        this.put(scene, data, object);
        this.includeDependencies(scene, data, visited);
      }
    } else {
      Object.values(value).forEach(entry => this.includeDependencies(scene, entry, visited));
    }
  }

  private runtimeData (value: any): any {
    if (!value || typeof value !== 'object') {
      return value;
    }
    if (Object.keys(value).length === 1 && typeof value.id === 'string') {
      return { id: this.objects.get(value.id)?.getInstanceId() ?? value.id };
    }

    return Array.isArray(value) ? value.map(entry => this.runtimeData(entry)) : Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, this.runtimeData(entry)]));
  }

  private editorValue (value: any): any {
    if (!value || typeof value !== 'object') {
      return value;
    }
    if (Object.keys(value).length === 1 && typeof value.id === 'string') {
      return this.object(value.id);
    }

    return Array.isArray(value) ? value.map(entry => this.editorValue(entry)) : Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, this.editorValue(entry)]));
  }

  apply (state: ObjectState, other?: ObjectState): void {
    const { object, extras } = state;
    const data = this.runtimeData(state.data);

    if (object instanceof Material && object.definition.id) {
      applyMaterialData(object, data);

      return;
    }
    data.id = object.getInstanceId();
    if (object instanceof VFXItem) {
      object.name = data.name;
      object.transform.name = data.name;
      object.duration = data.duration;
      object.endBehavior = data.endBehavior;
      object.transform.fromData(data.transform);
    } else if (object instanceof Component && object.definition.id) {
      const enabled = object.enabled;
      const dataChanged = !other || !sameData({ ...state.data, enabled: other.data.enabled }, other.data);

      object.definition = jsonData(state.data);
      if (dataChanged) {
        if (object instanceof RendererComponent && !data.materials) {
          this.restoreMaterials(object, extras.materials ?? []);
        }
        if (object instanceof MeshComponent && this.lighting?.originals.has(object)) {
          data.geometry = object.geometry;
        }
        object.fromData({ ...data, enabled });
      }
      object.enabled = data.enabled;
    } else if (data.dataType && !(object instanceof Material && !object.definition.id)) {
      object.definition = jsonData(state.data);
      object.fromData(data);
    }
    this.applyExtras(object, extras, other?.extras);
  }

  applyResolved (state: ObjectState, other?: ObjectState): void {
    const object = this.object(state.data.id);

    if (!object) {
      throw new Error('The edited object is no longer available: ' + state.data.id);
    }
    this.apply({ ...state, object }, other);
  }

  applyExtras (object: EffectsObject, extras: Data, other?: Data): void {
    if (object instanceof Component && 'enabled' in extras) {
      object.enabled = extras.enabled;
    }
    if (object instanceof VFXItem) {
      if (extras.modelAssetId) {
        this.modelAssets.set(object, extras.modelAssetId);
      }
      if ('active' in extras) {
        object.setActive(extras.active);
      }
      if ('renderOrder' in extras && extras.fields?.isManuallySetRenderOrder !== false) {
        object.renderOrder = extras.renderOrder;
      }
      if ('visible' in extras && object.isVisible !== extras.visible) {
        object.setVisible(extras.visible);
      }
    }
    if (object instanceof RendererComponent) {
      if ('priority' in extras) {
        object.priority = extras.priority;
      }
      if (extras.materials || other?.materials) {
        this.restoreMaterials(object, extras.materials ?? []);
      }
    }
    if (object instanceof MaskableGraphic && extras.graphicColor) {
      const color = extras.graphicColor;
      const current = object.material.getColor('_Color') ?? object.color;

      object.color = new math.Color(color.r ?? current.r, color.g ?? current.g, color.b ?? current.b, color.a ?? current.a);
    }
    if (object instanceof Material && this.isPersistentResource(object, 'material') && extras.material) {
      const data: Data = object.toData();

      for (const [key, entries] of Object.entries<Data>(extras.material)) {
        for (const [name, value] of Object.entries(entries)) {
          if (!other || !sameData(other.material?.[key]?.[name], value)) {
            const next = this.runtimeData(value);

            (data[key] ??= {})[name] = key === 'colors' || key === 'vector4s' ? { ...data[key]?.[name], ...next } : next;
          }
        }
      }
      applyMaterialData(object, data as spec.MaterialData);
    }
    for (const [key, value] of Object.entries(extras.fields ?? {})) {
      if (isRuntimeField(object, key)) {
        continue;
      }
      if (other && sameData(other.fields?.[key], value)) {
        continue;
      }
      const current = (object as any)[key];
      const next = this.editorValue(value);

      (object as any)[key] = restoreEditableValue(current, next);
    }
    if (object instanceof UIControl && object.control && extras.layout) {
      const c = object.control, layout = extras.layout;

      c.setAnchorMin(layout.anchorMin.x, layout.anchorMin.y);
      c.setAnchorMax(layout.anchorMax.x, layout.anchorMax.y);
      c.setOffsetMin(layout.offsetMin.x, layout.offsetMin.y);
      c.setOffsetMax(layout.offsetMax.x, layout.offsetMax.y);
      c.setPivot(layout.pivot.x, layout.pivot.y);
      c.setSize(layout.size.x, layout.size.y);
      c.setPosition(layout.position.x, layout.position.y);
    }
  }

  restoreEditor (editor: SceneEditorData): void {
    this.removeTemporaryResourceState(editor);
    for (const [id, extras] of Object.entries(editor.objects)) {
      const object = this.object(id);

      if (object) {
        this.applyExtras(object, extras);
      }
    }
    for (const object of this.objects.values()) {
      if (object instanceof VFXItem) {
        this.syncInteractionContent(object);
      }
    }
  }

  /** Discard legacy snapshots of resources that are recreated by their components. */
  private removeTemporaryResourceState (editor: SceneEditorData): void {
    const { engine, sceneRoot } = this.composition;

    for (const [id, extras] of Object.entries(editor.objects)) {
      const component = this.object(id);

      if (extras.material && resourceIdentity(engine, id, sceneRoot.sourceScene)?.kind !== 'material') {
        delete editor.objects[id];
        continue;
      }
      if (!(component instanceof RendererComponent) || !extras.materials) {
        continue;
      }
      const legacy = extras.materials.every(Boolean);
      const materials = extras.materials.map((reference: { id: string } | null, index: number) => {
        if (!reference || !legacy || resourceIdentity(engine, reference.id, sceneRoot.sourceScene) || component.definition.materials?.[index]) {
          return reference;
        }
        delete editor.objects[reference.id];

        return null;
      });

      if (materials.some(Boolean)) {
        extras.materials = materials;
      } else {
        delete extras.materials;
      }
    }
  }

  /** Preserve the order of transparent renderers when their visibility changes. */
  stabilizeRenderOrder (scene: spec.JSONScene): void {
    const groups = new Map<number, RendererComponent[]>();
    const order = new Map(scene.items.map((item, index) => [item.id, index]));
    const items = [...this.composition.items].sort((a, b) => (order.get(this.id(a)) ?? Infinity) - (order.get(this.id(b)) ?? Infinity));

    for (const item of items) {
      for (const component of item.getComponents(RendererComponent)) {
        const group = groups.get(component.priority) ?? [];

        group.push(component); groups.set(component.priority, group);
      }
    }
    const priorities = Array.from(groups.keys()).sort((a, b) => a - b);

    for (let index = 0; index < priorities.length; index++) {
      const priority = priorities[index], group = groups.get(priority)!;
      const next = priorities[index + 1] ?? Infinity;
      const step = Math.min(1e-4, (next - priority) / (group.length + 1));

      group.forEach((component, offset) => { component.priority = priority + step * offset; });
    }
  }
}
