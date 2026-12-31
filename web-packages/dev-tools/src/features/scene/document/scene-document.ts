import type { GizmoDataChange } from '@galacean/effects-plugin-editor-gizmo';
import type { Composition } from '@galacean/effects';
import { CompositionComponent, EffectsObject, PostProcessVolume, TimelineClip, VFXItem, getConfig, spec } from '@galacean/effects';
import type { LightingBake } from '@galacean/effects-plugin-lightmap-baker';
import { LIGHTMAP_SETTINGS, getCompositionSceneManager, LightComponent, LightmapGI, type ModelRenderSettings, type LightmapSettings as RuntimeLightmapSettings } from '@galacean/effects-plugin-model';
import { EditorHistory, historyBytes } from '../../../framework/history/editor-history';
import { EditorSelection } from '../../../framework/selection/editor-selection';
import { applyRenderPreset, type RenderPreset } from '../factories/render-presets';
import type { ObjectState } from '../serialization/scene-serializer';
import { writeLighting } from '../serialization/scene-lighting';
import { SceneSerializer } from '../serialization/scene-serializer';
import { applyDataChanges, type DataChange, diffData, jsonData, sameData } from '../serialization/scene-values';
import { getEditorRotation } from '../operations/editor-transform';
import { LightingState } from './lighting-state';
import type { LightmapSettings, SceneEditorData, SequenceEditorData } from './scene-types';

interface Snapshot { scene: spec.JSONScene, editor: SceneEditorData }
interface Mutation {
  undo: () => void,
  redo: () => void,
  valid?: () => boolean,
  bytes?: number,
  affectsBake?: boolean,
}
export interface EditorState<T = any> {
  read: () => T,
  restore: (state: T) => void,
  valid?: () => boolean,
  equal?: (a: T, b: T) => boolean,
}
type EditorStates = Map<EditorState, any>;
export interface TransformEdit { item: VFXItem, before: number[], after: number[] }

function transformValues (item: VFXItem): number[] {
  return [...item.transform.position.toArray(), ...getEditorRotation(item.transform).toArray(), ...item.transform.scale.toArray()];
}
interface Transaction {
  label: string,
  editorLabel?: string,
  before?: Snapshot,
  contentChanged?: boolean,
  version: number,
  states: EditorStates,
  mutations: Map<unknown, Mutation>,
}
interface SequenceEditor {
  component: EffectsObject,
  timeline: EffectsObject,
  exportData: () => any,
  exportEditorData: () => SequenceEditorData,
  snapshot: () => any,
  restore: (snapshot: any) => void,
  isValidSnapshot: (snapshot: any) => boolean,
}

export class SceneDocument {
  readonly serializer: SceneSerializer;
  scene: spec.JSONScene;
  editor: SceneEditorData;
  storageId?: string;
  name: string;
  restoring = false;
  readonly history = new EditorHistory();
  onRestored: () => void = () => {};
  beforeSelectionChange: () => void = () => {};
  autoKeyTarget: (item: VFXItem) => boolean = () => false;
  autoKeyTransforms?: (edits: TransformEdit[]) => boolean;
  autoKeyProperties?: (before: ReadonlyMap<EffectsObject, ObjectState>, after: ReadonlyMap<EffectsObject, ObjectState>) => (() => boolean) | undefined;
  private readonly gizmoCompositions = new Set<string>();
  private version = 0;
  private nextVersion = 1;
  private savedVersion?: number;
  private lightingState?: LightingState;
  private bakeVersion = 0;
  private sceneLightmap?: LightmapGI;
  private readonly initialLightmapSettings: LightmapSettings;
  private previewSpecularIntensity?: number;
  private transaction?: Transaction;
  private readonly editorStates = new Map<EditorState, any>();
  private readonly scopes = new Set<object>();
  private editorObservation?: EditorStates;
  private commitDeferred = false;
  private replay = 0;
  private disposed = false;
  private selectionSerial = 0;
  private readonly selectionKeys = new WeakMap<object, string>();
  private readonly selectionObjects = new Map<string, WeakRef<object>>();
  private sequenceStates = new Map<SequenceEditor, any>();
  private runtimeEdits = new Map<EffectsObject, { before: ObjectState, after: ObjectState }>();
  private readonly changeListeners = new Set<() => void>();
  private notificationQueued = false;
  private postProcessVolumes: PostProcessVolume[] = [];

  subscribe (listener: () => void): () => void {
    this.changeListeners.add(listener);

    return () => { this.changeListeners.delete(listener); };
  }

