import { EditorSearchField } from '../../ui/controls/search-field';
import { Component, Composition, EffectsObject, MaskableGraphic, Material, RendererComponent, Sprite, SpriteRotation, StaticFlags, Texture, VFXItem, spec, math } from '@galacean/effects';
import type { Engine } from '@galacean/effects';
import type { InputEventKey } from '@galacean/effects';
import type { Label, Control, LineEdit } from '@galacean/effects-plugin-gui';
import { UIControl } from '@galacean/effects-plugin-gui';
import { DEFAULT_SHADOW_SETTINGS, getShadowCascadeSplits, LightComponent, MeshComponent, ShadowResolution, SkyboxComponent, SoftShadowQuality } from '@galacean/effects-plugin-model';
import { editorPanel, menuItem, resolveDetailsCustomization } from '../../framework/registry/editor-registry';
import { EditorSelection } from '../../framework/selection/editor-selection';
import { EditorWindow } from '../../framework/windows/editor-window';
import { EditorComboBox } from '../../ui/controls/combo-box';
import { append, column, expand, label, margin, row } from '../../ui/controls/layout';
import { EditorMenuButton } from '../../ui/controls/menu';
import { EditorTextField } from '../../ui/controls/text-field';
import { EditorIconButton, EditorIconControl } from '../../ui/icons/control-icons';
import { DefaultObjectDetails, propertyLabel } from '../../ui/property-editor/default-object-details';
import { PropertySheet, propertyBinding } from '../../ui/property-editor/property-sheet';
import type { PropertyGroup } from '../../ui/property-editor/property-sheet';
import { editorBox, editorColors as C } from '../../ui/theme/control-theme';
import { buildMaterialProperties } from '../assets/editors/material-details';
import { AssetPreviewControl } from '../assets/preview/asset-preview-control';
import { LightmapAtlas, LightmapThumbnail } from '../assets/preview/lightmap-preview';
import { applyMaterialSlot } from '../assets/runtime/apply-material-data';
import { getRenderPreset, RenderPreset } from '../scene/factories/render-presets';
import { getEditorRotation } from '../scene/operations/editor-transform';
import { sceneWorkspace } from '../scene/scene-workspace';
import { bakeSceneReflectionProbes } from '../scene/serialization/scene-reflection-probes';
import type { SceneDocument } from '../scene/document/scene-document';
import { captureLightmapUsers } from '../scene/serialization/scene-lighting';
import { inspectedObjectIcon } from './inspected-object-icons';
import { DebugInspector } from './debug-inspector';
import { buildControlLayout } from './layout-details';

const END_BEHAVIORS = [spec.EndBehavior.destroy, spec.EndBehavior.forward, spec.EndBehavior.freeze, spec.EndBehavior.restart];
const shadowResolutions = [
  ShadowResolution.Size256, ShadowResolution.Size512, ShadowResolution.Size1024, ShadowResolution.Size2048, ShadowResolution.Size4096,
];
const shadowQualities = [SoftShadowQuality.Low, SoftShadowQuality.Medium, SoftShadowQuality.High] as const;

function getDirectionalLights (composition: Composition): LightComponent[] {
  const lights: LightComponent[] = [];

  for (const item of [composition.sceneRoot, ...composition.items]) {
    for (const component of item.components) {
      if (component instanceof LightComponent && component.lightType === spec.LightType.directional && !component.isVisualizationComponent) {
        lights.push(component);
      }
    }
  }

  return lights;
}

class ObjectNameEdit extends EditorTextField {
  committed?: () => void;
  private original = '';
  override onGotFocus (): void { this.original = this.text; super.onGotFocus(); }
  acceptName (): void { this.original = this.text; this.committed?.(); }
  override onLostFocus (): void { super.onLostFocus(); this.committed?.(); }
  override onKeyDown (event: InputEventKey): void {
    if (event.keycode === 'Escape') { this.text = this.original; this.releaseFocus(); event.accept(); } else { super.onKeyDown(event); }
  }
}
@editorPanel()
export class InspectorPanel extends EditorWindow {
  private lockedObject?: object;
  private activeObject?: object;
  private activeStructure = '';
  private lightmapTexture?: Texture | null;
  private document?: SceneDocument;
  private sheet?: PropertySheet;
  private name?: ObjectNameEdit;
  private icon?: EditorIconControl;
  private lock?: EditorIconButton;
  private search?: LineEdit;
  private empty?: Control;
  private header?: Control;
  private toolbar?: Control;
  private debugMode = false;
  private showAdvanced = false;
  private searching = false;
  private scaleLocked = false;
  private readonly defaultEditor = new DefaultObjectDetails();
  private readonly debugInspector = new DebugInspector();
  private unsubscribeWorkspace?: () => void;
  private unsubscribeDocument?: () => void;
  private readonly editing = new Set<Control>();

