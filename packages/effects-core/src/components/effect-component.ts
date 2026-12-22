import { Vector4 } from '@galacean/effects-math/es/core/vector4';
import * as spec from '@galacean/effects-specification';
import { effectsClass } from '../decorators';
import type { Engine } from '../engine';
import { UpdateModes } from './composition-component';
import { MeshComponent } from './mesh-component';

/**
 * @since 2.0.0
 */
@effectsClass(spec.DataType.EffectComponent)
export class EffectComponent extends MeshComponent {
  time = 0;
  /** @internal */
  updateMode = UpdateModes.EveryUpdate;

  constructor (engine: Engine) {
    super(engine);
    this.name = 'EffectComponent';
  }

  override onStart (): void {
    this.item.getHitTestParams = this.getHitTestParams;
  }

  override onUpdate (dt: number): void {
    const time = this.time;
    const value = this.material.getVector4('_Time') ?? new Vector4();

    this.material.setVector4('_Time', value.set(time / 20, time, time * 2, time * 3));

    if (this.updateMode === UpdateModes.EveryUpdate) {
      this.time += dt / 1000;
    }
  }

  override fromData (data: spec.EffectComponentData): void {
    super.fromData(data);
    this.material = this.materials[0];
  }
}