  private notifyChanged (): void {
    if (this.notificationQueued) {
      return;
    }
    this.notificationQueued = true;
    queueMicrotask(() => {
      this.notificationQueued = false;
      if (!this.disposed) {
        this.changeListeners.forEach(listener => listener());
      }
    });
  }

  constructor (readonly composition: Composition, source: spec.JSONScene, editor: SceneEditorData = { objects: {} }) {
    this.scene = jsonData(source); this.editor = jsonData(editor); this.name = composition.name;
    for (const key of ['items', 'components', 'miscs', 'materials', 'geometries', 'shaders', 'textures', 'animations'] as const) { this.scene[key] ??= []; }
    this.serializer = new SceneSerializer(composition);
    this.serializer.bootstrap(this.scene, this.editor);
    this.serializer.stabilizeRenderOrder(this.scene);
    this.serializer.restoreEditor(this.editor);
    this.serializer.stabilizeRenderOrder(this.scene);
    this.refreshRenderSettings();
    const lightmap = this.sceneLightmap?.lightData?.lightmap;

    this.initialLightmapSettings = {
      directional: lightmap?.usesSphericalHarmonics ?? false,
      bicubicFilter: lightmap?.bicubicFilter ?? getConfig<RuntimeLightmapSettings>(LIGHTMAP_SETTINGS).bicubicFilter,
      specularIntensity: this.sceneLightmap?.specularIntensity ?? 0,
    };
    if (this.scene.miscs.some(entry => String(entry.dataType) === 'LightmapGIData')) {
      this.lightingState = new LightingState(this, undefined, this.editor.unbuiltLighting);
      delete this.editor.unbuiltLighting;
    }
    if (this.scene.renderSettings?.postProcessingEnabled === undefined && this.postProcessVolumes.length) {
      // @ts-expect-error 沿用旧版场景设置中的 supportsHDR 默认值。
      this.scene.renderSettings = { supportsHDR: false, ...this.scene.renderSettings, postProcessingEnabled: true };
      this.syncPostProcessing();
    }
    composition.engine.on('update', this.syncPostProcessing);
    this.registerEditorState({
      read: () => EditorSelection.getSelectedObjects().map(object => this.selectionKey(object)),
      restore: (keys: string[]) => EditorSelection.setObjects(keys.map(key => this.selectionObject(key)).filter((object): object is object => !!object), 'history'),
    });
  }

  get dirty (): boolean { return this.savedVersion !== this.version || this.transactionContentChanged(); }
  get canUndo (): boolean { return this.history.canUndo || !!this.transaction && this.transactionChanged(); }
  get canRedo (): boolean { return !this.transactionChanged() && this.history.canRedo; }
  get undoLabel (): string { return this.transaction?.label ?? this.history.undoLabel; }
  get redoLabel (): string { return this.history.redoLabel; }
  get revision (): number { return this.version; }
  get bakeRevision (): number {
    return this.bakeVersion;
  }

  get lightmapSettings (): LightmapSettings {
    return { ...this.initialLightmapSettings, ...this.editor.lightmap };
  }

  get editingContent (): boolean { return !!this.transaction?.before || !!this.transaction?.contentChanged; }

  get lightmapTexelScale (): number {
    return this.editor.lightmapTexelScale ?? 1;
  }

  get unbuiltLightingCount (): number {
    const state = this.lightingState;

    // A different displayed bake belongs to the live preview.
    return state && state.bake === this.serializer.lighting?.bake ? state.unbuiltObjects(this.bakeVersion).length : 0;
  }

  registerEditorState<T> (state: EditorState<T>): () => void {
    const initial = state.read();

    this.editorStates.set(state, initial);
    this.transaction?.states.set(state, initial);

    return () => { this.editorStates.delete(state); };
  }

  /** Observe UI selection changes without creating an entry for every rendered frame. */
  observeEditor (label: string, action: () => void, selectionScope?: () => object | undefined): void {
    if (this.restoring || this.editorObservation) {
      action();

      return;
    }
    const before = this.readEditorStates();
    const replay = this.replay;

    this.editorObservation = before;
    try {
      action();
      if (this.replay === replay && this.statesChanged(before)) {
        const owner = selectionScope?.();

        this.begin(label, false);
        if (owner) {
          this.scopes.add(owner);
        }
      }
    } catch (error) {
      if (this.replay === replay) {
        if (this.transaction) {
          this.cancel();
        } else {
          this.restore(undefined, [], false, before);
        }
      }
      throw error;
    } finally {
      this.editorObservation = undefined;
      if (this.commitDeferred) {
        this.commitDeferred = false;
        this.commit();
      }
    }
  }

