import type { Texture } from '@galacean/effects';
import { BillboardComponent, Component, effectsClass, math, PLAYER_OPTIONS_ENV_EDITOR } from '@galacean/effects';
import type { PSceneManager } from '../runtime/scene';
import { ReflectionProbeServer, type ReflectionProbeSlice } from '../runtime/reflection-probe-server';
import { type ReflectionProbeUpdate, reflectionProbeTextureType } from '../runtime/reflection-probe-capture';
import {
  REFLECTION_PROBE_COMPONENT, ReflectionProbeClearFlags, ReflectionProbeMode, ReflectionProbeRefreshMode,
  ReflectionProbeResolution, ReflectionProbeTimeSlicingMode, type ReflectionProbeComponentData,
} from '../runtime/reflection-probe-options';
import { getSceneManager } from './model-plugin';

/** A world-space reflection volume. The item position is the capture origin. */
@effectsClass(REFLECTION_PROBE_COMPONENT)
export class ReflectionProbeComponent extends Component {
  readonly size = new math.Vector3(10, 10, 10);
  readonly center = new math.Vector3();
  intensity = 1;
  blendDistance = 1;
  boxProjection = false;
  bakedTexture: Texture | null = null;
  customBakedTexture: Texture | null = null;
  resolution = ReflectionProbeResolution.Size128;
  hdr = true;
  renderDynamicObjects = false;
  nearClipPlane = 0.3;
  farClipPlane = 1000;
  clearFlags = ReflectionProbeClearFlags.Skybox;
  backgroundColor = new math.Color(49 / 255, 77 / 255, 121 / 255, 0);
  timeSlicingMode = ReflectionProbeTimeSlicingMode.AllFacesAtOnce;
  private _refreshMode = ReflectionProbeRefreshMode.OnAwake;
  private refreshOnEnable = false;
  private _mode = ReflectionProbeMode.Baked;
  private _importance = 1;
  private sceneManager?: PSceneManager;
  private realtimeTexture: Texture | null = null;
  private capture?: ReflectionProbeUpdate;
  private previousRefreshMode?: ReflectionProbeRefreshMode;
  private _isRendering = false;
  private requestId = -1;
  // Before the first publication even the initial request ID (-1) is unfinished.
  private completedFrame = this.isWebGL2 ? -9999 : 0;
  private targetTexture: Texture | null = null;
  private billboard?: BillboardComponent;

  private get isWebGL2 (): boolean {
    return this.engine.displayServer.renderingDevice.gpuCapability.isWebGL2;
  }

  get mode (): ReflectionProbeMode {
    return this._mode;
  }

  set mode (value: ReflectionProbeMode) {
    const previous = this._mode;

    this._mode = value;
    if (value !== ReflectionProbeMode.Realtime && !this.isWebGL2) {
      if (this.isRendering) {
        this.engine.getServer(ReflectionProbeServer).cancel(this);
      }
      this.releaseCapture();
    } else if (value !== previous) {
      this.checkAutomaticRefresh();
    }
  }

  get refreshMode (): ReflectionProbeRefreshMode {
    return this._refreshMode;
  }

  set refreshMode (value: ReflectionProbeRefreshMode) {
    if (value === this._refreshMode) {
      return;
    }
    this._refreshMode = value;
    this.checkAutomaticRefresh();
  }

  get importance (): number {
    return this._importance;
  }

  set importance (value: number) {
    this._importance = this.isWebGL2 ? Math.max(0, Math.trunc(value)) : value;
  }

  get texture (): Texture | null {
    switch (this.mode) {
      case ReflectionProbeMode.Baked:
        return this.bakedTexture;
      case ReflectionProbeMode.Custom:
        return this.customBakedTexture;
      case ReflectionProbeMode.Realtime:
        return this.targetTexture ?? this.realtimeTexture ?? (this.isWebGL2 ? this.bakedTexture : null);
    }
  }

  /** @internal The working faces follow the requested output size. */
  get captureResolution (): number {
    if (this.isWebGL2) {
      return Math.min(2048, Math.max(16, this.targetTexture?.width ?? this.resolution));
    }

    return this.resolution;
  }

  override fromData (data: ReflectionProbeComponentData): void {
    super.fromData(data);
    this.bakedTexture = data.bakedTexture && this.findObject<Texture>(data.bakedTexture);
    this.customBakedTexture = data.customBakedTexture && this.findObject<Texture>(data.customBakedTexture);
    this.mode = data.mode;
    this.size.copyFrom(data.size);
    this.center.copyFrom(data.center);
    this.intensity = data.intensity;
    this.importance = data.importance;
    this.blendDistance = data.blendDistance;
    this.boxProjection = data.boxProjection;
    this.resolution = data.resolution;
    this.hdr = data.hdr;
    this.renderDynamicObjects = data.renderDynamicObjects;
    this.nearClipPlane = data.nearClipPlane;
    this.farClipPlane = data.farClipPlane;
    this.clearFlags = data.clearFlags;
    const color = data.backgroundColor;

    this.backgroundColor.set(color.r, color.g, color.b, color.a);
    this.refreshMode = data.refreshMode;
    this.timeSlicingMode = data.timeSlicingMode;
  }

  override onAwake (): void {
    // Scene registration runs after initialization. Only probes active at load qualify for OnAwake.
    this.refreshOnEnable = this.isActiveAndEnabled && this.mode === ReflectionProbeMode.Realtime
      && this.refreshMode === ReflectionProbeRefreshMode.OnAwake;
    if (this.engine.env === PLAYER_OPTIONS_ENV_EDITOR) {
      this.billboard = this.item.addComponent(BillboardComponent);
      this.billboard.isVisualizationComponent = true;
      this.billboard.icon = 'reflection-probe';
    }
  }

