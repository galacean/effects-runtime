import type { GPUFramebuffer, Texture } from '@galacean/effects';
import { BillboardComponent, Component, effectsClass, math, PLAYER_OPTIONS_ENV_EDITOR } from '@galacean/effects';
import type { PSceneManager } from '../runtime/scene';
import { ReflectionProbeServer, type ReflectionProbeSlice } from '../runtime/reflection-probe-server';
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
  private captureTargets?: GPUFramebuffer[];
  private _isRendering = false;
  private requestId = -1;
  // Before the first publication even the initial request ID (-1) is unfinished.
  private completedFrame = -9999;
  private targetTexture: Texture | null = null;
  private billboard?: BillboardComponent;

  get mode (): ReflectionProbeMode {
    return this._mode;
  }

  set mode (value: ReflectionProbeMode) {
    if (value === this._mode) {
      return;
    }
    this._mode = value;
    this.checkAutomaticRefresh();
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
    this._importance = Math.max(0, Math.trunc(value));
  }

  get texture (): Texture | null {
    switch (this.mode) {
      case ReflectionProbeMode.Baked:
        return this.bakedTexture;
      case ReflectionProbeMode.Custom:
        return this.customBakedTexture;
      case ReflectionProbeMode.Realtime:
        return this.targetTexture ?? this.realtimeTexture ?? this.bakedTexture;
    }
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

  /** 使用指定立方体贴图的尺寸和已分配的 mip 层级。 */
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
    if (!this.sceneManager || this.mode !== ReflectionProbeMode.Realtime) {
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

  /** @internal Returns true when the queue can retire this request. */
  updateCapture (scene: PSceneManager, frame: number, slice?: ReflectionProbeSlice): boolean {
    const capture = scene.reflectionProbeCapture;
    const bounces = slice ? 1 : scene.reflectionProbes.bounces;

    for (let bounce = 0; bounce < bounces; bounce++) {
      const targets = this.captureTargets ??= capture.begin(this, this.targetTexture);
      const result = capture.update(this, targets, this.targetTexture, this.realtimeTexture, slice);

      if (!result) {
        return false;
      }
      if (result !== this.realtimeTexture) {
        this.realtimeTexture?.dispose();
        this.realtimeTexture = this.targetTexture ? null : result;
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
    if (this.captureTargets || this.realtimeTexture || this.targetTexture) {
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
    if (this.captureTargets) {
      for (const target of this.captureTargets) {
        this.engine.renderer.releaseTemporaryRT(target);
      }
      this.captureTargets = undefined;
    }
  }

  private releaseCapture (): void {
    this.releaseTargets();
    this.realtimeTexture?.dispose();
    this.realtimeTexture = null;
    this.targetTexture = null;
    this._isRendering = false;
  }
}