  changeSelection (apply: () => void): void {
    if (this.restoring) {
      apply();

      return;
    }
    // A pending text/property edit belongs to the old selection.
    if (!this.editorObservation) {
      this.beforeSelectionChange();
      this.commit(true);
    }
    if (this.editorObservation) {
      apply();

      return;
    }
    this.begin('Select objects', false);
    try { apply(); } catch (error) { this.cancel(); throw error; }
  }

  setScopeActive (owner: object, active: boolean): void {
    if (active && this.transaction) {
      this.scopes.add(owner);
    } else {
      this.scopes.delete(owner);
      if (!this.scopes.size) {
        this.commit();
      }
    }
  }

  dispose (): void {
    this.serializer.lighting?.dispose();
    this.disposed = true; this.transaction = undefined; this.scopes.clear();
    this.composition.engine.off('update', this.syncPostProcessing); this.postProcessVolumes = [];
    this.autoKeyTransforms = undefined; this.autoKeyProperties = undefined;
    this.changeListeners.clear();
    this.history.clear('The document was closed.');
    this.editorStates.clear(); this.sequenceStates.clear(); this.runtimeEdits.clear(); this.selectionObjects.clear();
  }

  private captureSnapshot (): Snapshot { return { scene: jsonData(this.scene), editor: jsonData(this.editor) }; }

  snapshot (lighting = this.lightingState?.bake): Snapshot {
    const snapshot = this.captureSnapshot();
    const owner = lighting?.owner ?? (this.editor.lightmap && this.sceneLightmap?.item);

    if (owner) {
      writeLighting(snapshot.scene, this.serializer, owner, this.lightmapSettings.specularIntensity, lighting);
    }
    if (this.lightingState && lighting === this.lightingState.bake) {
      const unbuilt = this.lightingState.unbuiltObjects(this.bakeVersion);

      if (unbuilt.length) {
        snapshot.editor.unbuiltLighting = unbuilt;
      }
    }

    return snapshot;
  }

  previewLightmapSpecular (intensity?: number): void {
    this.previewSpecularIntensity = intensity;
    this.syncLightmapSpecular();
  }

  get displayedLightmap (): LightmapGI | undefined {
    return this.serializer.lighting?.lightmap ?? this.sceneLightmap;
  }

  private syncLightmapSpecular (): void {
    const lightmap = this.displayedLightmap;

    if (lightmap) {
      lightmap.specularIntensity = this.previewSpecularIntensity ?? this.lightmapSettings.specularIntensity;
    }
  }

  setLightmapSettings (settings: LightmapSettings, texelScale: number): void {
    this.previewSpecularIntensity = undefined;
    const previous = this.editor.lightmap;
    const previousScale = this.editor.lightmapTexelScale;
    const { directional, bicubicFilter, specularIntensity } = this.lightmapSettings;
    const affectsBake = directional !== settings.directional || bicubicFilter !== settings.bicubicFilter || texelScale !== this.lightmapTexelScale;

    if (!affectsBake && specularIntensity === settings.specularIntensity) {
      return;
    }
    this.applyContentMutation('Lightmap Settings', {
      redo: () => {
        this.editor.lightmap = settings;
        this.editor.lightmapTexelScale = texelScale;
      },
      undo: () => {
        this.editor.lightmap = previous;
        this.editor.lightmapTexelScale = previousScale;
      },
      affectsBake,
    });
    this.syncLightmapSpecular();
    this.commit(true);
  }

  /** Only one set of generated meshes and textures is displayed at a time. */
  displayLighting (lighting = this.lightingState?.bake): void {
    const current = this.serializer.lighting;

    if (current?.bake === lighting || (lighting && current?.update(lighting))) {
      return;
    }
    current?.dispose();
    this.serializer.lighting = lighting?.apply();
    this.syncLightmapSpecular();
  }

  applyLighting (bake: LightingBake): void {
    const previous = this.lightingState;
    const state = new LightingState(this, bake);
    const apply = (next?: LightingState) => {
      this.lightingState = next;
      this.displayLighting();
    };

    this.applyContentMutation('Build Lighting', {
      redo: () => apply(state),
      undo: () => apply(previous),
      bytes: bake.byteLength,
    });
    this.commit(true);
  }