  override onEnable (): void {
    this.sceneManager = getSceneManager(this);
    if (this.sceneManager) {
      this.engine.getServer(ReflectionProbeServer).add(this.sceneManager, this);
      this.checkAutomaticRefresh();
      this.refreshOnEnable = false;
    }
  }

  override onDisable (): void {
    if (this.sceneManager) {
      this.engine.getServer(ReflectionProbeServer).remove(this.sceneManager, this);
      this.sceneManager = undefined;
    }
    this.releaseCapture();
  }

  override onDestroy (): void {
    this.billboard?.dispose();
  }

  /** WebGL 2 uses the supplied cubemap's size and allocated levels. WebGL 1 requires a matching full chain. */
  renderProbe (targetTexture: Texture | null = null): number {
    return this.scheduleRender(this.timeSlicingMode, targetTexture);
  }

  isFinishedRendering (renderId: number): boolean {
    return this.completedFrame >= renderId;
  }

  get isRendering (): boolean {
    return this._isRendering;
  }

  private scheduleRender (mode: ReflectionProbeTimeSlicingMode, targetTexture: Texture | null = null): number {
    if (!this.sceneManager || this.mode !== ReflectionProbeMode.Realtime) {
      return -1;
    }
    if (this.isRendering) {
      return this.requestId;
    }
    // A previously published request may still have work in the sliced queue.
    this.releaseTargets();
    // Passing the published texture back keeps it owned by this probe.
    this.targetTexture = targetTexture === this.realtimeTexture ? null : targetTexture;
    this.requestId = this.engine.getServer(ReflectionProbeServer).schedule(this, this.sceneManager, mode);
    this._isRendering = true;

    return this.requestId;
  }

  private checkAutomaticRefresh (): void {
    if (!this.sceneManager || !this.isWebGL2 || this.mode !== ReflectionProbeMode.Realtime) {
      return;
    }
    const onAwake = this.refreshOnEnable && this.refreshMode === ReflectionProbeRefreshMode.OnAwake;

    if (!onAwake && this.refreshMode !== ReflectionProbeRefreshMode.EveryFrame) {
      return;
    }

    // Automatic full refreshes leave the last RenderProbe request ID intact.
    this.engine.getServer(ReflectionProbeServer).schedule(this, this.sceneManager, ReflectionProbeTimeSlicingMode.NoTimeSlicing);
    this._isRendering = true;
  }

  /** @internal */
  prepareCapture (): void {
    if (this.isWebGL2) {
      if (this.refreshMode === ReflectionProbeRefreshMode.EveryFrame) {
        this.scheduleRender(this.timeSlicingMode);
      }

      return;
    }

    const texture = this.capture?.targets[0].getColorTextures()[0] ?? this.realtimeTexture;
    const resolution = this.captureResolution;

    if (texture && (texture.width !== resolution || texture.source.type !== reflectionProbeTextureType(this))) {
      this.invalidateCapture();
    }

    if (this.refreshMode === ReflectionProbeRefreshMode.EveryFrame) {
      const first = this.previousRefreshMode !== this.refreshMode;

      this.scheduleRender(first ? ReflectionProbeTimeSlicingMode.NoTimeSlicing : this.timeSlicingMode);
    } else if (this.refreshMode === ReflectionProbeRefreshMode.OnAwake && !this.targetTexture && !this.realtimeTexture) {
      this.scheduleRender(ReflectionProbeTimeSlicingMode.NoTimeSlicing);
    }
    this.previousRefreshMode = this.refreshMode;
  }

  /** @internal Returns true when the queue can retire this request. */
  updateCapture (scene: PSceneManager, frame: number, slice?: ReflectionProbeSlice): boolean {
    const capture = scene.reflectionProbeCapture;
    const bounces = slice ? 1 : scene.reflectionProbes.bounces;

    for (let bounce = 0; bounce < bounces; bounce++) {
      this.capture ??= capture.begin(this, this.targetTexture);
      const result = capture.update(this, this.capture, this.targetTexture ?? this.realtimeTexture, slice);

      if (!result) {
        return false;
      }
      if (this.targetTexture) {
        this.realtimeTexture?.dispose();
        this.realtimeTexture = null;
      } else {
        this.realtimeTexture = result;
      }
      scene.reflectionProbes.forceProbeToUseTexture(this, this.texture);
    }
    this._isRendering = false;
    this.completedFrame = frame;
    this.releaseTargets();

    return true;
  }

  /** @internal Restart the active slice or replace previously published GPU contents. */
  invalidateCapture (): void {
    if (this.capture || this.realtimeTexture || this.targetTexture) {
      this.engine.getServer(ReflectionProbeServer).restartSlices(this);
      this.releaseTargets();
      this.realtimeTexture?.dispose();
      this.realtimeTexture = null;
      if (!this.isRendering) {
        this.scheduleRender(ReflectionProbeTimeSlicingMode.NoTimeSlicing, this.targetTexture);
      }
    }
  }

  private releaseTargets (): void {
    if (this.capture) {
      for (const target of this.capture.targets) {
        this.engine.renderer.releaseTemporaryRT(target);
      }
      this.capture = undefined;
    }
  }

  private releaseCapture (): void {
    this.releaseTargets();
    this.realtimeTexture?.dispose();
    this.realtimeTexture = null;
    this.targetTexture = null;
    this._isRendering = false;
    this.previousRefreshMode = undefined;
  }
}
