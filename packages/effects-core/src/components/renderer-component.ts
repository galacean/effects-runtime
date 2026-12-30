import { Box3 } from '@galacean/effects-math/es/core/box3';
import type * as spec from '@galacean/effects-specification';
import type { Material, Maskable } from '../material';
import { MaskProcessor } from '../material';
import { Component } from './component';
import type { Renderer } from '../render/renderer';
import type { SceneRendering } from '../render/scene-rendering';

/**
 * 所有渲染组件的基类
 * @since 2.0.0
 */
export class RendererComponent extends Component {
  materials: Material[] = [];

  /**
   * @hidden
   * 运行时临时关闭渲染，保留组件的启用状态和场景注册顺序。
   */
  forceRenderingOff = false;

  /**
   * @hidden
   * Internal utility.
   * Not part of the public API — do not rely on this in your code.
   */
  frameClipMasks: Maskable[] = [];

  /**
   * @hidden
   * Internal utility.
   * Not part of the public API — do not rely on this in your code.
   */
  maskProcessor: MaskProcessor = new MaskProcessor();

  protected _priority = 0;
  private isRenderable = true;
  private registeredScene?: SceneRendering;

  get priority (): number {
    return this._priority;
  }
  set priority (value: number) {
    this._priority = value;
  }

  get material (): Material {
    return this.materials[0];
  }
  set material (material: Material) {
    if (this.materials.length === 0) {
      this.materials.push(material);
    } else {
      this.materials[0] = material;
    }
  }

  override fromData (data: spec.RendererComponentData): void {
    super.fromData(data);
    this.maskProcessor.loadTrackMatte(this.engine, data);
    if (data.materials !== undefined) {
      this.materials = data.materials.map(material => this.findObject<Material>(material));
    }
    if (data._priority !== undefined) {
      this._priority = data._priority;
    }
  }

  override onEnable (): void {
    this.updateSceneRegistration(this.isActiveAndEnabled);
  }

  override onDisable (): void {
    this.updateSceneRegistration(false);
  }

  /** 禁用期间也保留可渲染状态，重新启用时按最新状态注册。 */
  protected setIsRenderable (renderable: boolean): void {
    this.isRenderable = renderable;
    this.updateSceneRegistration(this.isActiveAndEnabled);
  }

  private updateSceneRegistration (active: boolean): void {
    const scene = active && this.isRenderable ? this.item?.composition?.sceneRendering : undefined;

    if (scene === this.registeredScene) {
      return;
    }
    this.registeredScene?.removeRenderer(this);
    this.registeredScene = scene;
    scene?.addRenderer(this);
  }

  override onParentChanged (): void {
    this.frameClipMasks = [];
  }

  /** 元素局部坐标系中的几何边界，不含描边。没有可用几何时返回空盒。 */
  getBoundingBox (out = new Box3()): Box3 {
    return out.makeEmpty();
  }

  /** 同一局部坐标系中的渲染边界，包含描边等绘制范围。 */
  getRenderBounds (out = new Box3()): Box3 {
    return this.getBoundingBox(out);
  }

  /**
   * @hidden
   * 提供世界空间渲染边界的组件参与相机的视锥剔除。
   */
  getWorldRenderBounds? (): Box3;

  render (renderer: Renderer): void {
    // OVERRIDE
  }
}