  @menuItem('Window/Inspector')
  static showWindow (): void { EditorWindow.getWindow(InspectorPanel).open(); }

  constructor () { super(); this.title = 'Inspector'; this.open(); }

  protected override createContent (engine: Engine): Control {
    const content = column(engine);

    this.empty = append(content, margin(engine, label(engine, 'Select an object to view details.', C.muted), 20, 24));
    this.icon = new EditorIconControl(engine, 'object', 18);
    this.name = expand(new ObjectNameEdit(engine), true, false);
    this.name.setThemeStyleBoxOverride('normal', editorBox(C.clear, 5));
    this.name.committed = () => this.commitName(); this.name.on('textSubmitted', () => this.name?.acceptName());
    this.lock = new EditorIconButton(engine, 'unlock');
    this.lock.on('pressed', () => { this.flushEdits(); this.lockedObject = this.lockedObject ? undefined : this.activeObject; this.refreshSelection(); });
    this.header = append(content, margin(engine, row(engine, [this.icon, this.name, this.lock]), 10, 7));
    this.search = expand(new EditorSearchField(engine), true, false); this.search.placeholderText = 'Search...';
    this.search.on('textChanged', value => {
      if (!!value.trim() !== this.searching) { this.searching = !!value.trim(); this.rebuild(); }
      this.sheet?.filter(value);
    });
    const options = new EditorMenuButton(engine, '');

    options.iconName = 'settings'; options.setCustomMinimumSize(24, 24);

    options.actions = () => [
      { label: 'Normal', checked: !this.debugMode, action: () => { this.debugMode = false; this.rebuild(); } },
      { label: 'Debug', checked: this.debugMode, action: () => { this.debugMode = true; this.rebuild(); } },
      { label: '', separator: true },
      { label: 'Expand All', action: () => this.sheet?.expandAll(true) },
      { label: 'Collapse All', action: () => this.sheet?.expandAll(false) },
      { label: 'Show Advanced', checked: this.showAdvanced, enabled: !this.debugMode, action: () => { this.showAdvanced = !this.showAdvanced; this.rebuild(); } },
    ];
    this.toolbar = append(content, margin(engine, row(engine, [this.search, options]), 8, 4));
    this.sheet = append(content, expand(new PropertySheet(engine, {
      change: (title, owner, action) => {
        sceneWorkspace.observe('Edit ' + title, action, [this.activeObject]);
        this.editing.add(owner); sceneWorkspace.current?.setScopeActive(owner, true);
      },
      finish: owner => { this.editing.delete(owner); sceneWorkspace.current?.setScopeActive(owner, false); },
    })));
    this.unsubscribeWorkspace = sceneWorkspace.subscribeDocument(document => this.bindDocument(document));
    this.bindDocument(sceneWorkspace.current); this.rebuild();

    return content;
  }
  private bindDocument (document?: SceneDocument): void {
    if (this.document !== document) {
      this.flushEdits(); this.unsubscribeDocument?.(); this.document = document; this.lockedObject = undefined; this.activeObject = undefined;
      this.unsubscribeDocument = document?.subscribe(() => {
        if (this.lockedObject instanceof VFXItem && !this.lockedObject.composition) { this.lockedObject = undefined; }
        this.refreshSelection();
      });
    }
    this.refreshSelection();
  }
  private refreshSelection (): void {
    const next = this.lockedObject ?? EditorSelection.getSelectedObjects()[0];
    const item = next instanceof Composition ? next.sceneRoot : next;

    const components = item instanceof VFXItem ? item.components : item instanceof MeshComponent || item instanceof LightComponent ? [item] : [];
    let structure = components.filter(component => !component.isVisualizationComponent).map(component => {
      const id = component.getInstanceId();

      if (component instanceof LightComponent) { return id + ':' + component.lightType; }
      if (!(component instanceof RendererComponent) || component instanceof SkyboxComponent) { return id; }
      const slots = component.materials.map(material => material?.getInstanceId() + '/' + material?.shader?.getInstanceId());

      return id + ':' + slots.join(',');
    }).join('|');

    if (next instanceof Composition) {
      for (const light of getDirectionalLights(next)) {
        structure += '|' + light.getInstanceId() + ':' + light.item.name;
      }
    }

    if (this.activeObject !== next || this.activeStructure !== structure) {
      const selectionChanged = this.activeObject !== next;

      this.flushEdits(); this.activeObject = next; this.activeStructure = structure; this.rebuild(selectionChanged);
    }
    this.lock!.iconName = this.lockedObject ? 'lock' : 'unlock';
    if (this.name && !this.name.hasFocus()) { this.name.text = this.objectName(next); }
  }
  private objectName (object?: object): string { return object ? (object as { name?: string }).name || object.constructor.name : ''; }
  private commitName (): void {
    const object = this.activeObject as { name?: string } | undefined, name = this.name?.text.trim();

    if (!object || !name || typeof object.name !== 'string' || name === object.name) { return; }
    const document = sceneWorkspace.current;
    const updateLightmapUsers = object instanceof VFXItem && document ? captureLightmapUsers(document) : undefined;

    const changed = sceneWorkspace.observe('Rename object', () => {
      object.name = name;
      if (object instanceof VFXItem) {
        object.transform.name = name;
      }
    }, [object]);

    if (changed && updateLightmapUsers) {
      updateLightmapUsers();
      document?.refreshRenderSettings(true);
    }
    document?.commit();
  }
  override flushEdits (): void {
    this.commitName(); for (const owner of this.editing) { sceneWorkspace.current?.setScopeActive(owner, false); } this.editing.clear();
  }
  override update (): void {
    const texture = this.document?.displayedLightmap?.lightData?.lightmap.lightTexture;

    if (this.lightmapTexture !== texture) {
      this.lightmapTexture = texture;
      const object = this.activeObject;

      if (object instanceof Composition || object instanceof MeshComponent || object instanceof VFXItem && object.getComponent(MeshComponent)) {
        this.rebuild();
      }
    }
  }
  override onSelectionChange (): void { if (this.sheet) { this.refreshSelection(); } }
  override onUndoRedo (): void { if (this.sheet) { this.bindDocument(sceneWorkspace.current); this.rebuild(); } }
  override dispose (): void { this.unsubscribeWorkspace?.(); this.unsubscribeDocument?.(); super.dispose(); }

