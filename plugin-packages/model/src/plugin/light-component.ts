import type { Engine } from '@galacean/effects';
import { ArrowComponent, Component, BillboardComponent, effectsClass, math, PLAYER_OPTIONS_ENV_EDITOR, spec } from '@galacean/effects';
import type { LightComponentData } from '../index';
import { getSceneManager } from './model-plugin';

const forward = new math.Vector3(0, 0, -1);
const minOuterHalfAngle = math.degToRad(2.6 / 2);

export enum BakeMode {
  Disabled = 0,
  Static = 1,
  Dynamic = 2,
}

/** A scene light. Color is linear and cone angles are half angles in radians. */
@effectsClass(spec.DataType.LightComponent)
export class LightComponent extends Component {
  lightBakeMode: BakeMode = BakeMode.Dynamic;
  lightType = spec.LightType.ambient;
  color = new math.Color(1, 1, 1, 1);
  intensity = 0;
  range = 0;
  innerConeAngle = 0;
  outerConeAngle = 0;
  followCamera = false;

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
    this.followCamera = data.followCamera ?? false;
    const spot = this.lightType === spec.LightType.spot;

    this.range = spot || this.lightType === spec.LightType.point ? data.range ?? -1 : 0;
    this.innerConeAngle = spot ? data.innerConeAngle ?? 0 : 0;
    this.outerConeAngle = spot ? data.outerConeAngle ?? Math.PI / 4 : 0;
    this.updateVisualization();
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