  setPostProcessingEnabled (enabled: boolean): void {
    if (!!this.scene.renderSettings?.postProcessingEnabled === enabled) {
      return;
    }
    this.begin('Set post processing');
    // @ts-expect-error 沿用旧版场景设置中的 supportsHDR 默认值。
    this.scene.renderSettings = { supportsHDR: false, ...this.scene.renderSettings, postProcessingEnabled: enabled };
    this.syncModelRenderSettings();
    this.syncPostProcessing();
  }

  get modelRenderSettings (): ModelRenderSettings | undefined {
    return this.scene.renderSettings;
  }

  setRenderPreset (preset: RenderPreset): void {
    this.begin('Rendering Preset');
    this.scene.renderSettings = applyRenderPreset(preset, this.modelRenderSettings);
    this.syncModelRenderSettings();
  }

  setModelRenderSetting<K extends keyof ModelRenderSettings> (key: K, value: ModelRenderSettings[K]): void {
    this.begin('Rendering Settings');
    this.scene.renderSettings = { postProcessingEnabled: false, ...this.scene.renderSettings, [key]: value };
    this.syncModelRenderSettings();
  }

  private syncModelRenderSettings (): void {
    const scene = getCompositionSceneManager(this.composition);

    if (scene) {
      const settings = this.modelRenderSettings;
      const sun = settings?.sun && this.serializer.object(settings.sun.id);

      scene.renderSettings = settings;
      scene.sun = sun instanceof LightComponent ? sun : undefined;
    }
  }

  refreshRenderSettings (refreshLightmaps = false): void {
    this.syncModelRenderSettings();
    if (refreshLightmaps) {
      this.serializer.lighting?.refreshUsers();
    }
    this.postProcessVolumes = [];
    this.sceneLightmap = undefined;
    for (const item of [this.composition.sceneRoot, ...this.composition.items]) {
      for (const component of item.components) {
        if (component instanceof PostProcessVolume) {
          this.postProcessVolumes.push(component);
        } else if (component instanceof LightmapGI) {
          if (component.enabled && !component.isVisualizationComponent) {
            this.sceneLightmap = component;
          }
          if (refreshLightmaps) {
            component.updateBindings();
          }
        }
      }
    }
    for (const volume of this.postProcessVolumes) {
      const id = this.serializer.id(volume);
      const data = this.scene.components.find(component => component.id === id) as spec.PostProcessVolumeData | undefined;
      const fields = this.editor.objects[id]?.fields;

      if (!data || !fields) {
        continue;
      }
      for (const key of ['bloom', 'vignette', 'tonemapping', 'colorAdjustments'] as const) {
        if (fields[key]) {
          Object.assign(data, { [key]: { ...data[key], ...jsonData(fields[key]) } });
        }
      }
    }
    this.syncPostProcessing();
  }

  private isActiveVolume (volume: PostProcessVolume): boolean {
    return volume.isRegistered && volume.isActiveAndEnabled && volume.item.composition === this.composition;
  }

  private readonly syncPostProcessing = (): void => {
    const composition = this.composition;

    composition.postProcessingEnabled = !!this.scene.renderSettings?.postProcessingEnabled;
    if (!composition.postProcessingEnabled) {
      composition.globalVolume = undefined;

      return;
    }
    if (composition.globalVolume && this.isActiveVolume(composition.globalVolume)) {
      return;
    }
    composition.globalVolume = undefined;
    for (let index = this.postProcessVolumes.length - 1; index >= 0; index--) {
      const volume = this.postProcessVolumes[index];

      if (this.isActiveVolume(volume)) {
        composition.globalVolume = volume;

        break;
      }
    }
  };

  markSaved (revision?: number): void {
    if (revision === undefined) {
      this.commit(true);
    }
    this.savedVersion = revision ?? this.version;
  }

  markUnsaved (): void { this.savedVersion = undefined; }

  begin (label: string, affectsContent = true): void {
    if (!this.restoring && !this.transaction) {
      this.transaction = { label, before: affectsContent ? this.captureSnapshot() : undefined, version: this.version,
        states: this.editorObservation ?? this.readEditorStates(), mutations: new Map() };
    } else if (!this.restoring && affectsContent && this.transaction && !this.transaction.before) {
      // A click followed by a drag is one operation, including its initial selection.
      this.transaction.editorLabel ??= this.transaction.label;
      this.transaction.before = this.captureSnapshot();
      if (!this.transaction.contentChanged) {
        this.transaction.label = label;
      }
    } else if (!this.restoring && !affectsContent && this.transaction) {
      this.transaction.editorLabel = label;
    }
  }