  private rebuild (resetScroll = false): void {
    const sheet = this.sheet, object = this.activeObject;

    if (!sheet) { return; }
    sheet.clear();
    if (resetScroll) { sheet.vScroll = 0; }
    this.empty!.visible = !object; this.header!.visible = this.toolbar!.visible = sheet.visible = !!object;
    if (!object) { return; }
    this.name!.text = this.objectName(object); this.name!.editable = typeof (object as { name?: string }).name === 'string';
    this.icon!.iconName = inspectedObjectIcon(object);
    this.search!.placeholderText = this.debugMode ? 'Search Debug Properties' : 'Search...';
    const item = object instanceof Composition ? object.sceneRoot : object;

    if (item instanceof VFXItem) {
      if (object instanceof Composition) {
        if (this.debugMode) { this.buildDebug(object, 'Debug:Properties', object.constructor.name); } else { this.buildAsset(object); }
      } else if (this.debugMode) { this.buildDebug(item, 'Debug:Object', 'VFXItem'); } else { this.buildItemFields(item); }
      this.buildTransform(sheet.section('Transform', 'Transform', true, 'transform'), item);
      if (!this.debugMode) {
        const control = item.getComponent(UIControl)?.control;

        if (control) { buildControlLayout(sheet.section('Layout', 'Layout', true, 'sceneComponent'), control); }
      }
      for (const component of item.components) {
        if (component.isVisualizationComponent) { continue; }
        const type = typeof component.definition.dataType === 'string' ? component.definition.dataType : component.constructor.name;

        if (this.debugMode) { this.buildDebug(component, 'Debug:' + component.getInstanceId(), type); continue; }
        const group = sheet.section('Component:' + component.getInstanceId(), propertyLabel(type), true, inspectedObjectIcon(component));
        const editor = resolveDetailsCustomization(component.constructor) ?? this.defaultEditor;

        group.boolean('Enabled', propertyBinding(component, 'enabled')); editor.target = component; editor.build(group);
      }
      if (!this.debugMode) { this.buildMaterials(item.components); }
    } else if (this.debugMode) { this.buildDebug(object, 'Debug:Properties', object.constructor.name); } else { this.buildAsset(object); }
    if (object instanceof EffectsObject && (this.showAdvanced || this.search!.text.trim())) {
      const identifiers = sheet.section('Object', 'Object', true, 'object');

      identifiers.readOnly('ID', () => object.getInstanceId()); identifiers.readOnly('Type', () => object instanceof Composition ? 'Scene' : object.constructor.name);
    }
    sheet.filter(this.search!.text);
  }
  private buildMaterials (components: Component[]): void {
    const renderers = components.filter((component): component is RendererComponent => component instanceof RendererComponent &&
      !(component instanceof SkyboxComponent) && !component.isVisualizationComponent && component.materials.length > 0);

    if (!renderers.length) { return; }
    const materials = this.sheet!.section('Materials', 'Materials', true, 'material');

    for (const renderer of renderers) {
      renderer.materials.forEach((material, index) => {
        const title = (renderers.length > 1 ? propertyLabel(renderer.constructor.name) + ' · ' : '') + 'Element ' + index;
        const group = materials.group(renderer.getInstanceId() + ':' + index, title);

        group.reference('Material', {
          read: () => renderer.materials[index],
          write: value => {
            if (value instanceof Material) { applyMaterialSlot(renderer, index, value); }
          },
        }, 'Material', false, false);
        if (material) { buildMaterialProperties(group, material, renderer instanceof MaskableGraphic, renderer.item.sourceScene ?? renderer.item.composition?.sceneRoot.sourceScene); }
      });
    }
  }
  private buildDebug (object: object, id: string, title: string): void {
    this.debugInspector.target = object;
    this.debugInspector.build(this.sheet!.section(id, title, id !== 'Debug:Object', inspectedObjectIcon(object)), object instanceof Component ? ['enabled'] : object instanceof VFXItem ? ['isActive'] : []);
  }
  private buildItemFields (item: VFXItem): void {
    const group = this.sheet!.section('VFXItem', 'VFXItem', true, inspectedObjectIcon(item));

    group.boolean('Active', propertyBinding(item, 'isActive'));
    const mesh = item.getComponent(MeshComponent);

    if (mesh && !mesh.rootBone && !mesh.morph) {
      group.boolean('Receive Lightmap', {
        read: () => !!(item.staticFlags & StaticFlags.Lightmap),
        write: enabled => {
          item.staticFlags = enabled ? item.staticFlags | StaticFlags.Lightmap : item.staticFlags & ~StaticFlags.Lightmap;
        },
      }, { tooltip: 'Include this mesh in the next lighting build. Unchecked meshes can still cast shadows.' });
    }
    if (mesh) {
      group.boolean('Reflection Probe Static', {
        read: () => !!(item.staticFlags & StaticFlags.ReflectionProbe),
        write: enabled => {
          item.staticFlags = enabled ? item.staticFlags | StaticFlags.ReflectionProbe : item.staticFlags & ~StaticFlags.ReflectionProbe;
        },
      }, { tooltip: 'Include this mesh when baking reflection probes.' });
    }
    group.readOnly('Item Type', () => propertyLabel(Object.entries(spec.ItemType).find(([, value]) => String(value) === String(item.type))?.[0] ?? String(item.type)));
    group.reference('Parent', propertyBinding(item, 'parent'), undefined, true);
    group.number('Duration', propertyBinding(item, 'duration'), { min: 0, max: 1e8, suffix: ' s' });
    group.readOnly('Time', () => item.time.toFixed(3) + ' s');
    group.choice('End Behavior', { read: () => Math.max(0, END_BEHAVIORS.indexOf(item.endBehavior)), write: index => { item.endBehavior = END_BEHAVIORS[index]; } }, ['Destroy', 'Forward', 'Freeze', 'Restart']);
    group.number('Render Order', { read: () => item.renderOrder, write: value => { item.renderOrder = Math.round(value); } }, { step: 1, precision: 0 });
  }
  private buildTransform (group: PropertyGroup, item: VFXItem): void {
    const transform = item.transform;

    group.vector('Location', { read: () => transform.position.toArray(), write: values => transform.setPosition(values[0], values[1], values[2]) }, 3,
      { reset: () => transform.setPosition(0, 0, 0), resetVisible: () => transform.position.toArray().some(value => Math.abs(value) > 1e-6) });
    group.vector('Rotation', { read: () => getEditorRotation(transform).toArray(), write: values => transform.setRotation(values[0], values[1], values[2]) }, 3,
      { step: .1, reset: () => transform.setRotation(0, 0, 0), resetVisible: () => getEditorRotation(transform).toArray().some(value => Math.abs(value) > 1e-6) });
    group.vector('Scale', { read: () => transform.scale.toArray(), write: values => {
      const before = transform.scale.toArray(), axis = values.findIndex((value, index) => Math.abs(value - before[index]) > 1e-8);
      const next = this.scaleLocked && axis >= 0 ? before.map(value => before[axis] ? value * values[axis] / before[axis] : values[axis]) : values;

      transform.setScale(next[0], next[1], next[2]);
    } }, 3, {
      reset: () => transform.setScale(1, 1, 1), resetVisible: () => transform.scale.toArray().some(value => Math.abs(value - 1) > 1e-6),
      captionAction: { icon: () => this.scaleLocked ? 'lock' : 'unlock', hint: 'Preserve Scale Proportions', pressed: () => { this.scaleLocked = !this.scaleLocked; } },
    });
    group.vector('Size', { read: () => transform.size.toArray(), write: values => transform.setSize(values[0], values[1]) }, 2,
      { reset: () => transform.setSize(1, 1), resetVisible: () => transform.size.toArray().some(value => Math.abs(value - 1) > 1e-6) });
  }
  private buildSunSource (rendering: PropertyGroup, document: SceneDocument): void {
    const sources: spec.DataPath[] = [];
    const names = ['Automatic'];

    for (const light of getDirectionalLights(document.composition)) {
      sources.push(document.serializer.reference(light));
      names.push(light.item.name);
    }
    rendering.choice('Sun Source', {
      read: () => sources.findIndex(source => source.id === document.modelRenderSettings?.sun?.id) + 1,
      write: index => document.setModelRenderSetting('sun', index === 0 ? undefined : sources[index - 1]),
    }, names, { tooltip: 'Choose the main directional light. If none is assigned or visible, the brightest visible directional light is used.' });
  }
  private buildShadowSettings (rendering: PropertyGroup, document: SceneDocument): void {
    const shadows = rendering.group('shadows', 'Shadows');
    const defaults = DEFAULT_SHADOW_SETTINGS;
    const enabled = () => document.modelRenderSettings?.supportsMainLightShadows ?? defaults.supportsMainLightShadows;
    const soft = () => document.modelRenderSettings?.supportsSoftShadows ?? defaults.supportsSoftShadows;
    const cascadeCount = () => document.modelRenderSettings?.shadowCascadeCount ?? defaults.shadowCascadeCount;
    const bias = { min: 0, max: 10, step: 0.01 };

    shadows.boolean('Main Light Shadows', {
      read: enabled,
      write: value => {
        document.setModelRenderSetting('supportsMainLightShadows', value);
        shadows.sheet.invalidateRows();
      },
    });
    shadows.choice('Resolution', {
      read: () => shadowResolutions.indexOf(document.modelRenderSettings?.mainLightShadowmapResolution ?? defaults.mainLightShadowmapResolution),
      write: index => document.setModelRenderSetting('mainLightShadowmapResolution', shadowResolutions[index]),
    }, ['256', '512', '1024', '2048', '4096'], { visible: enabled });
    shadows.number('Max Distance', {
      read: () => document.modelRenderSettings?.shadowDistance ?? defaults.shadowDistance,
      write: value => document.setModelRenderSetting('shadowDistance', value),
    }, { min: 0, step: 0.1 }, { visible: enabled, tooltip: 'Maximum distance from the camera for real-time shadows, in world units.' });
    shadows.choice('Cascade Count', {
      read: () => cascadeCount() - 1,
      write: index => {
        document.setModelRenderSetting('shadowCascadeCount', index + 1);
        shadows.sheet.invalidateRows();
      },
    }, ['1', '2', '3', '4'], { visible: enabled });
    for (let i = 0; i < 3; i++) {
      shadows.slider(`Split ${i + 1}`, {
        read: () => getShadowCascadeSplits(document.modelRenderSettings)[i] * 100,
        write: value => {
          const splits = [...getShadowCascadeSplits(document.modelRenderSettings)];
          const min = i === 0 ? 0 : splits[i - 1];
          const max = i === splits.length - 1 ? 1 : splits[i + 1];

          splits[i] = Math.min(max - 0.001, Math.max(min + 0.001, value / 100));
          if (splits.length === 1) {
            document.setModelRenderSetting('cascade2Split', splits[0]);
          } else if (splits.length === 2) {
            document.setModelRenderSetting('cascade3Split', [splits[0], splits[1]]);
          } else {
            document.setModelRenderSetting('cascade4Split', [splits[0], splits[1], splits[2]]);
          }
        },
      }, { min: 0.1, max: 99.9, step: 0.1, suffix: '%' }, {
        visible: () => enabled() && i < cascadeCount() - 1,
        tooltip: 'Distance where the next cascade starts, as a percentage of the shadow range.',
      });
    }
    shadows.slider('Last Border', {
      read: () => (document.modelRenderSettings?.cascadeBorder ?? defaults.cascadeBorder) * 100,
      write: value => document.setModelRenderSetting('cascadeBorder', value / 100),
    }, { min: 0, max: 100, step: 0.1, suffix: '%' }, { visible: enabled, tooltip: 'Percentage of the shadow distance used to fade out shadows.' });
    shadows.number('Depth Bias', {
      read: () => document.modelRenderSettings?.shadowDepthBias ?? defaults.shadowDepthBias,
      write: value => document.setModelRenderSetting('shadowDepthBias', value),
    }, bias, { visible: enabled });
    shadows.number('Normal Bias', {
      read: () => document.modelRenderSettings?.shadowNormalBias ?? defaults.shadowNormalBias,
      write: value => document.setModelRenderSetting('shadowNormalBias', value),
    }, bias, { visible: enabled });
    shadows.boolean('Soft Shadows', {
      read: soft,
      write: value => {
        document.setModelRenderSetting('supportsSoftShadows', value);
        shadows.sheet.invalidateRows();
      },
    }, { visible: enabled });
    shadows.choice('Soft Shadow Quality', {
      read: () => shadowQualities.indexOf(document.modelRenderSettings?.softShadowQuality ?? defaults.softShadowQuality),
      write: index => document.setModelRenderSetting('softShadowQuality', shadowQualities[index]),
    }, ['Low', 'Medium', 'High'], { visible: () => enabled() && soft() });
  }

