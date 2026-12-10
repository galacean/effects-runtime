import { EffectsObject, glContext, Material, Shader, Sprite, Texture, VFXItem } from '@galacean/effects';
import type { math } from '@galacean/effects';
import type { Engine } from '@galacean/effects';
import { EditorSelection } from '../../../framework/selection/editor-selection';
import { EditorRuntimeSession } from '../../../platform/effects-runtime/editor-runtime-session';
import type { ObjectReferenceOptions } from '../../../ui/property-editor/object-reference-field';
import type { ValueBinding } from '../../../ui/property-editor/property-sheet';
import { sceneWorkspace } from '../../scene/scene-workspace';
import { assetLibrary } from '../asset-library';
import { isContentResource, isPersistentResource, isResource, resourceCandidates, resourceIdentity } from '../model/resource-identity';
import { AssetPreviewControl } from '../preview/asset-preview-control';
import { openContentAsset, openRuntimeAsset, openTextureAsset, revealContentAsset, selectedContentAssets } from '../editors/asset-editor-registry';
import type { ContentAssetDrag } from './asset-drag';
import { CONTENT_ASSET_PAYLOAD } from './asset-drag';
import { assetReferenceClipboard } from './asset-picker';
import { AssetReferenceFieldBase } from './asset-reference-field-base';
import { ASSET_PRESENTATION } from './asset-presentation';

const assetKinds = { Texture: 'texture', Material: 'material', Shader: 'shader', Sprite: 'sprite' } as const;

interface AssetPayload { type: string, data: unknown }

function openReference (reference: object): void {
  const engine = EditorRuntimeSession.player.engine;
  const scene = sceneWorkspace.current?.composition.sceneRoot.sourceScene;

  if (isResource(reference) && !isPersistentResource(reference, engine, undefined, scene)) { return; }
  if (reference instanceof VFXItem) {
    EditorSelection.select(reference);

    return;
  }
  const id = isResource(reference) ? resourceIdentity(engine, reference, scene)?.id : reference instanceof EffectsObject ? reference.getInstanceId() : undefined;

  if (reference instanceof Texture && id && assetLibrary.entry(id)?.kind === 'texture' && openTextureAsset(id)) { return; }
  if (id && assetLibrary.entry(id) && openContentAsset(id)) { return; }
  openRuntimeAsset(reference);
}

/** A bound reference field owns its picker and assigns resources from Control signals and drops. */
export class AssetReferenceControl extends AssetReferenceFieldBase {
  private readonly payloadType: string;
  private readonly kind?: typeof assetKinds[keyof typeof assetKinds];
  private revision = -1;