  observe (label: string, action: () => void, targets?: unknown[]): boolean {
    return this.observeChanges(label, capture => {
      capture(targets);
      action();
    });
  }

  /** Capture authored objects immediately before an input handler starts changing them. */
  observeChanges (label: string, action: (capture: (targets?: unknown[]) => void) => void, gizmoChanges?: () => readonly GizmoDataChange[] | undefined): boolean {
    if (this.restoring) {
      action(() => {});

      return false;
    }
    let observation: {
      targets?: unknown[],
      before: Map<EffectsObject, ObjectState>,
      transforms: Map<VFXItem, number[]>,
      states: EditorStates,
      transaction?: Transaction,
    } | undefined;
    const capture = (targets?: unknown[]): void => {
      if (observation) {
        return;
      }
      const before = this.serializer.capture(targets);
      const items = Array.from(before.keys()).filter((object): object is VFXItem => object instanceof VFXItem);

      observation = { targets, before, transforms: new Map(items.map(item => [item, transformValues(item)])),
        states: this.readEditorStates(), transaction: this.transaction };
    };

    try { action(capture); } catch (error) {
      if (observation) {
        for (const state of observation.before.values()) { this.serializer.apply(state); }
        this.cancel();
      }
      throw error;
    }
    if (!observation) {
      return false;
    }
    const { targets, before, transforms, states, transaction } = observation;
    const keyed: TransformEdit[] = [];
    const after = this.serializer.capture(targets);
    const changes = gizmoChanges?.();
    const created = (changes ?? []).filter((change): change is Extract<GizmoDataChange, { kind: 'clip' }> => change.kind === 'clip' && !!change.createdTrack);

    if (created.length) {
      this.begin(label);
      const trackIds = new Set(created.map(change => change.trackId));

      for (const id of new Set(created.map(change => change.compositionId))) {
        const component = this.serializer.object(id);

        if (!(component instanceof CompositionComponent) || !component.timelineAsset) {
          continue;
        }
        for (const object of [component, component.timelineAsset]) {
          const current = this.serializer.read(object);
          const original: ObjectState = { object, data: jsonData(current.data), extras: jsonData(current.extras) };

          if (object === component) {
            original.data.sceneBindings = original.data.sceneBindings.filter((binding: { key: { id: string } }) => !trackIds.has(binding.key.id));
          } else {
            original.data.tracks = original.data.tracks.filter((track: { id: string }) => !trackIds.has(track.id));
            if (original.extras.fields?.tracks) {
              original.extras.fields.tracks = original.data.tracks;
            }
          }
          before.set(object, this.runtimeEdits.get(object)?.after ?? original); after.set(object, current);
        }
        this.gizmoCompositions.add(id);
      }
      for (const change of created) {
        if (change.createdTrack!.active) {
          this.serializer.put(this.scene, this.serializer.normalize(change.createdTrack!.data));
          this.serializer.put(this.scene, this.serializer.normalize(change.after));
        } else {
          this.scene.miscs = this.scene.miscs.filter(data => data.id !== change.trackId && data.id !== change.clipId);
        }
      }
    }

    for (const change of changes ?? []) {
      if (change.kind !== 'clip') {
        continue;
      }
      const clip = this.serializer.object(change.clipId), target = this.serializer.object(change.targetId);

      if (target) {
        for (const path of change.propertyPaths) { this.serializer.preserveProperty(before, after, { target, path }); }
      }
      if (change.createdTrack) {
        continue;
      }
      if (!(clip instanceof TimelineClip)) {
        continue;
      }
      const current = this.serializer.read(clip);
      const original: ObjectState = { object: clip, data: { ...current.data, ...this.serializer.normalize(change.before) }, extras: {} };
      const result: ObjectState = { object: clip, data: { ...current.data, ...this.serializer.normalize(change.after) }, extras: {} };

      if (!before.has(clip)) {
        before.set(clip, this.runtimeEdits.get(clip)?.after ?? original);
      }
      after.set(clip, result);
      this.gizmoCompositions.add(change.compositionId);
    }
    // Clip edits already preserve their sampled properties. Auto Key handles the remaining fields.
    const keyProperties = this.autoKeyProperties?.(before, after);
    let changed = false;

    for (const [object, state] of after) {
      const old = before.get(object);

      if (!old) {
        continue;
      }
      if (object instanceof VFXItem && this.autoKeyTarget(object)) {
        const previous = transforms.get(object)!;
        const current = ['position', 'eulerHint', 'scale'].flatMap(key => ['x', 'y', 'z'].map(axis => state.data.transform[key][axis]));

        if (current.some((value, index) => Math.abs(value - previous[index]) > 1e-6)) {
          keyed.push({ item: object, before: previous, after: current });
        }
        for (const key of ['position', 'eulerHint', 'scale']) { state.data.transform[key] = old.data.transform[key]; }
        if (old.data.transform.quat) { state.data.transform.quat = old.data.transform.quat; }
      }
      changed = this.recordObject(label, old, state) || changed;
    }
    if (keyed.length) {
      changed = this.autoKeyTransforms?.(keyed) || changed;
    }
    if (keyProperties) {
      changed = keyProperties() || changed;
    }
    if (this.transaction && this.transaction !== transaction) {
      this.transaction.states = states;
    }

    return changed;
  }