  private buildAsset (object: object): void {
    const document = sceneWorkspace.current;

    if (object instanceof Composition && document?.composition === object) {
      const rendering = this.sheet!.section('Rendering', 'Rendering', true, 'scene');

      rendering.add('Quality Preset', engine => {
        const field: EditorComboBox<RenderPreset | undefined> = new EditorComboBox(engine, [
          { label: 'PC', value: RenderPreset.PC },
          { label: 'Mobile', value: RenderPreset.Mobile },
          { label: 'Custom', value: undefined, enabled: false },
        ], () => getRenderPreset(document.modelRenderSettings), preset => {
          rendering.sheet.edit.change('Quality Preset', field, () => document.setRenderPreset(preset!));
          rendering.sheet.edit.finish(field);
          rendering.sheet.invalidateRows();
        });

        return field;
      }, { tooltip: 'Apply the viewport render scale, main light shadows and reflection probe settings.' });
      rendering.slider('Render Scale', {
        read: () => document.modelRenderSettings?.renderScale ?? 1,
        write: value => document.setModelRenderSetting('renderScale', value),
      }, { min: 0.1, max: 1, step: 0.01 }, { tooltip: 'Scale the scene viewport resolution without resizing the editor interface.' });
      rendering.boolean('Post Processing', {
        read: () => !!document.scene.renderSettings?.postProcessingEnabled,
        write: enabled => document.setPostProcessingEnabled(enabled),
      });
      this.buildSunSource(rendering, document);
      this.buildShadowSettings(rendering, document);
      const probes = rendering.group('reflectionProbes', 'Reflection Probes');

      probes.boolean('Probe Blending', {
        read: () => document.modelRenderSettings?.reflectionProbeBlending ?? false,
        write: enabled => document.setModelRenderSetting('reflectionProbeBlending', enabled),
      });
      probes.boolean('Box Projection', {
        read: () => document.modelRenderSettings?.reflectionProbeBoxProjection ?? false,
        write: enabled => document.setModelRenderSetting('reflectionProbeBoxProjection', enabled),
      });
      probes.boolean('Probe Rotation', {
        read: () => document.modelRenderSettings?.reflectionProbeRotation ?? true,
        write: enabled => document.setModelRenderSetting('reflectionProbeRotation', enabled),
      });
      probes.number('Reflection Bounces', {
        read: () => document.modelRenderSettings?.reflectionBounces ?? 1,
        write: value => document.setModelRenderSetting('reflectionBounces', Math.round(value)),
      }, { min: 1, step: 1, precision: 0 });
      probes.button(' ', 'Bake All Reflection Probes', () => {
        void bakeSceneReflectionProbes(document);
      }, undefined, { tooltip: 'Bake all active probes set to Baked in this composition.' });

      const data = document.displayedLightmap?.lightData;

      if (data?.lightmap.lightTexture) {
        const atlas = new LightmapAtlas(data);
        const group = this.sheet!.section('lightmaps', `Lightmaps (${atlas.pages})`, false, 'light');

        for (let page = 0; page < atlas.pages; page++) {
          group.add(`Lightmap_${page}`, engine => new LightmapThumbnail(engine, atlas, page), { height: LightmapThumbnail.size + 5 });
        }
      }
    }
    if (object instanceof Material) { buildMaterialProperties(this.sheet!.section('Material', 'Material', true, 'material'), object, false, document?.composition.sceneRoot.sourceScene); } else if (object instanceof Texture || object instanceof Sprite) {
      const group = this.sheet!.section('Image', object instanceof Sprite ? 'Sprite' : 'Texture', true, inspectedObjectIcon(object));

      group.add('Preview', engine => new AssetPreviewControl(engine, () => object, 144), { height: 149 });
      group.readOnly(object instanceof Sprite ? 'Texture Width' : 'Width', () => (object instanceof Sprite ? object.texture : object).width + ' px');
      group.readOnly(object instanceof Sprite ? 'Texture Height' : 'Height', () => (object instanceof Sprite ? object.texture : object).height + ' px');
      if (object instanceof Sprite) {
        group.reference('Texture', propertyBinding(object, 'texture'), 'Texture', true);
        group.readOnly('UV Rectangle', () => object.rect.map(value => Number(value.toFixed(3))).join(', '));
        group.readOnly('Rotation', () => object.rotation === SpriteRotation.Rotate90 ? '90°' : 'None');
      }
    } else {
      const group = this.sheet!.section('Properties', propertyLabel(object.constructor.name), true, inspectedObjectIcon(object));

      if (object instanceof Component) { group.boolean('Enabled', propertyBinding(object, 'enabled')); }
      const editor = resolveDetailsCustomization(object.constructor) ?? this.defaultEditor;

      editor.target = object; editor.build(group);
      if (object instanceof MeshComponent) { this.buildMaterials([object]); }
    }
  }
}
