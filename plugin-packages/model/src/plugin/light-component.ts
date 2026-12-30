import type { Engine } from '@galacean/effects';
import { ArrowComponent, Component, BillboardComponent, effectsClass, math, PLAYER_OPTIONS_ENV_EDITOR, spec } from '@galacean/effects';
import { LightShadows, SoftShadowQuality, type LightShadowOptions } from '../runtime/shadow-options';
import { getSceneManager } from './model-plugin';

const forward = new math.Vector3(0, 0, -1);
const minOuterHalfAngle = math.degToRad(2.6 / 2);

export enum BakeMode {
  Disabled = 0,
  Static = 1,
  Dynamic = 2,
}

// TODO: spec.LightType 增加 rectangle 后移除 AreaLightType 和 ModelLightType。
export enum AreaLightType {
  Rectangle = 'rectangle',
}

export type ModelLightType = spec.LightType | AreaLightType;

// TODO: 将包含 lightBakeMode 和 areaSize 的灯光选项移入 spec。
export interface LightComponentOptions extends LightShadowOptions {
  lightType: ModelLightType,
  lightBakeMode?: BakeMode,
  color: spec.ColorData,
  intensity: number,
  range?: number,
  areaSize?: math.Vector2Like,
  innerConeAngle?: number,
  outerConeAngle?: number,
  followCamera?: boolean,
}

// TODO: spec 支持矩形光源和烘焙模式后改用 spec.ModelLightComponentData。
export interface LightComponentData extends spec.ComponentData, LightComponentOptions {}

/** A scene light. Color is linear and cone angles are half angles in radians. */
@effectsClass(spec.DataType.LightComponent)
export class LightComponent extends Component {
  lightType: ModelLightType = spec.LightType.ambient;
  color = new math.Color(1, 1, 1, 1);
  intensity = 0;
  range = 0;
  readonly areaSize = new math.Vector2(1, 1);
  innerConeAngle = 0;
  outerConeAngle = 0;
  followCamera = false;
  shadows = LightShadows.None;
  /** Fraction of direct light blocked by a fully shadowed surface. */
  shadowStrength = 1;
  /** Use the scene's depth and normal bias instead of the values on this light. */
  usePipelineSettings = true;
  /** Depth and normal offsets in shadow texels. */
  shadowBias = 1;
  shadowNormalBias = 1;
  shadowNearPlane = 0.2;
  softShadowQuality = SoftShadowQuality.UsePipelineSettings;

  private _lightBakeMode = BakeMode.Dynamic;
  private visible = false;
  private billboard?: BillboardComponent;
  private arrow?: ArrowComponent;

  constructor (engine: Engine, data?: LightComponentData) {
    super(engine);
    if (data) {
      this.fromData(data);
    }
  }

  override fromData (data: LightComponentData): void {
    super.fromData(data);
    if (data.lightBakeMode !== undefined) {
      this.lightBakeMode = data.lightBakeMode;
    }
    this.lightType = data.lightType;
    this.color.set(data.color.r, data.color.g, data.color.b, data.color.a ?? 1);
    this.intensity = data.intensity;
    this.shadows = data.shadows ?? LightShadows.None;
    this.shadowStrength = data.shadowStrength ?? 1;
    this.usePipelineSettings = data.usePipelineSettings ?? true;
    this.shadowBias = data.shadowBias ?? 1;
    this.shadowNormalBias = data.shadowNormalBias ?? 1;
    this.shadowNearPlane = data.shadowNearPlane ?? 0.2;
    this.softShadowQuality = data.softShadowQuality ?? SoftShadowQuality.UsePipelineSettings;
    this.followCamera = !this.isAreaLight && (data.followCamera ?? false);
    const spot = this.lightType === spec.LightType.spot;

    if (this.isAreaLight) {
      this.areaSize.set(data.areaSize?.x ?? 1, data.areaSize?.y ?? 1);
      this.range = data.range ?? 10;
    } else {
      this.range = spot || this.lightType === spec.LightType.point ? data.range ?? -1 : 0;
    }
    this.innerConeAngle = spot ? data.innerConeAngle ?? 0 : 0;
    this.outerConeAngle = spot ? data.outerConeAngle ?? Math.PI / 4 : 0;
    this.updateVisualization();
  }