  recordObject (label: string, before: ObjectState, after: ObjectState): boolean {
    if (this.restoring || sameData(before.data, after.data) && sameData(before.extras, after.extras)) {
      return false;
    }
    this.begin(label);
    this.serializer.patch(this.scene, this.editor, before, after);
    let edit = this.runtimeEdits.get(after.object);

    if (edit) {
      edit.after = after;
    } else {
      edit = { before, after };
      this.runtimeEdits.set(after.object, edit);
      this.transaction!.mutations.set(after.object, {
        undo: () => this.serializer.applyResolved(edit!.before, edit!.after),
        redo: () => this.serializer.applyResolved(edit!.after, edit!.before),
        valid: () => !!this.serializer.object(after.data.id),
      });
    }
    this.transaction!.mutations.get(after.object)!.bytes = historyBytes([edit.before.data, edit.before.extras, edit.after.data, edit.after.extras]);
    if (sameData(edit.before.data, edit.after.data) && sameData(edit.before.extras, edit.after.extras)) {
      this.runtimeEdits.delete(after.object);
      this.transaction!.mutations.delete(after.object);
    }

    return true;
  }

  recordMutation (key: object, mutation: Mutation): void {
    if (!this.restoring && this.transaction) {
      this.transaction.mutations.set(key, mutation);
    }
  }

  /** Record an edit whose undo and redo update both the saved data and the live objects. */
  applyContentMutation (label: string, mutation: Mutation, apply = mutation.redo): void {
    if (this.restoring) {
      return;
    }
    if (!this.transaction?.before && !this.transaction?.contentChanged) {
      this.begin(label, false);
      this.transaction!.label = label;
    }
    const transaction = this.transaction!;

    transaction.contentChanged = true;
    transaction.mutations.set(mutation, mutation);
    apply();
  }

  beginSequence (document: SequenceEditor, label: string, before: any, affectsContent = true): void {
    if (this.restoring) {
      return;
    }
    this.begin(label, affectsContent); this.scopes.add(document);
    if (!this.sequenceStates.has(document)) {
      this.sequenceStates.set(document, before);
    }
    if (affectsContent && !this.transaction!.mutations.has(document)) {
      const original = this.sequenceStates.get(document);

      this.transaction!.mutations.set(document, {
        undo: () => document.restore(original), redo: () => document.restore(original),
        valid: () => document.isValidSnapshot(original), bytes: historyBytes(original),
      });
    }
  }

  changedSequence (document: SequenceEditor, affectsContent = true): void {
    if (this.restoring) {
      return;
    }
    if (affectsContent) {
      this.writeSequence(document);
    }
    const before = this.sequenceStates.get(document);

    if (before && this.transaction) {
      const after = document.snapshot();

      this.transaction.mutations.set(document, { undo: () => document.restore(before), redo: () => document.restore(after),
        valid: () => document.isValidSnapshot(before) && document.isValidSnapshot(after), bytes: historyBytes([before, after]) });
    }
  }

  private writeSequence (document: SequenceEditor): void {
    const data = this.serializer.normalize(document.exportData());
    const componentId = this.serializer.id(document.component);
    const component = this.scene.components.find(entry => entry.id === componentId) as any;

    if (!component) {
      throw new Error('The edited timeline has no owning scene component.');
    }
    const oldIds = new Set<string>();
    const collect = (id: string): void => {
      if (oldIds.has(id)) {
        return;
      }
      oldIds.add(id);
      const asset = this.scene.miscs.find(entry => entry.id === id) as any;

      for (const ref of [...asset?.tracks ?? [], ...asset?.children ?? [], ...asset?.clips ?? []]) { collect(ref.id); }
    };

    if (component.timelineAsset) {
      collect(component.timelineAsset.id);
    }
    const newIds = new Set(data.miscs.map((entry: any) => entry.id));

    this.scene.miscs = this.scene.miscs.filter(entry => !oldIds.has(entry.id) || newIds.has(entry.id));
    for (const asset of data.miscs) {
      this.serializer.put(this.scene, asset);
      if (asset.dataType === 'ObjectReferencePropertyPlayableAsset') {
        this.serializer.includeDependencies(this.scene, asset.curveData);
      }
    }
    component.timelineAsset = data.timelineAsset; component.sceneBindings = data.sceneBindings;
    this.editor.sequences ??= {};
    const authored = document.exportEditorData();

    this.editor.sequences[authored.timelineId] = jsonData(authored);
  }