  constructor (engine: Engine, private readonly binding: ValueBinding<object | null>, private readonly options: ObjectReferenceOptions = {}) {
    super(engine);
    const reference = binding.read();

    this.payloadType = reference instanceof Texture || options.expectedType === 'Cubemap' ? 'Texture' : reference instanceof Material ? 'Material' : reference instanceof Sprite ? 'Sprite' : reference instanceof Shader ? 'Shader' : options.expectedType ?? reference?.constructor.name ?? 'EffectsObject';
    this.kind = assetKinds[this.payloadType as keyof typeof assetKinds];
    if (options.expectedType === 'Cubemap') {
      this.caption.iconName = 'world';
    } else if (this.kind === 'shader') {
      this.caption.iconName = ASSET_PRESENTATION.shader.menuIcon;
    } else if (this.kind === 'texture' || this.kind === 'sprite' || this.kind === 'material') {
      const thumbnail = new AssetPreviewControl(engine, () => this.binding.read(), 54, undefined, this.kind);

      this.setPreview(thumbnail); thumbnail.activated = () => {
        const reference = this.binding.read();

        if (reference) { openReference(reference); }
      };
    }
    this.caption.actions = () => {
      const reference = this.binding.read();
      const engine = EditorRuntimeSession.player.engine;
      const scene = sceneWorkspace.current?.composition.sceneRoot.sourceScene;
      const identity = isResource(reference) ? resourceIdentity(engine, reference, scene) : undefined;
      const entry = reference instanceof EffectsObject ? assetLibrary.entry(identity?.id ?? reference.getInstanceId()) : undefined;
      const available = !!reference && (!isResource(reference) || isPersistentResource(reference, engine, undefined, scene));

      return [
        { label: 'Edit', icon: 'edit', enabled: available, action: () => { if (available && reference) { openReference(reference); } } },
        { label: 'Copy Reference', icon: 'copy', enabled: available, action: () => {
          if (!available) { return; }
          const text = entry ? assetLibrary.pathText(entry.parentId) + '/' + entry.name : identity?.id ?? (reference instanceof EffectsObject ? reference.getInstanceId() : this.caption.text);

          assetReferenceClipboard.id = identity?.id;
          assetReferenceClipboard.asset = reference ?? undefined; assetReferenceClipboard.project = assetLibrary.projectId;
          void navigator.clipboard.writeText(text).catch(error => assetLibrary.report(error));
        } },
        { label: 'Paste', icon: 'paste', enabled: !options.readOnly && this.canPaste(), action: () => {
          if (!this.canPaste()) { return; }
          if (assetReferenceClipboard.id) { this.assignAsset(assetReferenceClipboard.id); } else if (assetReferenceClipboard.asset) { this.assign(assetReferenceClipboard.asset); }
        } },
        ...(options.allowEmpty === false ? [] : [{ label: 'Clear', icon: 'delete' as const, enabled: !options.readOnly && !!reference, action: () => this.assign(null) }]),
      ];
    };
    this.useSelected.visible = this.browse.visible = !!this.kind;
    if (options.compact) { this.useCompactPresentation(); }
    this.browser.search.placeholderText = 'Search ' + (options.expectedType ?? this.payloadType) + ' assets';
  }
  protected override get canBrowse (): boolean { return !this.options.readOnly; }
  protected override chooseAsset (id: string): void { this.assignAsset(id); }
  protected override useCurrentSelection (): void {
    const id = this.selectedAsset();

    if (id) { this.assignAsset(id); }
  }
  protected override browseCurrent (): void {
    const reference = this.binding.read();

    if (reference instanceof EffectsObject) {
      const identity = isResource(reference) ? resourceIdentity(EditorRuntimeSession.player.engine, reference, sceneWorkspace.current?.composition.sceneRoot.sourceScene) : undefined;

      revealContentAsset(identity?.id ?? reference.getInstanceId());
    }
  }
  private assign (value: object | null): void {
    if (this.options.readOnly || this.isDisposed || value === null && this.options.allowEmpty === false) { return; }
    if (value && this.kind && (!this.matchesTextureTarget(value) || !isPersistentResource(value, EditorRuntimeSession.player.engine, this.kind, sceneWorkspace.current?.composition.sceneRoot.sourceScene))) { return; }
    const action = () => this.binding.write(value);

    if (this.options.changed) { this.options.changed(action); } else { action(); }
  }
  private assignAsset (id: string): void {
    const engine = EditorRuntimeSession.player.engine;
    const document = sceneWorkspace.current;

    if (this.options.readOnly || !this.kind || !this.matchesTextureTarget(id) || resourceIdentity(engine, id, document?.composition.sceneRoot.sourceScene)?.kind !== this.kind) { return; }
    if (!assetLibrary.entry(id)) {
      this.assign(document?.serializer.object(id) ?? engine.effectsObjectServer.findObject<object>({ id }));

      return;
    }
    const cached = assetLibrary.asset(engine, id);

    if (cached?.isRegistered && !(cached instanceof Texture && cached.isDestroyed)) {
      this.assign(cached);

      return;
    }
    const selection = EditorSelection.getSelectedObjects(), project = assetLibrary.projectId;

    void assetLibrary.loadAsset(engine, id).then(loaded => {
      const current = EditorSelection.getSelectedObjects();

      if (this.isDisposed || document !== sceneWorkspace.current || project !== assetLibrary.projectId || selection.length !== current.length || selection.some((item, index) => item !== current[index])) { return; }
      this.assign(loaded);
    }).catch(error => { if (project === assetLibrary.projectId) { assetLibrary.report(error); } });
  }
  private matchesTextureTarget (reference: unknown): boolean {
    if (this.options.expectedType !== 'Cubemap') { return true; }
    if (typeof reference !== 'string') { return reference instanceof Texture && reference.source.target === glContext.TEXTURE_CUBE_MAP; }
    const data = sceneWorkspace.current?.composition.sceneRoot.sourceScene?.objectsDataCache.get(reference) ?? EditorRuntimeSession.player.engine.assetServer.findEffectsObjectData(reference);

    return !!data && 'target' in data && data.target === glContext.TEXTURE_CUBE_MAP;
  }
  private selectedAsset (): string | undefined { return selectedContentAssets().find(id => !!this.kind && isContentResource(id, this.kind) && this.matchesTextureTarget(id)); }
  private canPaste (): boolean {
    if (assetReferenceClipboard.project !== assetLibrary.projectId || !this.kind) { return false; }
    const engine = EditorRuntimeSession.player.engine;

    const scene = sceneWorkspace.current?.composition.sceneRoot.sourceScene;

    return this.matchesTextureTarget(assetReferenceClipboard.id ?? assetReferenceClipboard.asset) && (assetReferenceClipboard.id
      ? resourceIdentity(engine, assetReferenceClipboard.id, scene)?.kind === this.kind : isPersistentResource(assetReferenceClipboard.asset, engine, this.kind, scene));
  }
  protected override refreshCandidates (): void {
    const engine = EditorRuntimeSession.player.engine;
    const entries = this.kind ? resourceCandidates(engine, this.kind, sceneWorkspace.current?.composition.sceneRoot.sourceScene)
      .filter(entry => this.matchesTextureTarget(entry.id)).map(entry => ({ ...entry, asset: engine.effectsObjectServer.objectsCache[entry.id] })) : [];
    const reference = this.binding.read();

    const identity = isResource(reference) ? resourceIdentity(engine, reference, sceneWorkspace.current?.composition.sceneRoot.sourceScene) : undefined;

    this.browser.setCandidates(entries, this.kind, identity?.id ?? (reference instanceof EffectsObject ? reference.getInstanceId() : ''));
    this.revision = assetLibrary.revision;
  }
  override update (delta: number): void {
    const reference = this.binding.read();
    const identity = isResource(reference) ? resourceIdentity(EditorRuntimeSession.player.engine, reference, sceneWorkspace.current?.composition.sceneRoot.sourceScene) : undefined;
    const entry = reference instanceof EffectsObject ? assetLibrary.entry(identity?.id ?? reference.getInstanceId()) : undefined;

    this.caption.text = isResource(reference) ? identity?.name ?? 'Default' :
      (reference as { name?: string } | null)?.name || (reference ? this.payloadType : 'None');
    this.useSelected.disabled = !!this.options.readOnly || !this.selectedAsset(); this.browse.disabled = !entry || !!entry.deletedAt;
    if (this.picker.visible && this.revision !== assetLibrary.revision) { this.refreshCandidates(); }
    super.update(delta);
  }
  protected override canDropData (position: math.Vector2, data: unknown): boolean {
    if (this.options.readOnly) { return false; }
    const payload = data as AssetPayload;

    if (payload?.type === this.payloadType && this.kind) { return this.matchesTextureTarget(payload.data) && isPersistentResource(payload.data, EditorRuntimeSession.player.engine, this.kind, sceneWorkspace.current?.composition.sceneRoot.sourceScene); }
    const assets = payload?.type === CONTENT_ASSET_PAYLOAD ? payload.data as ContentAssetDrag : undefined;

    return !!this.kind && assets?.ids.length === 1 && isContentResource(assets.ids[0], this.kind) && this.matchesTextureTarget(assets.ids[0]);
  }
  protected override recognizesDrop (data: unknown): boolean { return !this.options.readOnly && super.recognizesDrop(data); }
  protected override dropData (position: math.Vector2, data: unknown): void {
    if (!this.canDropData(position, data)) { return; }
    const payload = data as AssetPayload;

    if (payload.type === CONTENT_ASSET_PAYLOAD) { this.assignAsset((payload.data as ContentAssetDrag).ids[0]); } else { this.assign(payload.data as object); }
  }
}