  get isAreaLight (): boolean {
    return this.lightType === AreaLightType.Rectangle;
  }

  get lightBakeMode (): BakeMode {
    return this.isAreaLight ? BakeMode.Static : this._lightBakeMode;
  }

  set lightBakeMode (value: BakeMode) {
    this._lightBakeMode = value;
  }

  get outerHalfAngle (): number {
    return Math.max(this.outerConeAngle, minOuterHalfAngle);
  }

  get innerHalfAngle (): number {
    return this.outerConeAngle < minOuterHalfAngle ? Math.min(this.innerConeAngle, minOuterHalfAngle) : this.innerConeAngle;
  }

  get isDirectLightBaked (): boolean {
    return this.lightBakeMode === BakeMode.Static && !this.followCamera;
  }

  /** Inverse squared range, positional flag and spot cosine scale/bias for rendering and baking. */
  getAttenuation (): math.Vector4 {
    if (this.lightType === spec.LightType.directional) {
      return new math.Vector4(0, 0, 0, 1);
    }
    const inverseRangeSqr = this.range < 0 ? 0 : 1 / Math.max(0.0001, this.range * this.range);
    const attenuation = new math.Vector4(inverseRangeSqr, 1, 0, 1);

    if (this.lightType === spec.LightType.spot) {
      const cosOuter = Math.cos(this.outerHalfAngle);
      const cosInner = Math.cos(this.innerHalfAngle);

      attenuation.z = 1 / Math.max(0.001, cosInner - cosOuter);
      attenuation.w = -cosOuter * attenuation.z;
    }

    return attenuation;
  }

  override onAwake (): void {
    if (this.engine.env !== PLAYER_OPTIONS_ENV_EDITOR) { return; }
    this.billboard = this.item.addComponent(BillboardComponent);
    this.billboard.isVisualizationComponent = true;
    this.updateVisualization();
  }

  override onEnable (): void {
    getSceneManager(this)?.addLight(this);
    this.visible = true;
    this.updateArrowColor();
  }

  override onDisable (): void {
    getSceneManager(this)?.removeLight(this);
    this.visible = false;
    this.updateArrowColor();
  }

  override onApplyAnimationProperties (): void {
    this.updateVisualization();
  }

  override onUpdate (): void {
    this.updateArrowColor();
  }

  override onDestroy (): void {
    this.billboard?.dispose();
    this.arrow?.dispose();
    this.billboard = undefined;
    this.arrow = undefined;
  }

  setVisible (visible: boolean): void {
    this.visible = visible;
  }

  getVisible (): boolean {
    return this.visible;
  }

  getWorldPosition (): math.Vector3 {
    return this.transform.getWorldPosition();
  }

  getWorldDirection (): math.Vector3 {
    return this.transform.getWorldMatrix().transformNormal(forward, new math.Vector3());
  }

  private updateArrowColor (): void {
    if (!this.arrow) { return; }
    if (!this.enabled) {
      this.arrow.color.set(135 / 255, 116 / 255, 50 / 255);

      return;
    }
    const { r, g, b } = this.color;

    this.arrow.color.set(math.Color.linearToGamma(r), math.Color.linearToGamma(g), math.Color.linearToGamma(b));
  }

  private updateVisualization (): void {
    if (!this.billboard) { return; }
    this.billboard.icon = 'light-' + this.lightType;
    if (this.lightType === spec.LightType.directional || this.lightType === spec.LightType.spot) {
      this.arrow ??= this.item.addComponent(ArrowComponent);
      this.arrow.isVisualizationComponent = true;
      this.updateArrowColor();
    } else {
      this.arrow?.dispose();
      this.arrow = undefined;
    }
  }
}