  commit (force = false): void {
    const transaction = this.transaction;

    if (this.editorObservation && !force) {
      this.commitDeferred = true;

      return;
    }
    if (!transaction || this.restoring || !force && this.scopes.size) {
      return;
    }
    const edits = transaction.before && diffData(transaction.before, this.captureSnapshot());
    const states = this.readEditorStates();
    const contentChanged = transaction.contentChanged || !!edits;
    const editorChanged = this.statesChanged(transaction.states, states);

    this.transaction = undefined; this.scopes.clear(); this.runtimeEdits.clear(); this.sequenceStates.clear();
    if (!contentChanged && !editorChanged) {
      return;
    }
    if (contentChanged) {
      this.version = this.nextVersion++;
    }
    const version = this.version;
    const mutations = contentChanged ? Array.from(transaction.mutations.values()) : [];
    // Changes to a runtime lighting parameter leave the traced samples valid.
    const beforeBakeVersion = this.bakeVersion;

    if (edits || mutations.some(mutation => mutation.affectsBake !== false)) {
      this.bakeVersion = version;
    }
    const bakeVersion = this.bakeVersion;
    const beforeStates = transaction.states;
    const beforeVersion = transaction.version;

    this.history.push({ label: contentChanged ? transaction.label : transaction.editorLabel ?? transaction.label,
      bytes: historyBytes([edits, Array.from(beforeStates.values()), Array.from(states.values())]) + mutations.reduce((total, mutation) => total + (mutation.bytes ?? 0), 0),
      valid: () => !this.disposed && !this.composition.isDestroyed && mutations.every(mutation => !mutation.valid || mutation.valid()),
      undo: () => {
        this.restore(edits, mutations, false, beforeStates);
        this.version = beforeVersion;
        this.bakeVersion = beforeBakeVersion;
      },
      redo: () => {
        this.restore(edits, mutations, true, states);
        this.version = version;
        this.bakeVersion = bakeVersion;
      },
    });
    this.notifyChanged();
  }

  undo (): void {
    this.commit(true); this.history.undo();
  }

  redo (): void {
    this.commit(true); this.history.redo();
  }

  cancel (changes: readonly GizmoDataChange[] = []): void {
    const transaction = this.transaction;

    if (!transaction || this.restoring) {
      return;
    }
    // A canceled gizmo has already restored its values, including independent layout movement.
    // Carry those static fields into both rollback representations before restoring the document.
    for (const change of changes) {
      if (change.kind !== 'value') {
        continue;
      }
      const target = this.serializer.object(change.targetId);
      const edit = target && this.runtimeEdits.get(target);

      if (!target || !edit) {
        continue;
      }
      const previous = { ...edit.before, data: jsonData(edit.before.data), extras: jsonData(edit.before.extras) };

      this.serializer.preserveProperty(new Map([[target, this.serializer.read(target)]]), new Map([[target, edit.before]]),
        { target, path: change.propertyPath });
      if (transaction.before) {
        this.serializer.patch(transaction.before.scene, transaction.before.editor, previous, edit.before);
      }
    }
    this.transaction = undefined; this.scopes.clear(); this.runtimeEdits.clear(); this.sequenceStates.clear();
    this.restore(transaction.before, Array.from(transaction.mutations.values()), false, transaction.states);
    this.version = transaction.version;
  }

  cancelSequence (document: SequenceEditor): void {
    if (this.sequenceStates.has(document)) {
      this.cancel();
    }
  }

  validate (): void {
    const ids = new Set<string>();
    const data = this.scene;

    for (const entry of [...data.compositions, ...data.items, ...data.components, ...data.miscs,
      ...data.materials ?? [], ...data.geometries ?? [], ...data.shaders ?? [], ...data.animations ?? [], ...data.textures ?? []]) {
      if (!entry.id || ids.has(entry.id)) {
        throw new Error('The scene contains a missing or duplicate object ID: ' + entry.id);
      }
      ids.add(entry.id);
    }
    for (const entry of [...data.compositions, ...data.items, ...data.components, ...data.miscs] as any[]) {
      for (const key of ['children', 'components', 'items', 'tracks', 'clips']) {
        for (const reference of entry[key] ?? []) {
          if (reference && typeof reference.id === 'string' && !ids.has(reference.id)) {
            throw new Error('Missing scene reference ' + reference.id + ' in ' + key + ' of ' + entry.id);
          }
        }
      }
    }
    for (const component of data.components as any[]) {
      if (component.dataType !== spec.DataType.CompositionComponent) {
        continue;
      }
      for (const binding of component.sceneBindings ?? []) {
        if (!ids.has(binding.key.id) || !ids.has(binding.value.id)) {
          throw new Error('A timeline binding refers to an object outside this scene.');
        }
      }
    }
  }

  private readEditorStates (): EditorStates { return new Map(Array.from(this.editorStates.keys(), state => [state, state.read()])); }

  private statesChanged (before: EditorStates, after = this.readEditorStates()): boolean {
    return Array.from(before).some(([state, value]) => after.has(state) && !(state.equal ?? sameData)(value, after.get(state)));
  }

  private transactionContentChanged (): boolean {
    return !!this.transaction?.contentChanged || !!this.transaction?.before && !sameData(this.transaction.before, this.captureSnapshot());
  }

  private transactionChanged (): boolean {
    return !!this.transaction && (this.transactionContentChanged() || this.statesChanged(this.transaction.states));
  }

  private selectionKey (object: object): string {
    let key = this.selectionKeys.get(object);

    if (!key) {
      key = object === this.composition ? 'composition' : object instanceof EffectsObject ? 'object:' + this.serializer.id(object) : 'editor:' + ++this.selectionSerial;
      this.selectionKeys.set(object, key);
      this.selectionObjects.set(key, new WeakRef(object));
    }

    return key;
  }

  private selectionObject (key: string): object | undefined {
    if (key === 'composition') {
      return this.composition.isDestroyed ? undefined : this.composition;
    }
    if (key.startsWith('object:')) {
      return this.serializer.object(key.slice(7));
    }

    return this.selectionObjects.get(key)?.deref();
  }

  private restore (snapshot: Snapshot | DataChange[] | undefined, mutations: Mutation[], redo: boolean, states: EditorStates): void {
    this.restoring = true; this.replay++;
    const current = snapshot ? this.captureSnapshot() : undefined;
    const previousStates = this.readEditorStates();
    const applied: Mutation[] = [];

    try {
      EditorSelection.batch(() => {
        if (Array.isArray(snapshot)) {
          applyDataChanges(this, snapshot, redo);
        } else if (snapshot) {
          this.scene = jsonData(snapshot.scene);
          this.editor = jsonData(snapshot.editor);
        }
        for (const mutation of redo ? mutations : [...mutations].reverse()) {
          applied.push(mutation);
          if (redo) {
            mutation.redo();
          } else {
            mutation.undo();
          }
        }
        this.serializer.restoreEditor(this.editor);
        this.refreshRenderSettings(!!snapshot);
        this.syncLightmapSpecular();
        for (const [state, initial] of this.editorStates) {
          if (!state.valid || state.valid()) {
            state.restore(states.has(state) ? states.get(state) : initial);
          }
        }
      }, 'history');
      this.serializer.stabilizeRenderOrder(this.scene);
      for (const id of this.gizmoCompositions) {
        const component = this.serializer.object(id);

        if (component instanceof CompositionComponent) {
          component.timelineAsset?.markAsChanged();
          component.sampleTime(component.getTime());
        }
      }
      this.onRestored();
      this.notifyChanged();
    } catch (error) {
      EditorSelection.batch(() => {
        for (const mutation of applied.reverse()) {
          try {
            if (redo) {
              mutation.undo();
            } else {
              mutation.redo();
            }
          } catch (restoreError) { console.error('Failed to restore an edited object.', restoreError); }
        }
        if (current) {
          this.scene = current.scene;
          this.editor = current.editor;
        }
        this.refreshRenderSettings(!!snapshot);
        this.syncLightmapSpecular();
        for (const [state, value] of previousStates) {
          if (!state.valid || state.valid()) {
            state.restore(value);
          }
        }
      }, 'history');
      throw error;
    } finally { this.restoring = false; }
  }
}
